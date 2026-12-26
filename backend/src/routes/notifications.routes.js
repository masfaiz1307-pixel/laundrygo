import { Router } from 'express';
import { query } from '../config/db.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT id, order_id, title, message, is_read, created_at
       FROM notifications
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [req.user.id]
    );
    res.json({ notifications: result.rows });
  })
);

router.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const result = await query(
      `UPDATE notifications
       SET is_read = TRUE
       WHERE id = $1 AND user_id = $2
       RETURNING id, is_read`,
      [req.params.id, req.user.id]
    );
    if (result.rowCount === 0) {
      throw new AppError('Notification not found.', 404);
    }
    res.json({ notification: result.rows[0] });
  })
);

export default router;
