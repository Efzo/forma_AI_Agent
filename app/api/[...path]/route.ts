import { z } from 'zod';
import { start } from 'workflow/api';
import { authorize,signIn,sameWorkspaceOrigin } from '../../../lib/auth';
import { AppError,check } from '../../../lib/errors';
import { get,put,list,remove,byField,mutate } from '../../../lib/store';
import { blobEnabled,initiate,saveLocal,complete,requireFile,readBytes,deleteBytes,attachmentParts,readGenerated,serveOriginal } from '../../../lib/files';
import { newBook,requireBook,page,searchBook } from '../../../lib/books';
import { defaultModel,configured,models,chooseModel } from '../../../lib/openai';
import { chatReply } from '../../../lib/chat';
import { mergeConversation } from '../../../lib/conversations';
import { chatRequest,runRequest,id as uuid } from '../../../lib/validation';
import { tutor,tutorQuestion } from '../../../lib/tutor';
import { studyThreads, createThread, updateThread, requireThread, threadInput, notesInput, savePosition, recapThread, createQuiz, answerQuiz, publicQuiz, type StudyQuiz, type StudyPosition } from '../../../lib/study';
import { indexBook } from '../../../workflows/books';
import { runAgent } from '../../../workflows/agent';
import { terminal,type Attachment,type Chat,type Run,type Book,type Passage } from '../../../lib/types';
export const runtime='nodejs';
export const maxDuration=300;
export const dynamic='force-dynamic';
type Context={params:Promise<{path:string[]}>};
async function json(request:Request,limit=800000) {const text=await request.text();check(text.length<=limit,413,'Request too large.');return JSON.parse(text);}
function ok(value:unknown,status=200) {return Response.json(value,{status,headers:{'Cache-Control':'no-store'}});}
async function finalize(file:Attachment) {
  if(file.kind!=='book')return file;
  const old=await get<Book>('books',file.id);if(old)return old;
  const book=await newBook(file.id);
  try {const workflow=await start(indexBook,[file.id]);await mutate<Book,void>('books',book.id,current=>({value:{...(current||book),workflowId:workflow.runId},result:undefined}));}
  catch {book.status='failed';book.error='Could not start indexing. Check Workflow configuration, then remove this upload and try again.';await put('books',book.id,book);throw new AppError(503,book.error);}
  return book;
}
async function handle(request:Request,ctx:Context):Promise<Response> {
  try {
    const {path:p}=await ctx.params,method=request.method;
    if(p.join('/')==='login' && method==='POST') {
      check(sameWorkspaceOrigin(request),403,'Invalid request origin.');
      const body=z.object({password:z.string().max(1000)}).parse(await json(request));
      // A durable per-minute counter also protects this endpoint across function instances.
      const bucket=String(Math.floor(Date.now()/60000));
      await mutate<{bucket:string;count:number},void>('control','login-rate',v=>{const count=v?.bucket===bucket?v.count+1:1;check(count<=15,429,'Too many sign-in attempts. Try again in a minute.');return {value:{bucket,count},result:undefined};});
      const token=signIn(body.password);
      return Response.json({ok:true},{headers:{'Set-Cookie':`forma-session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${process.env.NODE_ENV==='production'?'; Secure':''}`,'Cache-Control':'no-store'}});
    }
    authorize(request);
    if(p[0]==='logout'&&method==='POST')return Response.json({ok:true},{headers:{'Set-Cookie':'forma-session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'}});
    if(p[0]==='status'&&method==='GET')return ok({configured:configured(),model:defaultModel(),blob:blobEnabled(),database:!!process.env.DATABASE_URL,personal:true});
    if(p[0]==='models'&&method==='GET')return ok({models:await models(),defaultModel:defaultModel()});
    if(p[0]==='uploads'&&p[1]==='init'&&method==='POST') {
      const body=z.object({name:z.string().min(1).max(200),bytes:z.number(),kind:z.enum(['book','attachment'])}).parse(await json(request));
      const file=await initiate(body.name,body.bytes,body.kind);return ok({...file,blob:blobEnabled()},201);
    }
    if(p[0]==='uploads'&&p[1]==='complete'&&method==='POST') {const body=z.object({id:uuid}).parse(await json(request));return ok(await finalize(await complete(body.id)),201);}
    if(['attachments','books'].includes(p[0])&&p.length===1&&method==='POST') {
      check(!process.env.VERCEL,400,'Use direct Blob uploads on Vercel.');
      const form=await request.formData(),source=form.get('file');check(source instanceof File,400,'Choose a file.');
      const intentId=form.get('intentId');
      const file=typeof intentId==='string'?await requireFile(uuid.parse(intentId),false):await initiate(source.name,source.size,p[0]==='books'?'book':'attachment');
      check(file.status==='pending' && file.bytes===source.size && file.kind===(p[0]==='books'?'book':'attachment'),400,'Upload does not match its intent.');await saveLocal(file,new Uint8Array(await source.arrayBuffer()));return ok(await finalize(file),201);
    }
    if(p[0]==='attachments'&&p.length===1&&method==='GET')return ok((await list<Attachment>('attachments')).filter(f=>f.kind==='attachment'));
    if(p[0]==='attachments'&&p[1]) {
      const file=await requireFile(uuid.parse(p[1]),method!=='DELETE');
      if(method==='GET')return serveOriginal(file,request.headers.get('range'));
      if(method==='DELETE'){check(file.kind!=='book',400,'Remove books from the study library.');await deleteBytes(file);await remove('attachments',file.id);return ok({ok:true});}
    }
    if(p[0]==='chats') {
      if(p.length===1&&method==='GET')return ok((await list<Chat>('chats')).filter(c=>!c.bookId).sort((a,b)=>b.updated-a.updated));
      if(p[1]==='import'&&method==='POST') {
        const chats=z.array(z.object({id:uuid,title:z.string().max(180),messages:z.array(chatRequest.shape.messages.element.extend({content:z.string().min(1).max(100000),references:z.array(z.object({page:z.number().int().positive(),text:z.string().max(12000)})).max(100).optional()})).max(5000),updated:z.number(),bookId:uuid.optional()})).max(100).parse(await json(request,4_000_000));
        for(const chat of chats) {
          // Keep a discussion accessible even when the original book has not been moved.
          if(chat.bookId && !await get('books',chat.bookId))delete chat.bookId;
          await mutate<Chat,void>('chats',chat.id,current=>({value:!current?.messages.length?{...chat,title:current?.title||chat.title,bookId:current?.bookId||chat.bookId}:current,result:undefined}));
        }return ok({ok:true});
      }
      if(p[1]) {const id=uuid.parse(p[1]);if(method==='GET')return ok(await get<Chat>('chats',id));if(method==='DELETE'){await remove('chats',id);return ok({ok:true});}}
    }
    if(p[0]==='chat'&&method==='POST') {
      const body=chatRequest.parse(await json(request)),model=chooseModel(body.model);
      check(body.messages.at(-1)?.role==='user'&&body.messages.reduce((n,m)=>n+m.content.length,0)<=60000,400,'Send a user message and keep recent conversation text below 60,000 characters.');
      const existing=await get<Chat>('chats',body.chatId);
      check(!existing?.bookId,400,'Use the book tutor for this discussion.');
      const allIds=[...new Set([...(existing?.messages||[]),...body.messages].flatMap(m=>m.attachments?.map(a=>a.id)||[]))];
      await attachmentParts(allIds);
      const history=structuredClone(body.messages);const last=history.at(-1)!;
      const present=new Set(history.flatMap(m=>m.attachments?.map(a=>a.id)||[]));
      last.attachments=[...(last.attachments||[]),...allIds.filter(id=>!present.has(id)).map(id=>({id,name:'Earlier attachment',mime:'',bytes:0}))];
      // Keep the full study record; only a bounded recent window is sent to the model.
      const previous=existing?.messages||[];
      const saved:Chat={id:body.chatId,title:existing?.title||body.messages[0].content.slice(0,48),updated:Date.now(),model,webSearch:body.webSearch,messages:mergeConversation(previous,body.messages)};
      const lease=crypto.randomUUID();
      await mutate<Chat & {busyUntil?:number;lease?:string},void>('chats',body.chatId,current=>{check(!current?.busyUntil || current.busyUntil<Date.now(),409,'A reply is already running in this conversation.');return {value:{...saved,busyUntil:Date.now()+270000,lease},result:undefined};});
      try {
        const response=await chatReply(model,history,body.webSearch);
        saved.messages.push({role:'assistant',content:response.content,model,sources:response.sources,web:response.web});saved.updated=Date.now();await put('chats',saved.id,saved);
        return ok({content:response.content,model,sources:response.sources,web:response.web,chat:saved});
      } catch(e) {await mutate<Chat & {busyUntil?:number;lease?:string},void>('chats',body.chatId,c=>({value:c?.lease===lease?{...saved,busyUntil:0}:c||saved,result:undefined}));throw e;}
    }
    if(p[0]==='books') {
      if(p.length===1&&method==='GET')return ok((await list<Book>('books')).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
      const id=uuid.parse(p[1]),book=await requireBook(id,false);
      if(p.length===2&&method==='GET')return ok(book);
      if(p.length===2&&method==='DELETE') {
        check(book.status!=='indexing',409,'Wait for indexing to finish before removing this book.');
        const discussions=await byField<Chat & {busyUntil?:number}>('chats','bookId',id);check(discussions.every(c=>!c.busyUntil||c.busyUntil<Date.now()),409,'Wait for study requests to finish before removing this book.');
        await deleteBytes(await requireFile(id));await remove('attachments',id);await remove('books',id);await remove('chats',id);
        for(const discussion of discussions)await remove('chats',discussion.id);
        for(const quiz of await byField<StudyQuiz>('study-quizzes','bookId',id))await remove('study-quizzes',quiz.id);
        await remove('study-position',id);
        const pages=await byField<Passage>('pages','bookId',id);for(const pg of pages)await remove('pages',`${id}_${pg.page}`);return ok({ok:true});
      }
      if(p[2]==='threads') {
        if(p.length===3&&method==='GET')return ok(await studyThreads(id));
        if(p.length===3&&method==='POST')return ok(await createThread(id,threadInput.parse(await json(request))),201);
        const threadId=uuid.parse(p[3]);
        if(p.length===4&&method==='GET')return ok(await requireThread(id,threadId));
        if(p.length===4&&method==='PATCH')return ok(await updateThread(id,threadId,notesInput.parse(await json(request))));
        if(p[4]==='recap'&&method==='POST') {const body=z.object({model:z.string().max(100).optional()}).parse(await json(request));return ok(await recapThread(id,threadId,body.model));}
      }
      if(p[2]==='position') {
        if(method==='GET')return ok(await get<StudyPosition>('study-position',id));
        if(method==='PATCH'){const body=z.object({threadId:uuid,page:z.number().int().positive()}).parse(await json(request));return ok(await savePosition(id,body.threadId,body.page));}
      }
      if(p[2]==='quizzes') {
        if(p.length===3&&method==='GET')return ok((await byField<StudyQuiz>('study-quizzes','bookId',id)).sort((a,b)=>b.createdAt-a.createdAt).map(publicQuiz));
        if(p.length===3&&method==='POST'){const body=z.object({threadId:uuid,count:z.number().int().min(1).max(5).default(3),model:z.string().max(100).optional()}).parse(await json(request));return ok(await createQuiz(id,body.threadId,body.count,body.model),201);}
        if(p[4]==='answers'&&method==='POST'){const body=z.object({questionId:uuid,choice:z.number().int().min(0).max(3)}).parse(await json(request));return ok(await answerQuiz(id,uuid.parse(p[3]),body.questionId,body.choice));}
      }
      if(p[2]==='pdf'&&method==='GET')return serveOriginal(await requireFile(id),request.headers.get('range'),true);
      if(p[2]==='pages'&&method==='GET')return ok(await page(id,Number(p[3])));
      if(p[2]==='search'&&method==='GET')return ok(await searchBook(id,z.string().min(1).max(2000).parse(new URL(request.url).searchParams.get('q'))));
      if(p[2]==='tutor'&&method==='POST')return ok(await tutor(id,tutorQuestion.parse(await json(request))));
    }
    if(p[0]==='runs') {
      if(p.length===1&&method==='GET')return ok((await list<Run>('runs')).map(r=>({id:r.id,goal:r.goal,status:r.status,createdAt:r.createdAt,updatedAt:r.updatedAt,turns:r.turns,artifactCount:r.artifacts.length})).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)));
      if(p.length===1&&method==='POST') {
        const body=runRequest.parse(await json(request));check(configured(),503,'Configure OPENAI_API_KEY.');if(body.bookId)await requireBook(body.bookId);await attachmentParts(body.attachmentIds);
        const model=chooseModel(body.model),id=crypto.randomUUID(),now=new Date().toISOString();
        await mutate<{active:{id:string;at:number}[]},void>('control','agent-slots',v=>{const active=(v?.active||[]).filter(r=>r.at>Date.now()-12*60000);check(active.length<2,429,'Two tasks are already running. Wait or stop a task.');return {value:{active:[...active,{id,at:Date.now()}]},result:undefined};});
        const run:Run={id,...body,model,status:'queued',createdAt:now,updatedAt:now,turns:0,toolCalls:0,inputTokens:0,outputTokens:0,result:'',error:'',plan:[],events:[{time:now,kind:'status',title:'Task queued',detail:'The agent will plan, act, and inspect results.'}],artifacts:[],sources:[],bookReferences:[]};
        await put('runs',id,run);
        try {const workflow=await start(runAgent,[id]);await mutate<Run,void>('runs',id,current=>({value:{...(current||run),workflowId:workflow.runId},result:undefined}));}
        catch {run.status='failed';run.error='Could not start the background task. Check Workflow configuration.';await put('runs',id,run);await mutate<{active:{id:string;at:number}[]},void>('control','agent-slots',v=>({value:{active:(v?.active||[]).filter(r=>r.id!==id)},result:undefined}));throw new AppError(503,run.error);}
        return ok(run,202);
      }
      const id=uuid.parse(p[1]),run=await get<Run>('runs',id);check(run,404,'Task not found.');
      if(p.length===2&&method==='GET')return ok(run);
      if(p[2]==='cancel'&&method==='POST') {const updated=await mutate<Run,Run>('runs',id,current=>{check(current,404,'Task not found.');if(!terminal(current.status))current.status='cancelled';return {value:current,result:current};});return ok(updated);}
      if(p[2]==='artifacts'&&method==='GET') {const name=p[3];check(run.artifacts.some(a=>a.name===name),404,'Artifact not found.');return new Response(await readGenerated(id,name),{headers:{'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(name)}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});}
    }
    throw new AppError(404,'Route not found.');
  }catch(e) {
    if(e instanceof AppError)return ok({error:e.message},e.status);
    if(e instanceof z.ZodError || e instanceof SyntaxError)return ok({error:'Invalid request. Check file IDs, model, message lengths, and task budget.'},400);
    console.error('Forma API failure',e instanceof Error?e.name:'UnknownError');return ok({error:'The workspace could not complete this request. Check database, Blob, and server configuration.'},500);
  }
}
export {handle as GET,handle as POST,handle as DELETE,handle as PATCH};
