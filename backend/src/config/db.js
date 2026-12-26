import pg from 'pg';
import { env } from './env.js';

const { Pool } = pg;

// Neon PostgreSQL requires SSL in almost all environments.
// Keep credentials exclusively inside backend/.env (never exposed to frontend).
const useSsl =
  env.databaseUrl.includes('sslmode=require') ||
  env.databaseUrl.includes('.neon.tech') ||
  env.isProd;

export const pool = new Pool({
  connectionString: env.databaseUrl || undefined,
  ssl: useSsl ? { rejectUnauthorized: false } : false,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected idle client error:', err.message);
});

/**
 * Execute a parameterized query using the shared pool.
 * Always pass values in `params` ($1, $2, ...) to prevent SQL injection.
 */
export async function query(text, params = []) {
  return pool.query(text, params);
}

/**
 * Run multiple queries inside a single PostgreSQL transaction.
 * Rolls back automatically if any error is thrown.
 */
export async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
