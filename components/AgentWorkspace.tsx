import Brand from './Brand';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUpRight, Check, CheckCircle2, ChevronRight, Circle, CircleAlert, Clock3, Code2, Download, FileText, Globe2, Layers3, LoaderCircle, Menu, MessageSquare, Plus, RefreshCw, Search, Square, TerminalSquare, X } from 'lucide-react';
import './agent.css';
import WorkspaceModes from './WorkspaceModes';
import { AttachmentPicker, WorkspaceFileDrop, ModelPicker, useModel, type Attachment } from './WorkspaceInputs';

type Step = { title: string; status: string };
type Event = { time: string; kind: string; title: string; detail: string };
type Artifact = { name: string; bytes: number; inspected: boolean };
type Summary = { id: string; goal: string; status: string; createdAt: string; updatedAt: string; turns: number; artifactCount: number };
type Run = Omit<Summary, 'artifactCount'> & { model: string; attachmentIds?: string[]; webSearch: boolean; maxTurns: number; toolCalls: number; inputTokens: number; outputTokens: number; result: string; error: string; plan: Step[]; events: Event[]; artifacts: Artifact[]; sources: { title: string; url: string }[] };
type Status = { configured: boolean; model: string };
const terminal = (status: string) => !['queued', 'running'].includes(status);
const label = (status: string) => ({ queued: 'Queued', running: 'In progress', completed: 'Completed', failed: 'Failed', cancelled: 'Stopped', limited: 'Partial result', interrupted: 'Interrupted', needs_input: 'Needs input' }[status] || status);
const presets = [
  { icon: Search, tag: 'RESEARCH', title: 'From questions to answers', description: 'Research, compare, and deliver a sourced report.', prompt: 'Research three practical ways a small consulting business can find its first clients. Compare effort, cost, and likely tradeoffs using current sources. Create a concise research-report.md and a 30-day-action-plan.csv. Verify the files before finishing.' },
  { icon: Code2, tag: 'CREATE', title: 'From an idea to files', description: 'Generate code, documents, and useful deliverables.', prompt: 'Create a responsive personal budget tracker using plain HTML, CSS, and JavaScript in three separate files. Include income and expense tracking, monthly totals, and browser-local storage. Read back the generated files and review for consistency. Create a README.md with setup instructions and state what still needs runtime testing.' },
  { icon: Layers3, tag: 'ANALYZE', title: 'From numbers to a plan', description: 'Calculate, check assumptions, and make a plan.', prompt: 'Create a 12-month savings plan to save $12,000 starting with $1,500. Assume an additional $200 bonus in months 3, 6, 9 and 12, and no interest. Calculate the regular monthly contribution with the calculator, verify the total, and create savings-plan.csv and an explanation.md with the assumptions.' },
];

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}
function Markdown({ text }: { text: string }) {
  return <div className="markdown"><ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: props => <a {...props} target="_blank" rel="noopener noreferrer"/> }}>{text}</ReactMarkdown></div>;
}
function StateIcon({ status, size = 15 }: { status: string; size?: number }) {
  if (status === 'completed') return <CheckCircle2 size={size}/>;
  if (status === 'running' || status === 'in_progress') return <LoaderCircle className="spin" size={size}/>;
  if (['failed', 'blocked', 'limited', 'needs_input', 'interrupted'].includes(status)) return <CircleAlert size={size}/>;
  if (status === 'cancelled') return <Square size={size}/>;
  return <Circle size={size}/>;
}

export default function AgentWorkspace({ onChat, onStudy }: { onChat: () => void; onStudy: () => void }) {
  const [runs, setRuns] = useState<Summary[]>([]);
  const [selected, setSelected] = useState(() => { try { return sessionStorage.getItem('forma.active-run') || ''; } catch { return ''; } });
  const [run, setRun] = useState<Run | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [draft, setDraft] = useState('');
  const [selectedModel, setSelectedModel] = useModel();
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [webSearch, setWebSearch] = useState(true);
  const [maxTurns, setMaxTurns] = useState(12);
  const [books, setBooks] = useState<{id: string; title: string; status: string}[]>([]);
  const [bookId, setBookId] = useState(() => { try { return sessionStorage.getItem('forma.selected-book') || ''; } catch { return ''; } });
  const [error, setError] = useState('');
  const [connectionError, setConnectionError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [sidebar, setSidebar] = useState(false);
  const [tab, setTab] = useState<'result' | 'activity'>('activity');
  const [preview, setPreview] = useState<{ name: string; content: string } | null>(null);
  const [previewLoading, setPreviewLoading] = useState('');
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const previewRequest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const [list, health, detail, library] = await Promise.all([
          api<Summary[]>('/api/runs'), api<Status>('/api/status'),
          selected ? api<Run>(`/api/runs/${encodeURIComponent(selected)}`) : Promise.resolve(null),
          api<{id: string; title: string; status: string}[]>('/api/books'),
        ]);
        if (cancelled) return;
        setRuns(list); setStatus(health); setConnectionError('');
        setBooks(library.filter(b => b.status === 'ready'));
        if (detail) setRun(previous => {
          if (previous?.id === detail.id && !terminal(previous.status) && terminal(detail.status) && detail.result) setTab('result');
          return detail;
        });
      } catch (e) { if (!cancelled) setConnectionError(e instanceof Error ? e.message : 'Cannot reach the server.'); }
      finally { if (!cancelled) timer = setTimeout(poll, 2000); }
    }
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [selected]);
  useEffect(() => { try { sessionStorage.setItem('forma.active-run', selected); } catch { /* Optional selection memory. */ } }, [selected]);
  useEffect(() => { previewRequest.current++; setPreview(null); setPreviewLoading(''); }, [selected]);
  useEffect(() => { if (input.current) { input.current.style.height = 'auto'; input.current.style.height = `${Math.min(input.current.scrollHeight, 240)}px`; } }, [draft]);
  useEffect(() => {
    if (!preview) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setPreview(null); };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [preview]);

  function choose(id: string) { if (uploading || submitting) return; setSelected(id); setRun(null); setError(''); setTab('activity'); setSidebar(false); }
  function newTask() { if (uploading || submitting) return; choose(''); setDraft(''); setAttachments([]); input.current?.focus(); }
  async function start() {
    if (!draft.trim() || submitting || uploading) return;
    setSubmitting(true); setError('');
    try {
      const next = await api<Run>('/api/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ goal: draft.trim(), model: selectedModel, attachmentIds: attachments.map(a=>a.id), webSearch, maxTurns, bookId: books.some(b => b.id === bookId) ? bookId : null }) });
      setSelected(next.id); setRun(next); setDraft(''); setAttachments([]); setTab('activity'); setSidebar(false);
      setRuns(all => [{ ...next, artifactCount: next.artifacts.length }, ...all.filter(r => r.id !== next.id)]);
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not start task.'); }
    finally { setSubmitting(false); }
  }
  async function stop() {
    if (!run || stopping) return;
    setStopping(true); setError('');
    try { setRun(await api<Run>(`/api/runs/${run.id}/cancel`, { method: 'POST' })); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not stop task.'); }
    finally { setStopping(false); }
  }
  async function inspect(file: Artifact) {
    if (!run) return;
    const request = ++previewRequest.current;
    setPreviewLoading(file.name); setError('');
    try {
      const response = await fetch(`/api/runs/${run.id}/artifacts/${encodeURIComponent(file.name)}`, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw new Error('Could not open artifact.');
      const content = await response.text();
      if (previewRequest.current === request) setPreview({ name: file.name, content });
    } catch (e) { if (previewRequest.current === request) setError(e instanceof Error ? e.message : 'Could not preview file.'); }
    finally { if (previewRequest.current === request) setPreviewLoading(''); }
  }
  const active = run && !terminal(run.status);
  const activeCount = runs.filter(r => !terminal(r.status)).length;
  const finishedSteps = run?.plan.filter(s => s.status === 'completed').length || 0;

  return <div className="app-shell agent-app">
    {selected && <WorkspaceFileDrop disabled onFiles={() => {}} blockedMessage="Choose New task to attach files to another task"/>}
    {sidebar && <button className="scrim" aria-label="Close navigation" onClick={() => setSidebar(false)}/>}
    <aside className={`sidebar ${sidebar ? 'open' : ''}`}>
      <Brand/>
      <div className="agent-edition">AGENT WORKSPACE</div>
      <WorkspaceModes active="agent" onStudy={onStudy} onAgent={() => {}} onChat={onChat}/>
      <button className="new-chat" disabled={uploading || submitting} onClick={newTask}><Plus size={16}/> New task <span>↗</span></button>
      <div className="sidebar-label">YOUR TASKS <span>{runs.length}</span></div>
      <nav aria-label="Agent tasks">{runs.map(task => <div className={`chat-row ${selected === task.id ? 'selected' : ''}`} key={task.id}><button disabled={uploading || submitting} onClick={() => choose(task.id)}><StateIcon status={task.status}/><span>{task.goal}</span></button></div>)}{!runs.length && <p className="empty-nav">Your tasks will appear here.</p>}</nav>
      <div className="sidebar-bottom"><div className="local-badge"><span/> {activeCount ? `${activeCount} task${activeCount > 1 ? 's' : ''} running` : 'Ready when you are'}</div><p>Task records and files stay on this server.<br/>Prompts and tool results go to OpenAI.</p><button className="chat-mode-button" onClick={onChat}><MessageSquare size={15}/> Switch to chat <ChevronRight size={14}/></button><div className="profile"><span className="avatar">Y</span><div>Personal workspace<div className="muted">Local access · autonomous tools</div></div></div></div>
    </aside>
    <main>
      <header><div className="header-left"><button className="mobile-menu icon-button" aria-label="Open navigation" onClick={() => setSidebar(true)}><Menu size={19}/></button><span>Workspace</span><ChevronRight size={13}/><strong>{selected ? 'Task execution' : 'New task'}</strong></div><div className="header-actions"><span className="agent-label">AGENT MODE</span><ModelPicker value={selectedModel} onChange={setSelectedModel} disabled={submitting || !!active}/></div></header>
      {connectionError && <div className="connection-notice" role="alert">Connection issue: {connectionError} Checking again automatically. Check that Next.js is running and storage is configured.</div>}
      {error && <div className="connection-notice error" role="alert">{error}<button aria-label="Dismiss error" onClick={() => setError('')}><X size={14}/></button></div>}
      {!selected ? <div className="agent-start-scroll"><section className="agent-welcome">
        <div className="eyebrow"><span/> THINK. ACT. DELIVER.</div>
        <h1>Give it a goal.<br/><span>Get the work done.</span></h1>
        <p>An agent that plans its steps, chooses its tools, and creates<br className="desktop-break"/> something you can use. You stay in control.</p>
        <div className="capability-strip"><span><Globe2 size={13}/> Research</span><span><TerminalSquare size={13}/> Calculate</span><span><FileText size={13}/> Create files</span><span><CheckCircle2 size={13}/> Inspect results</span></div>
        {status && !status.configured && <div className="notice">Add your API key to <code>.env.local</code> or Vercel settings to start a task.</div>}
        <label className="agent-book-select">Textbook context<select value={books.some(b => b.id === bookId) ? bookId : ''} onChange={e => setBookId(e.target.value)}><option value="">No textbook attached</option>{books.map(b => <option value={b.id} key={b.id}>{b.title}</option>)}</select></label>
        <AttachmentPicker files={attachments} onChange={setAttachments} disabled={submitting} onBusy={setUploading} onBook={onStudy}/>
        <form className="agent-composer" onSubmit={e => { e.preventDefault(); void start(); }}>
          <label className="sr-only" htmlFor="task-goal">Task goal</label><textarea id="task-goal" ref={input} value={draft} onChange={e => setDraft(e.target.value)} placeholder="Describe the outcome you want. Add context, constraints, and deliverables…" rows={3} maxLength={12000} disabled={submitting}/>
          <div className="agent-composer-options"><label className={`search-toggle ${webSearch ? 'enabled' : ''}`}><input type="checkbox" checked={webSearch} onChange={e => setWebSearch(e.target.checked)}/><Globe2 size={14}/> Web access</label><label className="turn-budget">Run budget<select aria-label="Model turn budget" value={maxTurns} onChange={e => setMaxTurns(Number(e.target.value))}><option value={6}>6 turns</option><option value={12}>12 turns</option><option value={20}>20 turns</option></select></label><button className="start-task" disabled={submitting || uploading || !draft.trim() || !status?.configured || !!connectionError}>{submitting ? <LoaderCircle className="spin" size={15}/> : <ArrowUpRight size={16}/>} {submitting ? 'Starting…' : 'Start task'}</button></div>
        </form>
        <p className="task-budget-note">Public URLs are read directly. The main agent can search the web, follow page links, and consult researcher, analyst, and reviewer agents. Runs can make multiple paid API calls. Web research adds tool charges. Stop a run at any time.</p>
        <div className="prompt-grid agent-presets">{presets.map(p => <button key={p.tag} onClick={() => { setDraft(p.prompt); input.current?.focus(); }}><p.icon size={21} strokeWidth={1.5}/><span className="prompt-tag">{p.tag}</span><strong>{p.title}</strong><p>{p.description}</p><span className="prompt-footer">Try this task <ArrowUpRight size={14}/></span></button>)}</div>
        <div className="scope-note"><CircleAlert size={14}/><p>Autonomous within its tools. It can research and create text/code files. It cannot execute code, send messages, make purchases, deploy software, or change accounts.</p></div>
      </section></div> : !run ? <div className="loading-run" role="status"><LoaderCircle className="spin" size={20}/> Loading task…<button className="mode-switch" onClick={newTask}>New task</button></div> : <div className="run-scroll">
        <section className="run-heading"><div className="run-kicker"><span className={`run-status ${run.status}`}><StateIcon status={run.status}/>{label(run.status)}</span><span>{new Date(run.createdAt).toLocaleString()}</span></div><h1>{run.goal}</h1><div className="run-metadata"><span>{run.model}</span><span>{run.turns}/{run.maxTurns} model turns</span><span>{run.toolCalls}/40 tool calls</span><span>{run.webSearch ? 'Web enabled' : 'Web disabled'}</span></div><div className="run-controls">{active ? <button className="stop-task" onClick={() => void stop()} disabled={stopping}><Square size={12}/>{stopping ? 'Stopping…' : 'Stop task'}</button> : <button className="mode-switch" onClick={() => { newTask(); setDraft(run.goal); setSelectedModel(run.model); setWebSearch(run.webSearch); setMaxTurns(run.maxTurns); }}><RefreshCw size={13}/> Run again</button>}<button className="mode-switch" onClick={() => { newTask(); setDraft(`Follow up on this task: ${run.goal}\n\nPrevious result:\n${run.result.slice(0, 6000)}\n\nNext goal: `); }}>Follow-up task <ArrowUpRight size={13}/></button></div></section>
        {run.attachmentIds && <div className="run-input-files">{run.attachmentIds.map(id=><a key={id} href={`/api/attachments/${id}`}>Attached file ↗</a>)}</div>}
        {run.error && <div className="notice run-notice" role="alert">{run.error}</div>}
        {run.status === 'cancelled' && <div className="notice run-notice">Stopped. No further tools will run. A request already sent to OpenAI may still finish and incur charges.</div>}
        <div className="run-grid"><div className="run-main"><div className="run-tabs" role="tablist" aria-label="Task details"><button id="activity-tab" role="tab" aria-selected={tab === 'activity'} aria-controls="task-panel" onClick={() => setTab('activity')}>Activity <span>{run.events.length}</span></button><button id="result-tab" role="tab" aria-selected={tab === 'result'} aria-controls="task-panel" onClick={() => setTab('result')}>Result{run.result && <Check size={13}/>}</button></div>
          <div id="task-panel" role="tabpanel" aria-labelledby={`${tab}-tab`}>{tab === 'result' ? run.result ? <div className="result-panel"><div className="result-toolbar"><span>Agent result</span><button className="mode-switch" onClick={async () => { try { await navigator.clipboard.writeText(run.result); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setError('Clipboard unavailable. Select the result text to copy it.'); } }}><CopyIcon copied={copied}/>{copied ? 'Copied' : 'Copy result'}</button></div><Markdown text={run.result}/></div> : <div className="empty-panel"><FileText size={27}/><h3>{active ? 'The agent is working on your result.' : 'No final result was produced.'}</h3><p>{active ? 'Follow the Activity tab to see completed actions.' : 'Review activity and any saved files for partial work.'}</p></div> : <div className="activity-panel"><div className="activity-intro"><span className={active ? 'live-dot' : 'idle-dot'}/>{active ? 'Executing on the server. You can leave this page and return.' : 'Execution history'}<span>Actions and results</span></div><ol className="event-list">{run.events.map((event, i) => <li key={i} className={event.kind}><span className="event-node">{event.kind === 'tool' ? <Check size={12}/> : event.kind === 'error' || event.kind === 'tool_error' ? <CircleAlert size={12}/> : <Circle size={9}/>}</span><div><div className="event-title">{event.title}<time>{new Date(event.time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time></div>{event.detail && <p>{event.detail}</p>}</div></li>)}</ol>{active && <div className="agent-working"><LoaderCircle className="spin" size={14}/>Agent is working…</div>}</div>}</div>
        </div><aside className="run-details"><section className="detail-card"><div className="detail-card-heading"><h2>Execution plan</h2><span>{finishedSteps}/{run.plan.length}</span></div>{run.plan.length ? <ol className="plan-list">{run.plan.map((step, i) => <li key={i} className={step.status}><StateIcon status={step.status}/><div>{step.title}<span>{step.status.replace('_', ' ')}</span></div></li>)}</ol> : <p className="detail-empty">The agent will outline its steps before taking action.</p>}</section>
        <section className="detail-card"><div className="detail-card-heading"><h2>Deliverables</h2><span>{run.artifacts.length}</span></div>{run.artifacts.length ? <div className="artifact-list">{run.artifacts.map(file => <div className="artifact" key={file.name}><button onClick={() => void inspect(file)} disabled={!!previewLoading}><FileText size={18}/><span>{file.name}<small>{file.bytes < 1024 ? `${file.bytes} B` : `${(file.bytes / 1024).toFixed(1)} KB`} · {previewLoading === file.name ? 'Opening…' : file.inspected ? 'Inspected · Preview' : 'Preview'}</small></span></button><a href={`/api/runs/${run.id}/artifacts/${encodeURIComponent(file.name)}`} download={file.name} aria-label={`Download ${file.name}`}><Download size={15}/></a></div>)}</div> : <p className="detail-empty">Files created by the agent will appear here.</p>}</section>
        {run.sources?.length > 0 && <section className="detail-card"><div className="detail-card-heading"><h2>Web sources</h2><span>{run.sources.length}</span></div><ul className="source-list">{run.sources.map(source => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}<ArrowUpRight size={11}/></a></li>)}</ul></section>}
        <section className="detail-card usage-card"><div className="detail-card-heading"><h2>Usage & limits</h2><Clock3 size={14}/></div><dl><div><dt>Input tokens</dt><dd>{run.inputTokens.toLocaleString()}</dd></div><div><dt>Output tokens</dt><dd>{run.outputTokens.toLocaleString()}</dd></div><div><dt>Time limit</dt><dd>10 minutes</dd></div><div><dt>File limit</dt><dd>12 files · 50k chars each</dd></div></dl><p>Token counts reflect returned API responses. Check OpenAI usage for actual charges.</p></section>
        </aside></div><div className="run-footer">Check important facts and generated code before using them.</div>
      </div>}
    </main>
    {sidebar && <button className="close-nav icon-button" aria-label="Close navigation" onClick={() => setSidebar(false)}><X/></button>}
    {preview && <div className="artifact-modal-backdrop" onClick={() => setPreview(null)}><section className="artifact-modal" role="dialog" aria-modal="true" aria-label={`Preview ${preview.name}`} onClick={e => e.stopPropagation()}><div className="artifact-modal-header"><strong>{preview.name}</strong><span>Text preview</span><button autoFocus className="icon-button" aria-label="Close preview" onClick={() => setPreview(null)}><X size={20}/></button></div><pre tabIndex={0}>{preview.content}</pre><p>Generated source is displayed as text and is not executed.</p></section></div>}
  </div>;
}

function CopyIcon({ copied }: { copied: boolean }) { return copied ? <Check size={13}/> : <FileText size={13}/>; }
