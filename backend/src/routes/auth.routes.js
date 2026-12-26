import { Router } from 'express';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { validate } from '../middleware/validate.js';
import { requireAuth, signAuthToken, setAuthCookie, clearAuthCookie } from '../middleware/auth.js';

const router = Router();
const BCRYPT_ROUNDS = 12;

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many authentication attempts. Please try again later.' },
});

const registerSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().toLowerCase().email().max(255),
  password: z.string().min(8).max(128),
  phone: z.string().trim().max(40).optional().nullable(),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

const forgotSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
});

const resetSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  token: z.string().min(16),
  newPassword: z.string().min(8).max(128),
});

router.post(
  '/register',
  authLimiter,
  validate(registerSchema),
  asyncHandler(async (req, res) => {
    const { fullName, email, password, phone } = req.body;
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const user = await withTransaction(async (client) => {
      const existing = await client.query('SELECT id FROM users WHERE email = $1', [email]);
      if (existing.rowCount > 0) {
        throw new AppError('Email is already registered.', 409);
      }

      const inserted = await client.query(
        `INSERT INTO users (email, password_hash, role, full_name, phone)
         VALUES ($1, $2, 'customer', $3, $4)
         RETURNING id, email, role, full_name, phone, created_at`,
        [email, passwordHash, fullName, phone || null]
      );

      await client.query(
        `INSERT INTO customer_profiles (user_id) VALUES ($1)`,
        [inserted.rows[0].id]
      );

      return inserted.rows[0];
    });

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    res.status(201).json({ user });
  })
);

router.post(
  '/login',
  authLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { email, password } = req.body;

    const result = await query(
      `SELECT id, email, password_hash, role, full_name, phone, is_active
       FROM users
       WHERE email = $1`,
      [email]
    );

    if (result.rowCount === 0) {
      throw new AppError('Invalid email or password.', 401);
    }

    const row = result.rows[0];
    if (!row.is_active) {
      throw new AppError('This account has been deactivated.', 403);
    }

    const match = await bcrypt.compare(password, row.password_hash);
    if (!match) {
      throw new AppError('Invalid email or password.', 401);
    }

    const user = {
      id: row.id,
      email: row.email,
      role: row.role,
      full_name: row.full_name,
      phone: row.phone,
    };

    const token = signAuthToken(user);
    setAuthCookie(res, token);

    res.json({ user });
  })
);

router.post('/logout', (_req, res) => {
  clearAuthCookie(res);
  res.json({ message: 'Logged out successfully.' });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

/**
 * Forgot password: generates a random reset token, stores only its SHA-256 hash,
 * and expires it in 30 minutes. Always returns a generic success message to
 * prevent email enumeration attacks.
 */
router.post(
  '/forgot-password',
  authLimiter,
  validate(forgotSchema),
  asyncHandler(async (req, res) => {
    const { email } = req.body;
    const found = await query('SELECT id FROM users WHERE email = $1 AND is_active = TRUE', [email]);

    let devResetToken;
    if (found.rowCount > 0) {
      const rawToken = crypto.randomBytes(24).toString('hex');
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
      const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

      await query(
        `UPDATE users
         SET reset_token_hash = $1, reset_token_expires_at = $2
         WHERE id = $3`,
        [tokenHash, expiresAt, found.rows[0].id]
      );

      if (!env.isProd) {
        devResetToken = rawToken;
        console.log(`[auth:dev] Password reset token for ${email}: ${rawToken}`);
      }
      // Production note: send rawToken via a transactional email provider instead of returning it.
    }

    res.json({
      message: 'If that email is registered, a password reset instruction has been generated.',
      ...(devResetToken ? { devResetToken } : {}),
    });
  })
);

router.post(
  '/reset-password',
  authLimiter,
  validate(resetSchema),
  asyncHandler(async (req, res) => {
    const { email, token, newPassword } = req.body;
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const result = await query(
      `SELECT id FROM users
       WHERE email = $1
         AND reset_token_hash = $2
         AND reset_token_expires_at > NOW()
         AND is_active = TRUE`,
      [email, tokenHash]
    );

    if (result.rowCount === 0) {
      throw new AppError('Reset token is invalid or has expired.', 400);
    }

    const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await query(
      `UPDATE users
       SET password_hash = $1, reset_token_hash = NULL, reset_token_expires_at = NULL
       WHERE id = $2`,
      [newHash, result.rows[0].id]
    );

    res.json({ message: 'Password updated successfully. Please log in with your new password.' });
  })
);

export default router;
