'use client';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowLeft, ArrowRight, ArrowUp, BookOpen, Check, FileText, LoaderCircle, Maximize2, Minimize2, Menu, Plus, SlidersHorizontal, X } from 'lucide-react';
import LearningPreferences from './LearningPreferences';
import { AttachmentList, AttachmentPicker, ModelPicker, useModel, type Attachment } from './WorkspaceInputs';
import type { Book, Message, Passage } from '../lib/types';
import type { StudyPosition, StudyThread } from '../lib/study';

type ThreadSummary = Omit<StudyThread, 'messages'> & { messageCount: number };
type Question = { id: string; question: string; choices: string[]; sourcePages: number[]; correctIndex?: number; explanation?: string; attempts: { choice: number; correct: boolean; at: number }[] };
type Quiz = { id: string; title: string; threadId: string; questions: Question[]; createdAt: number };
async function request<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(method === 'GET' ? 20000 : 390000) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(data.error || 'The study workspace could not complete this request.');
  return data;
}

export default function StudySession({ book, configured, onLibrary, onOpenNavigation, initialAttachments = [], onAttachmentsConsumed, onBlockNavigation }: { book: Book; configured: boolean; onLibrary: () => void; onOpenNavigation: () => void; initialAttachments?: Attachment[]; onAttachmentsConsumed?: () => void; onBlockNavigation?: (blocked: boolean) => void }) {
  const base = `/api/books/${book.id}`;
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [thread, setThread] = useState<StudyThread | null>(null);
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [tab, setTab] = useState<'discuss' | 'notes' | 'practice'>('discuss');
  const [draft, setDraft] = useState(''), [filter, setFilter] = useState('');
  const [focusReading, setFocusReading] = useState(false), [topicOptions, setTopicOptions] = useState(false);
  const lastResponse = useRef<HTMLElement>(null);
  const [attachments, setAttachments] = useState<Attachment[]>(initialAttachments);
  const [uploading, setUploading] = useState(false), [busy, setBusy] = useState(false), [loading, setLoading] = useState(true);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [model, setModel] = useModel();
  const [page, setPage] = useState(1), [sourcePage, setSourcePage] = useState(1), [pageDraft, setPageDraft] = useState('1');
  const [reader, setReader] = useState(false), [readerMode, setReaderMode] = useState<'pdf' | 'text'>('pdf'), [pageText, setPageText] = useState('');
  const [style, setStyle] = useState('Explain simply, step by step. Use a worked example and check my understanding.');
  const [editor, setEditor] = useState<'new' | 'edit' | null>(null);
  const [title, setTitle] = useState(''), [chapter, setChapter] = useState(''), [start, setStart] = useState('1'), [end, setEnd] = useState(String(book.pages));
  const [summary, setSummary] = useState(''), [questions, setQuestions] = useState(''), [notesDirty, setNotesDirty] = useState(false);
  const [practiceView, setPracticeView] = useState<'topic' | 'review'>('topic'), [count, setCount] = useState(3), [answering, setAnswering] = useState('');
  const bottom = useRef<HTMLDivElement>(null), input = useRef<HTMLTextAreaElement>(null), sequence = useRef(0);
  const operation = useRef(false);
  const blocked = busy || uploading || loading;

  function applyThread(value: StudyThread, resumePage?: number, preserveAttachments = false) {
    setThread(value); setSummary(value.study.summary); setQuestions(value.study.openQuestions.join('\n')); setNotesDirty(false);
    const n = Math.max(value.study.startPage, Math.min(resumePage || value.study.lastPage, value.study.endPage));
    setPage(n); setSourcePage(n); setPageDraft(String(n)); if (!preserveAttachments) setAttachments([]); setDraft('');
    if (value.model) setModel(value.model);
  }
  useEffect(() => {
    let alive = true; const current = ++sequence.current;
    setLoading(true);
    void Promise.all([request<ThreadSummary[]>(`${base}/threads`), request<StudyPosition | null>(`${base}/position`), request<Quiz[]>(`${base}/quizzes`)]).then(async ([list, position, savedQuizzes]) => {
      const id = list.some(t => t.id === position?.threadId) ? position!.threadId : book.id;
      const selected = await request<StudyThread>(`${base}/threads/${id}`);
      if (alive && sequence.current === current) { setThreads(list); setQuizzes(savedQuizzes); applyThread(selected, position?.threadId === id ? position.page : undefined, true); onAttachmentsConsumed?.(); }
    }).catch(e => { if (alive) setError(e.message); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; sequence.current++; };
  // Each book mounts a fresh session; model and notes changes must not reload it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, book.id]);
  useEffect(() => { if (tab !== 'discuss') return; if (thread?.messages.at(-1)?.role === 'assistant') lastResponse.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); else bottom.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [thread?.id, thread?.messages.length, tab]);
  useEffect(() => { if (tab !== 'discuss') setFocusReading(false); }, [tab]);
  useEffect(() => { if (!focusReading) return; const close = (e: KeyboardEvent) => { if (e.key === 'Escape') setFocusReading(false); }; window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close); }, [focusReading]);
  useEffect(() => { if (tab !== 'discuss' || !input.current) return; input.current.style.height = 'auto'; input.current.style.height = `${Math.min(input.current.scrollHeight, 96)}px`; }, [draft, tab]);
  useEffect(() => {
    if (!thread || loading) return;
    const timer = setTimeout(() => { void request(`${base}/position`, 'PATCH', { threadId: thread.id, page }).catch(e => setError(`Could not save your place: ${e.message}`)); }, 600);
    return () => clearTimeout(timer);
  }, [base, thread?.id, page, loading]);
  useEffect(() => {
    if (!reader || readerMode !== 'text') return;
    let alive = true; setPageText('Loading source text…');
    void request<Passage>(`${base}/pages/${sourcePage}`).then(p => { if (alive) setPageText(p.text || 'This page has no extractable text. Inspect the PDF or attach a screenshot.'); }).catch(e => { if (alive) setPageText(e.message); });
    return () => { alive = false; };
  }, [base, sourcePage, reader, readerMode]);
  useEffect(() => { onBlockNavigation?.(blocked || notesDirty); return () => onBlockNavigation?.(false); }, [blocked, notesDirty, onBlockNavigation]);
  useEffect(() => { if (!notesDirty) return; const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; }; window.addEventListener('beforeunload', warn); return () => window.removeEventListener('beforeunload', warn); }, [notesDirty]);
  function canLeave() {
    if (notesDirty) { setError('Save your learning notes before switching conversations or leaving the book.'); return false; }
    return !blocked;
  }
  async function selectThread(id: string) {
    if (!canLeave() || id === thread?.id) return;
    const current = ++sequence.current; setLoading(true); setError(''); setNotice('');
    try { const value = await request<StudyThread>(`${base}/threads/${id}`); if (sequence.current === current) { applyThread(value); setEditor(null); setTopicOptions(false); setFilter(''); } }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open the conversation.'); }
    finally { if (sequence.current === current) setLoading(false); }
  }
  async function work(action: () => Promise<void>) {
    if (operation.current || uploading) return;
    operation.current = true; setBusy(true); setError(''); setNotice('');
    try { await action(); } catch (e) { setError(e instanceof Error ? e.message : 'The request failed.'); }
    finally { operation.current = false; setBusy(false); }
  }
  async function refreshThreads() { setThreads(await request<ThreadSummary[]>(`${base}/threads`)); }
  function openPage(n: number) {
    setFocusReading(false);
    const valid = Math.max(1, Math.min(book.pages, n)); setSourcePage(valid); setPageDraft(String(valid)); setReader(true);
    if (thread && valid >= thread.study.startPage && valid <= thread.study.endPage) setPage(valid);
  }
  function openEditor(kind: 'new' | 'edit') {
    if (!canLeave()) return;
    setEditor(kind); setTitle(kind === 'edit' ? thread?.title || '' : ''); setChapter(kind === 'edit' ? thread?.study.chapter || '' : '');
    setStart(String(kind === 'edit' ? thread?.study.startPage || 1 : page)); setEnd(String(kind === 'edit' ? thread?.study.endPage || book.pages : book.pages));
  }
  async function saveTopic() {
    const body = { title: title.trim(), chapter: chapter.trim(), startPage: Number(start), endPage: Number(end) };
    if (!body.title || !Number.isInteger(body.startPage) || !Number.isInteger(body.endPage) || body.startPage < 1 || body.endPage > book.pages || body.startPage > body.endPage) { setError('Give the conversation a name and a valid PDF page range.'); return; }
    await work(async () => { const value = await request<StudyThread>(`${base}/threads${editor === 'edit' ? `/${thread!.id}` : ''}`, editor === 'edit' ? 'PATCH' : 'POST', body); applyThread(value); setEditor(null); setTopicOptions(false); setFilter(''); setTab('discuss'); await refreshThreads(); });
  }
  async function ask(text?: string) {
    if (!thread || blocked || notesDirty) { if (notesDirty) setError('Save your learning notes before asking so the tutor can use them.'); return; }
    const question = (text || draft).trim() || (attachments.length ? 'Explain these attached materials in the context of this topic.' : ''); if (!question) return;
    await work(async () => {
      const result = await request<{ content: string; references: Passage[]; grounding: Message['grounding']; model: string }>(`${base}/tutor`, 'POST', { threadId: thread.id, question, page, style, model, attachmentIds: attachments.map(f => f.id) });
      setThread(current => current ? { ...current, messages: [...current.messages, { role: 'user', content: question, attachments }, { role: 'assistant', content: result.content, references: result.references, grounding: result.grounding, model: result.model }] } : current);
      setDraft(''); setAttachments([]); await refreshThreads(); input.current?.focus();
    });
  }
  async function saveNotes() {
    if (!thread) return;
    await work(async () => { const value = await request<StudyThread>(`${base}/threads/${thread.id}`, 'PATCH', { summary, openQuestions: questions.split('\n').map(q => q.trim()).filter(Boolean) }); setThread(value); setNotesDirty(false); setNotice('Learning notes saved. The tutor will use them in future replies.'); await refreshThreads(); });
  }
  async function recap() {
    if (!thread || (notesDirty && !window.confirm('Replace unsaved notes with a generated recap?'))) return;
    await work(async () => { const value = await request<StudyThread>(`${base}/threads/${thread.id}/recap`, 'POST', { model }); setThread(value); setSummary(value.study.summary); setQuestions(value.study.openQuestions.join('\n')); setNotesDirty(false); setNotice('Recap saved. Review and edit it to reflect what you understand.'); await refreshThreads(); });
  }
  async function generateQuiz() {
    if (!thread) return;
    await work(async () => { const value = await request<Quiz>(`${base}/quizzes`, 'POST', { threadId: thread.id, count, model }); setQuizzes(all => [value, ...all]); setPracticeView('topic'); setNotice('Practice ready. Answers are revealed after you choose.'); });
  }
  async function answer(quizId: string, questionId: string, choice: number) {
    if (answering || blocked) return; setAnswering(questionId); setError('');
    try { const value = await request<Quiz>(`${base}/quizzes/${quizId}/answers`, 'POST', { questionId, choice }); setQuizzes(all => all.map(q => q.id === value.id ? value : q)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not save your answer.'); }
    finally { setAnswering(''); }
  }
  function markdown(content: string) {
    return <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ a: ({ href, children, ...props }) => {
      const m = href?.match(/^\/api\/books\/([a-f0-9-]{36})\/pdf#page=(\d+)$/);
      return m && m[1] === book.id ? <button className="page-citation" onClick={() => openPage(Number(m[2]))}>{children}</button> : <a {...props} href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
    } }}>{content}</ReactMarkdown>;
  }
  const review = quizzes.flatMap(q => q.questions.filter(question => question.attempts.length && !question.attempts.at(-1)!.correct).map(question => ({ quiz: q, question })));
  const topicQuizzes = quizzes.filter(q => q.threadId === thread?.id);
  const visibleQuestions = practiceView === 'review' ? review : topicQuizzes.flatMap(q => q.questions.map(question => ({ quiz: q, question })));
  if (loading && !thread) return <div className="study-loading" role="status"><LoaderCircle className="spin" size={22}/>Opening your learning workspace…{error && <p role="alert">{error}</p>}<button className="secondary-button" onClick={onLibrary}>Back to library</button></div>;
  if (!thread) return <div className="study-loading"><p role="alert">{error || 'Could not open the book.'}</p><button onClick={onLibrary}>Back to library</button></div>;
  return <div className={`study-session ${reader ? 'with-reader' : ''} ${focusReading ? 'focus-reading' : ''}`}>
    <section className="tutor-pane organized-study">
      {focusReading && <div className="focus-reading-bar"><div><span>READING VIEW</span><strong>{thread.title}</strong></div><button className="secondary-button" onClick={() => setFocusReading(false)}><Minimize2 size={14}/>Back to workspace</button></div>}
      <div className="study-session-top">
        <div className="study-session-navigation">
          <div className="study-session-title">
            <button type="button" className="mobile-menu icon-button" aria-label="Open navigation" onClick={onOpenNavigation}><Menu size={20}/></button>
            <button type="button" className="back-library" aria-label="Back to study library" title="Back to study library" disabled={blocked} onClick={() => { if (canLeave()) onLibrary(); }}><ArrowLeft size={16}/></button>
            <h1 title={book.title}>{book.title.replace(/\.pdf$/i, '')}</h1>
          </div>
          <div className="study-reading-actions">
            <button type="button" className="reader-toggle" aria-label={reader ? 'Hide source' : 'Read book'} title={reader ? 'Hide source' : 'Read book'} onClick={() => reader ? setReader(false) : openPage(page)}><BookOpen size={15}/><span>{reader ? 'Hide source' : 'Read book'}</span></button>
            {tab === 'discuss' && <button type="button" className="expand-discussion" aria-label="Expand discussion" title="Expand discussion" onClick={() => setFocusReading(true)}><Maximize2 size={15}/><span>Expand discussion</span></button>}
          </div>
        </div>
        <div className="study-conversation-toolbar">
          <div className="topic-selector">
            <select aria-label="Study conversation" value={thread.id} disabled={blocked} onChange={e => void selectThread(e.target.value)}>
              {threads.filter(t => t.id === thread.id || `${t.title} ${t.study.chapter}`.toLowerCase().includes(filter.trim().toLowerCase())).map(t => <option value={t.id} key={t.id}>{t.study.completed ? '✓ ' : ''}{t.title}{t.study.chapter ? ` · ${t.study.chapter}` : ''}</option>)}
            </select>
            <button type="button" className="secondary-button" aria-label="New conversation" title="New conversation" disabled={blocked} onClick={() => openEditor('new')}><Plus size={15}/></button>
            <button type="button" className="secondary-button" aria-label="Topic options" title="Topic options" aria-expanded={topicOptions} onClick={() => { setTopicOptions(!topicOptions); if (topicOptions) setFilter(''); }}><SlidersHorizontal size={14}/></button>
          </div>
          <div className="study-tabs" role="tablist" aria-label="Study activities">{(['discuss','notes','practice'] as const).map(t => <button key={t} role="tab" aria-selected={tab===t} aria-controls={`study-${t}`} id={`tab-${t}`} onClick={() => setTab(t)}>{t==='discuss'?'Discuss':t==='notes'?'Learning notes':'Practice & review'}{t==='practice'&&review.length>0&&<span>{review.length}</span>}</button>)}</div>
        </div>
        {topicOptions && <div className="topic-options">
          <label>Search topics<input type="search" value={filter} onChange={e => setFilter(e.target.value)} placeholder="Find a chapter or topic"/></label>
          <div className="topic-context"><span>{thread.study.chapter || 'General study'} · PDF pages {thread.study.startPage}–{thread.study.endPage}</span><span>Resume at page {page}</span><button type="button" disabled={blocked} onClick={() => openEditor('edit')}>Edit topic</button></div>
        </div>}
        {editor && <form className="topic-editor" onSubmit={e => { e.preventDefault(); void saveTopic(); }}><h2>{editor === 'new' ? 'New chapter or topic' : 'Edit this conversation'}</h2><label>Conversation name<input required maxLength={120} placeholder="Chapter 4 — Worked examples" value={title} onChange={e => setTitle(e.target.value)}/></label><label>Chapter / topic label<input maxLength={100} placeholder="Chapter 4" value={chapter} onChange={e => setChapter(e.target.value)}/></label><div className="page-range-inputs"><label>First PDF page<input required type="number" min={1} max={book.pages} value={start} onChange={e => setStart(e.target.value)}/></label><label>Last PDF page<input required type="number" min={1} max={book.pages} value={end} onChange={e => setEnd(e.target.value)}/></label></div><p>The tutor and practice questions use this range. PDF positions can differ from printed page numbers.</p><div><button className="primary-button" disabled={blocked}>Save conversation</button><button type="button" disabled={blocked} className="text-button" onClick={() => setEditor(null)}>Cancel</button></div></form>}

      </div>
      {error && <div className="study-alert error" role="alert">{error}<button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}><X size={14}/></button></div>}
      {notice && <div className="study-feedback" role="status">{notice}</div>}
      {tab==='discuss' ? <div id="study-discuss" tabIndex={0} role="tabpanel" aria-labelledby="tab-discuss" className="tutor-messages">
        {thread.study.summary && <details className="saved-recap"><summary>Continue from your saved recap</summary><p>{thread.study.summary}</p>{thread.study.openQuestions.length>0&&<ul>{thread.study.openQuestions.map((q,i)=><li key={i}>{q}</li>)}</ul>}<button className="text-button" onClick={()=>setTab('notes')}>Edit learning notes</button></details>}
        {!thread.messages.length && <div className="tutor-intro"><span className="tutor-intro-icon"><BookOpen size={26}/></span><h2>One topic. A clearer understanding.</h2><p>Ask about {thread.study.chapter || 'this section'}, work through an example, or attach a screenshot. Your conversation stays separate from other topics.</p><div className="tutor-starters"><button disabled={blocked} onClick={()=>void ask(`Explain the key ideas on PDF page ${page} step by step. Cite the supporting passages, and say if the page does not contain enough information.`)}>Explain my current page<ArrowRight size={14}/></button><button disabled={blocked} onClick={()=>setTab('practice')}>Practice this chapter<ArrowRight size={14}/></button></div></div>}
        {thread.messages.map((m,i)=><article ref={m.role==='assistant'&&i===thread.messages.length-1?lastResponse:undefined} key={i} className={`tutor-message ${m.role}`}><div className="tutor-message-label">{m.role==='user'?'You':'Forma'}{m.role==='assistant'&&<span>{m.grounding?.status==='cited'?'Page citations included':m.grounding?.status==='uncited'?'No validated page citation':'Check the source pages'}</span>}</div><div className="markdown">{markdown(m.content)}</div>{m.attachments?.length?<AttachmentList files={m.attachments}/>:null}{m.references?.length?<div className="source-pages"><span><FileText size={12}/>Inspect retrieved pages</span>{[...new Set(m.references.map(p=>p.page))].map(n=><button className="page-citation" key={n} onClick={()=>openPage(n)}>PDF {n}</button>)}<details><summary>Show retrieved text</summary>{m.references.map((p,n)=><blockquote key={n}><button className="page-citation" onClick={()=>openPage(p.page)}>PDF {p.page}</button><p>{p.text}</p></blockquote>)}</details></div>:null}</article>)}
        {busy&&<div className="tutor-working" role="status"><LoaderCircle className="spin" size={16}/>Working through your request…</div>}<div ref={bottom}/>
      </div> : tab==='notes' ? <section className="study-panel" id="study-notes" role="tabpanel" aria-labelledby="tab-notes"><div className="study-panel-heading"><div><span className="study-eyebrow">LEARNING CONTINUITY</span><h2>Pick up where you left off.</h2></div><button className="secondary-button" disabled={blocked||!configured||!thread.messages.length} onClick={()=>void recap()}>{busy?<LoaderCircle className="spin" size={14}/>:<FileText size={14}/>}Generate recap</button></div><p>Save what you understand and what still needs work. These notes accompany future tutor questions in this conversation.</p><label>Learning recap<textarea rows={8} maxLength={6000} value={summary} onChange={e=>{setSummary(e.target.value);setNotesDirty(true);}} placeholder="Key concepts, useful examples, and connections you want to remember…"/></label><label>Open questions · one per line<textarea rows={5} maxLength={10000} value={questions} onChange={e=>{setQuestions(e.target.value);setNotesDirty(true);}} placeholder="What would you like to revisit?"/></label><p className="study-fine-print">Generated recaps use your previous recap and recent discussion. Review them before relying on them.</p><div className="study-notes-actions"><button className="primary-button" disabled={blocked||!notesDirty} onClick={()=>void saveNotes()}>Save learning notes</button><button className="secondary-button" disabled={blocked||notesDirty} onClick={()=>void work(async()=>{const value=await request<StudyThread>(`${base}/threads/${thread.id}`,'PATCH',{completed:!thread.study.completed});setThread(value);await refreshThreads();})}><Check size={14}/>{thread.study.completed?'Marked understood · reopen':'Mark this topic understood'}</button></div>{thread.study.recapThrough!==undefined&&<p className="study-fine-print">Last generated recap covers {thread.study.recapThrough} of {thread.messages.length} saved messages.</p>}</section> : <section className="study-panel" id="study-practice" role="tabpanel" aria-labelledby="tab-practice"><div className="study-panel-heading"><div><span className="study-eyebrow">PRACTICE & REVISION</span><h2>Find what needs another look.</h2></div></div><p>Practice uses excerpts from PDF pages {thread.study.startPage}–{thread.study.endPage}. For a whole chapter, set its page range using Edit topic. This samples the available text; it is not an exhaustive chapter exam.</p><div className="practice-controls"><label>Questions<select value={count} disabled={blocked} onChange={e=>setCount(Number(e.target.value))}>{[1,3,5].map(n=><option key={n} value={n}>{n} questions</option>)}</select></label><button className="primary-button" disabled={blocked||!configured} onClick={()=>void generateQuiz()}>{busy?<LoaderCircle className="spin" size={14}/>:<Plus size={14}/>}Generate practice</button></div><div className="practice-views"><button aria-pressed={practiceView==='topic'} onClick={()=>setPracticeView('topic')}>This conversation</button><button aria-pressed={practiceView==='review'} onClick={()=>setPracticeView('review')}>Mistakes across this book ({review.length})</button></div>{!visibleQuestions.length&&<div className="study-empty">{practiceView==='review'?'No unanswered mistakes to revisit. Missed questions appear here until you answer them correctly.':'Generate a quiz to start. Your answers and explanations will be saved with this book.'}</div>}{visibleQuestions.map(({quiz,question:q},i)=><article className="practice-question" key={q.id}><div className="practice-question-meta">{quiz.title} · Question {i+1}{q.attempts.length>0&&<span className={q.attempts.at(-1)!.correct?'answer-correct':'answer-incorrect'}>{q.attempts.at(-1)!.correct?'Correct':'Revisit this concept'}</span>}</div><h3>{q.question}</h3><div className="practice-choices">{q.choices.map((choice,index)=><button key={index} disabled={blocked||!!answering||!!q.attempts.at(-1)?.correct} className={q.attempts.length&&q.correctIndex===index?'correct-choice':q.attempts.at(-1)?.choice===index?'chosen-choice':''} onClick={()=>void answer(quiz.id,q.id,index)}><span>{String.fromCharCode(65+index)}</span>{choice}</button>)}</div>{q.attempts.length>0&&<div className="practice-explanation"><strong>{q.attempts[0].correct?'Correct on your first attempt.':`First answer missed · ${q.attempts.length} attempt${q.attempts.length===1?'':'s'}.`}</strong><p>{q.explanation}</p>{q.sourcePages.map(n=><button className="page-citation" key={n} onClick={()=>openPage(n)}>Inspect PDF page {n}</button>)}</div>}</article>)}<p className="study-fine-print">Practice questions and explanations are AI-generated. Inspect their cited pages if an answer seems wrong.</p></section>}
      <div className="tutor-composer-area" hidden={tab !== 'discuss'}>
        <form className="tutor-composer" onSubmit={e => { e.preventDefault(); void ask(); }}>
          <textarea ref={input} value={draft} maxLength={4000} rows={1} aria-label="Ask about this chapter or topic" placeholder="What would you like to understand?" disabled={busy || loading} onChange={e => setDraft(e.target.value)} onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(); }
          }}/>
          <button className="tutor-send" aria-label="Ask tutor" disabled={blocked || !configured || (!draft.trim() && !attachments.length)}>{busy ? <LoaderCircle className="spin" size={17}/> : <ArrowUp size={17}/>}</button>
        </form>
        <div className="study-composer-tools">
          <AttachmentPicker compact files={attachments} onChange={files => { setAttachments(files); if (tab !== 'discuss') setNotice('Files attached. Open Discuss to use them in your next question.'); }} disabled={busy || loading} onBusy={setUploading} onError={setError}/>
          <button type="button" className="context-page" onClick={() => openPage(page)}><BookOpen size={12}/>PDF page {page}</button>
          <LearningPreferences value={style} onChange={setStyle}/>
          <ModelPicker value={model} onChange={setModel} disabled={busy}/>
        </div>
      </div>
    </section>
    {reader&&<aside className="book-reader"><div className="reader-heading"><strong><BookOpen size={15}/>Source book</strong><button className="icon-button" aria-label="Close source reader" onClick={()=>setReader(false)}><X size={16}/></button></div><div className="reader-controls"><button className="icon-button" aria-label="Previous PDF page" disabled={sourcePage<=1} onClick={()=>openPage(sourcePage-1)}><ArrowLeft size={14}/></button><form onSubmit={e=>{e.preventDefault();const n=Number(pageDraft);if(Number.isInteger(n))openPage(n);}}><label>PDF page <input aria-label="Source PDF page" type="number" min={1} max={book.pages} value={pageDraft} onChange={e=>setPageDraft(e.target.value)}/> / {book.pages}</label><button className="reader-go">Go</button></form><button className="icon-button" aria-label="Next PDF page" disabled={sourcePage>=book.pages} onClick={()=>openPage(sourcePage+1)}><ArrowRight size={14}/></button></div><div className="reader-tabs"><button className={readerMode==='pdf'?'active':''} onClick={()=>setReaderMode('pdf')}>PDF</button><button className={readerMode==='text'?'active':''} onClick={()=>setReaderMode('text')}>Extracted text</button><a href={`${base}/pdf#page=${sourcePage}`} target="_blank" rel="noopener noreferrer">Open PDF</a></div>{readerMode==='pdf'?<iframe className="pdf-frame" key={sourcePage} src={`${base}/pdf#page=${sourcePage}`} title={`${book.title} — PDF page ${sourcePage}`}/>:<pre className="page-text">{pageText}</pre>}<p className="reader-note">PDF positions may differ from printed page numbers.</p></aside>}
  </div>;
}
