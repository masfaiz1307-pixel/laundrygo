/**
 * Shared UI helpers for Rumah Laundry (customer & admin).
 */

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[ch]));
}

export function money(amount) {
  const num = Number(amount || 0);
  return 'Rp' + num.toLocaleString('id-ID', { maximumFractionDigits: 0 });
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const STATUS_LABELS = {
  PENDING_APPROVAL: 'Pending Approval',
  CONFIRMED: 'Confirmed',
  PICKED_UP: 'Picked Up / Received',
  WASHING: 'Washing',
  READY: 'Ready',
  OUT_FOR_DELIVERY: 'Out for Delivery',
  COMPLETED: 'Completed',
  REJECTED: 'Rejected',
  CANCELLED: 'Cancelled',
};

export function statusLabel(status) {
  return STATUS_LABELS[status] || status || 'Unknown';
}

export function statusBadgeClass(status) {
  switch (status) {
    case 'COMPLETED':
    case 'READY':
      return 'badge-green';
    case 'PENDING_APPROVAL':
      return 'badge-amber';
    case 'REJECTED':
    case 'CANCELLED':
      return 'badge-red';
    case 'CONFIRMED':
    case 'PICKED_UP':
    case 'WASHING':
    case 'OUT_FOR_DELIVERY':
      return 'badge-blue';
    default:
      return 'badge-gray';
  }
}

export function paymentBadgeClass(status) {
  switch (status) {
    case 'paid':
      return 'badge-green';
    case 'partial':
      return 'badge-amber';
    case 'refunded':
      return 'badge-red';
    default:
      return 'badge-gray';
  }
}

export function toast(message, type = 'info') {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'toast-container';
    document.body.appendChild(container);
  }
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3500);
}
