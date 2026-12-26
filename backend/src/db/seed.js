import bcrypt from 'bcrypt';
import { pool } from '../config/db.js';
import { env } from '../config/env.js';

const BCRYPT_ROUNDS = 12;

/**
 * Seeds ONLY:
 * 1. The initial admin account configured via backend/.env
 * 2. Prototype services migrated from LaundryGo.html (flagged owner_verified = false)
 */
async function seed() {
  if (!env.databaseUrl) {
    throw new Error('DATABASE_URL is missing. Set it in backend/.env first.');
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Seed admin account from .env (no hardcoded password in code)
    if (env.seedAdmin.email && env.seedAdmin.password) {
      const existing = await client.query('SELECT id FROM users WHERE email = $1', [env.seedAdmin.email]);
      if (existing.rowCount === 0) {
        const hash = await bcrypt.hash(env.seedAdmin.password, BCRYPT_ROUNDS);
        await client.query(
          `INSERT INTO users (email, password_hash, role, full_name, phone)
           VALUES ($1, $2, 'admin', $3, $4)`,
          [env.seedAdmin.email, hash, env.seedAdmin.name, env.seedAdmin.phone]
        );
        console.log(`[seed] Created admin account: ${env.seedAdmin.email}`);
      } else {
        console.log(`[seed] Admin account already exists: ${env.seedAdmin.email}`);
      }
    } else {
      console.warn('[seed] Skipped admin creation: set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD in .env.');
    }

    // 2. Seed prototype services from LaundryGo.html (FLAGGED for owner verification)
    const prototypeServices = [
      {
        code: 'KILOAN',
        name: 'Kiloan (Prototype)',
        description: 'Existing LaundryGo prototype service. Owner must verify name and price before production.',
        pricing_unit: 'kg',
        unit_price: 8000,
        pickup_fee: 3000,
        owner_verified: false,
      },
      {
        code: 'SATUAN',
        name: 'Satuan (Prototype)',
        description: 'Existing LaundryGo prototype service. Owner must verify name and price before production.',
        pricing_unit: 'pcs',
        unit_price: 5000,
        pickup_fee: 3000,
        owner_verified: false,
      },
    ];

    for (const s of prototypeServices) {
      await client.query(
        `INSERT INTO services (code, name, description, pricing_unit, unit_price, pickup_fee, owner_verified)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (code) DO NOTHING`,
        [s.code, s.name, s.description, s.pricing_unit, s.unit_price, s.pickup_fee, s.owner_verified]
      );
    }
    console.log('[seed] Prototype services ensured (owner_verified = false).');

    await client.query('COMMIT');
    console.log('[seed] Completed successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

seed()
  .catch((err) => {
    console.error('[seed] Failed:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
