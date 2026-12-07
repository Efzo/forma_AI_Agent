'use client';
import {useContext,useRef,useState} from 'react';
import {Database,Download,Upload,X,Trash2} from 'lucide-react';
import type {Chat} from '../lib/types';
import { LegacyBrowserHistory } from './WorkspaceAccess';
type FileRecord={id:string;name:string;bytes:number;status:string};
export default function WorkspaceData() {
  const legacyHistory = useContext(LegacyBrowserHistory);
  const [open,setOpen]=useState(false),[files,setFiles]=useState<FileRecord[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const input=useRef<HTMLInputElement>(null);
  async function show(){setOpen(true);setError('');try{const r=await fetch('/api/attachments');const d=await r.json();if(!r.ok)throw Error(d.error);setFiles(d);}catch(e){setError(e instanceof Error?e.message:'Could not load attachments.');}}
  async function exportHistory(){
    setBusy(true);setError('');
    try {
      const [chatsResponse,booksResponse]=await Promise.all([fetch('/api/chats'),fetch('/api/books')]);
      if(!chatsResponse.ok||!booksResponse.ok)throw Error('Could not load server history.');
      const quick:Chat[]=await chatsResponse.json(),books:{id:string}[]=await booksResponse.json();
      const study=await Promise.all(books.map(async b=>{const r=await fetch(`/api/chats/${b.id}`);if(!r.ok)throw Error('Could not load book history.');return r.json() as Promise<Chat|null>;}));
      const local:Chat[]=legacyHistory ? JSON.parse(localStorage.getItem('forma.chats.v1')||'[]') : [];
      const threads=legacyHistory ? JSON.parse(localStorage.getItem('forma.tutor.v1')||'{}') : {};
      for(const [id,messages] of Object.entries(threads))if(Array.isArray(messages))local.push({id,bookId:id,title:'Imported book discussion',messages,updated:Date.now()});
      const merged=new Map<string,Chat>();for(const chat of [...local,...quick,...study.filter((c):c is Chat=>!!c)])if(!merged.has(chat.id)||merged.get(chat.id)!.messages.length<chat.messages.length)merged.set(chat.id,chat);
      const url=URL.createObjectURL(new Blob([JSON.stringify({format:'forma-history-v1',chats:[...merged.values()]},null,2)],{type:'application/json'}));
      const a=document.createElement('a');a.href=url;a.download='forma-history.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice('History exported. Original uploaded files are separate; migrate or re-upload those too.');
    }catch(e){setError(e instanceof Error?e.message:'Export failed.');}finally{setBusy(false);}
  }
  async function importHistory(file?:File){
    if(!file)return;setBusy(true);setError('');setNotice('');
    try {
      if(file.size>20*1024*1024)throw Error('This history file exceeds 20 MB.');
      const value=JSON.parse(await file.text());if(value.format!=='forma-history-v1'||!Array.isArray(value.chats))throw Error('Choose an exported Forma history JSON file.');
      for(const chat of value.chats){const body=JSON.stringify([chat]);if(body.length>4_000_000)throw Error('One conversation is too large to import (4 MB limit).');const r=await fetch('/api/chats/import',{method:'POST',headers:{'Content-Type':'application/json'},body});const d=await r.json();if(!r.ok)throw Error(d.error||'Import failed.');}
      setNotice('History imported. Existing discussions were preserved. Discussions without their original book appear in Quick chat. Reload to see them.');
    }catch(e){setError(e instanceof Error?e.message:'Import failed.');}finally{setBusy(false);if(input.current)input.current.value='';}
  }
  return <><button className="workspace-data-button" onClick={()=>void show()}><Database size={13}/>Files & transfer history</button>{open&&<div className="artifact-modal-backdrop" onClick={()=>setOpen(false)}><section className="workspace-data-modal" role="dialog" aria-modal="true" aria-label="Files and history" onClick={e=>e.stopPropagation()}><div className="artifact-modal-header"><strong>Files & transfer history</strong><button className="icon-button" aria-label="Close files and history" onClick={()=>setOpen(false)}><X size={18}/></button></div><div className="workspace-data-content"><h2>Keep your study history</h2><p>Export discussions to move them between browser origins or deployments. Original books, attachments, and task files are separate.</p><div className="attachment-actions"><button className="mode-switch" disabled={busy} onClick={()=>void exportHistory()}><Download size={13}/>Export history</button><button className="mode-switch" disabled={busy} onClick={()=>input.current?.click()}><Upload size={13}/>Import history</button></div><input ref={input} type="file" hidden accept="application/json,.json" onChange={e=>void importHistory(e.target.files?.[0])}/>{notice&&<p role="status">{notice}</p>}{error&&<p className="notice" role="alert">{error}</p>}<h2>Uploaded attachments</h2><p>Removing an original also removes it from future model context. Saved answers remain in their discussions. Remove books from the study library.</p>{!files.length&&<p>No document or image attachments yet.</p>}{files.map(f=><div className="managed-file" key={f.id}><span>{f.name}<small>{(f.bytes/1024/1024).toFixed(1)} MB · {f.status}</small></span><button aria-label={`Permanently remove ${f.name}`} disabled={busy} onClick={async()=>{
        if(!confirm(`Permanently delete ${f.name}? Follow-ups that reference it will no longer be able to read it.`))return;
        try{const r=await fetch(`/api/attachments/${f.id}`,{method:'DELETE'});const d=await r.json();if(!r.ok)throw Error(d.error);setFiles(all=>all.filter(x=>x.id!==f.id));}catch(e){setError(e instanceof Error?e.message:'Removal failed.');}
      }}><Trash2 size={14}/></button></div>)}</div></section></div>}</>;
}
