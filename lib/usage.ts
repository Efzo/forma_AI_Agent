import { appendFile, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { database, localDataRoot } from './store';
import { currentWorkspace } from './workspace-scope';

// Lightweight product usage events. Events never hold message text, goals, file names or emails:
// only the event type, the anonymous workspace namespace and a few counts or labels.
export type UsageEventType =
  | 'visit' | 'guest_started' | 'sign_in' | 'sign_in_failed' | 'account_created'
  | 'chat' | 'tutor' | 'recap' | 'quiz_created' | 'quiz_answered' | 'upload'
  | 'task_started' | 'task_finished' | 'error';
export type UsageDetail = Record<string, string | number | boolean | null>;
type UsageEvent = { at: string; type: UsageEventType; workspace: string | null; detail: UsageDetail };

export const workspaceLabel = (namespace?: string) => namespace || 'owner';
const eventsFile = () => path.join(localDataRoot(), 'usage-events.jsonl');

/** Records one usage event. Logging failures never affect the request that triggered them. */
export async function logEvent(type: UsageEventType, detail: UsageDetail = {}, workspace: string | null = workspaceLabel(currentWorkspace()?.namespace)) {
  try {
    const sql = database();
    if (sql) {
      await sql.query('INSERT INTO forma_events(type,workspace,detail) VALUES($1,$2,$3::jsonb)', [type, workspace, JSON.stringify(detail)]);
      return;
    }
    const event: UsageEvent = { at: new Date().toISOString(), type, workspace, detail };
    await mkdir(localDataRoot(), { recursive: true });
    await appendFile(eventsFile(), JSON.stringify(event) + '\n', { mode: 0o600 });
  } catch {
    // The forma_events table may not exist until `npm run db:migrate` runs; usage logging is best-effort.
  }
}

export const RANGES = [7, 30, 90] as const;
export type Range = typeof RANGES[number];
export const parseRange = (value: unknown): Range => RANGES.find(r => String(r) === String(value)) ?? 30;

type Counted = { label: string; count: number };
export type UsageSummary = {
  generatedAt: string;
  days: Range;
  recording: boolean;
  firstEventAt: string | null;
  totals: {
    visits: number; activeWorkspaces: number; activeAccounts: number; activeGuests: number; ownerActive: boolean;
    guestTrials: number; signIns: number; failedSignIns: number; newAccounts: number; errors: number;
  };
  daily: { day: string; visits: number; active: number; chats: number; tutor: number; tasks: number }[];
  features: Counted[];
  quizAccuracy: number | null;
  chatWebSearches: number;
  uploads: { books: number; attachments: number; megabytes: number };
  tasks: {
    started: number; byStatus: Counted[]; specialists: Counted[]; webCalls: number; toolCalls: number;
    inputTokens: number; outputTokens: number; averageTurns: number | null;
  };
  models: Counted[];
  errors: Counted[];
  saved: { workspaces: number; accounts: number; books: number; conversations: number; quizzes: number; tasks: number; tasksByStatus: Counted[]; specialists: Counted[] };
};

const FEATURES: [UsageEventType, string][] = [
  ['chat', 'Quick chat replies'], ['tutor', 'Book tutor answers'], ['recap', 'Recaps generated'],
  ['quiz_created', 'Quizzes generated'], ['quiz_answered', 'Quiz answers'], ['upload', 'Uploads'],
  ['task_started', 'Agent tasks started'], ['task_finished', 'Agent tasks finished'],
];
const SPECIALISTS = ['researcher', 'analyst', 'reviewer'];
const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : Number(v) || 0;
const sorted = (map: Map<string, number>): Counted[] => [...map].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
const bump = (map: Map<string, number>, key: string, by = 1) => map.set(key, (map.get(key) || 0) + by);
const dayOf = (iso: string) => iso.slice(0, 10);

async function loadEvents(since: Date): Promise<{ events: UsageEvent[]; recording: boolean; firstEventAt: string | null }> {
  const sql = database();
  if (sql) {
    try {
      const first = await sql.query('SELECT min(at) AS first FROM forma_events');
      const rows = await sql.query('SELECT at,type,workspace,detail FROM forma_events WHERE at >= $1 ORDER BY at LIMIT 200000', [since.toISOString()]);
      return {
        recording: true,
        firstEventAt: first.rows[0]?.first ? new Date(first.rows[0].first).toISOString() : null,
        events: rows.rows.map(r => ({ at: new Date(r.at).toISOString(), type: r.type, workspace: r.workspace, detail: r.detail || {} })),
      };
    } catch (e) {
      if ((e as { code?: string }).code === '42P01') return { events: [], recording: false, firstEventAt: null };
      throw e;
    }
  }
  let text = '';
  try { text = await readFile(eventsFile(), 'utf8'); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  const all = text.split('\n').filter(Boolean).flatMap(line => { try { return [JSON.parse(line) as UsageEvent]; } catch { return []; } });
  return { recording: true, firstEventAt: all[0]?.at ?? null, events: all.filter(e => e.at >= since.toISOString()) };
}

type SavedRow = { kind: string; count: number };
type SavedRun = { status: string; specialists: string[] };
async function loadSaved(): Promise<{ rows: SavedRow[]; workspaces: number; runs: SavedRun[] }> {
  const sql = database();
  const kindOf = (stored: string) => stored.includes('_') ? stored.slice(stored.indexOf('_') + 1) : stored;
  const namespaceOf = (stored: string) => stored.includes('_') ? stored.slice(0, stored.indexOf('_')) : 'owner';
  const parseRun = (body: { status?: string; events?: { title?: string; detail?: string }[] }): SavedRun => ({
    status: body.status || 'unknown',
    specialists: (body.events || []).filter(e => e.title === 'Specialist consultation').map(e => String(e.detail || '').split(':')[0]),
  });
  if (sql) {
    const counts = await sql.query("SELECT kind, count(*)::int AS count FROM forma_records WHERE kind NOT LIKE '%control' GROUP BY kind");
    const runs = await sql.query("SELECT jsonb_build_object('status', body->'status', 'events', COALESCE((SELECT jsonb_agg(e) FROM jsonb_array_elements(body->'events') e WHERE e->>'title' = 'Specialist consultation'), '[]'::jsonb)) AS body FROM forma_records WHERE kind = 'runs' OR kind LIKE '%\\_runs' LIMIT 20000");
    const merged = new Map<string, number>(); const spaces = new Set<string>();
    for (const r of counts.rows as { kind: string; count: number }[]) {
      bump(merged, kindOf(r.kind), r.count);
      if (kindOf(r.kind) !== 'accounts') spaces.add(namespaceOf(r.kind));
    }
    return { rows: [...merged].map(([kind, count]) => ({ kind, count })), workspaces: spaces.size, runs: runs.rows.map(r => parseRun(r.body)) };
  }
  const merged = new Map<string, number>(); const spaces = new Set<string>(); const runs: SavedRun[] = [];
  let dirs: string[] = [];
  try { dirs = (await readdir(localDataRoot(), { withFileTypes: true })).filter(d => d.isDirectory() && /^[a-z]/.test(d.name)).map(d => d.name); } catch { /* no local data yet */ }
  for (const dir of dirs) {
    if (['files', 'artifacts'].includes(dir) || dir.endsWith('control')) continue;
    const files = (await readdir(path.join(localDataRoot(), dir))).filter(f => f.endsWith('.json'));
    bump(merged, kindOf(dir), files.length);
    if (kindOf(dir) !== 'accounts' && files.length) spaces.add(namespaceOf(dir));
    if (kindOf(dir) === 'runs') for (const f of files) {
      try { runs.push(parseRun(JSON.parse(await readFile(path.join(localDataRoot(), dir, f), 'utf8')))); } catch { /* skip unreadable record */ }
    }
  }
  return { rows: [...merged].map(([kind, count]) => ({ kind, count })), workspaces: spaces.size, runs };
}

export async function usageSummary(days: Range, now = new Date()): Promise<UsageSummary> {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (days - 1)));
  const [{ events, recording, firstEventAt }, saved] = await Promise.all([loadEvents(start), loadSaved()]);

  const daily = new Map<string, { visits: number; active: Set<string>; chats: number; tutor: number; tasks: number }>();
  for (let i = 0; i < days; i++) daily.set(dayOf(new Date(start.getTime() + i * 86400000).toISOString()), { visits: 0, active: new Set(), chats: 0, tutor: 0, tasks: 0 });
  const active = new Set<string>(), features = new Map<string, number>(), models = new Map<string, number>(), errors = new Map<string, number>();
  const taskStatus = new Map<string, number>(), specialists = new Map<string, number>(SPECIALISTS.map(r => [r, 0]));
  let visits = 0, guestTrials = 0, signIns = 0, failedSignIns = 0, newAccounts = 0, errorCount = 0, chatWeb = 0;
  let answers = 0, correct = 0, books = 0, attachments = 0, bytes = 0, started = 0;
  let webCalls = 0, toolCalls = 0, inputTokens = 0, outputTokens = 0, turns = 0, finished = 0;

  for (const event of events) {
    const day = daily.get(dayOf(event.at)), d = event.detail || {};
    const meaningful = !['sign_in_failed', 'error'].includes(event.type);
    if (event.workspace && meaningful) { active.add(event.workspace); day?.active.add(event.workspace); }
    const feature = FEATURES.find(([type]) => type === event.type);
    if (feature) bump(features, feature[1]);
    if (typeof d.model === 'string' && d.model) bump(models, d.model);
    switch (event.type) {
      case 'visit': visits++; if (day) day.visits++; break;
      case 'guest_started': guestTrials++; break;
      case 'sign_in': signIns++; break;
      case 'sign_in_failed': failedSignIns++; break;
      case 'account_created': newAccounts++; break;
      case 'error': errorCount++; bump(errors, `${d.route || 'unknown'} (${d.status || 500})`); break;
      case 'chat': if (day) day.chats++; if (d.searched) chatWeb++; break;
      case 'tutor': if (day) day.tutor++; break;
      case 'quiz_answered': answers++; if (d.correct) correct++; break;
      case 'upload': if (d.kind === 'book') books++; else attachments++; bytes += num(d.bytes); break;
      case 'task_started': started++; if (day) day.tasks++; break;
      case 'task_finished':
        finished++; bump(taskStatus, String(d.status || 'unknown'));
        for (const role of SPECIALISTS) bump(specialists, role, num(d[role]));
        webCalls += num(d.webCalls); toolCalls += num(d.toolCalls); inputTokens += num(d.inputTokens); outputTokens += num(d.outputTokens); turns += num(d.turns);
        break;
    }
  }

  const count = (kind: string) => saved.rows.find(r => r.kind === kind)?.count || 0;
  const savedStatus = new Map<string, number>(), savedSpecialists = new Map<string, number>(SPECIALISTS.map(r => [r, 0]));
  for (const run of saved.runs) { bump(savedStatus, run.status); for (const role of run.specialists) if (SPECIALISTS.includes(role)) bump(savedSpecialists, role); }
  const spaces = [...active];
  return {
    generatedAt: now.toISOString(), days, recording, firstEventAt,
    totals: {
      visits, activeWorkspaces: spaces.length,
      activeAccounts: spaces.filter(s => s.startsWith('account-')).length,
      activeGuests: spaces.filter(s => s.startsWith('guest-')).length,
      ownerActive: spaces.includes('owner'),
      guestTrials, signIns, failedSignIns, newAccounts, errors: errorCount,
    },
    daily: [...daily].map(([day, v]) => ({ day, visits: v.visits, active: v.active.size, chats: v.chats, tutor: v.tutor, tasks: v.tasks })),
    features: FEATURES.map(([, label]) => ({ label, count: features.get(label) || 0 })),
    quizAccuracy: answers ? Math.round((correct / answers) * 100) : null,
    chatWebSearches: chatWeb,
    uploads: { books, attachments, megabytes: Math.round((bytes / 1048576) * 10) / 10 },
    tasks: { started, byStatus: sorted(taskStatus), specialists: sorted(specialists), webCalls, toolCalls, inputTokens, outputTokens, averageTurns: finished ? Math.round((turns / finished) * 10) / 10 : null },
    models: sorted(models).slice(0, 8),
    errors: sorted(errors).slice(0, 12),
    saved: {
      workspaces: saved.workspaces, accounts: count('accounts'), books: count('books'), conversations: count('chats'),
      quizzes: count('study-quizzes'), tasks: count('runs'), tasksByStatus: sorted(savedStatus), specialists: sorted(savedSpecialists),
    },
  };
}
