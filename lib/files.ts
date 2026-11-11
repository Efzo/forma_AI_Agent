import { get as getBlob, put as putBlob, head, del } from '@vercel/blob';
import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { get, put, list } from './store';
import { check, AppError } from './errors';
import type { Attachment } from './types';
export const MB = 1024 * 1024;
export const fileTypes: Record<string,string> = { pdf:'application/pdf', png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp', gif:'image/gif', txt:'text/plain', md:'text/markdown', csv:'text/csv', tsv:'text/tab-separated-values', json:'application/json', html:'text/html', xml:'text/xml', js:'text/javascript', ts:'text/plain', tsx:'text/plain', java:'text/plain', py:'text/plain', css:'text/css', sql:'text/plain', yaml:'text/plain', yml:'text/plain', doc:'application/msword', docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document', rtf:'application/rtf', odt:'application/vnd.oasis.opendocument.text', ppt:'application/vnd.ms-powerpoint', pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation', xls:'application/vnd.ms-excel', xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
export const blobEnabled = () => !!process.env.BLOB_READ_WRITE_TOKEN;
function disk(file: Attachment) { return path.resolve(process.env.LOCAL_DATA_DIRECTORY || '.data', 'files', file.id); }
export async function initiate(name: string, bytes: number, kind: 'book' | 'attachment'): Promise<Attachment> {
  name = name.replace(/\\/g,'/').split('/').at(-1)!.replace(/[\x00-\x1f]/g,'').slice(0,180);
  const ext = name.split('.').at(-1)!.toLowerCase(), mime = fileTypes[ext];
  check(mime && (kind !== 'book' || ext === 'pdf'), 400, 'Choose a supported document, image, text, spreadsheet, or PDF. Books must be PDFs.');
  check(Number.isInteger(bytes) && bytes > 0 && bytes <= (kind === 'book' ? 100 : 20)*MB, 413, kind === 'book' ? 'Books must be 100 MB or smaller.' : 'Attachments must be 20 MB or smaller.');
  const existing = await list<Attachment>('attachments');
  check(existing.length < 500 && existing.reduce((n,f)=>n+f.bytes,0)+bytes <= 2*1024*MB,409,'The personal workspace upload limit is 500 files / 2 GB. Remove unused books or attachments first.');
  const id = crypto.randomUUID();
  const file: Attachment = {id,name,bytes,mime,kind,path:`forma/${id}/source.${ext}`,createdAt:new Date().toISOString(),status:'pending'};
  await put('attachments',id,file); return file;
}
export function validateHeader(file: Attachment, bytes: Uint8Array) {
  const b = Buffer.from(bytes);
  if (file.mime === 'application/pdf') check(b.subarray(0,5).toString() === '%PDF-',422,'The PDF is invalid.');
  if (file.mime === 'image/png') check(b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),422,'The PNG is invalid.');
  if (file.mime === 'image/jpeg') check(b[0]===255 && b[1]===216 && b[2]===255,422,'The JPEG is invalid.');
  if (file.mime === 'image/webp') check(b.subarray(0,4).toString()==='RIFF' && b.subarray(8,12).toString()==='WEBP',422,'The WebP is invalid.');
  if (file.mime === 'image/gif') check(['GIF87a','GIF89a'].includes(b.subarray(0,6).toString()),422,'The GIF is invalid.');
}
export async function saveLocal(file: Attachment, bytes: Uint8Array) {
  check(!process.env.VERCEL,503,'Configure private Blob storage for uploads on Vercel.');
  check(bytes.byteLength === file.bytes,400,'The file size does not match.'); validateHeader(file,bytes);
  await mkdir(path.dirname(disk(file)),{recursive:true}); await writeFile(disk(file),bytes,{mode:0o600});
  file.status='ready'; await put('attachments',file.id,file);
}
export async function complete(id: string) {
  const file = await requireFile(id, false);
  if (file.status==='ready') return file;
  const info = await head(file.path);
  check(info.pathname===file.path && info.size===file.bytes,400,'The uploaded file does not match this upload.');
  file.status='ready';
  // Validate signatures before admitting files to the library or model context.
  validateHeader(file,await readBytes(file));
  await put('attachments',id,file); return file;
}
export async function requireFile(id: string, ready=true) {
  const file=await get<Attachment>('attachments',id);
  check(file && (!ready || file.status==='ready'),404,'Attachment not found or upload incomplete.'); return file;
}
export async function readBytes(file: Attachment): Promise<Buffer> {
  if (blobEnabled()) { const data = await getBlob(file.path,{access:'private'}); if (!data || data.statusCode!==200) throw new AppError(404,'Stored file not found.'); return Buffer.from(await new Response(data.stream).arrayBuffer()); }
  if (process.env.VERCEL) throw new AppError(503,'Connect private Blob storage.');
  return readFile(disk(file));
}
export async function deleteBytes(file: Attachment) { if(blobEnabled()) await del(file.path); else await unlink(disk(file)).catch(e=>{if(e.code!=='ENOENT') throw e;}); }
export async function saveGenerated(runId:string,name:string,content:string) {
  if(blobEnabled()) { await putBlob(`forma/artifacts/${runId}/${name}`,content,{access:'private',addRandomSuffix:false,allowOverwrite:true,contentType:'text/plain'}); }
  else { check(!process.env.VERCEL,503,'Connect private Blob storage.'); const dir=path.resolve(process.env.LOCAL_DATA_DIRECTORY||'.data','artifacts',runId); await mkdir(dir,{recursive:true}); await writeFile(path.join(dir,name),content,{mode:0o600}); }
}
export async function readGenerated(runId:string,name:string) {
  check(/^[a-f0-9-]{36}$/.test(runId) && /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,89}$/.test(name) && !name.includes('..'),400,'Invalid artifact name.');
  if(blobEnabled()) {const data=await getBlob(`forma/artifacts/${runId}/${name}`,{access:'private',useCache:false});check(data?.statusCode===200,404,'Artifact not found.');return new Response(data.stream).text();}
  return readFile(path.resolve(process.env.LOCAL_DATA_DIRECTORY||'.data','artifacts',runId,name),'utf8');
}
export async function attachmentParts(ids: string[]) {
  check(ids.length<=8 && new Set(ids).size===ids.length,400,'Attach up to eight different files.');
  const files=await Promise.all(ids.map(id=>requireFile(id)));
  check(files.every(f=>f.kind==='attachment') && files.reduce((n,f)=>n+f.bytes,0)<=40*MB,413,'Attachments must total 40 MB or less. Add large books to the study library.');
  return Promise.all(files.map(async f=> {
    const url=`data:${f.mime};base64,${(await readBytes(f)).toString('base64')}`;
    return f.mime.startsWith('image/') ? {type:'input_image' as const,image_url:url,detail:'auto' as const} : {type:'input_file' as const,filename:f.name,file_data:url};
  }));
}

// Stream originals so large private PDFs do not become buffered function responses.
export async function serveOriginal(file: Attachment, range: string | null, inline = false): Promise<Response> {
  const headers: Record<string,string> = {'Content-Type':file.mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Accept-Ranges':'bytes'};
  if(!inline) headers['Content-Disposition']=`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`;
  let start=0,end=file.bytes-1;
  if(range) {
    const match=/^bytes=(\d*)-(\d*)$/.exec(range);
    if(!match || (!match[1]&&!match[2]))return new Response(null,{status:416,headers:{'Content-Range':`bytes */${file.bytes}`}});
    start=match[1]?Number(match[1]):Math.max(0,file.bytes-Number(match[2]));
    end=match[1]?(match[2]?Math.min(Number(match[2]),file.bytes-1):file.bytes-1):file.bytes-1;
    if(start>end||start>=file.bytes)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${file.bytes}`}});
  }
  if(blobEnabled()) {
    const result=await getBlob(file.path,{access:'private',...(range?{headers:{Range:`bytes=${start}-${end}`}}:{})});
    check(result?.statusCode===200,404,'Stored file not found.');
    const contentRange=result.headers.get('content-range');
    if(contentRange)headers['Content-Range']=contentRange;
    if(result.headers.get('content-length'))headers['Content-Length']=result.headers.get('content-length')!;
    return new Response(result.stream,{status:contentRange?206:200,headers});
  }
  check(!process.env.VERCEL,503,'Connect private Blob storage.');
  if(range)headers['Content-Range']=`bytes ${start}-${end}/${file.bytes}`;
  headers['Content-Length']=String(end-start+1);
  const stream=Readable.toWeb(createReadStream(disk(file),{start,end})) as ReadableStream<Uint8Array>;
  return new Response(stream,{status:range?206:200,headers});
}
