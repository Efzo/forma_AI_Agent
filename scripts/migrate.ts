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
  console.log('Forma schema is ready.');
} finally { await db.end(); }
