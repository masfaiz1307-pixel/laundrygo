import { Router } from 'express';
import { query } from '../config/db.js';
import { asyncHandler } from '../utils/errors.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth, requireRole('customer'));

router.get(
  '/my',
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT
         p.id, p.order_id, o.order_ref, p.amount, p.method, p.status,
         p.transaction_ref, p.paid_at, p.created_at
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       WHERE o.customer_id = $1
       ORDER BY p.created_at DESC`,
      [req.user.id]
    );
    res.json({ payments: result.rows });
  })
);

export default router;
