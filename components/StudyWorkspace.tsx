'use client';
import { useContext, useEffect, useRef, useState } from 'react';
import { ArrowUpRight, BookOpen, Check, ChevronRight, CircleAlert, FileText, LoaderCircle, Menu, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import Brand from './Brand';
import WorkspaceModes from './WorkspaceModes';
import StudySession from './StudySession';
import { LegacyBrowserHistory } from './WorkspaceAccess';
import { AttachmentPicker, WorkspaceFileDrop, uploadAsset, type Attachment } from './WorkspaceInputs';
import type { Book, Message } from '../lib/types';
import './study.css';
import './learning.css';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(20000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Error(data.error || 'Could not load the study library. Check the connection and try again.');
  return data;
}
const bookTitle = (b: Book) => b.title.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');

export default function StudyWorkspace({ onAgent, onChat }: { onAgent: () => void; onChat: () => void }) {
  const legacyHistory = useContext(LegacyBrowserHistory);
  const [books, setBooks] = useState<Book[]>([]);
  const [selected, setSelected] = useState(() => { try { return sessionStorage.getItem('forma.selected-book') || ''; } catch { return ''; } });
  const [configured, setConfigured] = useState(false), [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(''), [connection, setConnection] = useState('');
  const [uploading, setUploading] = useState(false), [attachmentUploading, setAttachmentUploading] = useState(false), [progress, setProgress] = useState(0);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [sessionBlocked, setSessionBlocked] = useState(false);
  const [legacyReady, setLegacyReady] = useState(false);
  const [filter, setFilter] = useState(''), [sidebar, setSidebar] = useState(false);
  const uploadLock = useRef(false), fileInput = useRef<HTMLInputElement>(null);
  const book = books.find(b => b.id === selected);
  useEffect(() => {
    let alive = true; let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const [library, status] = await Promise.all([request<Book[]>('/api/books'), request<{ configured: boolean }>('/api/status')]);
        if (alive) { setBooks(library); setConfigured(status.configured); setConnection(''); setLoaded(true); }
      } catch (e) { if (alive) setConnection(e instanceof Error ? e.message : 'Could not reach the workspace.'); }
      finally { if (alive) timer = setTimeout(poll, 4000); }
    }
    void poll(); return () => { alive = false; clearTimeout(timer); };
  }, []);
  useEffect(() => { try { sessionStorage.setItem('forma.selected-book', selected); } catch { /* Optional browser preference. */ } }, [selected]);
  useEffect(() => {
    // Preserve old browser-only discussions. Existing server records are never overwritten by this import.
    let alive = true;
    async function importLegacy() {
      try {
        if (!legacyHistory || localStorage.getItem('forma.tutor.imported.v2')) return;
        const value = JSON.parse(localStorage.getItem('forma.tutor.v1') || '{}');
        const entries = Object.entries(value && typeof value === 'object' && !Array.isArray(value) ? value : {}).filter(([id,messages]) => /^[a-f0-9-]{36}$/.test(id) && Array.isArray(messages)).map(([id,messages]) => ({ id, bookId: id, title: 'General discussion', messages: (messages as Message[]).filter(m => m && ['user','assistant'].includes(m.role) && typeof m.content === 'string').slice(-5000), updated: Date.now() }));
        if (entries.length) await request('/api/chats/import', { method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(entries) });
        localStorage.setItem('forma.tutor.imported.v2','yes');
      } catch (e) { if (alive) setError(e instanceof Error ? e.message : 'Could not import your earlier discussions. Your browser copy is retained.'); }
      finally { if (alive) setLegacyReady(true); }
    }
    void importLegacy(); return () => { alive = false; };
  }, [legacyHistory]);
  function choose(id: string) { if (uploading || attachmentUploading || sessionBlocked) return; setSelected(id); setSidebar(false); setError(''); }
  async function upload(file?: File) {
    if (!file || uploadLock.current || attachmentUploading) return;
    if (!file.name.toLowerCase().endsWith('.pdf') || !file.size || file.size > 100 * 1024 * 1024) { setError('Choose a nonempty PDF up to 100 MB.'); return; }
    uploadLock.current = true; setUploading(true); setProgress(0); setError('');
    try { const saved: Book = await uploadAsset(file, 'book', setProgress); setBooks(all => [saved,...all.filter(b => b.id !== saved.id)]); setSelected(saved.id); }
    catch (e) { setError(e instanceof Error ? e.message : 'Upload failed.'); }
    finally { uploadLock.current = false; setUploading(false); if (fileInput.current) fileInput.current.value = ''; }
  }
  async function remove(b: Book) {
    if (!window.confirm(`Remove “${bookTitle(b)}”, its PDF, conversations, learning notes, and practice results? This cannot be undone.`)) return;
    try { await request(`/api/books/${b.id}`, { method: 'DELETE' }); setBooks(all => all.filter(x => x.id !== b.id)); if (selected === b.id) setSelected(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not remove the book.'); }
  }
  const filtered = books.filter(b => bookTitle(b).toLowerCase().includes(filter.toLowerCase()));
  return <div className="app-shell study-app">
    <input ref={fileInput} type="file" hidden accept="application/pdf,.pdf" onChange={e => void upload(e.target.files?.[0])}/>
    {book && book.status !== 'ready' && <WorkspaceFileDrop disabled onFiles={() => {}}/>}
    {sidebar && <button className="scrim" aria-label="Close navigation" onClick={() => setSidebar(false)}/>}
    <aside className={`sidebar ${sidebar ? 'open' : ''}`}><Brand/><div className="study-edition">READ. UNDERSTAND. RETURN.</div><WorkspaceModes active="study" onStudy={() => choose('')} onAgent={() => { if (!sessionBlocked) onAgent(); else setError('Finish the current request or save your learning notes before switching tools.'); }} onChat={() => { if (!sessionBlocked) onChat(); else setError('Finish the current request or save your learning notes before switching tools.'); }}/><div className="sidebar-label">YOUR BOOKS <span>{books.length}</span></div><button className="upload-sidebar" disabled={uploading||attachmentUploading||sessionBlocked} onClick={() => fileInput.current?.click()}><Plus size={15}/>Add a textbook</button><nav className="book-navigation" aria-label="Your textbooks">{books.map((b,i)=><button key={b.id} className={selected===b.id?'active':''} onClick={()=>choose(b.id)} disabled={uploading||attachmentUploading||sessionBlocked}><span className={`mini-book cover-${i%4}`}><BookOpen size={14}/></span><span>{bookTitle(b)}<small>{b.status==='ready'?`${b.pages} PDF pages`:b.status==='indexing'?'Preparing your book…':'Upload needs attention'}</small></span></button>)}</nav><div className="sidebar-bottom"><p>One book. Separate topics.<br/>A place to keep learning.</p><div className="profile"><span className="avatar">Y</span><div>Your study workspace<div className="muted">Books and progress saved</div></div></div></div></aside>
    <main>{book?.status !== 'ready' && <header><div className="header-left"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={()=>setSidebar(true)}><Menu size={20}/></button><span>Your learning</span><ChevronRight size={13}/><strong>{book?'Book workspace':'Study library'}</strong></div><span className="study-header-badge">PERSONAL STUDY WORKSPACE</span></header>}
      {connection&&<div className="study-alert" role="alert">{connection}</div>}{error&&<div className="study-alert error" role="alert">{error}<button className="icon-button" aria-label="Dismiss error" onClick={()=>setError('')}><X size={15}/></button></div>}
      {uploading&&<div className="upload-progress" role="status"><LoaderCircle className="spin" size={16}/><span>Uploading your book · {Math.round(progress)}%</span><progress max={100} value={progress}/></div>}
      {(!loaded||!legacyReady)&&selected?<div className="study-loading" role="status">Opening your library…</div>:!book?<div className="library-scroll"><section className="library-hero"><div><div className="study-eyebrow"><span/>MULTI-AGENT DOCUMENT WORKSPACE</div><h1>Turn documents into<br/><span>answers you can check.</span></h1><p>Upload a textbook, documentation or any PDF. Get page-cited answers, practice what you learned,<br className="desktop-break"/> or hand a goal to agents that plan, research and review their own work.</p><button className="primary-button" disabled={uploading||attachmentUploading||sessionBlocked} onClick={()=>fileInput.current?.click()}><Upload size={16}/>Upload a PDF<ArrowUpRight size={16}/></button><div className="upload-caption">PDF · Up to 100 MB · 2,000 pages per book</div></div><div className="learning-path-card"><span>HOW FORMA WORKS</span><div><BookOpen size={18}/><p><strong>Cited answers</strong>Every claim points to the PDF page it came from.</p></div><div><FileText size={18}/><p><strong>Agents that plan and check</strong>An orchestrator splits the work, calls tools and consults researcher, analyst and reviewer agents.</p></div><div><Check size={18}/><p><strong>Practice and return</strong>Quizzes from your own material, saved recaps and a queue of missed questions.</p></div></div></section><div className="library-attachments"><AttachmentPicker files={attachments} onChange={setAttachments} disabled={uploading} onBusy={setAttachmentUploading} onDropBook={file=>void upload(file)}/><p>Drop one PDF to add a textbook. Other attachments stay here until you open a book.</p></div><section className="library-section"><div className="library-section-heading"><div><div className="study-eyebrow">YOUR LEARNING SHELF</div><h2>Continue a book</h2></div><label className="library-search"><Search size={13}/><input aria-label="Search textbooks" placeholder="Search your books" value={filter} onChange={e=>setFilter(e.target.value)}/></label></div><div className="book-grid">{filtered.map((b,i)=><article className="book-card" key={b.id}><button className="book-card-main" disabled={uploading||attachmentUploading||sessionBlocked} onClick={()=>choose(b.id)}><div className={`book-cover cover-${i%4}`}><BookOpen size={19}/><strong>{bookTitle(b)}</strong><span>YOUR PERSONAL STUDY EDITION</span></div><div className="book-card-info"><h3>{bookTitle(b)}</h3><p>{b.status==='ready'?`${b.pages} PDF pages · Topics, notes & practice`:b.status==='indexing'?`${b.processedPages} pages prepared`:'Upload needs attention'}</p><span className={`book-state ${b.status}`}>{b.status==='ready'?<Check size={11}/>:b.status==='indexing'?<LoaderCircle className="spin" size={11}/>:<CircleAlert size={11}/>} {b.status==='ready'?'Resume studying':b.status==='indexing'?'Indexing':'Needs attention'}</span></div></button><button className="delete-book" disabled={uploading||attachmentUploading||sessionBlocked||b.status==='indexing'} aria-label={`Remove ${bookTitle(b)}`} onClick={()=>void remove(b)}><Trash2 size={14}/></button></article>)}<button className="add-book-card" disabled={uploading||attachmentUploading||sessionBlocked} onClick={()=>fileInput.current?.click()}><span><Plus size={25}/></span><strong>Your next chapter awaits.</strong><p>Add a PDF to start a book workspace.</p><span className="text-upload">Choose a textbook<ArrowUpRight size={14}/></span></button></div>{loaded&&!filtered.length&&<p className="library-empty">{filter?'No books match your search.':'Add your first textbook to begin.'}</p>}</section><div className="library-footnote"><CircleAlert size={14}/><p>Text PDFs work best. Scanned books need OCR. You can attach a screenshot of a diagram inside a study conversation. Answers and practice questions can be wrong; inspect their cited source pages.</p></div></div>:book.status!=='ready'?<div className="book-processing"><div className="processing-icon">{book.status==='indexing'?<LoaderCircle className="spin" size={31}/>:<CircleAlert size={31}/>}</div><h1>{book.status==='indexing'?'Preparing your study workspace.':'This book needs attention.'}</h1><p>{bookTitle(book)}</p>{book.status==='indexing'?<><progress max={book.pages||1} value={book.processedPages}/><span>{book.processedPages} of {book.pages||'…'} pages prepared</span></>:<><p role="alert">{book.error}</p><button className="secondary-button" onClick={()=>void remove(book)}>Remove this upload</button></>}<button className="text-button" onClick={()=>choose('')}>Back to library</button></div>:<StudySession key={book.id} book={book} configured={configured} onLibrary={()=>choose('')} onOpenNavigation={()=>setSidebar(true)} initialAttachments={attachments} onAttachmentsConsumed={()=>setAttachments([])} onBlockNavigation={setSessionBlocked}/>}
    </main>{sidebar&&<button className="close-nav icon-button" aria-label="Close navigation" onClick={()=>setSidebar(false)}><X/></button>}
  </div>;
}
