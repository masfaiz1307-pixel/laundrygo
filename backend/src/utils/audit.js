/**
 * Write an entry to admin_activity_logs inside an existing transaction client.
 */
export async function logAdminActivity(client, { adminId, action, entityType, entityId = null, metadata = {} }) {
  await client.query(
    `INSERT INTO admin_activity_logs (admin_id, action, entity_type, entity_id, metadata)
     VALUES ($1, $2, $3, $4, $5::jsonb)`,
    [adminId, action, entityType, entityId, JSON.stringify(metadata)]
  );
}

/**
 * Create a customer/admin notification inside an existing transaction client.
 */
export async function createNotification(client, { userId, orderId = null, title, message }) {
  await client.query(
    `INSERT INTO notifications (user_id, order_id, title, message)
     VALUES ($1, $2, $3, $4)`,
    [userId, orderId, title, message]
  );
}
