import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();
router.use(requireAuth);

const addressSchema = z.object({
  label: z.string().trim().min(1).max(80),
  fullAddress: z.string().trim().min(5).max(500),
  recipientPhone: z.string().trim().max(40).optional().nullable(),
  isDefault: z.boolean().optional().default(false),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT id, label, full_address, recipient_phone, is_default, created_at, updated_at
       FROM addresses
       WHERE user_id = $1
       ORDER BY is_default DESC, created_at DESC`,
      [req.user.id]
    );
    res.json({ addresses: result.rows });
  })
);

router.post(
  '/',
  validate(addressSchema),
  asyncHandler(async (req, res) => {
    const { label, fullAddress, recipientPhone, isDefault } = req.body;

    const address = await withTransaction(async (client) => {
      if (isDefault) {
        await client.query('UPDATE addresses SET is_default = FALSE WHERE user_id = $1', [req.user.id]);
      }
      const inserted = await client.query(
        `INSERT INTO addresses (user_id, label, full_address, recipient_phone, is_default)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, label, full_address, recipient_phone, is_default, created_at, updated_at`,
        [req.user.id, label, fullAddress, recipientPhone || null, isDefault]
      );
      return inserted.rows[0];
    });

    res.status(201).json({ address });
  })
);

router.patch(
  '/:id',
  validate(addressSchema.partial()),
  asyncHandler(async (req, res) => {
    const { label, fullAddress, recipientPhone, isDefault } = req.body;

    const address = await withTransaction(async (client) => {
      const existing = await client.query(
        'SELECT * FROM addresses WHERE id = $1 AND user_id = $2',
        [req.params.id, req.user.id]
      );
      if (existing.rowCount === 0) {
        throw new AppError('Address not found.', 404);
      }

      if (isDefault === true) {
        await client.query('UPDATE addresses SET is_default = FALSE WHERE user_id = $1', [req.user.id]);
      }

      const current = existing.rows[0];
      const updated = await client.query(
        `UPDATE addresses
         SET label = $1, full_address = $2, recipient_phone = $3, is_default = $4
         WHERE id = $5 AND user_id = $6
         RETURNING id, label, full_address, recipient_phone, is_default, created_at, updated_at`,
        [
          label ?? current.label,
          fullAddress ?? current.full_address,
          recipientPhone === undefined ? current.recipient_phone : recipientPhone,
          isDefault ?? current.is_default,
          req.params.id,
          req.user.id,
        ]
      );
      return updated.rows[0];
    });

    res.json({ address });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await query(
      'DELETE FROM addresses WHERE id = $1 AND user_id = $2 RETURNING id',
      [req.params.id, req.user.id]
    );
    if (result.rowCount === 0) {
      throw new AppError('Address not found.', 404);
    }
    res.json({ message: 'Address deleted.' });
  })
);

export default router;
