import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const root=await mkdtemp(path.join(tmpdir(),'forma-test-'));
process.env.LOCAL_DATA_DIRECTORY=root;
const {put,get,mutate,recordPath}=await import('../lib/store');
const {initiate,saveLocal,attachmentParts,readBytes,requireFile,serveOriginal}=await import('../lib/files');
const {newBook,openPdf,rankPassages,cite}=await import('../lib/books');
const {mergeConversation}=await import('../lib/conversations');
const {calculate,executeTool}=await import('../lib/tools');
const {authorize, workspaceAccess, startTrial, SESSION_SECONDS}=await import('../lib/auth');
const {authenticate}=await import('../lib/accounts');
const {inWorkspace}=await import('../lib/workspace-scope');
const {chooseModel}=await import('../lib/openai');
const {runRequest}=await import('../lib/validation');
import type { Run,Message } from '../lib/types';
function pdf(text:string) {
  const objects=[`<< /Type /Catalog /Pages 2 0 R >>`,`<< /Type /Pages /Kids [3 0 R] /Count 1 >>`,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>`,`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>`];
  const stream=`BT /F1 12 Tf 50 700 Td (${text}) Tj ET`;
  objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
  let out='%PDF-1.4\n';const offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(out));out+=`${i+1} 0 obj\n${o}\nendobj\n`;});
  const start=Buffer.byteLength(out);out+=`xref\n0 6\n0000000000 65535 f \n`+offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('')+`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;return Buffer.from(out);
}
test('persistent updates are serialized; traversal is rejected',async()=>{
  await put('test','counter',{n:0});
  await Promise.all(Array.from({length:20},()=>mutate<{n:number},void>('test','counter',v=>({value:{n:(v?.n||0)+1},result:undefined}))));
  assert.equal((await get<{n:number}>('test','counter'))?.n,20);
  assert.throws(()=>recordPath('books','../secret'));assert.equal(await get('test','absent'),null);
});
test('files are real multimodal inputs and survive loading from storage',async()=>{
  const text=Buffer.from('Photosynthesis converts light into chemical energy.');
  const file=await initiate('notes.txt',text.length,'attachment');await saveLocal(file,text);
  assert.equal((await requireFile(file.id)).name,'notes.txt');assert.deepEqual(await readBytes(file),text);
  const range=await serveOriginal(file,'bytes=0-4');assert.equal(range.status,206);assert.equal(await range.text(),'Photo');
  assert.equal((await serveOriginal(file,'bytes=999999-')).status,416);
  const [part]=await attachmentParts([file.id]);assert.equal(part.type,'input_file');assert.ok('file_data' in part && part.file_data?.includes(text.toString('base64')));
  const png=Buffer.from([137,80,78,71,13,10,26,10,0]);const image=await initiate('screen.png',png.length,'attachment');await saveLocal(image,png);
  const [vision]=await attachmentParts([image.id]);assert.equal(vision.type,'input_image');assert.ok('image_url' in vision && vision.image_url?.startsWith('data:image/png;base64,'));
  await assert.rejects(()=>attachmentParts([file.id,file.id]));await assert.rejects(()=>initiate('tool.exe',20,'attachment'));
  await assert.rejects(()=>initiate('large.txt',21*1024*1024,'attachment'));
  const invalid=await initiate('fake.png',4,'attachment');await assert.rejects(()=>saveLocal(invalid,Buffer.from('oops')));
});
test('a PDF creates its own thread and real page extraction preserves page identity',async()=>{
  const bytes=pdf('Chlorophyll captures sunlight for photosynthesis in plants.');
  const file=await initiate('Biology.pdf',bytes.length,'book');await saveLocal(file,bytes);await newBook(file.id);
  const chat=await get<{bookId:string;messages:Message[]}>('chats',file.id);assert.equal(chat?.bookId,file.id);assert.deepEqual(chat?.messages,[]);
  const document=await openPdf(file.id);
  try {assert.equal(document.numPages,1);const page=await document.getPage(1);const text=await page.getTextContent();assert.ok(text.items.some(i=>'str' in i && i.str.includes('Chlorophyll')));}finally{await document.loadingTask.destroy();}
  assert.equal(rankPassages([{page:1,text:'Chlorophyll captures sunlight.'},{page:2,text:'Other material.'}],'chlorophyll')[0].page,1);
  const citations=cite('[p. 1] and [p. 99]',file.id,[{page:1,text:'text'}]);assert.ok(citations.includes('#page=1'));assert.ok(!citations.includes('#page=99'));
});
test('recent context windows and retries retain the full conversation',()=>{
  const prior:Message[]=Array.from({length:60},(_,i)=>({role:i%2?'assistant':'user',content:String(i)}));
  const recent=[...prior.slice(-38),{role:'user' as const,content:'New question'}];
  const merged=mergeConversation(prior,recent);assert.equal(merged.length,61);assert.equal(merged[0].content,'0');
  assert.equal(mergeConversation(merged,recent).length,61);
  assert.throws(()=>mergeConversation(prior,[{role:'user',content:'Unrelated tab'}]));
});
test('models are exact API IDs and server allowlists apply',()=>{
  assert.equal(chooseModel('gpt-6-astra'),'gpt-6-astra');assert.equal(chooseModel('gpt-4.1'),'gpt-4.1');
  process.env.OPENAI_ALLOWED_MODELS='gpt-4.1';assert.throws(()=>chooseModel('gpt-6-astra'));delete process.env.OPENAI_ALLOWED_MODELS;
  assert.throws(()=>chooseModel('invalid/model'));assert.throws(()=>runRequest.parse({goal:'test',maxTurns:100}));
});
test('guest access expires after five minutes and accounts stay separate until their sessions expire', async t => {
  process.env.APP_EMAIL = 'owner@example.com';
  process.env.APP_PASSWORD = 'test-password';
  process.env.SESSION_SECRET = 'a'.repeat(64);
  const start = Date.now();
  const clock = t.mock.method(Date, 'now', () => start);
  const credentials = { email: 'learner@example.com', password: 'test-account-password' };
  const apiRequest = (cookie?: string) => new Request('http://localhost/api/books', { headers: cookie ? { cookie } : {} });
  try {
    assert.equal(workspaceAccess().kind, 'new');
    assert.throws(() => authorize(apiRequest()), /Sign in/);
    const guest = startTrial();
    assert.equal(workspaceAccess(undefined, guest).kind, 'guest');
    assert.equal(workspaceAccess(undefined, guest + 'x').kind, 'trial-ended');
    const scope = authorize(apiRequest(`forma-guest=${guest}`));
    assert.ok(scope?.namespace.startsWith('guest-'));
    await inWorkspace(scope, () => put('test', 'trial', { private: true }));

    const account = await authenticate(credentials, true);
    const cookie = `forma-session=${account}; forma-guest=${guest}`;
    assert.equal(workspaceAccess(account, guest).kind, 'account');
    const accountScope = authorize(apiRequest(cookie));
    assert.equal(await inWorkspace(accountScope, () => get('test', 'trial')), null);
    const again = await authenticate({ ...credentials, email: 'LEARNER@example.com' }, false);
    assert.deepEqual(authorize(apiRequest(`forma-session=${again}`)), accountScope);
    await assert.rejects(() => authenticate({ ...credentials, password: 'wrong' }, false), /Incorrect email or password/);
    await assert.rejects(() => authenticate(credentials, true), /already registered/);

    const owner = await authenticate({ email: process.env.APP_EMAIL, password: process.env.APP_PASSWORD }, false);
    assert.equal(workspaceAccess(owner).kind, 'owner');
    assert.equal(authorize(apiRequest(`forma-session=${owner}`)), undefined);
    assert.throws(() => authorize(new Request('http://localhost/api/chat', {
      method: 'POST', headers: { cookie, origin: 'https://other.example' },
    })), /workspace/);

    clock.mock.mockImplementation(() => start + 5 * 60_000 - 1);
    assert.equal(workspaceAccess(undefined, guest).kind, 'guest');
    clock.mock.mockImplementation(() => start + 5 * 60_000);
    assert.throws(() => authorize(apiRequest(`forma-guest=${guest}`)), /trial ended/);
    assert.deepEqual(authorize(apiRequest(cookie)), accountScope);
    clock.mock.mockImplementation(() => start + SESSION_SECONDS * 1000);
    assert.equal(workspaceAccess(account, guest).kind, 'session-ended');
    assert.throws(() => authorize(apiRequest(cookie)), /Sign in/);
  } finally {
    delete process.env.APP_EMAIL;
    delete process.env.APP_PASSWORD;
    delete process.env.SESSION_SECRET;
  }
});
test('calculator and generated artifacts enforce deterministic checks and isolation',async()=>{
  assert.equal(calculate('(12000 - 1500 - 200 * 4) / 12'),'808.333333333333333333333');
  assert.throws(()=>calculate('process.exit()'));assert.throws(()=>calculate('1/0'));
  const run={id:crypto.randomUUID(),artifacts:[]} as unknown as Run;
  await executeTool(run,'write_artifact',{name:'report.md',content:'A verified result.'});assert.equal(run.artifacts[0].inspected,false);
  assert.deepEqual(await executeTool(run,'read_artifact',{name:'report.md'}),{content:'A verified result.'});assert.equal(run.artifacts[0].inspected,true);
  await assert.rejects(()=>executeTool({...run,id:crypto.randomUUID(),artifacts:[]},'read_artifact',{name:'report.md'}));
  await assert.rejects(()=>executeTool(run,'write_artifact',{name:'../secret.txt',content:'oops'}));
});
test.after(async()=>{await rm(root,{recursive:true,force:true});});

test('agent tool loop replays context, inspects deliverables, selects the requested model, and persists completion',async()=>{
  const {agentTurn}=await import('../workflows/agent');
  const originalFetch=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';
  const requests:Record<string,unknown>[]=[];let turn=0;
  globalThis.fetch=async(_input,init)=>{
    const body=JSON.parse(String(init?.body));requests.push(body);turn++;
    const fn=(name:string,args:unknown,n:number)=>({type:'function_call',id:`fc_${turn}_${n}`,call_id:`call_${turn}_${n}`,name,arguments:JSON.stringify(args),status:'completed'});
    const output=turn===1?[{type:'reasoning',id:'rs_1',summary:[],encrypted_content:'encrypted-test'},fn('update_plan',{steps:[{title:'Write and inspect report',status:'in_progress'}]},1),fn('write_artifact',{name:'result.md',content:'The completed report.'},2)]:turn===2?[fn('read_artifact',{name:'result.md'},1),fn('update_plan',{steps:[{title:'Write and inspect report',status:'completed'}]},2)]:[{type:'message',id:'msg_final',role:'assistant',status:'completed',content:[{type:'output_text',text:'Created and inspected result.md.',annotations:[]}]}];
    return Response.json({id:`resp_${turn}`,object:'response',created_at:1,status:'completed',model:body.model,output,usage:{input_tokens:10,output_tokens:5,total_tokens:15}});
  };
  try {
    const run:Run={id:crypto.randomUUID(),goal:'Create a report and inspect it.',model:'gpt-4.1',attachmentIds:[],status:'queued',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),webSearch:false,maxTurns:6,turns:0,toolCalls:0,inputTokens:0,outputTokens:0,result:'',error:'',plan:[],events:[],artifacts:[],sources:[],bookReferences:[]};
    await put('runs',run.id,run);
    assert.equal(await agentTurn(run.id),false);assert.equal(await agentTurn(run.id),false);assert.equal(await agentTurn(run.id),true);
    const saved=await get<Run>('runs',run.id);assert.equal(saved?.status,'completed');assert.equal(saved?.artifacts[0].inspected,true);assert.equal(saved?.inputTokens,30);
    assert.ok(requests.every(r=>r.model==='gpt-4.1'&&r.store===false));assert.ok(JSON.stringify(requests[1].input).includes('encrypted-test'));
    saved!.status='cancelled';await put('runs',run.id,saved);assert.equal(await agentTurn(run.id),true);assert.equal(requests.length,3);
  }finally{globalThis.fetch=originalFetch;delete process.env.OPENAI_API_KEY;}
});

test('book tutoring retains older history and serializes concurrent questions',async()=>{
  const {tutor}=await import('../lib/tutor');
  const id=crypto.randomUUID();
  await put('books',id,{id,title:'Biology',status:'ready',pages:1});
  await put('pages',`${id}_1`,{bookId:id,page:1,text:'Chlorophyll captures sunlight for photosynthesis.'});
  const messages:Message[]=Array.from({length:220},(_,i)=>({role:i%2?'assistant':'user',content:`Earlier discussion ${i}`}));
  await put('chats',id,{id,title:'Biology',bookId:id,messages,updated:1});
  const originalFetch=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';
  let release!:()=>void,started!:()=>void;
  const gate=new Promise<void>(r=>{release=r;}),called=new Promise<void>(r=>{started=r;});
  globalThis.fetch=async()=>{started();await gate;return Response.json({id:'resp_tutor',object:'response',status:'completed',model:'gpt-4.1',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Chlorophyll captures sunlight [p. 1].',annotations:[]}]}],usage:{input_tokens:10,output_tokens:10}});};
  try {
    const first=tutor(id,{question:'Explain chlorophyll',model:'gpt-4.1'});await called;
    await assert.rejects(()=>tutor(id,{question:'Another question'}),/already answering/);
    release();const answer=await first;assert.ok(answer.content.includes('#page=1'));
    const saved=await get<{messages:Message[];busyUntil?:number}>('chats',id);assert.equal(saved?.messages.length,222);assert.equal(saved?.messages[0].content,'Earlier discussion 0');assert.ok(!saved?.busyUntil);
  } finally{release();globalThis.fetch=originalFetch;delete process.env.OPENAI_API_KEY;}
});

test('book tutor sees screenshot and document attachments and retains them across long follow-ups',async()=>{
  const {tutor,tutorQuestion}=await import('../lib/tutor');
  const id=crypto.randomUUID(),text=Buffer.from('My notes: chlorophyll absorbs light.');
  const notes=await initiate('study-notes.txt',text.length,'attachment');await saveLocal(notes,text);
  const png=Buffer.from([137,80,78,71,13,10,26,10,0]);
  const image=await initiate('screenshot.png',png.length,'attachment');await saveLocal(image,png);
  await put('books',id,{id,title:'Biology',status:'ready',pages:1});
  await put('pages',`${id}_1`,{bookId:id,page:1,text:'Chlorophyll captures sunlight.'});
  const requests:Record<string,unknown>[]=[];const originalFetch=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';
  globalThis.fetch=async(_input,init)=>{requests.push(JSON.parse(String(init?.body)));return Response.json({id:'resp_files',object:'response',status:'completed',model:'gpt-4.1',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Compare your notes with chlorophyll [p. 1].',annotations:[]}]}]});};
  try {
    await tutor(id,tutorQuestion.parse({question:'Compare my screenshot and notes.',model:'gpt-4.1',attachmentIds:[notes.id,image.id]}));
    assert.ok(JSON.stringify(requests[0].input).includes(text.toString('base64')));
    assert.ok(JSON.stringify(requests[0].input).includes('data:image/png;base64,'));
    const saved=await get<{messages:Message[]}>('chats',id);assert.equal(saved?.messages[0].attachments?.length,2);
    await put('chats',id,{id,title:'Biology',bookId:id,updated:1,messages:[...saved!.messages,...Array.from({length:30},(_,i)=>({role:i%2?'assistant' as const:'user' as const,content:`Discussion ${i}`}))]});
    await tutor(id,{question:'What did my original notes say?',model:'gpt-4.1'});
    assert.ok(JSON.stringify(requests[1].input).includes(text.toString('base64')));
    assert.ok(JSON.stringify(requests[1].input).includes('data:image/png;base64,'));
    const count=requests.length;
    await assert.rejects(()=>tutor(id,{question:'Use this missing file',model:'gpt-4.1',attachmentIds:[crypto.randomUUID()]}),/Attachment not found/);
    assert.equal(requests.length,count);
  }finally{globalThis.fetch=originalFetch;delete process.env.OPENAI_API_KEY;}
});

test('new Quick chat conversations keep their messages and file context separate from earlier topics',async()=>{
  const {POST}=await import('../app/api/[...path]/route');
  const firstId=crypto.randomUUID(),secondId=crypto.randomUUID(),bytes=Buffer.from('Private context for the first topic only.');
  const file=await initiate('first-topic.txt',bytes.length,'attachment');await saveLocal(file,bytes);
  const requests:Record<string,unknown>[]=[];const originalFetch=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';
  globalThis.fetch=async(_input,init)=>{requests.push(JSON.parse(String(init?.body)));return Response.json({id:`resp_separate_${requests.length}`,object:'response',status:'completed',model:'gpt-4.1',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'A reply for this topic.',annotations:[]}]}]});};
  const send=(chatId:string,messages:Message[])=>POST(new Request('http://localhost/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chatId,messages,model:'gpt-4.1',webSearch:false})}),{params:Promise.resolve({path:['chat']})});
  try {
    assert.equal((await send(firstId,[{role:'user',content:'Discuss my biology notes.',attachments:[{id:file.id,name:file.name,mime:file.mime,bytes:file.bytes}]}])).status,200);
    const first=await get('chats',firstId);
    assert.equal((await send(secondId,[{role:'user',content:'Help me plan a holiday.'}])).status,200);
    const secondInput=JSON.stringify(requests[1].input);
    assert.ok(secondInput.includes('Help me plan a holiday.'));assert.ok(!secondInput.includes('biology'));assert.ok(!secondInput.includes(bytes.toString('base64')));
    assert.deepEqual(await get('chats',firstId),first);
    assert.equal((await get<{messages:Message[]}>('chats',secondId))?.messages.length,2);
  }finally{globalThis.fetch=originalFetch;delete process.env.OPENAI_API_KEY;}
});

test('chat API reattaches older originals after text history leaves the request window',async()=>{
  const {POST,GET}=await import('../app/api/[...path]/route');
  const id=crypto.randomUUID(),bytes=Buffer.from('The project launch date is December 10.');
  const file=await initiate('project.txt',bytes.length,'attachment');await saveLocal(file,bytes);
  const messages:Message[]=Array.from({length:60},(_,i)=>({role:i%2?'assistant':'user',content:`Discussion ${i}`,...(i===0?{attachments:[{id:file.id,name:file.name,mime:file.mime,bytes:file.bytes}]}:{})}));
  await put('chats',id,{id,title:'Project study',messages,updated:1});
  let sent:Record<string,unknown>|undefined;const originalFetch=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';
  globalThis.fetch=async(_input,init)=>{sent=JSON.parse(String(init?.body));return Response.json({id:'resp_chat',object:'response',status:'completed',model:'gpt-4.1',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'December 10.',annotations:[]}]}]});};
  try {
    const response=await POST(new Request('http://localhost/api/chat',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chatId:id,messages:[...messages.slice(-38),{role:'user',content:'What was the launch date?'}],model:'gpt-4.1'})}),{params:Promise.resolve({path:['chat']})});
    assert.equal(response.status,200);assert.equal(sent?.model,'gpt-4.1');assert.ok(JSON.stringify(sent?.input).includes(bytes.toString('base64')));
    const saved=await get<{messages:Message[]}>('chats',id);assert.equal(saved?.messages.length,62);assert.equal(saved?.messages[0].attachments?.[0].id,file.id);
    const orphan=crypto.randomUUID();
    const imported=await POST(new Request('http://localhost/api/chats/import',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify([{id:orphan,bookId:orphan,title:'An imported book discussion',messages:[{role:'user',content:'A previous book question.'}],updated:1}])}),{params:Promise.resolve({path:['chats','import']})});
    assert.equal(imported.status,200);
    const list=await GET(new Request('http://localhost/api/chats'),{params:Promise.resolve({path:['chats']})});
    assert.ok((await list.json()).some((c:{id:string})=>c.id===orphan));
  }finally{globalThis.fetch=originalFetch;delete process.env.OPENAI_API_KEY;}
});

test('specialist agents receive scoped evidence, report usage, and respect consultation limits',async()=>{
  const originalFetch=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';let count=0;
  globalThis.fetch=async(_input,init)=>{
    count++;const body=JSON.parse(String(init?.body));
    assert.equal(body.model,'gpt-4.1');assert.ok(JSON.stringify(body.input).includes('Chlorophyll captures sunlight'));assert.ok(!body.tools);
    return Response.json({id:`resp_specialist_${count}`,object:'response',status:'completed',model:'gpt-4.1',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:'Focused review complete.',annotations:[]}]}],usage:{input_tokens:10,output_tokens:5}});
  };
  const run={goal:'Make a biology study guide.',model:'gpt-4.1',attachmentIds:[],bookReferences:[{page:1,text:'Chlorophyll captures sunlight.'}],inputTokens:0,outputTokens:0,events:[{kind:'model',title:'Turn 1'}]} as unknown as Run;
  try {
    assert.deepEqual(await executeTool(run,'consult_specialist',{role:'reviewer',task:'Check this explanation.'}),{role:'reviewer',result:'Focused review complete.'});
    await assert.rejects(()=>executeTool(run,'consult_specialist',{role:'analyst',task:'Another check.'}),/one specialist per model turn/);
    for(let i=2;i<=3;i++){run.events.push({kind:'model',time:'',title:`Turn ${i}`,detail:''});await executeTool(run,'consult_specialist',{role:'analyst',task:'Inspect the source.'});}
    run.events.push({kind:'model',time:'',title:'Turn 4',detail:''});await assert.rejects(()=>executeTool(run,'consult_specialist',{role:'researcher',task:'One more.'}),/Maximum three/);
    assert.equal(count,3);assert.equal(run.inputTokens,30);assert.equal(run.outputTokens,15);
  }finally{globalThis.fetch=originalFetch;delete process.env.OPENAI_API_KEY;}
});
