export const ORDER_STATUS = Object.freeze({
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  CONFIRMED: 'CONFIRMED',
  PICKED_UP: 'PICKED_UP',
  WASHING: 'WASHING',
  READY: 'READY',
  OUT_FOR_DELIVERY: 'OUT_FOR_DELIVERY',
  COMPLETED: 'COMPLETED',
  REJECTED: 'REJECTED',
  CANCELLED: 'CANCELLED',
});

export const ALL_ORDER_STATUSES = Object.values(ORDER_STATUS);

export const ORDER_STATUS_LABELS = Object.freeze({
  PENDING_APPROVAL: 'Pending Approval',
  CONFIRMED: 'Confirmed',
  PICKED_UP: 'Picked Up / Received',
  WASHING: 'Washing',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
});

/**
 * Strict state machine for order transitions.
 * Prevents invalid jumps (e.g., PENDING_APPROVAL -> COMPLETED).
 */
export const ALLOWED_TRANSITIONS = Object.freeze({
  PENDING_APPROVAL: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  CONFIRMED: ['PICKED_UP', 'CANCELLED'],
  PICKED_UP: ['WASHING'],
  WASHING: ['READY'],
  READY: ['OUT_FOR_DELIVERY', 'COMPLETED'],
  OUT_FOR_DELIVERY: ['COMPLETED'],
  COMPLETED: [],
  REJECTED: [],
  CANCELLED: [],
});

export function canTransition(fromStatus, toStatus) {
  const allowed = ALLOWED_TRANSITIONS[fromStatus] || [];
  return allowed.includes(toStatus);
}

export const PAYMENT_STATUS = Object.freeze({
  UNPAID: 'unpaid',
  PARTIAL: 'partial',
  PAID: 'paid',
  REFUNDED: 'refunded',
});

export const DELIVERY_STATUS = Object.freeze({
  SCHEDULED: 'scheduled',
  PICKED_UP: 'picked_up',
  OUT_FOR_DELIVERY: 'out_for_delivery',
  DELIVERED: 'delivered',
  NOT_APPLICABLE: 'not_applicable',
});
