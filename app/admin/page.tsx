import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import Link from 'next/link';
import { Fragment } from 'react';
import '../../components/admin.css';
import { GUEST_COOKIE, SESSION_COOKIE, workspaceAccess } from '../../lib/auth';
import { isAdmin } from '../../lib/admin';
import { parseRange, RANGES, usageSummary, type UsageSummary } from '../../lib/usage';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Forma · Usage', robots: { index: false, follow: false } };

const format = new Intl.NumberFormat('en-US');
const n = (value: number) => format.format(value);
const shortDay = (day: string) => new Date(day + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function Tile({ label, value, note }: { label: string; value: string; note?: string }) {
  return <div className="admin-tile"><span>{label}</span><strong>{value}</strong>{note && <small>{note}</small>}</div>;
}

function List({ title, rows, empty }: { title: string; rows: { label: string; count: number }[]; empty: string }) {
  const max = Math.max(1, ...rows.map(r => r.count));
  return <section className="admin-panel"><h2>{title}</h2>
    {rows.some(r => r.count) ? <table className="admin-bars"><tbody>{rows.map(r => <tr key={r.label}>
      <th scope="row">{r.label}</th>
      <td><span className="admin-bar" style={{ width: `${(r.count / max) * 100}%` }}/></td>
      <td className="admin-count">{n(r.count)}</td>
    </tr>)}</tbody></table> : <p className="admin-empty">{empty}</p>}
  </section>;
}

function DailyChart({ data }: { data: UsageSummary['daily'] }) {
  const width = 720, height = 180, pad = { top: 12, right: 8, bottom: 26, left: 32 };
  const max = Math.max(1, ...data.map(d => d.active));
  const step = (width - pad.left - pad.right) / data.length, bar = Math.max(2, step - 2);
  const y = (v: number) => height - pad.bottom - (v / max) * (height - pad.top - pad.bottom);
  const labelEvery = Math.ceil(data.length / 8);
  const ticks = [...new Set([0, Math.round(max / 2), max])];
  return <figure className="admin-chart">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Active workspaces per day">
      {ticks.map(t => <g key={t}><line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} className="admin-grid"/><text x={pad.left - 6} y={y(t) + 4} textAnchor="end">{t}</text></g>)}
      {data.map((d, i) => {
        const x = pad.left + i * step + 1, top = y(d.active), base = height - pad.bottom;
        const r = Math.min(4, bar / 2, (base - top) / 2);
        return <g key={d.day} className="admin-day">
          <title>{`${shortDay(d.day)}: ${d.active} active, ${d.visits} visits, ${d.chats} chats, ${d.tutor} tutor answers, ${d.tasks} tasks`}</title>
          <rect x={x - 1} y={pad.top} width={step} height={height - pad.top - pad.bottom} className="admin-hit"/>
          {d.active > 0 && <path className="admin-column" d={`M${x},${base} V${top + r} q0,${-r} ${r},${-r} h${bar - 2 * r} q${r},0 ${r},${r} V${base} Z`}/>}
          {i % labelEvery === 0 && <text x={x + bar / 2} y={height - 8} textAnchor="middle">{shortDay(d.day)}</text>}
        </g>;
      })}
    </svg>
    <figcaption>Active workspaces per day (UTC). Hover a day for its visits, chats, tutor answers and tasks.</figcaption>
    <details><summary>Show as a table</summary>
      <table className="admin-table"><thead><tr><th>Day</th><th>Active</th><th>Visits</th><th>Chats</th><th>Tutor</th><th>Tasks</th></tr></thead>
        <tbody>{[...data].reverse().map(d => <tr key={d.day}><td>{shortDay(d.day)}</td><td>{d.active}</td><td>{d.visits}</td><td>{d.chats}</td><td>{d.tutor}</td><td>{d.tasks}</td></tr>)}</tbody></table>
    </details>
  </figure>;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const jar = await cookies();
  const access = workspaceAccess(jar.get(SESSION_COOKIE)?.value, jar.get(GUEST_COOKIE)?.value);
  if (!await isAdmin(access).catch(() => false)) notFound();
  const days = parseRange((await searchParams).days);
  let summary: UsageSummary;
  try { summary = await usageSummary(days); }
  catch { return <main className="admin-page"><p className="admin-notice">Usage data could not be loaded. Check the database configuration.</p></main>; }
  const t = summary.totals, tasks = summary.tasks, s = summary.saved;
  const split = [t.ownerActive ? 'you' : '', t.activeAccounts ? `${t.activeAccounts} account${t.activeAccounts === 1 ? '' : 's'}` : '', t.activeGuests ? `${t.activeGuests} guest${t.activeGuests === 1 ? '' : 's'}` : ''].filter(Boolean).join(', ');

  return <main className="admin-page">
    <header className="admin-header">
      <div><p className="admin-eyebrow">Admin</p><h1>Forma usage</h1></div>
      <nav className="admin-range" aria-label="Time range">
        {RANGES.map(r => <Link key={r} href={`/admin?days=${r}`} aria-current={r === days ? 'page' : undefined}>{r} days</Link>)}
        <Link href="/" className="admin-back">Back to workspace</Link>
      </nav>
    </header>

    {!summary.recording && <p className="admin-notice">Usage events aren&apos;t being recorded yet. Run <code>npm run db:migrate</code> against the production database to create the events table. The saved-data totals below already work.</p>}
    {summary.recording && summary.firstEventAt && <p className="admin-meta">Recording since {new Date(summary.firstEventAt).toUTCString().slice(5, 16)}. Activity before then shows only in the saved-data totals.</p>}

    <div className="admin-tiles">
      <Tile label="Visits" value={n(t.visits)}/>
      <Tile label="Active workspaces" value={n(t.activeWorkspaces)} note={split || undefined}/>
      <Tile label="Guest trials" value={n(t.guestTrials)}/>
      <Tile label="New accounts" value={n(t.newAccounts)}/>
      <Tile label="Sign-ins" value={n(t.signIns)} note={t.failedSignIns ? `${n(t.failedSignIns)} failed` : undefined}/>
      <Tile label="Agent tasks" value={n(tasks.started)}/>
      <Tile label="Server errors" value={n(t.errors)}/>
    </div>

    <section className="admin-panel admin-wide"><h2>Daily activity</h2><DailyChart data={summary.daily}/></section>

    <div className="admin-grid-2">
      <List title="Feature use" rows={summary.features} empty="No feature use in this range."/>
      <section className="admin-panel"><h2>Details</h2>
        <dl className="admin-facts">
          <dt>Chat replies that searched the web</dt><dd>{n(summary.chatWebSearches)}</dd>
          <dt>Quiz answers correct</dt><dd>{summary.quizAccuracy === null ? 'No answers yet' : `${summary.quizAccuracy}%`}</dd>
          <dt>Books uploaded</dt><dd>{n(summary.uploads.books)}</dd>
          <dt>Attachments uploaded</dt><dd>{n(summary.uploads.attachments)}</dd>
          <dt>Uploaded data</dt><dd>{summary.uploads.megabytes} MB</dd>
        </dl>
      </section>
      <List title="Agent tasks by result" rows={tasks.byStatus} empty="No finished tasks in this range."/>
      <section className="admin-panel"><h2>Agent work</h2>
        <dl className="admin-facts">
          <dt>Average model turns per task</dt><dd>{tasks.averageTurns ?? 'n/a'}</dd>
          <dt>Tool actions</dt><dd>{n(tasks.toolCalls)}</dd>
          <dt>Web searches and page reads</dt><dd>{n(tasks.webCalls)}</dd>
          <dt>Input tokens</dt><dd>{n(tasks.inputTokens)}</dd>
          <dt>Output tokens</dt><dd>{n(tasks.outputTokens)}</dd>
        </dl>
      </section>
      <List title="Specialist agents consulted" rows={tasks.specialists} empty="No specialist consultations in this range."/>
      <List title="Models used" rows={summary.models} empty="No model calls in this range."/>
      <List title="Server errors by area" rows={summary.errors} empty="No server errors in this range."/>
      <section className="admin-panel"><h2>Saved data, all time</h2>
        <dl className="admin-facts">
          <dt>Workspaces with saved data</dt><dd>{n(s.workspaces)}</dd>
          <dt>Registered accounts</dt><dd>{n(s.accounts)}</dd>
          <dt>Books</dt><dd>{n(s.books)}</dd>
          <dt>Conversations</dt><dd>{n(s.conversations)}</dd>
          <dt>Quizzes</dt><dd>{n(s.quizzes)}</dd>
          <dt>Agent tasks</dt><dd>{n(s.tasks)}</dd>
          {s.specialists.map(r => <Fragment key={r.label}><dt>{r.label[0].toUpperCase() + r.label.slice(1)} consultations</dt><dd>{n(r.count)}</dd></Fragment>)}
        </dl>
      </section>
    </div>
    <p className="admin-meta">Updated {new Date(summary.generatedAt).toUTCString()}. Counts cover deleted items only from the time events started recording.</p>
  </main>;
}
