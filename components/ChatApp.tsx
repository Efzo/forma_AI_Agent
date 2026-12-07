import Brand from './Brand';
import { useContext, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import WorkspaceModes from './WorkspaceModes';
import WebSources from './WebSources';
import { LegacyBrowserHistory } from './WorkspaceAccess';
import { AttachmentPicker, AttachmentList, ModelPicker, useModel, type Attachment } from './WorkspaceInputs';
import { ArrowUp, Check, ChevronRight, Code2, Copy, Feather, Menu, MessageSquare, Plus, RotateCcw, Sparkles, Trash2, X, Globe2 } from 'lucide-react';

type Message = { role: 'user' | 'assistant'; content: string; attachments?: Attachment[]; model?: string; sources?: {title:string;url:string;accessedAt?:string}[]; web?: {enabled:boolean;searched:boolean;pagesRead:number;accessedAt:string} };
type Chat = { id: string; title: string; messages: Message[]; updated: number; model?: string; webSearch?: boolean };
type Status = { configured: boolean; model: string };
const STORAGE = 'forma.chats.v1';
const createChat = (): Chat => ({ id: crypto.randomUUID(), title: 'New conversation', messages: [], updated: Date.now() });
function loadChats(): Chat[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(STORAGE) || '[]');
    if (!Array.isArray(data)) return [];
    return data.filter((c): c is Chat => c && typeof c.id === 'string' && typeof c.title === 'string' &&
      typeof c.updated === 'number' && Array.isArray(c.messages) && c.messages.every((m: Message) =>
        m && ['user', 'assistant'].includes(m.role) && typeof m.content === 'string')).slice(0, 20);
  } catch { return []; }
}
const prompts = [
  { icon: Feather, label: 'Find the right words', text: 'Help me write a professional email. Ask me about the recipient, purpose, and tone first.', tag: 'WRITE' },
  { icon: Code2, label: 'Build something better', text: 'Explain how a Next.js app saves chat history in Postgres and stores uploaded files in private Blob storage, with a simple example.', tag: 'CODE' },
  { icon: Sparkles, label: 'Explore a new idea', text: 'Help me brainstorm an idea for a useful web app. Ask me about my interests and who I want to help.', tag: 'EXPLORE' },
];

function CopyButton({ content }: { content: string }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  return <button className="copy-button" onClick={async () => {
    try { await navigator.clipboard.writeText(content); setCopied(true); setFailed(false); setTimeout(() => setCopied(false), 1800); }
    catch { setFailed(true); }
  }} aria-label="Copy response">{copied ? <Check size={14}/> : <Copy size={14}/>}{copied ? 'Copied' : failed ? 'Select text to copy' : 'Copy'}</button>;
}

export default function ChatApp({ onAgent, onStudy }: { onAgent: () => void; onStudy: () => void }) {
  const legacyHistory = useContext(LegacyBrowserHistory);
  const [chats, setChats] = useState<Chat[]>(() => [createChat()]);
  const [active, setActive] = useState('');
  const [draft, setDraft] = useState('');
  const [status, setStatus] = useState<Status | null>(null);
  const [selectedModel, setSelectedModel] = useModel();
  const [webSearch, setWebSearch] = useState(true);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [storageError, setStorageError] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const chat = chats.find(c => c.id === active) || chats[0];
  const messages = chat.messages;

  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const legacy = legacyHistory ? loadChats().filter(c => c.messages.length) : [];
        if (legacy.length && !localStorage.getItem('forma.chats.imported.v2')) {
          const imported = await fetch('/api/chats/import', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify(legacy) });
          if (!imported.ok) throw Error('Could not import browser history. Your browser copy is retained.');
          localStorage.setItem('forma.chats.imported.v2','yes');
        }
        const response = await fetch('/api/chats'); const saved = await response.json();
        if (!response.ok) throw Error(saved.error || 'Could not load saved conversations.');
        if (alive) {
          const available: Chat[] = saved.length ? saved : [createChat()];
          let remembered = ''; try { remembered = sessionStorage.getItem('forma.active-chat') || ''; } catch { /* Optional browser preference. */ }
          const selected = available.find(c => c.id === remembered) || available[0];
          setChats(available); setActive(selected.id);
          if(selected.model) setSelectedModel(selected.model);
          setWebSearch(selected.webSearch ?? true); setLoaded(true);
        }
      } catch (e) { if(alive) setError(e instanceof Error ? e.message : 'Could not load conversations.'); }
    }
    void load(); return () => { alive = false; };
  }, [legacyHistory]);
  useEffect(() => {
    let alive = true;
    const refresh = () => fetch('/api/status').then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(s => { if (alive) setStatus(s); }).catch(() => { if (alive) setStatus(null); });
    void refresh(); const timer = setInterval(refresh, 15000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  useEffect(() => { if(!loaded || !legacyHistory) return; try { localStorage.setItem(STORAGE, JSON.stringify(chats)); setStorageError(false); } catch { setStorageError(true); } }, [chats, loaded, legacyHistory]);
  useEffect(() => { if(!loaded) return; try { sessionStorage.setItem('forma.active-chat', chat.id); } catch { /* Optional browser preference. */ } }, [chat.id, loaded]);
  useEffect(() => { bottom.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, busy, error]);
  useEffect(() => { if (input.current) { input.current.style.height = 'auto'; input.current.style.height = `${Math.min(input.current.scrollHeight, 180)}px`; } }, [draft]);

  function update(id: string, next: Message[]) {
    setChats(all => all.map(c => c.id === id ? { ...c, messages: next, title: next[0]?.content.slice(0, 48) || 'New conversation', updated: Date.now() } : c));
  }
  function newChat() {
    if (busy || uploading || !loaded) return;
    const empty = chats.find(c => !c.messages.length);
    const next = empty || createChat();
    if (!empty) setChats(all => [next, ...all]);
    setActive(next.id); setWebSearch(true); setAttachments([]); setDraft(''); setError(''); setSidebar(false); input.current?.focus();
  }
  async function send(retry = false) {
    if (busy || uploading || !loaded || (!retry && !draft.trim() && !attachments.length)) return;
    const next: Message[] = retry ? messages : [...messages, { role: 'user', content: draft.trim() || 'Analyze the attached files.', attachments }];
    const id = chat.id;
    update(id, next); setDraft(''); setError(''); setBusy(true);
    try {
      const response = await fetch('/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: id, messages: next.slice(-39).map(m=>({...m,content:m.content.slice(0,12000)})), model: selectedModel, webSearch }), signal: AbortSignal.timeout(270000) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || 'The request failed. Please try again.');
      if (typeof data.content !== 'string') throw Error('The server returned an unexpected response.');
      setAttachments([]);
      if(data.chat) setChats(all => all.map(c => c.id === id ? data.chat : c));
      else update(id, [...next, { role: 'assistant', content: data.content, model: data.model, sources: data.sources, web: data.web }]);
    } catch (e) { setError(e instanceof Error && e.name !== 'TypeError' ? e.message : 'Cannot reach the backend. Check that Next.js is running and the server is configured.'); }
    finally { setBusy(false); input.current?.focus(); }
  }
  const pending = messages.at(-1)?.role === 'user';

  return <div className="app-shell">
    {sidebar && <button className="scrim" aria-label="Close navigation" onClick={() => setSidebar(false)}/>}
    <aside className={sidebar ? 'sidebar open' : 'sidebar'}>
      <Brand/>
      <WorkspaceModes active="chat" onStudy={onStudy} onAgent={onAgent} onChat={() => {}}/>
      <button className="new-chat" onClick={newChat} disabled={busy || uploading || !loaded}><Plus size={17}/> New conversation <span>↗</span></button>
      <div className="sidebar-label">YOUR CONVERSATIONS <span>{chats.filter(c => c.messages.length).length}</span></div>
      <nav aria-label="Conversations">{[...chats].sort((a,b) => b.updated - a.updated).map(c => <div key={c.id} className={`chat-row ${c.id === chat.id ? 'selected' : ''}`}>
        <button disabled={busy || uploading || !loaded} onClick={() => { setActive(c.id); setWebSearch(c.webSearch ?? true); setAttachments([]); if(c.model) setSelectedModel(c.model); setError(''); setDraft(''); setSidebar(false); }}><MessageSquare size={15}/><span>{c.title}</span></button>
        <button className="delete" disabled={busy || uploading} aria-label={`Delete ${c.title}`} onClick={async () => {
          if (!window.confirm('Delete this saved conversation? Uploaded files remain until separately removed.')) return;
          const response = await fetch(`/api/chats/${c.id}`, { method: 'DELETE' });
          if(!response.ok) { setError('Could not delete this conversation.'); return; }
          setChats(all => { const rest = all.filter(x => x.id !== c.id); return rest.length ? rest : [createChat()]; }); setError('');
        }}><Trash2 size={13}/></button>
      </div>)}</nav>
      <div className="sidebar-bottom"><div className="local-badge"><span/> Personal workspace</div><p>Conversations are saved on your server.<br/>Messages are sent to OpenAI for replies.</p><div className="profile"><span className="avatar">Y</span><div>You<div className="muted">Your space to think</div></div></div></div>
    </aside>
    <main>
      <header className="quick-chat-header"><div className="header-left"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setSidebar(true)}><Menu size={20}/></button><span>Quick chat</span><ChevronRight size={13}/><strong className="quick-chat-title" title={chat.title}>{messages.length ? chat.title : 'New conversation'}</strong></div><div className="header-actions"><button className="mode-switch quick-chat-new" onClick={newChat} disabled={busy || uploading || !loaded}><Plus size={15}/>New conversation</button><ModelPicker value={selectedModel} onChange={setSelectedModel} disabled={busy || uploading}/></div></header>
      <div className={`conversation ${messages.length ? 'has-messages' : ''}`}>
        {!messages.length ? <section className="welcome"><div className="eyebrow"><span/> A FRESH SPACE FOR EACH TOPIC</div><h1>What’s next<br/><span>on your mind?</span></h1><p>Start a separate conversation for a different topic.<br className="desktop-break"/> Your previous chats stay available in the sidebar.</p><div className="prompt-grid">{prompts.map(p => <button key={p.tag} onClick={() => { setDraft(p.text); input.current?.focus(); }}><p.icon size={22} strokeWidth={1.5}/><span className="prompt-tag">{p.tag}</span><strong>{p.label}</strong><span className="prompt-footer">Let's get started <ChevronRight size={14}/></span></button>)}</div></section>
        : <section className="messages" aria-label="Conversation" aria-live="polite">{messages.map((m, i) => <article key={`${chat.id}-${i}`} className={`message ${m.role}`}><span className={`message-avatar ${m.role}`}>{m.role === 'user' ? 'Y' : 'f.'}</span><div className="message-body"><div className="message-name">{m.role === 'user' ? 'You' : 'Forma'}{m.role === 'assistant' && <span>{m.model || 'ASSISTANT'}</span>}</div>{m.role === 'assistant' ? <div className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: props => <a {...props} target="_blank" rel="noreferrer noopener"/> }}>{m.content}</ReactMarkdown><WebSources sources={m.sources} web={m.web}/><CopyButton content={m.content}/></div> : <><p className="user-text">{m.content}</p><AttachmentList files={m.attachments || []}/></>}</div></article>)}{busy && <div className="thinking" role="status"><span className="message-avatar assistant">f.</span><span>{webSearch ? 'Checking information and thinking' : 'Thinking'}<span className="thinking-dots">…</span></span></div>}<div ref={bottom}/></section>}
      </div>
      <div className="composer-area">
        {storageError && <p className="notice" role="alert">Browser storage is full or unavailable. This conversation may not be saved.</p>}
        {status && !status.configured && <div className="notice">Connect your API key in <code>.env.local</code> or Vercel project settings.</div>}
        {pending && !busy && !error && <div className="error"><span>This message has no reply yet.</span><button onClick={() => void send(true)}><RotateCcw size={14}/>Retry</button></div>}
        {error && <div className="error" role="alert"><span>{error}</span><button onClick={() => void send(true)} disabled={busy || uploading}><RotateCcw size={14}/>Retry</button></div>}
        <label className="web-access-toggle"><input type="checkbox" checked={webSearch} disabled={busy || uploading} onChange={e=>setWebSearch(e.target.checked)}/><Globe2 size={14}/>Web access {webSearch?'on':'off'}<small>{webSearch?'Searches and reads public pages when needed · API tool charges may apply':'Current details cannot be checked while off'}</small></label>
        <AttachmentPicker files={attachments} onChange={setAttachments} disabled={busy || pending || !loaded} onBusy={setUploading} onBook={onStudy}/>
        <form className="composer" onSubmit={e => { e.preventDefault(); void send(); }}><textarea ref={input} value={draft} maxLength={12000} rows={1} aria-label="Your message" placeholder={pending ? 'Retry the message above or start a new conversation' : 'What’s on your mind?'} disabled={busy || pending} onChange={e => setDraft(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!pending) void send(); } }}/><div className="composer-bottom"><span><span className="composer-mark">✳</span> A fresh perspective, on demand</span><button className="send" aria-label="Send message" disabled={busy || uploading || pending || !loaded || (!draft.trim() && !attachments.length)}><ArrowUp size={19}/></button></div></form>
        <div className="composer-note"><span>AI can make mistakes. Check important information.</span><span>Enter to send · Shift + Enter for a new line</span></div>
      </div>
    </main>
    {sidebar && <button className="close-nav icon-button" aria-label="Close navigation" onClick={() => setSidebar(false)}><X/></button>}
  </div>;
}
