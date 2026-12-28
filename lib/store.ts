import { Pool } from 'pg';
import { mkdir, readFile, writeFile, rename, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { AppError, check } from './errors';
import { currentWorkspace } from './workspace-scope';
const root = path.resolve(process.env.LOCAL_DATA_DIRECTORY || '.data');
let pool: Pool | undefined;
function db() {
  if (process.env.DATABASE_URL) return pool ||= new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
  if (process.env.VERCEL) throw new AppError(503, 'Connect Postgres and configure DATABASE_URL before using the deployed workspace.');
}
/** The shared Postgres pool, or undefined in local file mode. */
export const database = () => db();
export const localDataRoot = () => root;
export function recordPath(kind: string, id: string) {
  check(/^[a-z][a-z-]{0,30}$/.test(kind) && /^[a-zA-Z0-9_-]{1,100}$/.test(id), 400, 'Invalid record ID.');
  return path.join(root, storageKind(kind), id + '.json');
}
function storageKind(kind: string) {
  const scope = currentWorkspace();
  return scope ? scope.namespace + '_' + kind : kind;
}

export async function get<T>(kind: string, id: string): Promise<T | null> {
  const file = recordPath(kind, id), sql = db();
  if (sql) return (await sql.query('SELECT body FROM forma_records WHERE kind=$1 AND id=$2', [storageKind(kind), id])).rows[0]?.body ?? null;
  try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; }
}
export async function put<T>(kind: string, id: string, value: T) {
  const file = recordPath(kind, id), sql = db();
  if (sql) { await sql.query('INSERT INTO forma_records(kind,id,body) VALUES($1,$2,$3::jsonb) ON CONFLICT(kind,id) DO UPDATE SET body=EXCLUDED.body, updated_at=now()', [storageKind(kind), id, JSON.stringify(value)]); return; }
  await mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.' + crypto.randomUUID() + '.tmp';
  await writeFile(temp, JSON.stringify(value), { mode: 0o600 }); await rename(temp, file);
}
export async function list<T>(kind: string): Promise<T[]> {
  recordPath(kind, 'check'); const sql = db();
  if (sql) return (await sql.query('SELECT body FROM forma_records WHERE kind=$1 ORDER BY updated_at DESC LIMIT 500', [storageKind(kind)])).rows.map(r => r.body);
  try { return (await Promise.all((await readdir(path.dirname(recordPath(kind, 'check')))).filter(f => f.endsWith('.json')).map(f => get<T>(kind, f.slice(0,-5))))).filter((v): v is Awaited<T> => v !== null) as T[]; }
  catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return []; throw e; }
}
export async function remove(kind: string, id: string) {
  const file = recordPath(kind, id), sql = db();
  if (sql) { await sql.query('DELETE FROM forma_records WHERE kind=$1 AND id=$2', [storageKind(kind), id]); return; }
  await unlink(file).catch(e => { if (e.code !== 'ENOENT') throw e; });
}
// Serialize updates per record across serverless instances, not only within one process.
let localQueue = Promise.resolve();
export async function mutate<T, R>(kind: string, id: string, fn: (value: T | null) => { value: T; result: R }): Promise<R> {
  recordPath(kind, id); const sql = db();
  if (sql) {
    const client = await sql.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [storageKind(kind) + ':' + id]);
      const current = (await client.query('SELECT body FROM forma_records WHERE kind=$1 AND id=$2', [storageKind(kind), id])).rows[0]?.body ?? null;
      const next = fn(current);
      await client.query('INSERT INTO forma_records(kind,id,body) VALUES($1,$2,$3::jsonb) ON CONFLICT(kind,id) DO UPDATE SET body=EXCLUDED.body, updated_at=now()', [storageKind(kind), id,JSON.stringify(next.value)]);
      await client.query('COMMIT'); return next.result;
    } catch (e) { await client.query('ROLLBACK'); throw e; } finally { client.release(); }
  }
  const previous = localQueue; let release!: () => void;
  localQueue = new Promise<void>(resolve => { release = resolve; }); await previous;
  try { const next = fn(await get<T>(kind,id)); await put(kind,id,next.value); return next.result; } finally { release(); }
}
export async function byField<T>(kind: string, field: string, value: string): Promise<T[]> {
  recordPath(kind,'check'); const sql=db();
  if(sql) return (await sql.query('SELECT body FROM forma_records WHERE kind=$1 AND body->>$2=$3 LIMIT 5000',[storageKind(kind),field,value])).rows.map(r=>r.body);
  return (await list<T>(kind)).filter(r=>(r as Record<string,unknown>)[field]===value);
}
