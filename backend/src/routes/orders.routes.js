import { Router } from 'express';
import { z } from 'zod';
import { query, withTransaction } from '../config/db.js';
import { env } from '../config/env.js';
import { ORDER_STATUS, DELIVERY_STATUS, canTransition } from '../config/constants.js';
import { asyncHandler, AppError } from '../utils/errors.js';
import { generateOrderRef } from '../utils/orderRef.js';
import { createNotification } from '../utils/audit.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();
router.use(requireAuth);

const createOrderSchema = z.object({
  serviceId: z.string().uuid(),
  quantity: z.number().positive().max(500),
  fulfillmentType: z.enum(['pickup_delivery', 'drop_off']).default('pickup_delivery'),
  addressId: z.string().uuid().optional().nullable(),
  pickupSlot: z.string().trim().max(100).optional().nullable(),
  customerNotes: z.string().trim().max(500).optional().nullable(),
});

const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional().nullable(),
});

// List current customer's orders
router.get(
  '/',
  requireRole('customer'),
  asyncHandler(async (req, res) => {
    const status = req.query.status ? String(req.query.status).toUpperCase() : null;
    const params = [req.user.id];
    let filter = '';
    if (status) {
      params.push(status);
      filter = `AND o.status = $2`;
    }

    const result = await query(
      `SELECT
         o.id, o.order_ref, o.fulfillment_type, o.pickup_slot, o.status,
         o.subtotal, o.delivery_fee, o.total_amount,
         o.estimated_completion_at, o.created_at, o.updated_at,
         oi.service_name_snapshot, oi.pricing_unit_snapshot, oi.quantity,
         p.status AS payment_status,
         d.status AS delivery_status
       FROM orders o
       LEFT JOIN LATERAL (
         SELECT service_name_snapshot, pricing_unit_snapshot, quantity
         FROM order_items WHERE order_id = o.id ORDER BY created_at ASC LIMIT 1
       ) oi ON TRUE
       LEFT JOIN LATERAL (
         SELECT status FROM payments WHERE order_id = o.id ORDER BY created_at DESC LIMIT 1
       ) p ON TRUE
       LEFT JOIN deliveries d ON d.order_id = o.id
       WHERE o.customer_id = $1 ${filter}
       ORDER BY o.created_at DESC`,
      params
    );

    res.json({ orders: result.rows });
  })
);

// Create a new order — totals are computed strictly on the server from DB prices
router.post(
  '/',
  requireRole('customer'),
  validate(createOrderSchema),
  asyncHandler(async (req, res) => {
    const { serviceId, quantity, fulfillmentType, addressId, pickupSlot, customerNotes } = req.body;

    if (fulfillmentType === 'pickup_delivery' && !addressId) {
      throw new AppError('Please select a pickup address for pickup & delivery orders.', 400);
    }

    const created = await withTransaction(async (client) => {
      const svcRes = await client.query(
        'SELECT id, name, pricing_unit, unit_price, pickup_fee FROM services WHERE id = $1 AND is_active = TRUE',
        [serviceId]
      );
      if (svcRes.rowCount === 0) {
        throw new AppError('Selected service is not available.', 404);
      }
      const service = svcRes.rows[0];

      let addressSnapshot = null;
      if (fulfillmentType === 'pickup_delivery') {
        const addrRes = await client.query(
          'SELECT id, label, full_address, recipient_phone FROM addresses WHERE id = $1 AND user_id = $2',
          [addressId, req.user.id]
        );
        if (addrRes.rowCount === 0) {
          throw new AppError('Selected address not found.', 404);
        }
        const a = addrRes.rows[0];
        addressSnapshot = `${a.label}: ${a.full_address}${a.recipient_phone ? ` (${a.recipient_phone})` : ''}`;
      }

      // Server-side authoritative pricing calculation
      const unitPrice = Number(service.unit_price);
      const subtotal = Number((unitPrice * quantity).toFixed(2));
      const deliveryFee = fulfillmentType === 'pickup_delivery' ? Number(service.pickup_fee) : 0;
      const totalAmount = Number((subtotal + deliveryFee).toFixed(2));

      const estimatedCompletionAt = new Date(
        Date.now() + env.defaultEstimatedDays * 24 * 60 * 60 * 1000
      );
      const orderRef = generateOrderRef();

      const orderRes = await client.query(
        `INSERT INTO orders (
           order_ref, customer_id, address_id, fulfillment_type, pickup_slot,
           customer_notes, status, subtotal, delivery_fee, total_amount, estimated_completion_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING *`,
        [
          orderRef,
          req.user.id,
          fulfillmentType === 'pickup_delivery' ? addressId : null,
          fulfillmentType,
          fulfillmentType === 'pickup_delivery' ? pickupSlot || null : null,
          customerNotes || null,
          ORDER_STATUS.PENDING_APPROVAL,
          subtotal,
          deliveryFee,
          totalAmount,
          estimatedCompletionAt,
        ]
      );
      const order = orderRes.rows[0];

      await client.query(
        `INSERT INTO order_items (
           order_id, service_id, service_name_snapshot, pricing_unit_snapshot,
           unit_price_snapshot, quantity, line_total
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [order.id, service.id, service.name, service.pricing_unit, unitPrice, quantity, subtotal]
      );

      await client.query(
        `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, note)
         VALUES ($1, NULL, $2, $3, $4)`,
        [order.id, ORDER_STATUS.PENDING_APPROVAL, req.user.id, 'Order submitted by customer.']
      );

      await client.query(
        `INSERT INTO deliveries (order_id, type, status, address_snapshot)
         VALUES ($1, $2, $3, $4)`,
        [
          order.id,
          fulfillmentType,
          fulfillmentType === 'pickup_delivery' ? DELIVERY_STATUS.SCHEDULED : DELIVERY_STATUS.NOT_APPLICABLE,
          addressSnapshot,
        ]
      );

      await client.query(
        `INSERT INTO payments (order_id, amount, status)
         VALUES ($1, $2, 'unpaid')`,
        [order.id, totalAmount]
      );

      await createNotification(client, {
        userId: req.user.id,
        orderId: order.id,
        title: `Order ${orderRef} submitted`,
        message: 'Your order is pending owner approval. Initial estimated completion is ~3 days.',
      });

      return order;
    });

    res.status(201).json({ order: created });
  })
);

// Get single order detail (restricted to owner of the order)
router.get(
  '/:id',
  requireRole('customer'),
  asyncHandler(async (req, res) => {
    const orderRes = await query(
      `SELECT * FROM orders WHERE id = $1 AND customer_id = $2`,
      [req.params.id, req.user.id]
    );
    if (orderRes.rowCount === 0) {
      throw new AppError('Order not found.', 404);
    }

    const order = orderRes.rows[0];
    const [items, history, payments, delivery, feedback] = await Promise.all([
      query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY created_at ASC', [order.id]),
      query(
        `SELECT h.id, h.previous_status, h.new_status, h.note, h.created_at, u.full_name AS changed_by_name
         FROM order_status_history h
         LEFT JOIN users u ON u.id = h.changed_by
         WHERE h.order_id = $1
         ORDER BY h.created_at ASC`,
        [order.id]
      ),
      query('SELECT id, amount, method, status, transaction_ref, paid_at, created_at FROM payments WHERE order_id = $1 ORDER BY created_at DESC', [order.id]),
      query('SELECT * FROM deliveries WHERE order_id = $1', [order.id]),
      query('SELECT id, rating, comment, created_at FROM feedback WHERE order_id = $1', [order.id]),
    ]);

    res.json({
      order,
      items: items.rows,
      history: history.rows,
      payments: payments.rows,
      delivery: delivery.rows[0] || null,
      feedback: feedback.rows[0] || null,
    });
  })
);

// Cancel own order (allowed only from PENDING_APPROVAL or CONFIRMED)
router.post(
  '/:id/cancel',
  requireRole('customer'),
  asyncHandler(async (req, res) => {
    const updated = await withTransaction(async (client) => {
      const orderRes = await client.query(
        'SELECT * FROM orders WHERE id = $1 AND customer_id = $2 FOR UPDATE',
        [req.params.id, req.user.id]
      );
      if (orderRes.rowCount === 0) {
        throw new AppError('Order not found.', 404);
      }

      const order = orderRes.rows[0];
      if (!canTransition(order.status, ORDER_STATUS.CANCELLED)) {
        throw new AppError(`Order cannot be cancelled from status ${order.status}.`, 400);
      }

      const resOrder = await client.query(
        'UPDATE orders SET status = $1 WHERE id = $2 RETURNING *',
        [ORDER_STATUS.CANCELLED, order.id]
      );

      await client.query(
        `INSERT INTO order_status_history (order_id, previous_status, new_status, changed_by, note)
         VALUES ($1, $2, $3, $4, $5)`,
        [order.id, order.status, ORDER_STATUS.CANCELLED, req.user.id, req.body?.reason || 'Cancelled by customer.']
      );

      return resOrder.rows[0];
    });

    res.json({ order: updated });
  })
);

// Submit feedback for a completed order
router.post(
  '/:id/feedback',
  requireRole('customer'),
  validate(feedbackSchema),
  asyncHandler(async (req, res) => {
    const { rating, comment } = req.body;
    const orderRes = await query(
      'SELECT id, status FROM orders WHERE id = $1 AND customer_id = $2',
      [req.params.id, req.user.id]
    );
    if (orderRes.rowCount === 0) {
      throw new AppError('Order not found.', 404);
    }
    if (orderRes.rows[0].status !== ORDER_STATUS.COMPLETED) {
      throw new AppError('Feedback can only be submitted after an order is completed.', 400);
    }

    const inserted = await query(
      `INSERT INTO feedback (order_id, customer_id, rating, comment)
       VALUES ($1, $2, $3, $4)
       RETURNING id, rating, comment, created_at`,
      [req.params.id, req.user.id, rating, comment || null]
    );

    res.status(201).json({ feedback: inserted.rows[0] });
  })
);

export default router;
