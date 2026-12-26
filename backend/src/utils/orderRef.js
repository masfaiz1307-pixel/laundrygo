import crypto from 'node:crypto';

/**
 * Generates a collision-resistant human-readable order reference:
 * Example: RL-20261226-A3F9C1
 */
export function generateOrderRef() {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `RL-${y}${m}${d}-${rand}`;
}
