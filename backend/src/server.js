import { createApp } from './app.js';
import { env } from './config/env.js';
import { pool } from './config/db.js';

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`[server] Rumah Laundry API listening on http://localhost:${env.port}`);
});

async function shutdown(signal) {
  console.log(`\n[server] Received ${signal}. Closing server and database pool...`);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
