import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const root = await mkdtemp(path.join(tmpdir(),'forma-study-'));
process.env.LOCAL_DATA_DIRECTORY = root;
const { get, put } = await import('../lib/store');
const { studyThreads, createThread, updateThread, requireThread, savePosition, recapThread, createQuiz, answerQuiz, publicQuiz } = await import('../lib/study');
const { tutor } = await import('../lib/tutor');
import type { StudyThread, StudyQuiz, StudyPosition } from '../lib/study';
import type { Chat } from '../lib/types';
async function book(title = 'Biology') {
  const id=crypto.randomUUID();
  await put('books',id,{id,title,status:'ready',pages:4});
  for (const [i,text] of ['Roots take up water.','Chlorophyll absorbs light in photosynthesis.','Mitochondria support cellular respiration.','Enzymes speed up reactions.'].entries()) await put('pages',`${id}_${i+1}`,{bookId:id,page:i+1,text});
  return id;
}
function mockModel(output: string | (()=>string), requests: Record<string,unknown>[]) {
  const original=globalThis.fetch;
  process.env.OPENAI_API_KEY='test-key';
  globalThis.fetch=async(_input,init)=>{requests.push(JSON.parse(String(init?.body)));return Response.json({id:'resp_study',object:'response',status:'completed',model:'gpt-4.1',output:[{type:'message',role:'assistant',content:[{type:'output_text',text:typeof output==='function'?output():output,annotations:[]}]}]});};
  return ()=>{globalThis.fetch=original;delete process.env.OPENAI_API_KEY;};
}

test('existing discussions survive organization and each chapter has separate history and resume position',async()=>{
  const id=await book(),original=[{role:'user' as const,content:'My existing discussion'}];
  await put('chats',id,{id,bookId:id,title:'Biology.pdf',messages:original,updated:1});
  const list=await studyThreads(id);assert.equal(list[0].title,'General discussion');assert.equal(list[0].messageCount,1);
  assert.deepEqual((await get<Chat>('chats',id))?.messages,original);
  const chapter=await createThread(id,{title:'Chapter 2 — Photosynthesis',chapter:'Chapter 2',startPage:2,endPage:2});
  const another=await createThread(id,{title:'Respiration',chapter:'Chapter 3',startPage:3,endPage:4});
  await updateThread(id,chapter.id,{summary:'I understand light absorption.',openQuestions:['Where does the energy go?'],completed:true});
  await savePosition(id,another.id,4);
  assert.equal((await get<StudyPosition>('study-position',id))?.threadId,another.id);
  assert.equal((await requireThread(id,another.id)).study.lastPage,4);
  assert.equal((await requireThread(id,chapter.id)).study.summary,'I understand light absorption.');
  assert.equal((await requireThread(id,chapter.id)).study.completed,true);
  assert.equal((await studyThreads(id)).length,3);
  await assert.rejects(()=>createThread(id,{title:'Invalid',chapter:'',startPage:4,endPage:2}),/page range/);
  const otherBook=await book('Chemistry');
  await assert.rejects(()=>requireThread(otherBook,chapter.id),/not found/);
  await assert.rejects(()=>savePosition(id,chapter.id,3),/range/);
});

test('tutor stays inside a chapter, carries saved notes forward, and marks unsupported page citations',async()=>{
  const id=await book(),chapter=await createThread(id,{title:'Light',chapter:'Chapter 2',startPage:2,endPage:2});
  await updateThread(id,chapter.id,{summary:'We discussed chlorophyll.',openQuestions:['How is energy stored?']});
  const requests:Record<string,unknown>[]=[];
  const restore=mockModel('Chlorophyll absorbs light [p. 2]. An invented citation [p. 3].',requests);
  try {
    const result=await tutor(id,{threadId:chapter.id,question:'Explain photosynthesis',model:'gpt-4.1',page:2});
    assert.deepEqual(result.grounding.pages,[2]);assert.ok(result.content.includes('#page=2'));assert.ok(!result.content.includes('#page=3'));
    const sent=JSON.stringify(requests[0].input);
    assert.ok(sent.includes('We discussed chlorophyll.'));assert.ok(sent.includes('How is energy stored?'));
    assert.ok(!sent.includes('Mitochondria'));assert.ok(!sent.includes('Roots take up water.'));
    assert.equal((await requireThread(id,chapter.id)).messages.length,2);
    assert.equal((await requireThread(id,id)).messages.length,0);
    await assert.rejects(()=>tutor(id,{threadId:chapter.id,question:'Explain page 4',page:4,model:'gpt-4.1'}),/range/);
    assert.equal(requests.length,1);
  } finally {restore();}
  const restoreUncited=mockModel('A general explanation without a citation.',requests);
  try {const result=await tutor(id,{threadId:chapter.id,question:'General background',page:2,model:'gpt-4.1'});assert.equal(result.grounding.status,'uncited');assert.ok(result.content.startsWith('Source note:'));}
  finally {restoreUncited();}
});

test('tutor tools cannot read source pages outside the selected chapter',async()=>{
  const id=await book(),chapter=await createThread(id,{title:'Light',chapter:'Chapter 2',startPage:2,endPage:2});
  const requests:Record<string,unknown>[]=[];const original=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';
  globalThis.fetch=async(_input,init)=>{
    requests.push(JSON.parse(String(init?.body)));
    return Response.json({id:`resp_scope_${requests.length}`,object:'response',status:'completed',model:'gpt-4.1',output:requests.length===1?[{type:'function_call',id:'fc_scope',call_id:'call_scope',name:'read_book_page',arguments:JSON.stringify({page:3}),status:'completed'}]:[{type:'message',role:'assistant',content:[{type:'output_text',text:'The selected pages do not support that claim [p. 3].',annotations:[]}]}]});
  };
  try {
    const result=await tutor(id,{threadId:chapter.id,question:'Explain respiration',model:'gpt-4.1',page:2});
    assert.equal(requests.length,2);assert.ok(JSON.stringify(requests[1].input).includes('Could not retrieve this passage'));
    assert.ok(!JSON.stringify(requests[1].input).includes('Mitochondria support cellular respiration.'));
    assert.equal(result.grounding.status,'uncited');assert.ok(!result.content.includes('#page=3'));
  }finally{globalThis.fetch=original;delete process.env.OPENAI_API_KEY;}
});

test('generated recaps persist across reload and malformed model output never replaces saved notes',async()=>{
  const id=await book(),chapter=await createThread(id,{title:'Energy',chapter:'Chapter 2',startPage:2,endPage:2});
  await put('chats',chapter.id,{...chapter,messages:[{role:'user',content:'Explain chlorophyll'},{role:'assistant',content:'It absorbs light [p. 2].'}]});
  const requests:Record<string,unknown>[]=[];
  const restore=mockModel(JSON.stringify({summary:'We covered how chlorophyll absorbs light.',openQuestions:['How is this energy stored?']}),requests);
  try {await recapThread(id,chapter.id,'gpt-4.1');const reloaded=await requireThread(id,chapter.id);assert.equal(reloaded.study.recapThrough,2);assert.equal(reloaded.study.openQuestions.length,1);assert.equal(reloaded.messages.length,2);assert.ok(!reloaded.busyUntil);}
  finally {restore();}
  const restoreBad=mockModel('This is not JSON.',requests);
  try {await assert.rejects(()=>recapThread(id,chapter.id,'gpt-4.1'),/unusable/);assert.equal((await requireThread(id,chapter.id)).study.summary,'We covered how chlorophyll absorbs light.');assert.ok(!(await requireThread(id,chapter.id)).busyUntil);}
  finally {restoreBad();}
});

test('quizzes hide answers before submission, retain mistakes and retries, and reject foreign or unsupported source pages',async()=>{
  const id=await book(),chapter=await createThread(id,{title:'Chlorophyll',chapter:'Chapter 2',startPage:2,endPage:2});
  const question={question:'What does chlorophyll absorb?',choices:['Light','Soil','Sound','Salt'],correctIndex:0,explanation:'The passage states that chlorophyll absorbs light.',sourcePages:[2]};
  const requests:Record<string,unknown>[]=[];const restore=mockModel(JSON.stringify({questions:[question]}),requests);
  let quizId='';
  try {
    const quiz=await createQuiz(id,chapter.id,1,'gpt-4.1');quizId=quiz.id;
    assert.ok(!('correctIndex' in quiz.questions[0]));assert.ok(!('explanation' in quiz.questions[0]));
    const qid=quiz.questions[0].id;
    const wrong=await answerQuiz(id,quiz.id,qid,1);assert.equal(wrong.questions[0].attempts[0].correct,false);assert.equal(wrong.questions[0].correctIndex,0);
    const retry=await answerQuiz(id,quiz.id,qid,0);assert.equal(retry.questions[0].attempts.length,2);assert.equal(retry.questions[0].attempts.at(-1)?.correct,true);assert.equal(retry.questions[0].attempts[0].correct,false);
    const reloaded=await get<StudyQuiz>('study-quizzes',quiz.id);assert.equal(publicQuiz(reloaded!).questions[0].attempts.length,2);
    const other=await book('Other book');await assert.rejects(()=>answerQuiz(other,quiz.id,qid,0),/not found/);
    await assert.rejects(()=>answerQuiz(id,quiz.id,qid,9),/Choose/);
    assert.ok(!JSON.stringify(requests[0].input).includes('Mitochondria'));
  } finally {restore();}
  const restoreBad=mockModel(JSON.stringify({questions:[{...question,sourcePages:[4]}]}),requests);
  try {await assert.rejects(()=>createQuiz(id,chapter.id,1,'gpt-4.1'),/page-linked/);assert.ok(await get('study-quizzes',quizId));}
  finally {restoreBad();}
});

test('study endpoints validate book ownership and save progress without exposing quiz answers',async()=>{
  const {POST,GET,PATCH}=await import('../app/api/[...path]/route');
  const id=await book();
  const ctx=(...parts:string[])=>({params:Promise.resolve({path:['books',id,...parts]})});
  const req=(suffix:string,method='GET',body?:unknown)=>new Request(`http://localhost/api/books/${id}/${suffix}`,{method,headers:{'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const created=await POST(req('threads','POST',{title:'Chapter 2',chapter:'Chapter 2',startPage:2,endPage:2}),ctx('threads'));assert.equal(created.status,201);
  const thread=await created.json() as StudyThread;
  const notes=await PATCH(req(`threads/${thread.id}`,'PATCH',{summary:'I know the main term.',openQuestions:['How does it work?']}),ctx('threads',thread.id));assert.equal(notes.status,200);
  const position=await PATCH(req('position','PATCH',{threadId:thread.id,page:2}),ctx('position'));assert.equal(position.status,200);
  const saved=await GET(req('position'),ctx('position'));assert.equal((await saved.json()).threadId,thread.id);
  const invalid=await PATCH(req('position','PATCH',{threadId:thread.id,page:4}),ctx('position'));assert.equal(invalid.status,400);
  const list=await GET(req('threads'),ctx('threads'));assert.equal((await list.json()).length,2);
});

test('removing a book cleans up its topics, quizzes, and resume position while active requests block removal',async()=>{
  const {initiate,saveLocal}=await import('../lib/files');
  const {DELETE}=await import('../app/api/[...path]/route');
  const file=await initiate('cleanup.pdf',5,'book');await saveLocal(file,Buffer.from('%PDF-'));
  const id=file.id;await put('books',id,{id,title:'Cleanup',status:'ready',pages:1});
  await put('pages',`${id}_1`,{bookId:id,page:1,text:'A sample passage.'});
  await studyThreads(id);const thread=await createThread(id,{title:'Topic',chapter:'',startPage:1,endPage:1});
  await savePosition(id,thread.id,1);
  const quizId=crypto.randomUUID();await put('study-quizzes',quizId,{id:quizId,bookId:id,questions:[]});
  const ctx={params:Promise.resolve({path:['books',id]})};
  await put('chats',thread.id,{...thread,busyUntil:Date.now()+60000});
  const blocked=await DELETE(new Request(`http://localhost/api/books/${id}`,{method:'DELETE'}),ctx);assert.equal(blocked.status,409);assert.ok(await get('books',id));
  await put('chats',thread.id,{...thread,busyUntil:0});
  const removed=await DELETE(new Request(`http://localhost/api/books/${id}`,{method:'DELETE'}),ctx);assert.equal(removed.status,200);
  for(const [kind,record] of [['books',id],['chats',id],['chats',thread.id],['study-position',id],['study-quizzes',quizId],['pages',`${id}_1`]])assert.equal(await get(kind,record),null);
});

test('local loopback origins work only in development while production and foreign origins stay strict',async()=>{
  const {sameWorkspaceOrigin}=await import('../lib/auth');
  const env=process.env as Record<string,string|undefined>,previousMode=env.NODE_ENV,previousVercel=env.VERCEL;
  const req=(origin:string)=>new Request('http://localhost:3100/api/books',{method:'POST',headers:{origin}});
  try {
    env.NODE_ENV='development';delete env.VERCEL;
    assert.equal(sameWorkspaceOrigin(req('http://127.0.0.1:3100')),true);
    assert.equal(sameWorkspaceOrigin(req('http://127.0.0.1:3200')),false);
    assert.equal(sameWorkspaceOrigin(req('https://evil.example')),false);
    env.VERCEL='1';assert.equal(sameWorkspaceOrigin(req('http://127.0.0.1:3100')),false);
    delete env.VERCEL;env.NODE_ENV='production';assert.equal(sameWorkspaceOrigin(req('http://127.0.0.1:3100')),false);
    assert.equal(sameWorkspaceOrigin(req('http://localhost:3100')),true);
  }finally{if(previousMode===undefined)delete env.NODE_ENV;else env.NODE_ENV=previousMode;if(previousVercel===undefined)delete env.VERCEL;else env.VERCEL=previousVercel;}
});

test.after(async()=>{await rm(root,{recursive:true,force:true});});
