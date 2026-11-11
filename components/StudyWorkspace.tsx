import Brand from './Brand';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight, BookMarked, BookOpen, Check, ChevronRight, CircleAlert, FileText, GraduationCap, Lightbulb, LoaderCircle, Menu, MessageCircle, PanelRightClose, Plus, Search, Settings2, Sparkles, Trash2, Upload, X } from 'lucide-react';
import WorkspaceModes from './WorkspaceModes';
import { AttachmentPicker, AttachmentList, WorkspaceFileDrop, ModelPicker, useModel, uploadAsset, type Attachment } from './WorkspaceInputs';
import './study.css';

type Book = { id: string; title: string; status: string; createdAt: string; bytes: number; pages: number; processedPages: number; textPages: number; warning: string; error: string };
type Passage = { page: number; text: string };
type Message = { role: 'user' | 'assistant'; content: string; references?: Passage[]; attachments?: Attachment[] };
type Threads = Record<string, Message[]>;
type Reply = { content: string; references: Passage[]; model: string; inputTokens: number; outputTokens: number };
const starters = [
  { icon: Lightbulb, label: 'Make it click', detail: 'A clear, step-by-step explanation', prompt: 'Explain the main ideas on the current PDF page in plain language, step by step. Define unfamiliar terms and give a simple example. Distinguish your example from the textbook.' },
  { icon: GraduationCap, label: 'Check my understanding', detail: 'Practice with a patient tutor', prompt: 'Based on the current PDF page, ask me one practice question at a time. Wait for my answer before explaining it. Start with an accessible question.' },
  { icon: BookMarked, label: 'Build a learning plan', detail: 'Turn a big book into small steps', prompt: 'Look for the contents and introductory material in this textbook. Propose a manageable learning plan and explain where we should begin. Be clear about which pages you have actually retrieved.' },
];
function loadThreads(): Threads {
  try {
    const value = JSON.parse(localStorage.getItem('forma.tutor.v1') || '{}');
    if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
    return Object.fromEntries(Object.entries(value).filter(([id, messages]) => /^[a-f0-9-]{36}$/.test(id) && Array.isArray(messages)).slice(-20)
      .map(([id, messages]) => [id, (messages as Message[]).filter(m => m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string').slice(-80)]));
  } catch { return {}; }
}
async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  const data = await response.json().catch(() => ({}));
  if (response.status === 404 && url === '/api/books') throw new Error('The study library needs the updated backend. Start the Next.js app from the project root, then refresh this page.');
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}). Check the Next.js server and storage settings.`);
  return data;
}
const size = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
const title = (book: Book) => book.title.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');

export default function StudyWorkspace({ onAgent, onChat }: { onAgent: () => void; onChat: () => void }) {
  const [books, setBooks] = useState<Book[]>([]);
  const [selected, setSelected] = useState(() => { try { return sessionStorage.getItem('forma.selected-book') || ''; } catch { return ''; } });
  const [threads, setThreads] = useState<Threads>(loadThreads);
  const [draft, setDraft] = useState('');
  const [style, setStyle] = useState('Explain like I am new to the subject. Use small steps, simple analogies, and one worked example.');
  const [stylePreset, setStylePreset] = useState('beginner');
  const [page, setPage] = useState(1);
  const [pageDraft, setPageDraft] = useState('1');
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const bookUploadLock = useRef(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [error, setError] = useState('');
  const [connection, setConnection] = useState('');
  const [configured, setConfigured] = useState(false);
  const [model, setModel] = useModel();
  const [threadsLoaded, setThreadsLoaded] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const [reader, setReader] = useState(false);
  const [readerMode, setReaderMode] = useState<'pdf' | 'text'>('pdf');
  const [pageText, setPageText] = useState('');
  const [settings, setSettings] = useState(false);
  const [filter, setFilter] = useState('');
  const [storageError, setStorageError] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const questionInput = useRef<HTMLTextAreaElement>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const book = books.find(b => b.id === selected);
  const messages = threads[selected] || [];

  useEffect(() => {
    let alive = true; let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const [library, status] = await Promise.all([json<Book[]>('/api/books'), json<{configured: boolean; model: string}>('/api/status')]);
        if (!alive) return;
        setBooks(library); setConfigured(status.configured); setConnection('');
      } catch (e) { if (alive) setConnection(e instanceof Error ? e.message : 'Cannot reach the Next.js server.'); }
      finally { if (alive) timer = setTimeout(poll, 2500); }
    }
    void poll(); return () => { alive = false; clearTimeout(timer); };
  }, []);
  useEffect(() => { try { sessionStorage.setItem('forma.selected-book', selected); } catch { /* Optional. */ } }, [selected]);
  useEffect(() => { if(!threadsLoaded)return; try { localStorage.setItem('forma.tutor.v1', JSON.stringify(threads)); setStorageError(false); } catch { setStorageError(true); } }, [threads, threadsLoaded]);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, busy]);
  useEffect(() => { if (questionInput.current) { questionInput.current.style.height = 'auto'; questionInput.current.style.height = `${Math.min(questionInput.current.scrollHeight, 170)}px`; } }, [draft]);
  useEffect(() => {
    if (!reader || readerMode !== 'text' || book?.status !== 'ready') return;
    let alive = true; setPageText('Loading page text…');
    void json<Passage>(`/api/books/${selected}/pages/${page}`).then(p => { if (alive) setPageText(p.text || 'No extractable text on this PDF page.'); }).catch(e => { if (alive) setPageText(e.message); });
    return () => { alive = false; };
  }, [reader, readerMode, selected, page, book?.status]);
  useEffect(() => {
    let alive=true;
    async function load() {
      try {
        const legacy=loadThreads();
        if(!localStorage.getItem('forma.tutor.imported.v2')) {
          const entries=Object.entries(legacy).map(([id,messages])=>({id,bookId:id,title:'Imported book discussion',messages,updated:Date.now()}));
          if(entries.length) {const r=await fetch('/api/chats/import',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(entries)});if(!r.ok)throw Error('Could not import study history.');}
          localStorage.setItem('forma.tutor.imported.v2','yes');
        }
        const library=await json<Book[]>('/api/books');
        const saved=await Promise.all(library.map(async b=>[b.id,await json<{messages:Message[]}|null>(`/api/chats/${b.id}`)] as const));
        if(alive){setThreads(Object.fromEntries(saved.map(([id,c])=>[id,c?.messages||[]])));setThreadsLoaded(true);}
      } catch(e){if(alive)setError(e instanceof Error?e.message:'Could not load study history.');}
    }
    void load();return()=>{alive=false;};
  }, []);
  // Switching modes does not cancel a paid upload or tutor request; those complete on the server.
  function choose(id: string) { if (busy || uploading || attachmentUploading) return; if (selected && selected !== id) setAttachments([]); setSelected(id); setPage(1); setPageDraft('1'); setError(''); setDraft(''); setSidebar(false); setReader(false); }
  function changePage(next: number) { if (!book) return; const valid = Math.max(1, Math.min(book.pages, next)); setPage(valid); setPageDraft(String(valid)); }
  function openPage(next: number) { changePage(next); setReader(true); }
  async function upload(file?: File) {
    if (!file || bookUploadLock.current || busy || attachmentUploading) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) { setError('Choose a PDF file.'); return; }
    if (file.size > 100 * 1024 * 1024) { setError('This app accepts PDFs up to 100 MB. Split larger textbooks into chapters or volumes.'); return; }
    bookUploadLock.current = true; setUploading(true); setUploadProgress(0); setError('');
    try {
      const saved: Book = await uploadAsset(file, 'book', setUploadProgress);
      setBooks(all => [saved, ...all.filter(b => b.id !== saved.id)]); setSelected(saved.id); setPage(1); setPageDraft('1'); setReader(false);
    } catch (e) { setError(e instanceof Error ? e.message : 'Upload failed.'); }
    finally { bookUploadLock.current = false; setUploading(false); if (fileInput.current) fileInput.current.value = ''; }
  }
  async function remove(book: Book) {
    if (!window.confirm(`Remove “${title(book)}” and its PDF from the server? This cannot be undone.`)) return;
    try {
      await json<void>(`/api/books/${book.id}`, { method: 'DELETE' });
      setBooks(all => all.filter(b => b.id !== book.id));
      setThreads(all => { const next = { ...all }; delete next[book.id]; return next; });
      if (selected === book.id) choose('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not remove book.'); }
  }
  async function ask(override?: string) {
    const question = (override || draft).trim() || (attachments.length ? 'Explain these attached materials in the context of my textbook.' : '');
    if (!question || busy || uploading || attachmentUploading || !threadsLoaded || book?.status !== 'ready') return;
    const id = selected; const next = [...messages, { role: 'user' as const, content: question, attachments }];
    setThreads(all => ({ ...all, [id]: next })); setDraft(''); setBusy(true); setError('');
    try {
      let history = messages.slice(-12).map(m => ({ role: m.role, content: m.content.slice(0, 12000) }));
      while (history.reduce((n, m) => n + m.content.length, 0) > 42000) history = history.slice(1);
      const response = await fetch(`/api/books/${id}/tutor`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(390000), body: JSON.stringify({ question, style, page, history, model, attachmentIds: attachments.map(f => f.id) }) });
      const answer: Reply & { error?: string } = await response.json().catch(() => ({}));
      if (!response.ok || typeof answer.content !== 'string') throw new Error(answer.error || 'The tutor could not answer. Please try again.');
      setThreads(all => ({ ...all, [id]: [...next, { role: 'assistant' as const, content: answer.content, references: answer.references }] })); setAttachments([]);

    } catch (e) {
      setThreads(all => ({ ...all, [id]: messages })); setDraft(question);
      setError(e instanceof Error ? e.message : 'Could not reach the tutor.');
    } finally { setBusy(false); questionInput.current?.focus(); }
  }
  function markdown(text: string) {
    return <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children, ...props }) => {
      const match = href?.match(/^\/api\/books\/([a-f0-9-]{36})\/pdf#page=(\d+)$/);
      return match && match[1] === selected ? <button className="page-citation" onClick={() => openPage(Number(match[2]))}>{children}</button> : <a {...props} href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
    } }}>{text}</ReactMarkdown>;
  }
  const readyBooks = books.filter(b => b.status === 'ready');
  const nav = <WorkspaceModes active="study" onStudy={() => choose('')} onAgent={onAgent} onChat={onChat}/>;
  return <div className="app-shell study-app">
    {book && book.status !== 'ready' && <WorkspaceFileDrop disabled onFiles={() => {}}/>}
    <input ref={fileInput} type="file" accept="application/pdf,.pdf" className="sr-only" aria-label="Upload a PDF textbook" onChange={e => void upload(e.target.files?.[0])}/>
    {sidebar && <button className="scrim" aria-label="Close navigation" onClick={() => setSidebar(false)}/>}
    <aside className={`sidebar ${sidebar ? 'open' : ''}`}><Brand/><div className="study-edition">A LITTLE MORE UNDERSTANDING.</div>{nav}<div className="sidebar-label">YOUR BOOKS <span>{books.length}</span></div><button className="upload-sidebar" onClick={() => fileInput.current?.click()} disabled={uploading || busy || attachmentUploading}><Plus size={16}/>Add a textbook</button><nav className="book-navigation" aria-label="Your textbooks">{books.map((b, i) => <button key={b.id} className={selected === b.id ? 'active' : ''} onClick={() => choose(b.id)} disabled={busy || uploading}><span className={`mini-book cover-${i % 4}`}><BookOpen size={14}/></span><span>{title(b)}<small>{b.status === 'ready' ? `${b.pages} pages · Ready` : b.status === 'indexing' ? 'Preparing your book…' : 'Upload needs attention'}</small></span></button>)}{!books.length && <p className="empty-nav">Your next discovery starts<br/>with a good book.</p>}</nav><div className="sidebar-bottom"><div className="study-tip"><Lightbulb size={17}/><p>Ask “why” as often as you like.<br/>This is your space to learn.</p></div><div className="profile"><span className="avatar">Y</span><div>Your learning space<div className="muted">Books stored on your server</div></div></div></div></aside>
    <main><header><div className="header-left"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setSidebar(true)}><Menu size={20}/></button><span>Your workspace</span><ChevronRight size={13}/><strong>{book ? 'Study session' : 'Study library'}</strong></div><div className="header-actions"><span className="study-header-badge"><span/>YOUR PERSONAL TUTOR</span>{book?.status === 'ready' && <button className="reader-toggle" onClick={() => setReader(!reader)}><BookOpen size={15}/>{reader ? 'Hide book' : 'Open book'}</button>}</div></header>
    {connection && <div className="study-alert" role="alert">{connection}</div>}{error && <div className="study-alert error" role="alert"><span>{error}</span><button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}><X size={16}/></button></div>}{storageError && <div className="study-alert">Browser storage is full. This conversation may not be saved.</div>}
    {uploading && <div className="upload-progress" role="status"><LoaderCircle size={16} className="spin"/><span>{uploadProgress < 100 ? `Uploading your book · ${uploadProgress}%` : 'Upload received · preparing the book…'}</span><progress max={100} value={uploadProgress}/></div>}
    {!book ? <div className="library-scroll"><div className="library-attachments"><AttachmentPicker files={attachments} onChange={setAttachments} disabled={busy || uploading} onBusy={setAttachmentUploading} onDropBook={file => void upload(file)}/><p>Drop one PDF anywhere to add a textbook. Other files attach to your next study question; open a book to continue.</p></div><section className="library-hero"><div><div className="study-eyebrow"><span/>LEARN AT YOUR OWN PACE</div><h1>Big books.<br/><span>Little lightbulb moments.</span></h1><p>Turn your textbook into a conversation.<br/>Ask anything, find your rhythm, and make it make sense.</p><button className="primary-button" onClick={() => fileInput.current?.click()} disabled={uploading || busy || attachmentUploading}><Upload size={16}/>{books.length ? 'Add another textbook' : 'Upload your first book'}<ArrowUpRight size={16}/></button><div className="upload-caption">PDF · Up to 100 MB · 2,000 pages per book</div></div><div className="book-illustration" aria-hidden="true"><span className="illustration-dot one"/><span className="illustration-dot two"/><div className="illustration-book back"><span>ONE PAGE<br/>AT A TIME.</span><span>THE JOY OF LEARNING</span></div><div className="illustration-book front"><div>YOUR NEXT<br/>LIGHTBULB<br/>MOMENT.</div><div className="sun-icon">✳</div><span>A LITTLE CURIOSITY GOES A LONG WAY</span></div><div className="illustration-note"><Check size={13}/>A patient tutor, always here.</div></div></section>
      <section className="learning-benefits"><div><span className="benefit-icon lavender"><MessageCircle size={20}/></span><div><strong>Ask it your way</strong><p>Simple words or a deeper dive.</p></div></div><div><span className="benefit-icon peach"><Lightbulb size={20}/></span><div><strong>Make the hard parts click</strong><p>Examples, analogies, and small steps.</p></div></div><div><span className="benefit-icon sage"><BookOpen size={20}/></span><div><strong>Always find the page</strong><p>Go from an answer to its source.</p></div></div></section>
      <section className="library-section"><div className="library-section-heading"><div><div className="study-eyebrow">YOUR PERSONAL SHELF</div><h2>A good place to begin.</h2></div><label className="library-search"><Search size={15}/><input aria-label="Search your library" placeholder="Find a book…" value={filter} onChange={e => setFilter(e.target.value)}/></label></div><div className="book-grid">{books.filter(b => title(b).toLowerCase().includes(filter.toLowerCase())).map((b, i) => <article className="book-card" key={b.id}><button className="book-card-main" onClick={() => choose(b.id)} disabled={busy || uploading}><div className={`book-cover cover-${i % 4}`}><BookOpen size={23}/><strong>{title(b)}</strong><span>YOUR STUDY COMPANION</span></div><div className="book-card-info"><h3>{title(b)}</h3><p>{b.status === 'ready' ? `${b.pages.toLocaleString()} pages · ${size(b.bytes)}` : b.status === 'indexing' ? 'Preparing your book…' : 'Could not prepare PDF'}</p><span className={`book-state ${b.status}`}>{b.status === 'ready' ? <Check size={11}/> : b.status === 'indexing' ? <LoaderCircle className="spin" size={11}/> : <CircleAlert size={11}/>} {b.status === 'ready' ? 'Ready to explore' : b.status === 'indexing' ? 'Indexing' : 'Needs attention'}</span></div></button><button className="delete-book" disabled={busy || uploading || attachmentUploading || b.status === 'indexing'} aria-label={`Remove ${title(b)}`} onClick={() => void remove(b)}><Trash2 size={14}/></button></article>)}<button className="add-book-card" onClick={() => fileInput.current?.click()} disabled={uploading || busy || attachmentUploading}><span><Plus size={25}/></span><strong>{books.length ? 'There’s room for another.' : 'Your first book goes here.'}</strong><p>Drop a PDF into your learning journey.</p><span className="text-upload">Choose a PDF <ArrowUpRight size={14}/></span></button></div>{filter && !books.some(b => title(b).toLowerCase().includes(filter.toLowerCase())) && <p className="library-empty">No books match “{filter}”.</p>}</section><div className="library-footnote"><CircleAlert size={14}/><p>Text-based PDFs work best. Scanned books need OCR; diagrams and complex equations may need a written description. Relevant text is sent to OpenAI only when you ask a question or attach a book to an agent task.</p></div>
    </div> : book.status !== 'ready' ? <div className="book-processing"><div className="processing-icon">{book.status === 'indexing' ? <LoaderCircle className="spin" size={31}/> : <CircleAlert size={31}/>}</div><h1>{book.status === 'indexing' ? 'Getting to know your book.' : 'This book needs a little help.'}</h1><p>{title(book)}</p>{book.status === 'indexing' ? <><progress max={book.pages || 1} value={book.processedPages}/><span>{book.pages ? `${book.processedPages} of ${book.pages} PDF pages processed` : 'Opening the PDF…'}</span><p className="processing-note">You can return to the library while we prepare searchable text.<br/>Indexing runs locally and does not use your OpenAI credits.</p></> : <><div className="study-alert">{book.error}</div><button className="secondary-button" onClick={() => void remove(book)}>Remove this upload</button></>}<button className="text-button" onClick={() => choose('')}><ArrowLeft size={14}/>Back to your library</button></div> : <div className={`study-session ${reader ? 'with-reader' : ''}`}><section className="tutor-pane"><div className="session-heading"><button className="back-library" onClick={() => choose('')} disabled={busy || attachmentUploading}><ArrowLeft size={13}/>Library</button><h1>{title(book)}</h1><div><span><BookOpen size={12}/>{book.pages.toLocaleString()} PDF pages</span><button onClick={() => setSettings(!settings)} aria-expanded={settings}><Settings2 size={13}/>How I like to learn</button></div></div>
      {settings && <section className="teaching-settings"><label>Start with a style<select value={stylePreset} onChange={e => { const choice = e.target.value; setStylePreset(choice); setStyle(({ beginner: 'Explain like I am new to the subject. Use small steps, simple analogies, and one worked example.', deep: 'Give a rigorous, detailed explanation. State assumptions, define notation, derive results step by step, and discuss limitations.', socratic: 'Tutor me using one Socratic question at a time. Wait for my answer. Give hints before revealing the solution.', concise: 'Give concise explanations with key points and a short example. Avoid unnecessary detail.' } as Record<string, string>)[choice] || style); }}><option value="beginner">Keep it simple</option><option value="deep">Go deeper</option><option value="socratic">Help me work it out</option><option value="concise">Keep it concise</option></select></label><label>Make it yours<textarea value={style} maxLength={1000} onChange={e => setStyle(e.target.value)} rows={3}/></label><p>Your next answer will follow these preferences and your prompt.</p></section>}
      <div className="tutor-messages" aria-label="Textbook conversation">{!messages.length ? <div className="tutor-intro"><span className="tutor-intro-icon"><GraduationCap size={29}/></span><h2>Let’s make sense of it. Together.</h2><p>Your book is ready. Pick a starting point, or ask<br/>a question in your own words.</p><div className="tutor-starters">{starters.map(p => <button key={p.label} onClick={() => { setDraft(p.prompt); questionInput.current?.focus(); }}><p.icon size={18}/><span><strong>{p.label}</strong><small>{p.detail}</small></span><ChevronRight size={14}/></button>)}</div><button className="current-page-prompt" onClick={() => openPage(page)}><BookOpen size={13}/>Open PDF page {page}</button></div> : messages.map((m, i) => <article className={`tutor-message ${m.role}`} key={i}><div className="tutor-message-label">{m.role === 'user' ? <><span className="student-avatar">Y</span>You</> : <><span className="tutor-avatar">f.</span>Forma <span>Your study companion</span></>}</div><div className="markdown">{markdown(m.content)}</div>{m.attachments?.length ? <AttachmentList files={m.attachments}/> : null}{m.role === 'assistant' && m.references?.length ? <details className="passage-details"><summary><FileText size={12}/>{new Set(m.references.map(p => p.page)).size} source pages retrieved</summary>{m.references.map((p, n) => <div key={n}><button className="page-citation" onClick={() => openPage(p.page)}>PDF page {p.page}</button><p>{p.text.slice(0, 450)}{p.text.length > 450 ? '…' : ''}</p></div>)}</details> : null}</article>)}{busy && <div className="tutor-working" role="status"><LoaderCircle className="spin" size={16}/><div>Finding the right pages and working through it…<small>Longer explanations can take a minute.</small></div></div>}<div ref={bottom}/></div>
      <div className="tutor-composer-area"><AttachmentPicker files={attachments} onChange={setAttachments} disabled={busy || uploading || !threadsLoaded} onBusy={setAttachmentUploading}/>{!configured && <div className="study-alert">Add OPENAI_API_KEY to .env.local or Vercel settings to ask the tutor.</div>}<form className="tutor-composer" onSubmit={e => { e.preventDefault(); void ask(); }}><textarea ref={questionInput} aria-label="Ask about your textbook" placeholder="What would you like to understand?" value={draft} maxLength={4000} rows={2} disabled={busy} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(); } }}/><div><button type="button" className="context-page" onClick={() => openPage(page)}><BookOpen size={12}/>PDF page {page} in context</button><button className="tutor-send" aria-label="Ask tutor" disabled={busy || uploading || attachmentUploading || !threadsLoaded || (!draft.trim() && !attachments.length) || !configured || !!connection}>{busy ? <LoaderCircle className="spin" size={18}/> : <ArrowUp size={18}/>}</button></div></form><ModelPicker value={model} onChange={setModel} disabled={busy}/><p>Grounded in retrieved passages. Check important details against the book. · {model}</p></div>
    </section>{reader && <aside className="book-reader"><div className="reader-heading"><strong><BookOpen size={15}/>Your textbook</strong><button className="icon-button" aria-label="Close textbook reader" onClick={() => setReader(false)}><PanelRightClose size={17}/></button></div><div className="reader-controls"><button className="icon-button" aria-label="Previous PDF page" disabled={page <= 1} onClick={() => changePage(page - 1)}><ArrowLeft size={14}/></button><form onSubmit={e => { e.preventDefault(); const next = Number(pageDraft); if (Number.isInteger(next)) changePage(next); else setPageDraft(String(page)); }}><label>PDF page <input aria-label="PDF page number" type="number" min={1} max={book.pages} value={pageDraft} onChange={e => setPageDraft(e.target.value)}/> of {book.pages}</label><button className="reader-go">Go</button></form><button className="icon-button" aria-label="Next PDF page" disabled={page >= book.pages} onClick={() => changePage(page + 1)}><ArrowRight size={14}/></button></div><div className="reader-tabs"><button className={readerMode === 'pdf' ? 'active' : ''} onClick={() => setReaderMode('pdf')}>Original PDF</button><button className={readerMode === 'text' ? 'active' : ''} onClick={() => setReaderMode('text')}>Page text</button><a href={`/api/books/${selected}/pdf#page=${page}`} target="_blank" rel="noopener noreferrer" aria-label="Open PDF in a new tab"><ArrowUpRight size={14}/></a></div>{readerMode === 'pdf' ? <iframe key={`${selected}-${page}`} src={`/api/books/${selected}/pdf#page=${page}`} title={`${title(book)} — PDF page ${page}`} className="pdf-frame"/> : <pre className="page-text">{pageText}</pre>}<div className="reader-note">PDF page numbers may differ from printed page numbers.{book.warning && <details><summary>Extraction notes</summary><p>{book.warning}</p></details>}</div><button className="explain-page-button" disabled={busy} onClick={() => void ask(`Explain PDF page ${page} step by step. Define the important terms and work through a simple example. Cite the page and distinguish your own examples from the text.`)}><Sparkles size={14}/>Explain this page</button></aside>}</div>}
    </main>{sidebar && <button className="close-nav icon-button" aria-label="Close navigation" onClick={() => setSidebar(false)}><X/></button>}
  </div>;
}
