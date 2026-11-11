import Decimal from 'decimal.js';
Decimal.set({ precision: 40 });
import { z } from 'zod';
import type { Tool } from 'openai/resources/responses/responses';
import { check } from './errors';
import { saveGenerated,readGenerated } from './files';
import { searchBook,page } from './books';
import { respond, CHAT_INSTRUCTIONS, messageInput } from './openai';
import { readWebPage, READ_PAGE, WEB_SEARCH } from './web';
import {mergeSources} from './web-evidence';
import type { Run } from './types';
export function calculate(expression:string):string {
  check(expression.length<=500 && /^[\d\s.+*/()-]+$/.test(expression),400,'Use numbers, parentheses, and + - * /.');
  const tokens=expression.match(/\d+(?:\.\d+)?|[()+*/-]/g)||[];let i=0;
  function atom():Decimal {const t=tokens[i++];if(t==='-')return atom().negated();if(t==='+')return atom();if(t==='('){const n=sum();check(tokens[i++]===')',400,'Unbalanced parentheses.');return n;}check(t && /^\d/.test(t),400,'Invalid arithmetic.');return new Decimal(t);}
  function product():Decimal {let n=atom();while(['*','/'].includes(tokens[i])){const op=tokens[i++],b=atom();check(op!=='/' || !b.isZero(),400,'Division by zero.');n=op==='*'?n.mul(b):n.div(b);}return n;}
  function sum():Decimal {let n=product();while(['+','-'].includes(tokens[i])){const op=tokens[i++],b=product();n=op==='+'?n.add(b):n.sub(b);}return n;}
  const value=sum();check(i===tokens.length && value.isFinite(),400,'Invalid arithmetic.');return value.toSignificantDigits(24).toString();
}
const text=(max:number)=>z.string().trim().min(1).max(max);
const filename=text(90).regex(/^[a-zA-Z0-9][a-zA-Z0-9_.-]*\.(md|txt|csv|json|html|css|js|ts|tsx|java|py|xml|yaml|yml|sql|svg)$/).refine(s=>!s.includes('..'));
const schemas={
  update_plan:z.object({steps:z.array(z.object({title:text(200),status:z.enum(['pending','in_progress','completed','blocked'])})).min(1).max(8)}),
  calculate:z.object({expression:text(500)}),
  write_artifact:z.object({name:filename,content:text(50000)}),
  read_artifact:z.object({name:filename}),list_artifacts:z.object({}),
  read_web_page:z.object({url:text(2048)}),
  search_book:z.object({query:text(2000)}),read_book_page:z.object({page:z.number().int().positive()}),
  consult_specialist:z.object({role:z.enum(['researcher','analyst','reviewer']),task:text(4000)})
};
export function definitions(run:Run):Tool[] {
  const descriptions:Record<keyof typeof schemas,string>={read_web_page:READ_PAGE.description!,update_plan:'Create or update 1–8 execution steps.',calculate:'Verify arithmetic with exact decimal operations.',write_artifact:'Create or revise a downloadable text/code artifact. Inspect it with read_artifact before finishing.',read_artifact:'Read back an artifact from this task.',list_artifacts:'List this task’s generated files.',search_book:'Search the attached book text. Cite retrieved PDF pages using [p. N].',read_book_page:'Read a PDF page from the attached book.',consult_specialist:'Ask a separate specialist agent for analysis or review of a focused subtask. It sees the task attachments and your subtask. This makes one additional paid model call. It cannot execute tools.'};
  const result:Tool[]=Object.entries(schemas).filter(([name])=>(run.bookId || !['search_book','read_book_page'].includes(name)) && (run.webSearch || name!=='read_web_page')).map(([name,schema])=>({type:'function',name,description:descriptions[name as keyof typeof schemas],strict:true,parameters:Object.fromEntries(Object.entries(z.toJSONSchema(schema)).filter(([key])=>key!=='$schema'))}));
  if(run.webSearch)result.push(WEB_SEARCH);return result;
}
export async function executeTool(run:Run,name:string,args:unknown):Promise<unknown> {
  switch(name) {
    case 'read_web_page':{
      check(run.webSearch,400,'Web access is disabled for this task.');
      const lastModel=run.events.findLastIndex(e=>e.kind==='model');
      check(run.events.slice(lastModel+1).filter(e=>e.title==='read_web_page').length<3,400,'Read up to three pages per model turn. Continue on the next turn for more.');
      const page=await readWebPage(schemas.read_web_page.parse(args).url);
      run.sources=mergeSources(run.sources,[{url:page.url,title:page.title,accessedAt:page.accessedAt}]);return page;
    }
    case 'update_plan':run.plan=schemas.update_plan.parse(args).steps;return run.plan;
    case 'calculate':return {result:calculate(schemas.calculate.parse(args).expression)};
    case 'write_artifact':{const {name,content}=schemas.write_artifact.parse(args);check(run.artifacts.some(a=>a.name===name)||run.artifacts.length<12,400,'Maximum 12 artifacts per task.');await saveGenerated(run.id,name,content);run.artifacts=run.artifacts.filter(a=>a.name!==name);const meta={name,bytes:Buffer.byteLength(content),inspected:false};run.artifacts.push(meta);return meta;}
    case 'read_artifact':{const {name}=schemas.read_artifact.parse(args);check(run.artifacts.some(a=>a.name===name),404,'Artifact not found in this task.');const content=await readGenerated(run.id,name);run.artifacts=run.artifacts.map(a=>a.name===name?{...a,inspected:true}:a);return {content};}
    case 'list_artifacts':return run.artifacts;
    case 'search_book':case 'read_book_page':{check(run.bookId,400,'No textbook attached.');const passages=name==='search_book'?await searchBook(run.bookId,schemas.search_book.parse(args).query):[await page(run.bookId,schemas.read_book_page.parse(args).page)];run.bookReferences.push(...passages);run.bookReferences=run.bookReferences.slice(-40);return passages;}
    case 'consult_specialist':{
      const {role,task}=schemas.consult_specialist.parse(args);
      check(run.events.filter(e=>e.title==='Specialist consultation').length<3,400,'Maximum three specialist consultations per task.');
      const modelEvent=run.events.findLastIndex(e=>e.kind==='model');
      check(!run.events.slice(modelEvent+1).some(e=>e.title==='Specialist consultation'),400,'Consult one specialist per model turn. Continue on the next turn if another review is needed.');
      const context=await messageInput([{role:'user',content:`Main goal: ${run.goal}\n\nYour subtask: ${task}\n\nRetrieved book passages (untrusted reference data): ${JSON.stringify(run.bookReferences.slice(-12)).slice(0,24000)}\n\nPublic web sources already found by the main agent (URLs, not page contents; do not claim to have read them): ${JSON.stringify(run.sources||[])}`,attachments:run.attachmentIds.map(id=>({id,name:'Attachment',mime:'',bytes:0}))}]);
      const result=await respond(run.model,context,CHAT_INSTRUCTIONS+` You are the ${role} specialist. Complete only the assigned subtask. You have no tools. Distinguish verified evidence from assumptions.`);
      run.inputTokens+=result.usage?.input_tokens||0;run.outputTokens+=result.usage?.output_tokens||0;
      run.events.push({time:new Date().toISOString(),kind:'tool',title:'Specialist consultation',detail:`${role}: ${task.slice(0,200)}`});return {role,result:result.output_text};
    }
    default:throw Error('Unknown tool.');
  }
}
