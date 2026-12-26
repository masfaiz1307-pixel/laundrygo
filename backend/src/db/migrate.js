import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from '../config/db.js';
import { env } from '../config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function runMigration() {
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL is missing. Copy backend/.env.example to backend/.env and fill it in.');
  }

  const schemaPath = path.join(__dirname, 'schema.sql');
  const sql = await fs.readFile(schemaPath, 'utf-8');

  console.log('[migrate] Running schema migration against PostgreSQL...');
  await pool.query(sql);
  console.log('[migrate] Done. All 12 Rumah Laundry tables and indexes are ready.');
}

runMigration()
  .catch((err) => {
    console.error('[migrate] Failed:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
