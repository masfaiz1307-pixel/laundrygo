import dotenv from 'dotenv';

dotenv.config();

const required = ['DATABASE_URL', 'JWT_SECRET'];

for (const key of required) {
  if (!process.env[key]) {
    console.warn(`[env] Warning: ${key} is not set. Check backend/.env before starting or running DB scripts.`);
  }
}

const port = Number(process.env.PORT || 4000);
const configuredOrigins = (process.env.CLIENT_ORIGIN || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
const defaultSelfOrigins = [`http://localhost:${port}`, `http://127.0.0.1:${port}`];

export const env = {
  port,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  clientOrigins: Array.from(new Set([...defaultSelfOrigins, ...configuredOrigins])),
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  cookieName: process.env.COOKIE_NAME || 'rl_session',
  cookieSecure: process.env.COOKIE_SECURE === 'true' || process.env.NODE_ENV === 'production',
  defaultEstimatedDays: Number(process.env.DEFAULT_ESTIMATED_DAYS || 3),
  seedAdmin: {
    name: process.env.SEED_ADMIN_NAME || 'Rumah Laundry Owner',
    email: (process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase(),
    password: process.env.SEED_ADMIN_PASSWORD || '',
    phone: process.env.SEED_ADMIN_PHONE || null,
  },
};
