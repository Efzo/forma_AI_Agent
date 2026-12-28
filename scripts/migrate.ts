import nextEnv from '@next/env';
const { loadEnvConfig } = nextEnv;
import { Pool } from 'pg';
loadEnvConfig(process.cwd());
if (!process.env.DATABASE_URL) throw Error('Set DATABASE_URL in .env.local first.');
const db = new Pool({ connectionString: process.env.DATABASE_URL });
try {
  await db.query(`CREATE TABLE IF NOT EXISTS forma_records (
    kind text NOT NULL, id text NOT NULL, body jsonb NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(kind,id)
  )`);
  // Anonymous usage events for the admin usage page: event type, workspace namespace and counts only.
  await db.query(`CREATE TABLE IF NOT EXISTS forma_events (
    id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(),
    type text NOT NULL, workspace text, detail jsonb NOT NULL DEFAULT '{}'::jsonb
  )`);
  await db.query('CREATE INDEX IF NOT EXISTS forma_events_at ON forma_events(at)');
  console.log('Forma schema is ready.');
} finally { await db.end(); }
