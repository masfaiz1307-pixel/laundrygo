import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { query } from '../config/db.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();
const BCRYPT_ROUNDS = 12;

router.use(requireAuth);

const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  phone: z.string().trim().max(40).optional().nullable(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8).max(128),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT id, email, role, full_name, phone, created_at, updated_at
       FROM users
       WHERE id = $1`,
      [req.user.id]
    );
    res.json({ profile: result.rows[0] });
  })
);

router.patch(
  '/',
  validate(updateProfileSchema),
  asyncHandler(async (req, res) => {
    const { fullName, phone } = req.body;
    const result = await query(
      `UPDATE users
       SET full_name = $1, phone = $2
       WHERE id = $3
       RETURNING id, email, role, full_name, phone, updated_at`,
      [fullName, phone || null, req.user.id]
    );
    res.json({ profile: result.rows[0] });
  })
);

router.patch(
  '/password',
  validate(changePasswordSchema),
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const result = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    const match = await bcrypt.compare(currentPassword, result.rows[0].password_hash);
    if (!match) {
      throw new AppError('Current password is incorrect.', 400);
    }
    const hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await query('UPDATE users SET password_hash = $1 WHERE id = $2', [hash, req.user.id]);
    res.json({ message: 'Password changed successfully.' });
  })
);

export default router;
