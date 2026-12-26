import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import {
  ALL_ORDER_STATUSES,
  ORDER_STATUS,
  DELIVERY_STATUS,
  canTransition,
  ORDER_STATUS_LABELS,
} from '../config/constants.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { logAdminActivity, createNotification } from '../utils/audit.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();
router.use(requireAuth, requireRole('admin'));

// ---------------- Schemas ----------------
const statusUpdateSchema = z.object({
  status: z.enum(ALL_ORDER_STATUSES),
  note: z.string().trim().max(500).optional().nullable(),
});

const orderMetaUpdateSchema = z.object({
  estimatedCompletionAt: z.string().datetime().optional(),
  internalNotes: z.string().trim().max(1000).optional().nullable(),
});

const serviceCreateSchema = z.object({
  code: z.string().trim().toUpperCase().min(2).max(40),
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  pricingUnit: z.enum(['kg', 'pcs', 'set']),
  unitPrice: z.number().min(0),
  pickupFee: z.number().min(0).default(0),
  isActive: z.boolean().default(true),
  ownerVerified: z.boolean().default(true),
});

const paymentCreateSchema = z.object({
  orderId: z.string().uuid(),
  amount: z.number().min(0),
  method: z.string().trim().max(60).optional().nullable(),
  status: z.enum(['unpaid', 'partial', 'paid', 'refunded']),
  transactionRef: z.string().trim().max(120).optional().nullable(),
  paidAt: z.string().datetime().optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

const paymentUpdateSchema = paymentCreateSchema.omit({ orderId: true }).partial();

const deliveryUpdateSchema = z.object({
  status: z.enum(['scheduled', 'picked_up', 'out_for_delivery', 'delivered', 'not_applicable']).optional(),
  scheduledPickupAt: z.string().datetime().optional().nullable(),
  pickedUpAt: z.string().datetime().optional().nullable(),
  scheduledDeliveryAt: z.string().datetime().optional().nullable(),
  deliveredAt: z.string().datetime().optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
});

// ---------------- Dashboard ----------------
router.get(
  '/dashboard',
  asyncHandler(async (_req, res) => {
    const [kpiRes, revenueRes, monthlyRes, recentRes, pendingRes] = await Promise.all([
      query(`
        SELECT
          COUNT(*)::int AS total_orders,
          COUNT(*) FILTER (WHERE status = 'PENDING_APPROVAL')::int AS new_orders,
          COUNT(*) FILTER (WHERE status IN ('CONFIRMED','PICKED_UP','WASHING'))::int AS in_progress_orders,
          COUNT(*) FILTER (WHERE status IN ('READY','OUT_FOR_DELIVERY'))::int AS ready_orders,
          COUNT(*) FILTER (WHERE status = 'COMPLETED')::int AS completed_orders,
          COUNT(*) FILTER (WHERE status = 'REJECTED')::int AS rejected_orders
        FROM orders
      `),
      query(`
        SELECT
          COALESCE(SUM(amount) FILTER (WHERE status = 'paid'), 0)::numeric(12,2) AS total_revenue,
          COALESCE(SUM(amount) FILTER (WHERE status = 'paid' AND DATE_TRUNC('month', COALESCE(paid_at, created_at)) = DATE_TRUNC('month', NOW())), 0)::numeric(12,2) AS monthly_revenue,
          COALESCE(SUM(amount) FILTER (WHERE status IN ('unpaid','partial')), 0)::numeric(12,2) AS pending_payments_amount
        FROM payments
      `),
      query(`
        SELECT
          TO_CHAR(DATE_TRUNC('month', COALESCE(paid_at, created_at)), 'YYYY-MM') AS month,
          COALESCE(SUM(amount), 0)::numeric(12,2) AS revenue
        FROM payments
        WHERE status = 'paid'
          AND COALESCE(paid_at, created_at) >= NOW() - INTERVAL '6 months'
        GROUP BY 1
        ORDER BY 1 ASC
      `),
      query(`
        SELECT o.id, o.order_ref, o.status, o.total_amount, o.created_at,
               u.full_name AS customer_name,
               oi.service_name_snapshot
        FROM orders o
        JOIN users u ON u.id = o.customer_id
        LEFT JOIN LATERAL (
          SELECT service_name_snapshot FROM order_items WHERE order_id = o.id ORDER BY created_at ASC LIMIT 1
        ) oi ON TRUE
        ORDER BY o.created_at DESC
        LIMIT 8
      `),
      query(`
        SELECT o.id, o.order_ref, o.fulfillment_type, o.pickup_slot, o.total_amount, o.created_at,
               u.full_name AS customer_name, u.phone AS customer_phone,
               oi.service_name_snapshot, oi.quantity, oi.pricing_unit_snapshot
        FROM orders o
        JOIN users u ON u.id = o.customer_id
        LEFT JOIN LATERAL (
          SELECT service_name_snapshot, quantity, pricing_unit_snapshot
          FROM order_items WHERE order_id = o.id ORDER BY created_at ASC LIMIT 1
        ) oi ON TRUE
        WHERE o.status = 'PENDING_APPROVAL'
        ORDER BY o.created_at ASC
        LIMIT 10
      `),
    ]);

    res.json({
      kpis: kpiRes.rows[0],
      revenue: revenueRes.rows[0],
      monthlyRevenue: monthlyRes.rows,
      recentOrders: recentRes.rows,
      pendingApprovals: pendingRes.rows,
    });
  })
);

// ---------------- Orders ----------------
router.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const search = req.query.search ? String(req.query.search).trim() : '';
    const status = req.query.status ? String(req.query.status).toUpperCase() : '';
    const from = req.query.from ? String(req.query.from) : '';
    const to = req.query.to ? String(req.query.to) : '';

    const conditions = [];
    const params = [];

    if (search) {
      params.push(`%${search}%`);
      conditions.push(`(o.order_ref ILIKE $${params.length} OR u.full_name ILIKE $${params.length} OR u.email ILIKE $${params.length})`);
    }
    if (status && ALL_ORDER_STATUSES.includes(status)) {
      params.push(status);
      conditions.push(`o.status = $${params.length}`);
    }
    if (from) {
      params.push(from);
      conditions.push(`o.created_at >= $${params.length}::date`);
    }
    if (to) {
      params.push(to);
      conditions.push(`o.created_at < ($${params.length}::date + INTERVAL '1 day')`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const result = await query(
      `SELECT
         o.id, o.order_ref, o.fulfillment_type, o.pickup_slot, o.status,
         o.subtotal, o.delivery_fee, o.total_amount, o.estimated_completion_at,
         o.created_at, o.updated_at,
         u.id AS customer_id, u.full_name AS customer_name, u.email AS customer_email, u.phone AS customer_phone,
         oi.service_name_snapshot, oi.quantity, oi.pricing_unit_snapshot,
         p.status AS payment_status,
         d.status AS delivery_status
       FROM orders o
       JOIN users u ON u.id = o.customer_id
       LEFT JOIN LATERAL (
         SELECT service_name_snapshot, quantity, pricing_unit_snapshot
         FROM order_items WHERE order_id = o.id ORDER BY created_at ASC LIMIT 1
       ) oi ON TRUE
       LEFT JOIN LATERAL (
         SELECT status FROM payments WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1
       ) p ON TRUE
       LEFT JOIN deliveries d ON d.order_id = o.id
       ${where}
       ORDER BY o.created_at DESC`,
      params
    );

    res.json({ orders: result.rows });
  })
);

router.get(
  '/orders/:id',
  asyncHandler(async (req, res) => {
    const orderRes = await query(
      `SELECT o.*, u.full_name AS customer_name, u.email AS customer_email, u.phone AS customer_phone
       FROM orders o
       JOIN users u ON u.id = o.customer_id
       WHERE o.id = $1`,
      [req.params.id]
    );
    if (orderRes.rowCount === 0) {
      throw new AppError('Order not found.', 404);
    }

    const order = orderRes.rows[0];
    const [items, history, payments, delivery] = await Promise.all([
      query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at ASC', [order.id]),
      query(
        `SELECT h.*, u.full_name AS changed_by_name
         FROM order_status_history h
         LEFT JOIN users u ON u.id = h.changed_by
         WHERE h.order_id = $1
         ORDER BY h.created_at ASC`,
        [order.id]
      ),
      query('SELECT * FROM payments WHERE order_id = $1 ORDER BY created_at DESC', [order.id]),
      query('SELECT * FROM deliveries WHERE order_id = $1', [order.id]),
    ]);

    res.json({
      order,
      items: items.rows,
      history: history.rows,
      payments: payments.rows,
      delivery: delivery.rows[0] || null,
    });
  })
);

router.patch(
  '/orders/:id/status',
  validate(statusUpdateSchema),
  asyncHandler(async (req, res) => {
    const { status: newStatus, note } = req.body;

    const updated = await withTransaction(async (client) => {
      const orderRes = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (orderRes.rowCount === 0) {
        throw new AppError('Order not found.', 404);
      }

      const order = orderRes.rows[0];
      if (!canTransition(order.status, newStatus)) {
        throw new AppError(`Invalid status transition from ${order.status} to ${newStatus}.`, 400);
      }

      const resOrder = await client.query(
        'UPDATE orders SET status = $1 WHERE id = $2 RETURNING *',
        [newStatus, order.id]
      );

      await client.query(
        `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, note)
         VALUES ($1, $2, $3, $4, $5)`,
        [order.id, order.status, newStatus, req.user.id, note || null]
      );

      // Keep delivery status aligned with order milestones
      if (order.fulfillment_type === 'pickup_delivery') {
        if (newStatus === ORDER_STATUS.PICKED_UP) {
          await client.query(
            `UPDATE deliveries SET status = $1, picked_up_at = COALESCE(picked_up_at, NOW()) WHERE order_id = $2`,
            [DELIVERY_STATUS.PICKED_UP, order.id]
          );
        } else if (newStatus === ORDER_STATUS.OUT_FOR_DELIVERY) {
          await client.query(
            `UPDATE deliveries SET status = $1 WHERE order_id = $2`,
            [DELIVERY_STATUS.OUT_FOR_DELIVERY, order.id]
          );
        } else if (newStatus === ORDER_STATUS.COMPLETED) {
          await client.query(
            `UPDATE deliveries SET status = $1, delivered_at = COALESCE(delivered_at, NOW()) WHERE order_id = $2`,
            [DELIVERY_STATUS.DELIVERED, order.id]
          );
        }
      }

      await createNotification(client, {
        userId: order.customer_id,
        orderId: order.id,
        title: `Order ${order.order_ref}: ${ORDER_STATUS_LABELS[newStatus]}`,
        message: note || `Your order status is now ${ORDER_STATUS_LABELS[newStatus]}.`,
      });

      await logAdminActivity(client, {
        adminId: req.user.id,
        action: 'ORDER_STATUS_UPDATE',
        entityType: 'order',
        entityId: order.id,
        metadata: { from: order.status, to: newStatus, note: note || null },
      });

      return resOrder.rows[0];
    });

    res.json({ order: updated });
  })
);

router.patch(
  '/orders/:id',
  validate(orderMetaUpdateSchema),
  asyncHandler(async (req, res) => {
    const { estimatedCompletionAt, internalNotes } = req.body;

    const updated = await withTransaction(async (client) => {
      const existing = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [req.params.id]);
      if (existing.rowCount === 0) {
        throw new AppError('Order not found.', 404);
      }

      const current = existing.rows[0];
      const resOrder = await client.query(
        `UPDATE orders
         SET estimated_completion_at = $1, internal_notes = $2
         WHERE id = $3
         RETURNING *`,
        [
          estimatedCompletionAt ?? current.estimated_completion_at,
          internalNotes === undefined ? current.internal_notes : internalNotes,
          current.id,
        ]
      );

      await logAdminActivity(client, {
        adminId: req.user.id,
        action: 'ORDER_META_UPDATE',
        entityType: 'order',
        entityId: current.id,
        metadata: { estimatedCompletionAt, internalNotesUpdated: internalNotes !== undefined },
      });

      return resOrder.rows[0];
    });

    res.json({ order: updated });
  })
);

// ---------------- Services ----------------
router.get(
  '/services',
  asyncHandler(async (_req, res) => {
    const result = await query('SELECT * FROM services ORDER BY created_at ASC');
    res.json({ services: result.rows });
  })
);

router.post(
  '/services',
  validate(serviceCreateSchema),
  asyncHandler(async (req, res) => {
    const { code, name, description, pricingUnit, unitPrice, pickupFee, isActive, ownerVerified } = req.body;

    const service = await withTransaction(async (client) => {
      const inserted = await client.query(
        `INSERT INTO services (code, name, description, pricing_unit, unit_price, pickup_fee, is_active, owner_verified)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING *`,
        [code, name, description || null, pricingUnit, unitPrice, pickupFee, isActive, ownerVerified]
      );
      await logAdminActivity(client, {
        adminId: req.user.id,
        action: 'SERVICE_CREATE',
        entityType: 'service',
        entityId: inserted.rows[0].id,
        metadata: { code, name, unitPrice },
      });
      return inserted.rows[0];
    });

    res.status(201).json({ service });
  })
);

router.patch(
  '/services/:id',
  validate(serviceCreateSchema.partial()),
  asyncHandler(async (req, res) => {
    const { code, name, description, pricingUnit, unitPrice, pickupFee, isActive, ownerVerified } = req.body;

    const service = await withTransaction(async (client) => {
      const existing = await client.query('SELECT * FROM services WHERE id = $1', [req.params.id]);
      if (existing.rowCount === 0) {
        throw new AppError('Service not found.', 404);
      }
      const c = existing.rows[0];
      const updated = await client.query(
        `UPDATE services
         SET code = $1, name = $2, description = $3, pricing_unit = $4,
             unit_price = $5, pickup_fee = $6, is_active = $7, owner_verified = $8
         WHERE id = $9
         RETURNING *`,
        [
          code ?? c.code,
          name ?? c.name,
          description === undefined ? c.description : description,
          pricingUnit ?? c.pricing_unit,
          unitPrice ?? c.unit_price,
          pickupFee ?? c.pickup_fee,
          isActive ?? c.is_active,
          ownerVerified ?? c.owner_verified,
          req.params.id,
        ]
      );
      await logAdminActivity(client, {
        adminId: req.user.id,
        action: 'SERVICE_UPDATE',
        entityType: 'service',
        entityId: req.params.id,
        metadata: req.body,
      });
      return updated.rows[0];
    });

    res.json({ service });
  })
);

// Soft-deactivate so historical order_items references remain valid
router.delete(
  '/services/:id',
  asyncHandler(async (req, res) => {
    const service = await withTransaction(async (client) => {
      const updated = await client.query(
        'UPDATE services SET is_active = FALSE WHERE id = $1 RETURNING *',
        [req.params.id]
      );
      if (updated.rowCount === 0) {
        throw new AppError('Service not found.', 404);
      }
      await logAdminActivity(client, {
        adminId: req.user.id,
        action: 'SERVICE_DEACTIVATE',
        entityType: 'service',
        entityId: req.params.id,
      });
      return updated.rows[0];
    });
    res.json({ message: 'Service deactivated.', service });
  })
);

// ---------------- Customers ----------------
router.get(
  '/customers',
  asyncHandler(async (req, res) => {
    const search = req.query.search ? String(req.query.search).trim() : '';
    const params = [];
    let filter = '';
    if (search) {
      params.push(`%${search}%`);
      filter = `AND (u.full_name ILIKE $1 OR u.email ILIKE $1 OR COALESCE(u.phone,'') ILIKE $1)`;
    }

    const result = await query(
      `SELECT
         u.id, u.full_name, u.email, u.phone, u.is_active, u.created_at,
         COUNT(o.id)::int AS total_orders,
         COALESCE(SUM(o.total_amount) FILTER (WHERE o.status = 'COMPLETED'), 0)::numeric(12,2) AS completed_spend
       FROM users u
       LEFT JOIN orders o ON o.customer_id = u.id
       WHERE u.role = 'customer' ${filter}
       GROUP BY u.id
       ORDER BY u.created_at DESC`,
      params
    );
    res.json({ customers: result.rows });
  })
);

router.get(
  '/customers/:id',
  asyncHandler(async (req, res) => {
    const userRes = await query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.is_active, u.created_at, cp.notes
       FROM users u
       LEFT JOIN customer_profiles cp ON cp.user_id = u.id
       WHERE u.id = $1 AND u.role = 'customer'`,
      [req.params.id]
    );
    if (userRes.rowCount === 0) {
      throw new AppError('Customer not found.', 404);
    }

    const [addresses, orders] = await Promise.all([
      query('SELECT * FROM addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC', [req.params.id]),
      query('SELECT id, order_ref, status, total_amount, fulfillment_type, created_at FROM orders WHERE customer_id = $1 ORDER BY created_at DESC', [req.params.id]),
    ]);

    res.json({
      customer: userRes.rows[0],
      addresses: addresses.rows,
      orders: orders.rows,
    });
  })
);

// ---------------- Payments ----------------
router.get(
  '/payments',
  asyncHandler(async (req, res) => {
    const status = req.query.status ? String(req.query.status).toLowerCase() : '';
    const params = [];
    let where = '';
    if (status) {
      params.push(status);
      where = `WHERE p.status = $1`;
    }

    const result = await query(
      `SELECT p.*, o.order_ref, o.total_amount AS order_total, u.full_name AS customer_name
       FROM payments p
       JOIN orders o ON o.id = p.order_id
       JOIN users u ON u.id = o.customer_id
       ${where}
       ORDER BY p.created_at DESC`,
      params
    );
    res.json({ payments: result.rows });
  })
);

router.post(
  '/payments',
  validate(paymentCreateSchema),
  asyncHandler(async (req, res) => {
    const { orderId, amount, method, status, transactionRef, paidAt, notes } = req.body;

    const payment = await withTransaction(async (client) => {
      const orderCheck = await client.query('SELECT id FROM orders WHERE id = $1', [orderId]);
      if (orderCheck.rowCount === 0) {
        throw new AppError('Order not found.', 404);
      }

      const inserted = await client.query(
        `INSERT INTO payments (order_id, amount, method, status, transaction_ref, paid_at, recorded_by, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         RETURNING *`,
        [
          orderId,
          amount,
          method || null,
          status,
          transactionRef || null,
          status === 'paid' ? paidAt || new Date().toISOString() : paidAt || null,
          req.user.id,
          notes || null,
        ]
      );

      await logAdminActivity(client, {
        adminId: req.user.id,
        action: 'PAYMENT_RECORD',
        entityType: 'payment',
        entityId: inserted.rows[0].id,
        metadata: { orderId, amount, status, method },
      });

      return inserted.rows[0];
    });

    res.status(201).json({ payment });
  })
);

router.patch(
  '/payments/:id',
  validate(paymentUpdateSchema),
  asyncHandler(async (req, res) => {
    const payment = await withTransaction(async (client) => {
      const existing = await client.query('SELECT * FROM payments WHERE id = $1', [req.params.id]);
      if (existing.rowCount === 0) {
        throw new AppError('Payment not found.', 404);
      }
      const c = existing.rows[0];
      const nextStatus = req.body.status ?? c.status;
      const nextPaidAt =
        req.body.paidAt !== undefined
          ? req.body.paidAt
          : nextStatus === 'paid' && !c.paid_at
          ? new Date().toISOString()
          : c.paid_at;

      const updated = await client.query(
        `UPDATE payments
         SET amount = $1, method = $2, status = $3, transaction_ref = $4,
             paid_at = $5, notes = $6, recorded_by = $7
         WHERE id = $8
         RETURNING *`,
        [
          req.body.amount ?? c.amount,
          req.body.method === undefined ? c.method : req.body.method,
          nextStatus,
          req.body.transactionRef === undefined ? c.transaction_ref : req.body.transactionRef,
          nextPaidAt,
          req.body.notes === undefined ? c.notes : req.body.notes,
          req.user.id,
          req.params.id,
        ]
      );

      await logAdminActivity(client, {
        adminId: req.user.id,
        action: 'PAYMENT_UPDATE',
        entityType: 'payment',
        entityId: req.params.id,
        metadata: req.body,
      });

      return updated.rows[0];
    });

    res.json({ payment });
  })
);

// ---------------- Deliveries ----------------
router.get(
  '/deliveries',
  asyncHandler(async (_req, res) => {
    const result = await query(
      `SELECT d.*, o.order_ref, o.status AS order_status, o.pickup_slot,
              u.full_name AS customer_name, u.phone AS customer_phone
       FROM deliveries d
       JOIN orders o ON o.id = d.order_id
       JOIN users u ON u.id = o.customer_id
       ORDER BY d.updated_at DESC`
    );
    res.json({ deliveries: result.rows });
  })
);

router.patch(
  '/deliveries/:id',
  validate(deliveryUpdateSchema),
  asyncHandler(async (req, res) => {
    const delivery = await withTransaction(async (client) => {
      const existing = await client.query('SELECT * FROM deliveries WHERE id = $1', [req.params.id]);
      if (existing.rowCount === 0) {
        throw new AppError('Delivery record not found.', 404);
      }
      const c = existing.rows[0];
      const updated = await client.query(
        `UPDATE deliveries
         SET status = $1, scheduled_pickup_at = $2, picked_up_at = $3,
             scheduled_delivery_at = $4, delivered_at = $5, notes = $6
         WHERE id = $7
         RETURNING *`,
        [
          req.body.status ?? c.status,
          req.body.scheduledPickupAt === undefined ? c.scheduled_pickup_at : req.body.scheduledPickupAt,
          req.body.pickedUpAt === undefined ? c.picked_up_at : req.body.pickedUpAt,
          req.body.scheduledDeliveryAt === undefined ? c.scheduled_delivery_at : req.body.scheduledDeliveryAt,
          req.body.deliveredAt === undefined ? c.delivered_at : req.body.deliveredAt,
          req.body.notes === undefined ? c.notes : req.body.notes,
          req.params.id,
        ]
      );

      await logAdminActivity(client, {
        adminId: req.user.id,
        action: 'DELIVERY_UPDATE',
        entityType: 'delivery',
        entityId: req.params.id,
        metadata: req.body,
      });

      return updated.rows[0];
    });
    res.json({ delivery });
  })
);

// ---------------- Reports ----------------
router.get(
  '/reports',
  asyncHandler(async (_req, res) => {
    const [dailyRes, monthlyRes, popularRes, statusRes] = await Promise.all([
      query(`
        SELECT
          TO_CHAR(DATE_TRUNC('day', COALESCE(paid_at, created_at)), 'YYYY-MM-DD') AS day,
          COALESCE(SUM(amount), 0)::numeric(12,2) AS revenue
        FROM payments
        WHERE status = 'paid'
          AND COALESCE(paid_at, created_at) >= NOW() - INTERVAL '30 days'
        GROUP BY 1
        ORDER BY 1 ASC
      `),
      query(`
        SELECT
          TO_CHAR(DATE_TRUNC('month', COALESCE(paid_at, created_at)), 'YYYY-MM') AS month,
          COALESCE(SUM(amount), 0)::numeric(12,2) AS revenue
        FROM payments
        WHERE status = 'paid'
          AND COALESCE(paid_at, created_at) >= NOW() - INTERVAL '12 months'
        GROUP BY 1
        ORDER BY 1 ASC
      `),
      query(`
        SELECT
          oi.service_name_snapshot AS service_name,
          oi.pricing_unit_snapshot AS pricing_unit,
          COUNT(*)::int AS order_count,
          COALESCE(SUM(oi.quantity), 0)::numeric(12,2) AS total_quantity,
          COALESCE(SUM(oi.line_total), 0)::numeric(12,2) AS total_sales
        FROM order_items oi
        JOIN orders o ON o.id = oi.order_id
        WHERE o.status NOT IN ('REJECTED', 'CANCELLED')
        GROUP BY 1, 2
        ORDER BY order_count DESC
      `),
      query(`
        SELECT status, COUNT(*)::int AS count
        FROM orders
        GROUP BY status
        ORDER BY status ASC
      `),
    ]);

    res.json({
      dailyRevenue: dailyRes.rows,
      monthlyRevenue: monthlyRes.rows,
      popularServices: popularRes.rows,
      orderStatusBreakdown: statusRes.rows,
    });
  })
);

// ---------------- Activity Logs ----------------
router.get(
  '/activity-logs',
  asyncHandler(async (_req, res) => {
    const result = await query(
      `SELECT l.id, l.action, l.entity_type, l.entity_id, l.metadata, l.created_at,
              u.full_name AS admin_name
       FROM admin_activity_logs l
       LEFT JOIN users u ON u.id = l.admin_id
       ORDER BY l.created_at DESC
       LIMIT 100`
    );
    res.json({ logs: result.rows });
  })
);

export default router;
