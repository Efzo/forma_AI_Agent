'use client';
import { useEffect,useRef,useState } from 'react';
import { upload as blobUpload } from '@vercel/blob/client';
import { Paperclip,BookOpen,X,LoaderCircle } from 'lucide-react';
import { bindFileTransfers, validateAttachmentBatch } from '../lib/file-transfers';
export type Attachment={id:string;name:string;mime:string;bytes:number};
export async function uploadAsset(file:File,kind:'book'|'attachment'='attachment',progress?:(n:number)=>void) {
  const init=await fetch('/api/uploads/init',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:file.name,bytes:file.size,kind})});
  const intent=await init.json();if(!init.ok)throw Error(intent.error||'Could not prepare the upload.');
  if(intent.blob) {
    await blobUpload(intent.path,file,{access:'private',contentType:intent.mime,handleUploadUrl:'/api/blob/upload',clientPayload:JSON.stringify({id:intent.id}),onUploadProgress:p=>progress?.(p.percentage)});
    const r=await fetch('/api/uploads/complete',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:intent.id})});const data=await r.json();if(!r.ok)throw Error(data.error||'Upload could not finish.');return data;
  }
  // The local adapter uses the same intent, avoiding duplicate file records.
  const form=new FormData();form.append('file',file);form.append('intentId',intent.id);
  const r=await fetch(kind==='book'?'/api/books':'/api/attachments',{method:'POST',body:form});const data=await r.json();if(!r.ok)throw Error(data.error||'Upload failed.');progress?.(100);return data;
}
export function useModel(initial='') {
  const [model,setModel]=useState(initial);
  useEffect(()=>{let alive=true;if(!initial)void fetch('/api/status').then(r=>r.json()).then(s=>{if(alive)setModel(m=>m||s.model||'');}).catch(()=>{});return()=>{alive=false;};},[initial]);
  return [model,setModel] as const;
}
export function ModelPicker({value,onChange,disabled=false}:{value:string;onChange:(v:string)=>void;disabled?:boolean}) {
  const [models,setModels]=useState<string[]>([]),[custom,setCustom]=useState(false),[error,setError]=useState('');
  useEffect(()=>{let alive=true;void fetch('/api/models').then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);if(alive)setModels(d.models);}).catch(e=>{if(alive)setError(e.message);});return()=>{alive=false;};},[]);
  const options=[...new Set([value,...models].filter(Boolean))];
  return <label className="model-selector">Model {custom?<input aria-label="Exact OpenAI model ID" value={value} placeholder="Exact API model ID" disabled={disabled} onChange={e=>onChange(e.target.value)}/>:<select aria-label="OpenAI model" value={value} disabled={disabled} onChange={e=>{if(e.target.value==='__custom')setCustom(true);else onChange(e.target.value);}}>{!value&&<option value="">Server default</option>}{options.map(m=><option key={m} value={m}>{m}</option>)}<option value="__custom">Enter a model ID…</option></select>}{custom&&<button type="button" onClick={()=>setCustom(false)} aria-label="Show model list">List</button>}{error&&<span title={error} className="model-help">Model list unavailable; enter an API model ID.</span>}</label>;
}
export function AttachmentList({files,onRemove}:{files:Attachment[];onRemove?:(id:string)=>void}) {return <div className="attachment-list">{files.map(f=><span key={f.id} className="attachment-chip"><Paperclip size={12}/><a href={`/api/attachments/${f.id}`} target="_blank" rel="noreferrer">{f.name}</a>{onRemove&&<button type="button" aria-label={`Remove ${f.name} from prompt`} onClick={()=>onRemove(f.id)}><X size={12}/></button>}</span>)}</div>;}
export function WorkspaceFileDrop({onFiles,disabled=false,label='Drop files to attach to your message',detail='PDFs, images, screenshots, documents, and text files',blockedMessage='Wait for the current operation to finish'}:{onFiles:(files:File[])=>void;disabled?:boolean;label?:string;detail?:string;blockedMessage?:string}) {
  const [dragging,setDragging]=useState(false);
  const current=useRef({onFiles,disabled});
  useEffect(()=>{current.current={onFiles,disabled};},[onFiles,disabled]);
  useEffect(()=>bindFileTransfers(window,{disabled:()=>current.current.disabled,onFiles:files=>current.current.onFiles(files),onDragging:setDragging}),[]);
  return dragging?<div className="file-drop-overlay" role="status"><div><Paperclip size={32}/><strong>{disabled?blockedMessage:label}</strong><span>{disabled?'Your files have not been uploaded.':detail}</span></div></div>:null;
}
export function AttachmentPicker({files,onChange,disabled,onBusy,onBook,onDropBook,onError,compact=false}:{files:Attachment[];onChange:(v:Attachment[])=>void;disabled?:boolean;onBusy?:(busy:boolean)=>void;onBook?:()=>void;onDropBook?:(file:File)=>void;onError?:(message:string)=>void;compact?:boolean}) {
  const input=useRef<HTMLInputElement>(null),bookInput=useRef<HTMLInputElement>(null);
  const uploadLock=useRef(false);
  const [uploading,setUploading]=useState(false),[error,setError]=useState('');
  async function add(chosen:File[],book=false) {
    if(disabled||uploadLock.current||!chosen.length)return;
    uploadLock.current=true;
    setUploading(true);onBusy?.(true);setError('');const next=[...files];
    try {if(!book)validateAttachmentBatch(next,chosen);
      for(const file of chosen) {
        const result=await uploadAsset(file,book?'book':'attachment');
        if(book){sessionStorage.setItem('forma.selected-book',result.id);onBook?.();return;}
        next.push(result);onChange([...next]);
      }
    }catch(e){const message=e instanceof Error?e.message:'Upload failed.';setError(message);onError?.(message);}
    finally{uploadLock.current=false;setUploading(false);onBusy?.(false);if(input.current)input.current.value='';if(bookInput.current)bookInput.current.value='';}
  }
  return <div className="attachment-picker">
    <WorkspaceFileDrop onFiles={chosen=>{if(onDropBook&&chosen.length===1&&chosen[0].name.toLowerCase().endsWith('.pdf'))onDropBook(chosen[0]);else void add(chosen);}} disabled={disabled||uploading} label={onDropBook?'Drop a PDF to add a book, or other files for your study question':undefined}/>
    <input ref={input} type="file" multiple hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.md,.doc,.docx,.rtf,.odt,.ppt,.pptx,.xls,.xlsx,.csv,.tsv,.json,.html,.xml,.js,.ts,.tsx,.java,.py,.css,.sql,.yaml,.yml" onChange={e=>void add([...e.target.files||[]])}/>
    <input ref={bookInput} type="file" hidden accept="application/pdf,.pdf" onChange={e=>void add([...e.target.files||[]],true)}/>
    <div className="attachment-actions"><button type="button" className="mode-switch" title={compact ? 'Attach files (20 MB per file), drop a file, or paste a screenshot' : undefined} disabled={disabled||uploading} onClick={()=>input.current?.click()}>{uploading?<LoaderCircle size={14} className="spin"/>:<Paperclip size={14}/>} {uploading?'Uploading…':'Attach files'}</button>{onBook&&<button type="button" className="mode-switch" disabled={disabled||uploading} onClick={()=>bookInput.current?.click()}><BookOpen size={14}/>Upload a book</button>}{!compact && <span tabIndex={0} className="upload-hint">Drop files anywhere or paste a screenshot · 20 MB/file</span>}</div>
    {(!compact || files.length > 0) && <AttachmentList files={files} onRemove={disabled||uploading?undefined:id=>onChange(files.filter(f=>f.id!==id))}/>}
    {error&&!compact&&<p className="notice" role="alert">{error}</p>}
    {!compact && <small>{onBook?'Use Upload a book for a separate study conversation. ':''}Attachments are included when you send your question or start a task.</small>}
  </div>;
}
