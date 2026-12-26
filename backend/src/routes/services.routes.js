import { Router } from 'express';
import { query } from '../config/db.js';
import { asyncHandler, AppError } from '../utils/errors.js';

const router = Router();

// Public: list active services for customer homepage & order form
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const result = await query(
      `SELECT id, code, name, description, pricing_unit, unit_price, pickup_fee, owner_verified
       FROM services
       WHERE is_active = TRUE
       ORDER BY created_at ASC`
    );
    res.json({ services: result.rows });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await query(
      `SELECT id, code, name, description, pricing_unit, unit_price, pickup_fee, owner_verified
       FROM services
       WHERE id = $1 AND is_active = TRUE`,
      [req.params.id]
    );
    if (result.rowCount === 0) {
      throw new AppError('Service not found.', 404);
    }
    res.json({ service: result.rows[0] });
  })
);

export default router;
