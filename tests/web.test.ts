import {test} from 'node:test';
import assert from 'node:assert/strict';
import {publicUrl,publicAddress,readWebPage,extractPage,suppliedPages,urlsIn} from '../lib/web';
import {webEvidence} from '../lib/web-evidence';
import {chatReply} from '../lib/chat';
import {definitions,executeTool} from '../lib/tools';
import {runRequest,chatRequest} from '../lib/validation';
import type {Run} from '../lib/types';
import type {Response as ModelResponse} from 'openai/resources/responses/responses';
const html=Buffer.from('<html><head><title>Example Consulting</title><meta name="description" content="Technology advisory"></head><body><nav><a href="/services">Our services</a></nav><main><h1>Software and consulting</h1><p>We build websites and automation.</p></main><script>SECRET_SCRIPT</script><div hidden>HIDDEN_TEXT</div></body></html>');
const publicIp={address:'93.184.216.34',family:4};
const fakePage={...extractPage(html,new URL('https://example.com/')),requestedUrl:'https://example.com/',accessedAt:'2026-11-11T12:00:00.000Z'};
const answer=(text='A source-grounded answer.',extra:unknown[]=[])=>({id:'resp_test',object:'response',status:'completed',model:'gpt-5.4-mini',output:[...extra,{type:'message',role:'assistant',content:[{type:'output_text',text,annotations:[]}]}]});
test('page reading blocks private addresses, numeric bypasses, credentials and non-web destinations',()=>{
  for(const url of ['http://localhost','http://127.0.0.1','http://2130706433','http://0x7f000001','http://[::1]','http://[::ffff:127.0.0.1]','http://169.254.169.254/latest/meta-data','http://10.0.0.1','http://192.168.1.1','http://100.64.0.1','http://service.internal','https://user:password@example.com','ftp://example.com','http://example.com:8080'])assert.throws(()=>publicUrl(url),url);
  for(const address of ['0.0.0.0','127.0.0.1','172.16.0.1','169.254.1.1','224.0.0.1','::1','fc00::1','fe80::1','::ffff:10.0.0.1'])assert.equal(publicAddress(address),false,address);
  assert.equal(publicUrl('ojomoefosa.com').href,'https://ojomoefosa.com/');
  assert.deepEqual(urlsIn('Please check ojomoefosa.com and https://example.com/about.'),['https://ojomoefosa.com/','https://example.com/about']);
});
test('every redirect and DNS answer is validated and the checked address is passed to transport',async()=>{
  let calls=0;
  await assert.rejects(()=>readWebPage('https://example.com',{resolve:async()=>[publicIp,{address:'10.0.0.1',family:4}],request:async()=>{calls++;throw Error('must not fetch');}}),/private or reserved/);
  assert.equal(calls,0);
  await assert.rejects(()=>readWebPage('https://example.com',{resolve:async()=>[publicIp],request:async()=>({status:302,location:'http://169.254.169.254/secrets',mime:'text/html',body:Buffer.alloc(0)})}),/Private-network/);
  const seen:string[]=[];
  const page=await readWebPage('https://example.com',{resolve:async()=>[publicIp],request:async(url,address)=>{assert.deepEqual(address,publicIp);seen.push(url.href);return seen.length===1?{status:308,location:'https://www.example.com/about',mime:'text/html',body:Buffer.alloc(0)}:{status:200,mime:'text/html',body:html};}});
  assert.deepEqual(seen,['https://example.com/','https://www.example.com/about']);assert.equal(page.url,'https://www.example.com/about');assert.equal(page.title,'Example Consulting');assert.ok(page.text.includes('websites and automation'));assert.ok(!page.text.includes('SECRET_SCRIPT'));assert.ok(!page.text.includes('HIDDEN_TEXT'));assert.equal(page.links[0].url,'https://www.example.com/services');
});
test('fetch failures remain explicit evidence of access failure',async()=>{
  const results=await suppliedPages('Check ojomoefosa.com',async()=>{throw Error('HTTP 403: page not read');});
  assert.equal(results[0].ok,false);assert.ok(JSON.stringify(results).includes('HTTP 403'));assert.ok(!JSON.stringify(results).includes('nonexistent'));
});
test('provider citations become clickable links backed by actual source annotations',()=>{
  const marker='citeturn0search0';const text=`Verified details ${marker}.`;
  const response={output:[{type:'web_search_call',status:'completed',id:'ws_1',action:{type:'search',query:'example'}},{type:'message',role:'assistant',id:'m_1',status:'completed',content:[{type:'output_text',text,annotations:[{type:'url_citation',url:'https://example.com/',title:'Example source',start_index:text.indexOf(marker),end_index:text.indexOf(marker)+marker.length}]}]}]} as ModelResponse;
  const evidence=webEvidence(response);assert.equal(evidence.searched,true);assert.ok(evidence.content.includes('[Example source](<https://example.com/>)'));assert.ok(!evidence.content.includes('cite'));assert.equal(evidence.sources[0].url,'https://example.com/');
});
test('Quick chat has live search by default and forces a lookup for explicitly current questions',async()=>{
  const original=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';let sent:Record<string,unknown>={};
  globalThis.fetch=async(_url,init)=>{sent=JSON.parse(String(init?.body));return Response.json(answer('Today’s verified details.',[{type:'web_search_call',id:'ws_1',status:'completed',action:{type:'search',query:'latest updates'}}]));};
  try {const result=await chatReply('gpt-5.4-mini',[{role:'user',content:'What is the latest news today?'}]);assert.equal(sent.tool_choice,'required');assert.ok(JSON.stringify(sent.tools).includes('"external_web_access":true'));assert.ok(JSON.stringify(sent.include).includes('web_search_call.action.sources'));assert.equal(result.web.searched,true);assert.equal(chatRequest.parse({chatId:crypto.randomUUID(),messages:[{role:'user',content:'Hello'}]}).webSearch,true);assert.equal(runRequest.parse({goal:'Check the web'}).webSearch,true);}
  finally{globalThis.fetch=original;delete process.env.OPENAI_API_KEY;}
});
test('supplied websites are read before the model answers, even when they are not indexed',async()=>{
  const original=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';let read=0,sent='';
  globalThis.fetch=async(_url,init)=>{sent=String(init?.body);return Response.json(answer('The page describes a consulting business.'));};
  try {const result=await chatReply('gpt-5.4-mini',[{role:'user',content:'Tell me about ojomoefosa.com'}],true,async()=>{read++;return fakePage;});assert.equal(read,1);assert.ok(sent.includes('We build websites and automation.'));assert.equal(result.web.pagesRead,1);assert.equal(result.sources[0].title,'Example Consulting');}
  finally{globalThis.fetch=original;delete process.env.OPENAI_API_KEY;}
});
test('Quick chat executes page tool calls and preserves tool context between model rounds',async()=>{
  const original=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';let turn=0;
  globalThis.fetch=async(_url,init)=>{turn++;const body=String(init?.body);if(turn===1)return Response.json({id:'resp_read',object:'response',status:'completed',output:[{type:'function_call',id:'fc_1',call_id:'call_1',name:'read_web_page',arguments:'{"url":"https://example.com/services"}'}]});assert.ok(body.includes('function_call_output'));assert.ok(body.includes('Software and consulting'));return Response.json(answer());};
  try {const result=await chatReply('gpt-5.4-mini',[{role:'user',content:'Research the services offered by that business.'}],true,async()=>fakePage);assert.equal(turn,2);assert.equal(result.web.pagesRead,1);}
  finally{globalThis.fetch=original;delete process.env.OPENAI_API_KEY;}
});
test('web-off mode removes browsing tools and never silently fetches a supplied URL',async()=>{
  const original=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';
  globalThis.fetch=async(_url,init)=>{const body=JSON.parse(String(init?.body));assert.ok(!body.tools);assert.ok(body.instructions.includes('disabled by the user'));return Response.json(answer());};
  try {const result=await chatReply('gpt-5.4-mini',[{role:'user',content:'Check ojomoefosa.com'}],false,async()=>{throw Error('Must not fetch');});assert.equal(result.web.enabled,false);const run={webSearch:false} as Run;assert.ok(!definitions(run).some(t=>t.type==='web_search'||t.type==='function'&&t.name==='read_web_page'));await assert.rejects(()=>executeTool(run,'read_web_page',{url:'https://example.com'}),/disabled/);}
  finally{globalThis.fetch=original;delete process.env.OPENAI_API_KEY;}
});
test('invented internal citation IDs trigger a rewrite using the retrieved source URLs',async()=>{
  const original=globalThis.fetch;process.env.OPENAI_API_KEY='test-key';let turn=0;
  globalThis.fetch=async(_url,init)=>{turn++;if(turn===1)return Response.json(answer('A consulting business. citeturn0search0'));assert.ok(String(init?.body).includes('Rewrite your answer with ordinary Markdown source links'));return Response.json(answer('A consulting business. [Homepage](https://example.com/)'));};
  try {const result=await chatReply('gpt-5.4-mini',[{role:'user',content:'Describe example.com'}],true,async()=>fakePage);assert.equal(turn,2);assert.ok(result.content.includes('[Homepage](https://example.com/)'));assert.ok(!result.content.includes('source reference unavailable'));}
  finally{globalThis.fetch=original;delete process.env.OPENAI_API_KEY;}
});
