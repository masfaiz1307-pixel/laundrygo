import { apiFetch } from './api.js';
import {
  esc,
  money,
  formatDate,
  formatDateTime,
  STATUS_LABELS,
  statusLabel,
  statusBadgeClass,
  paymentBadgeClass,
  toast,
} from './ui.js';

// Mirrors backend ALLOWED_TRANSITIONS in backend/src/config/constants.js
const ALLOWED_TRANSITIONS = {
  PENDING_APPROVAL: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  CONFIRMED: ['PICKED_UP', 'CANCELLED'],
  PICKED_UP: ['WASHING'],
  WASHING: ['READY'],
  READY: ['OUT_FOR_DELIVERY', 'COMPLETED'],
  OUT_FOR_DELIVERY: ['COMPLETED'],
  COMPLETED: [],
  REJECTED: [],
  CANCELLED: [],
};

const NAV_ITEMS = [
  { key: 'dashboard', label: 'Dashboard', icon: '&#9635;' },
  { key: 'orders', label: 'Orders', icon: '&#9776;' },
  { key: 'services', label: 'Services', icon: '&#10023;' },
  { key: 'customers', label: 'Customers', icon: '&#9787;' },
  { key: 'payments', label: 'Payments', icon: '&#9673;' },
  { key: 'deliveries', label: 'Deliveries', icon: '&#10148;' },
  { key: 'reports', label: 'Reports', icon: '&#9636;' },
  { key: 'settings', label: 'Settings', icon: '&#9881;' },
];

const state = {
  user: null,
  tab: 'dashboard',
  sidebarOpen: false,
  orderFilters: { search: '', status: '', from: '', to: '' },
  customerSearch: '',
  paymentStatusFilter: '',
  cachedOrders: [],
  cachedServices: [],
};

const adminRoot = document.getElementById('adminRoot');
const modalRoot = document.getElementById('modalRoot');

// ---------- Init ----------
async function init() {
  try {
    const { user } = await apiFetch('/auth/me');
    if (user.role !== 'admin') {
      renderNotAdmin(user);
      return;
    }
    state.user = user;
    renderShell();
    await loadCurrentTab();
  } catch {
    renderLogin();
  }
}

function renderNotAdmin(user) {
  adminRoot.innerHTML = `
    <div class="admin-login-wrap">
      <div class="card admin-login-card stack-md">
        <h1 style="margin:0;font-size:1.35rem;">Admin Access Required</h1>
        <p class="muted text-sm" style="margin:0;">
          You are currently signed in as customer <strong>${esc(user.email)}</strong>.
          Log out to sign in with an administrator account.
        </p>
        <a href="/" class="btn btn-secondary btn-block">Back to Customer Site</a>
        <button type="button" class="btn btn-outline btn-block" id="switchAdminLogout">Log out</button>
      </div>
    </div>
  `;
  document.getElementById('switchAdminLogout').addEventListener('click', async () => {
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
    state.user = null;
    renderLogin();
  });
}

function renderLogin() {
  closeModal();
  adminRoot.innerHTML = `
    <div class="admin-login-wrap">
      <div class="card admin-login-card stack-md">
        <div class="brand-inline">
          <span class="brand-mark">RL</span>
          <span>Rumah Laundry Admin</span>
        </div>
        <div>
          <h1 style="margin:0 0 4px;font-size:1.35rem;">Administrator Sign In</h1>
          <p class="muted text-sm" style="margin:0;">Authorized owner/admin accounts only. Credentials are verified server-side.</p>
        </div>
        <form id="adminLoginForm">
          <div class="field">
            <label for="adminEmail">Admin email</label>
            <input id="adminEmail" type="email" autocomplete="email" placeholder="owner@rumahlaundry.com" required>
          </div>
          <div class="field">
            <label for="adminPassword">Password</label>
            <input id="adminPassword" type="password" autocomplete="current-password" placeholder="Enter password" required>
          </div>
          <button type="submit" class="btn btn-block" id="adminLoginBtn">Sign in to Dashboard</button>
        </form>
        <div class="text-xs muted" style="text-align:center;">
          Customer? <a href="/" class="link-btn text-xs">Go to customer website</a>
        </div>
      </div>
    </div>
  `;

  document.getElementById('adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('adminLoginBtn');
    btn.disabled = true;
    try {
      const { user } = await apiFetch('/auth/login', {
        method: 'POST',
        body: {
          email: document.getElementById('adminEmail').value.trim(),
          password: document.getElementById('adminPassword').value,
        },
      });
      if (user.role !== 'admin') {
        await apiFetch('/auth/logout', { method: 'POST' }).catch(() => {});
        throw new Error('This account does not have admin privileges.');
      }
      state.user = user;
      toast(`Welcome, ${user.full_name}`, 'success');
      renderShell();
      await loadCurrentTab();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

// ---------- App Shell ----------
function renderShell() {
  const currentNav = NAV_ITEMS.find((n) => n.key === state.tab) || NAV_ITEMS[0];
  adminRoot.innerHTML = `
    <div class="admin-shell">
      <div class="sidebar-backdrop ${state.sidebarOpen ? '' : 'hidden'}" id="sidebarBackdrop"></div>
      <aside class="admin-sidebar ${state.sidebarOpen ? 'open' : ''}" id="adminSidebar" aria-label="Admin navigation">
        <div class="sidebar-brand">
          <span class="brand-inline">
            <span class="brand-mark">RL</span>
            <span>Rumah Laundry</span>
          </span>
          <button type="button" class="sidebar-close" id="sidebarClose" aria-label="Close menu">&times;</button>
        </div>
        <nav class="sidebar-nav">
          ${NAV_ITEMS.map(
            (item) => `
            <button type="button" class="sidebar-link ${state.tab === item.key ? 'active' : ''}" data-admin-tab="${item.key}">
              <span class="nav-icon">${item.icon}</span>
              <span>${item.label}</span>
            </button>
          `
          ).join('')}
        </nav>
        <div class="sidebar-footer">
          <button type="button" class="sidebar-link" id="sidebarLogoutBtn" style="color:var(--danger);">
            <span class="nav-icon">&#10162;</span>
            <span>Logout</span>
          </button>
        </div>
      </aside>

      <div class="admin-main-wrap">
        <header class="admin-topbar">
          <div class="topbar-left">
            <button type="button" class="menu-toggle" id="menuToggle" aria-label="Open menu">&#9776;</button>
            <h1 class="topbar-title" id="topbarTitle">${esc(currentNav.label)}</h1>
          </div>
          <div class="topbar-right">
            <span class="admin-user-pill">${esc(state.user.full_name)}</span>
            <button type="button" class="btn btn-outline btn-sm" id="topbarRefreshBtn">Refresh</button>
          </div>
        </header>
        <main class="admin-content" id="adminContent">
          <div class="card muted">Loading...</div>
        </main>
      </div>
    </div>
  `;

  document.getElementById('menuToggle').addEventListener('click', () => setSidebar(true));
  document.getElementById('sidebarClose').addEventListener('click', () => setSidebar(false));
  document.getElementById('sidebarBackdrop').addEventListener('click', () => setSidebar(false));
  document.getElementById('sidebarLogoutBtn').addEventListener('click', logout);
  document.getElementById('topbarRefreshBtn').addEventListener('click', () => loadCurrentTab());

  document.querySelectorAll('[data-admin-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tab = btn.dataset.adminTab;
      state.sidebarOpen = false;
      renderShell();
      loadCurrentTab();
    });
  });
}

function setSidebar(open) {
  state.sidebarOpen = open;
  document.getElementById('adminSidebar')?.classList.toggle('open', open);
  document.getElementById('sidebarBackdrop')?.classList.toggle('hidden', !open);
}

async function logout() {
  try {
    await apiFetch('/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
  state.user = null;
  toast('Logged out.', 'success');
  renderLogin();
}

async function loadCurrentTab() {
  const container = document.getElementById('adminContent');
  if (!container) return;
  container.innerHTML = `<div class="card muted">Loading ${esc(state.tab)}...</div>`;
  try {
    switch (state.tab) {
      case 'dashboard':
        return await renderDashboard(container);
      case 'orders':
        return await renderOrders(container);
      case 'services':
        return await renderServices(container);
      case 'customers':
        return await renderCustomers(container);
      case 'payments':
        return await renderPayments(container);
      case 'deliveries':
        return await renderDeliveries(container);
      case 'reports':
        return await renderReports(container);
      case 'settings':
        return await renderSettings(container);
    }
  } catch (err) {
    if (err.status === 401) {
      state.user = null;
      renderLogin();
      toast('Session expired. Please sign in again.', 'error');
      return;
    }
    container.innerHTML = `<div class="card" style="color:var(--danger);">Error: ${esc(err.message)}</div>`;
  }
}

// ---------- Chart Helper ----------
function renderBarChart(items, labelKey, valueKey, emptyText = 'No revenue data yet.') {
  if (!items || items.length === 0) {
    return `<div class="empty-state">${esc(emptyText)}</div>`;
  }
  const maxVal = Math.max(...items.map((i) => Number(i[valueKey] || 0)), 1);
  return `
    <div class="chart-wrap">
      <div class="bar-chart">
        ${items
          .map((item) => {
            const val = Number(item[valueKey] || 0);
            const pct = Math.max(4, Math.round((val / maxVal) * 100));
            return `
            <div class="bar-col">
              <div class="bar-val">${val >= 1000 ? `${Math.round(val / 1000)}k` : val}</div>
              <div class="bar-fill" style="height:${pct}%;" title="${esc(item[labelKey])}: ${money(val)}"></div>
              <div class="bar-label">${esc(item[labelKey])}</div>
            </div>
          `;
          })
          .join('')}
      </div>
    </div>
  `;
}

// ---------- 1. Dashboard ----------
async function renderDashboard(container) {
  const data = await apiFetch('/admin/dashboard');
  const { kpis, revenue, monthlyRevenue, recentOrders, pendingApprovals } = data;

  container.innerHTML = `
    <div class="kpi-grid cols-6">
      <div class="kpi-card accent">
        <span class="kpi-label">Total Orders</span>
        <span class="kpi-value">${kpis.total_orders}</span>
      </div>
      <div class="kpi-card soft">
        <span class="kpi-label">New Orders</span>
        <span class="kpi-value">${kpis.new_orders}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">In Progress</span>
        <span class="kpi-value">${kpis.in_progress_orders}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Ready</span>
        <span class="kpi-value">${kpis.ready_orders}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Completed</span>
        <span class="kpi-value">${kpis.completed_orders}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Rejected</span>
        <span class="kpi-value">${kpis.rejected_orders}</span>
      </div>
    </div>

    <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
      <div class="kpi-card">
        <span class="kpi-label">Total Paid Revenue</span>
        <span class="kpi-value" style="color:var(--primary);">${money(revenue.total_revenue)}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">This Month Revenue</span>
        <span class="kpi-value">${money(revenue.monthly_revenue)}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-label">Unpaid / Partial</span>
        <span class="kpi-value" style="color:var(--warning-text);">${money(revenue.pending_payments_amount)}</span>
      </div>
    </div>

    <div class="panel-grid cols-2">
      <section class="card">
        <div class="panel-head">
          <h2>Monthly Revenue (Last 6 Months)</h2>
        </div>
        ${renderBarChart(monthlyRevenue, 'month', 'revenue', 'No paid revenue recorded yet.')}
      </section>

      <section class="card">
        <div class="panel-head">
          <h2>Pending Approvals (${pendingApprovals.length})</h2>
          <button type="button" class="link-btn text-sm" id="dashGoOrders">View all</button>
        </div>
        <div class="stack-sm">
          ${
            pendingApprovals
              .map(
                (o) => `
              <div class="card" style="padding:12px;background:var(--bg);box-shadow:none;">
                <div class="row-between">
                  <strong>${esc(o.order_ref)}</strong>
                  <span class="badge badge-amber">Pending</span>
                </div>
                <div class="text-sm" style="margin:4px 0;">
                  ${esc(o.customer_name)} &middot; ${esc(o.service_name_snapshot || 'Laundry')} (${esc(o.quantity || '')} ${esc(o.pricing_unit_snapshot || '')})
                </div>
                <div class="row-between">
                  <strong class="text-sm" style="color:var(--primary);">${money(o.total_amount)}</strong>
                  <div class="table-actions">
                    <button type="button" class="btn btn-sm" data-quick-approve="${esc(o.id)}">Approve</button>
                    <button type="button" class="btn btn-danger btn-sm" data-quick-reject="${esc(o.id)}">Reject</button>
                    <button type="button" class="btn btn-outline btn-sm" data-view-order="${esc(o.id)}">Details</button>
                  </div>
                </div>
              </div>
            `
              )
              .join('') || '<div class="empty-state" style="padding:24px 10px;">All caught up! No pending approvals.</div>'
          }
        </div>
      </section>
    </div>

    <section class="card">
      <div class="panel-head">
        <h2>Recent Orders</h2>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Order Ref</th>
              <th>Customer</th>
              <th>Service</th>
              <th>Status</th>
              <th>Total</th>
              <th>Date</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${
              recentOrders
                .map(
                  (o) => `
                <tr>
                  <td><strong>${esc(o.order_ref)}</strong></td>
                  <td>${esc(o.customer_name)}</td>
                  <td>${esc(o.service_name_snapshot || '—')}</td>
                  <td><span class="badge ${statusBadgeClass(o.status)}">${esc(statusLabel(o.status))}</span></td>
                  <td><strong>${money(o.total_amount)}</strong></td>
                  <td class="text-xs muted">${formatDate(o.created_at)}</td>
                  <td><button type="button" class="btn btn-secondary btn-sm" data-view-order="${esc(o.id)}">Manage</button></td>
                </tr>
              `
                )
                .join('') || '<tr><td colspan="7" class="muted" style="text-align:center;">No orders yet.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </section>
  `;

  document.getElementById('dashGoOrders')?.addEventListener('click', () => {
    state.tab = 'orders';
    state.orderFilters.status = 'PENDING_APPROVAL';
    renderShell();
    loadCurrentTab();
  });

  bindOrderViewButtons(container);

  container.querySelectorAll('[data-quick-approve]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await apiFetch(`/admin/orders/${btn.dataset.quickApprove}/status`, {
          method: 'PATCH',
          body: { status: 'CONFIRMED', note: 'Approved by owner.' },
        });
        toast('Order approved.', 'success');
        loadCurrentTab();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  container.querySelectorAll('[data-quick-reject]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Reject this order?')) return;
      try {
        await apiFetch(`/admin/orders/${btn.dataset.quickReject}/status`, {
          method: 'PATCH',
          body: { status: 'REJECTED', note: 'Rejected by owner.' },
        });
        toast('Order rejected.', 'success');
        loadCurrentTab();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

// ---------- 2. Orders ----------
async function renderOrders(container) {
  const qs = new URLSearchParams();
  if (state.orderFilters.search) qs.set('search', state.orderFilters.search);
  if (state.orderFilters.status) qs.set('status', state.orderFilters.status);
  if (state.orderFilters.from) qs.set('from', state.orderFilters.from);
  if (state.orderFilters.to) qs.set('to', state.orderFilters.to);

  const { orders } = await apiFetch(`/admin/orders?${qs.toString()}`);
  state.cachedOrders = orders;

  container.innerHTML = `
    <div class="card">
      <form id="orderFilterForm" class="filter-bar">
        <input type="text" id="ofSearch" placeholder="Search order ref or customer..." value="${esc(state.orderFilters.search)}">
        <select id="ofStatus">
          <option value="">All statuses</option>
          ${Object.entries(STATUS_LABELS)
            .map(([k, v]) => `<option value="${k}" ${state.orderFilters.status === k ? 'selected' : ''}>${esc(v)}</option>`)
            .join('')}
        </select>
        <input type="date" id="ofFrom" value="${esc(state.orderFilters.from)}" aria-label="From date">
        <input type="date" id="ofTo" value="${esc(state.orderFilters.to)}" aria-label="To date">
        <button type="submit" class="btn btn-sm" style="min-height:42px;">Filter</button>
      </form>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Order Ref</th>
              <th>Customer</th>
              <th>Service</th>
              <th>Status</th>
              <th>Payment</th>
              <th>Est. Done</th>
              <th>Total</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${
              orders
                .map(
                  (o) => `
                <tr>
                  <td><strong>${esc(o.order_ref)}</strong></td>
                  <td>
                    <div>${esc(o.customer_name)}</div>
                    <div class="text-xs muted">${esc(o.customer_email)}</div>
                  </td>
                  <td>${esc(o.service_name_snapshot || '—')} (${esc(o.quantity || '')} ${esc(o.pricing_unit_snapshot || '')})</td>
                  <td><span class="badge ${statusBadgeClass(o.status)}">${esc(statusLabel(o.status))}</span></td>
                  <td><span class="badge ${paymentBadgeClass(o.payment_status)}">${esc(o.payment_status || 'unpaid')}</span></td>
                  <td class="text-xs">${formatDate(o.estimated_completion_at)}</td>
                  <td><strong>${money(o.total_amount)}</strong></td>
                  <td><button type="button" class="btn btn-secondary btn-sm" data-view-order="${esc(o.id)}">Manage</button></td>
                </tr>
              `
                )
                .join('') || '<tr><td colspan="8" class="muted" style="text-align:center;padding:24px;">No matching orders found.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('orderFilterForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.orderFilters = {
      search: document.getElementById('ofSearch').value.trim(),
      status: document.getElementById('ofStatus').value,
      from: document.getElementById('ofFrom').value,
      to: document.getElementById('ofTo').value,
    };
    renderOrders(container);
  });

  bindOrderViewButtons(container);
}

function bindOrderViewButtons(scope) {
  scope.querySelectorAll('[data-view-order]').forEach((btn) => {
    btn.addEventListener('click', () => openOrderModal(btn.dataset.viewOrder));
  });
}

async function openOrderModal(orderId) {
  try {
    const detail = await apiFetch(`/admin/orders/${orderId}`);
    const { order, items, history, payments, delivery } = detail;
    const nextStatuses = ALLOWED_TRANSITIONS[order.status] || [];
    const etaLocal = order.estimated_completion_at ? new Date(order.estimated_completion_at).toISOString().slice(0, 16) : '';

    openModal(
      `Order ${order.order_ref}`,
      `
        <div class="stack-md">
          <div class="row-between">
            <div>
              <strong>${esc(order.customer_name)}</strong>
              <div class="text-xs muted">${esc(order.customer_email)}${order.customer_phone ? ` · ${esc(order.customer_phone)}` : ''}</div>
            </div>
            <span class="badge ${statusBadgeClass(order.status)}">${esc(statusLabel(order.status))}</span>
          </div>

          <div class="card" style="background:var(--bg);padding:12px;box-shadow:none;">
            ${items.map((i) => `<div class="row-between text-sm"><span>${esc(i.service_name_snapshot)} (${esc(i.quantity)} ${esc(i.pricing_unit_snapshot)})</span><strong>${money(i.line_total)}</strong></div>`).join('')}
            <div class="row-between text-sm"><span class="muted">Delivery fee (${esc(order.fulfillment_type)})</span><strong>${money(order.delivery_fee)}</strong></div>
            <div class="divider" style="margin:6px 0;"></div>
            <div class="row-between"><strong>Total</strong><strong style="color:var(--primary);">${money(order.total_amount)}</strong></div>
            ${delivery?.address_snapshot ? `<div class="text-xs muted" style="margin-top:6px;">Address: ${esc(delivery.address_snapshot)}</div>` : ''}
            ${order.pickup_slot ? `<div class="text-xs muted">Pickup slot: ${esc(order.pickup_slot)}</div>` : ''}
            ${order.customer_notes ? `<div class="text-xs muted">Customer notes: ${esc(order.customer_notes)}</div>` : ''}
          </div>

          ${
            nextStatuses.length > 0
              ? `
            <form id="orderStatusForm" class="card" style="padding:14px;">
              <h3 style="margin:0 0 10px;font-size:0.95rem;">Update Order Status</h3>
              <div class="form-grid-2">
                <div class="field" style="margin-bottom:0;">
                  <label for="nextStatusSelect">Next status</label>
                  <select id="nextStatusSelect">
                    ${nextStatuses.map((s) => `<option value="${s}">${esc(statusLabel(s))}</option>`).join('')}
                  </select>
                </div>
                <div class="field" style="margin-bottom:0;">
                  <label for="statusNoteInput">Note (optional)</label>
                  <input id="statusNoteInput" placeholder="Visible in customer timeline">
                </div>
              </div>
              <button type="submit" class="btn btn-block" style="margin-top:12px;">Apply Status Update</button>
            </form>
          `
              : `<div class="notice-amber">This order is in a final state (<strong>${esc(statusLabel(order.status))}</strong>) and cannot transition further.</div>`
          }

          <form id="orderMetaForm" class="card" style="padding:14px;">
            <h3 style="margin:0 0 10px;font-size:0.95rem;">Estimated Completion &amp; Internal Notes</h3>
            <div class="field">
              <label for="etaInput">Estimated completion date/time</label>
              <input id="etaInput" type="datetime-local" value="${esc(etaLocal)}">
            </div>
            <div class="field">
              <label for="internalNotesInput">Internal notes (admin-only)</label>
              <textarea id="internalNotesInput" placeholder="Notes only visible to owner/admin...">${esc(order.internal_notes || '')}</textarea>
            </div>
            <button type="submit" class="btn btn-secondary">Save Details</button>
          </form>

          <div>
            <h3 style="margin:0 0 6px;font-size:0.95rem;">Status History</h3>
            <div class="hist-list">
              ${history
                .map(
                  (h) => `
                <div class="hist-item">
                  <strong>${h.previous_status ? `${esc(statusLabel(h.previous_status))} &rarr; ` : ''}${esc(statusLabel(h.new_status))}</strong>
                  <div class="text-xs muted">${formatDateTime(h.created_at)} · ${esc(h.changed_by_name || 'System')}${h.note ? ` · ${esc(h.note)}` : ''}</div>
                </div>
              `
                )
                .join('')}
            </div>
          </div>

          <div>
            <h3 style="margin:0 0 6px;font-size:0.95rem;">Payments (${payments.length})</h3>
            ${payments.map((p) => `<div class="row-between text-sm" style="padding:6px 0;"><span>${esc(p.method || 'Method pending')} · ${formatDate(p.paid_at || p.created_at)}</span><span><strong>${money(p.amount)}</strong> <span class="badge ${paymentBadgeClass(p.status)}">${esc(p.status)}</span></span></div>`).join('')}
          </div>
        </div>
      `
    );

    document.getElementById('orderStatusForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch(`/admin/orders/${order.id}/status`, {
          method: 'PATCH',
          body: {
            status: document.getElementById('nextStatusSelect').value,
            note: document.getElementById('statusNoteInput').value.trim() || null,
          },
        });
        toast('Order status updated.', 'success');
        closeModal();
        loadCurrentTab();
      } catch (err) {
        toast(err.message, 'error');
      }
    });

    document.getElementById('orderMetaForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const etaVal = document.getElementById('etaInput').value;
      const body = {
        internalNotes: document.getElementById('internalNotesInput').value.trim() || null,
      };
      if (etaVal) {
        body.estimatedCompletionAt = new Date(etaVal).toISOString();
      }
      try {
        await apiFetch(`/admin/orders/${order.id}`, { method: 'PATCH', body });
        toast('Order metadata saved.', 'success');
        closeModal();
        loadCurrentTab();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- 3. Services ----------
async function renderServices(container) {
  const { services } = await apiFetch('/admin/services');
  state.cachedServices = services;

  container.innerHTML = `
    <div class="card">
      <div class="panel-head">
        <h2>Laundry Services (${services.length})</h2>
        <button type="button" class="btn btn-sm" id="addServiceBtn">+ Add Service</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Code</th>
              <th>Name</th>
              <th>Unit</th>
              <th>Price</th>
              <th>Pickup Fee</th>
              <th>Status</th>
              <th>Verification</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${
              services
                .map(
                  (s) => `
                <tr>
                  <td><strong>${esc(s.code)}</strong></td>
                  <td>
                    <div><strong>${esc(s.name)}</strong></div>
                    <div class="text-xs muted">${esc(s.description || '')}</div>
                  </td>
                  <td>${esc(s.pricing_unit)}</td>
                  <td><strong>${money(s.unit_price)}</strong></td>
                  <td>${money(s.pickup_fee)}</td>
                  <td>${s.is_active ? '<span class="badge badge-green">Active</span>' : '<span class="badge badge-gray">Inactive</span>'}</td>
                  <td>${s.owner_verified ? '<span class="badge badge-green">Verified</span>' : '<span class="badge badge-amber">Verify price</span>'}</td>
                  <td>
                    <div class="table-actions">
                      <button type="button" class="btn btn-secondary btn-sm" data-edit-svc="${esc(s.id)}">Edit</button>
                      ${s.is_active ? `<button type="button" class="btn btn-danger btn-sm" data-deact-svc="${esc(s.id)}">Deactivate</button>` : ''}
                    </div>
                  </td>
                </tr>
              `
                )
                .join('') || '<tr><td colspan="8" class="muted" style="text-align:center;">No services yet.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('addServiceBtn').addEventListener('click', () => openServiceModal(null));
  container.querySelectorAll('[data-edit-svc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const svc = services.find((x) => x.id === btn.dataset.editSvc);
      openServiceModal(svc);
    });
  });
  container.querySelectorAll('[data-deact-svc]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Deactivate this service? Historical orders will remain intact.')) return;
      try {
        await apiFetch(`/admin/services/${btn.dataset.deactSvc}`, { method: 'DELETE' });
        toast('Service deactivated.', 'success');
        loadCurrentTab();
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

function openServiceModal(svc) {
  openModal(
    svc ? `Edit Service: ${svc.name}` : 'Create New Service',
    `
      <form id="serviceForm" class="stack-sm">
        <div class="form-grid-2">
          <div class="field">
            <label for="svcCode">Code</label>
            <input id="svcCode" value="${esc(svc?.code || '')}" placeholder="e.g. EXPRESS" required>
          </div>
          <div class="field">
            <label for="svcUnit">Pricing Unit</label>
            <select id="svcUnit">
              ${['kg', 'pcs', 'set'].map((u) => `<option value="${u}" ${svc?.pricing_unit === u ? 'selected' : ''}>${u}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label for="svcName">Service name</label>
          <input id="svcName" value="${esc(svc?.name || '')}" placeholder="e.g. Cuci Lipat" required>
        </div>
        <div class="field">
          <label for="svcDesc">Description</label>
          <textarea id="svcDesc" placeholder="Short description for customers">${esc(svc?.description || '')}</textarea>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="svcPrice">Unit price (IDR)</label>
            <input id="svcPrice" type="number" min="0" step="100" value="${esc(svc ? Number(svc.unit_price) : '')}" required>
          </div>
          <div class="field">
            <label for="svcFee">Pickup/delivery fee (IDR)</label>
            <input id="svcFee" type="number" min="0" step="100" value="${esc(svc ? Number(svc.pickup_fee) : 0)}" required>
          </div>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:0.9rem;">
          <input type="checkbox" id="svcActive" ${!svc || svc.is_active ? 'checked' : ''} style="width:auto;min-height:auto;"> Active (visible to customers)
        </label>
        <label style="display:flex;align-items:center;gap:8px;font-size:0.9rem;">
          <input type="checkbox" id="svcVerified" ${svc?.owner_verified ? 'checked' : ''} style="width:auto;min-height:auto;"> Price &amp; details verified by owner
        </label>
        <button type="submit" class="btn btn-block" style="margin-top:8px;">${svc ? 'Save Changes' : 'Create Service'}</button>
      </form>
    `
  );

  document.getElementById('serviceForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      code: document.getElementById('svcCode').value.trim().toUpperCase(),
      name: document.getElementById('svcName').value.trim(),
      description: document.getElementById('svcDesc').value.trim() || null,
      pricingUnit: document.getElementById('svcUnit').value,
      unitPrice: Number(document.getElementById('svcPrice').value),
      pickupFee: Number(document.getElementById('svcFee').value),
      isActive: document.getElementById('svcActive').checked,
      ownerVerified: document.getElementById('svcVerified').checked,
    };
    try {
      if (svc) {
        await apiFetch(`/admin/services/${svc.id}`, { method: 'PATCH', body: payload });
        toast('Service updated.', 'success');
      } else {
        await apiFetch('/admin/services', { method: 'POST', body: payload });
        toast('Service created.', 'success');
      }
      closeModal();
      loadCurrentTab();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ---------- 4. Customers ----------
async function renderCustomers(container) {
  const qs = state.customerSearch ? `?search=${encodeURIComponent(state.customerSearch)}` : '';
  const { customers } = await apiFetch(`/admin/customers${qs}`);

  container.innerHTML = `
    <div class="card">
      <form id="custSearchForm" class="filter-bar" style="grid-template-columns:1fr auto;">
        <input id="custSearchInput" type="text" placeholder="Search by name, email, or phone..." value="${esc(state.customerSearch)}">
        <button type="submit" class="btn btn-sm" style="min-height:42px;">Search</button>
      </form>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th>Orders</th>
              <th>Completed Spend</th>
              <th>Joined</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${
              customers
                .map(
                  (c) => `
                <tr>
                  <td>
                    <div><strong>${esc(c.full_name)}</strong></div>
                    <div class="text-xs muted">${esc(c.email)}</div>
                  </td>
                  <td>${esc(c.phone || '—')}</td>
                  <td>${c.total_orders}</td>
                  <td><strong>${money(c.completed_spend)}</strong></td>
                  <td class="text-xs muted">${formatDate(c.created_at)}</td>
                  <td><button type="button" class="btn btn-secondary btn-sm" data-view-cust="${esc(c.id)}">View</button></td>
                </tr>
              `
                )
                .join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:24px;">No customers found.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('custSearchForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state.customerSearch = document.getElementById('custSearchInput').value.trim();
    renderCustomers(container);
  });

  container.querySelectorAll('[data-view-cust]').forEach((btn) => {
    btn.addEventListener('click', () => openCustomerModal(btn.dataset.viewCust));
  });
}

async function openCustomerModal(custId) {
  try {
    const { customer, addresses, orders } = await apiFetch(`/admin/customers/${custId}`);
    openModal(
      customer.full_name,
      `
        <div class="stack-md">
          <div class="card" style="background:var(--bg);box-shadow:none;padding:12px;">
            <div class="text-sm"><strong>Email:</strong> ${esc(customer.email)}</div>
            <div class="text-sm"><strong>Phone:</strong> ${esc(customer.phone || '—')}</div>
            <div class="text-xs muted">Joined ${formatDateTime(customer.created_at)}</div>
          </div>
          <div>
            <h3 style="margin:0 0 6px;font-size:0.95rem;">Saved Addresses (${addresses.length})</h3>
            ${addresses.map((a) => `<div class="text-sm" style="padding:6px 0;border-bottom:1px solid var(--border-light);"><strong>${esc(a.label)}</strong>: ${esc(a.full_address)}</div>`).join('') || '<div class="text-sm muted">No saved addresses.</div>'}
          </div>
          <div>
            <h3 style="margin:0 0 6px;font-size:0.95rem;">Order History (${orders.length})</h3>
            ${orders
              .map(
                (o) => `
              <div class="row-between text-sm" style="padding:8px 0;border-bottom:1px solid var(--border-light);">
                <div><strong>${esc(o.order_ref)}</strong> <span class="text-xs muted">· ${formatDate(o.created_at)}</span></div>
                <div style="display:flex;gap:8px;align-items:center;">
                  <span>${money(o.total_amount)}</span>
                  <span class="badge ${statusBadgeClass(o.status)}">${esc(statusLabel(o.status))}</span>
                </div>
              </div>
            `
              )
              .join('') || '<div class="text-sm muted">No orders yet.</div>'}
          </div>
        </div>
      `
    );
  } catch (err) {
    toast(err.message, 'error');
  }
}

// ---------- 5. Payments ----------
async function renderPayments(container) {
  const qs = state.paymentStatusFilter ? `?status=${encodeURIComponent(state.paymentStatusFilter)}` : '';
  const [{ payments }, { orders }] = await Promise.all([
    apiFetch(`/admin/payments${qs}`),
    apiFetch('/admin/orders'),
  ]);
  state.cachedOrders = orders;

  container.innerHTML = `
    <div class="card">
      <div class="panel-head">
        <h2>Payments (${payments.length})</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <select id="payFilterSelect" style="min-height:38px;padding:6px 10px;border:1px solid var(--border);border-radius:var(--radius-sm);">
            <option value="">All statuses</option>
            ${['unpaid', 'partial', 'paid', 'refunded'].map((s) => `<option value="${s}" ${state.paymentStatusFilter === s ? 'selected' : ''}>${s}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-sm" id="addPaymentBtn">+ Record Payment</button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Order Ref</th>
              <th>Customer</th>
              <th>Amount</th>
              <th>Method</th>
              <th>Status</th>
              <th>Ref</th>
              <th>Date</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${
              payments
                .map(
                  (p) => `
                <tr>
                  <td><strong>${esc(p.order_ref)}</strong></td>
                  <td>${esc(p.customer_name)}</td>
                  <td><strong>${money(p.amount)}</strong></td>
                  <td>${esc(p.method || '—')}</td>
                  <td><span class="badge ${paymentBadgeClass(p.status)}">${esc(p.status)}</span></td>
                  <td class="text-xs muted">${esc(p.transaction_ref || '—')}</td>
                  <td class="text-xs muted">${formatDate(p.paid_at || p.created_at)}</td>
                  <td><button type="button" class="btn btn-secondary btn-sm" data-edit-pay="${esc(p.id)}">Edit</button></td>
                </tr>
              `
                )
                .join('') || '<tr><td colspan="8" class="muted" style="text-align:center;padding:24px;">No payment records found.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  document.getElementById('payFilterSelect').addEventListener('change', (e) => {
    state.paymentStatusFilter = e.target.value;
    renderPayments(container);
  });
  document.getElementById('addPaymentBtn').addEventListener('click', () => openPaymentModal(null));
  container.querySelectorAll('[data-edit-pay]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = payments.find((x) => x.id === btn.dataset.editPay);
      openPaymentModal(p);
    });
  });
}

function openPaymentModal(payment) {
  openModal(
    payment ? `Update Payment (${payment.order_ref})` : 'Record New Payment',
    `
      <form id="paymentForm" class="stack-sm">
        ${
          payment
            ? ''
            : `
          <div class="field">
            <label for="payOrder">Order</label>
            <select id="payOrder" required>
              ${state.cachedOrders.map((o) => `<option value="${esc(o.id)}">${esc(o.order_ref)} — ${esc(o.customer_name)} (${money(o.total_amount)})</option>`).join('')}
            </select>
          </div>
        `
        }
        <div class="form-grid-2">
          <div class="field">
            <label for="payAmount">Amount (IDR)</label>
            <input id="payAmount" type="number" min="0" step="100" value="${esc(payment ? Number(payment.amount) : '')}" required>
          </div>
          <div class="field">
            <label for="payStatus">Status</label>
            <select id="payStatus">
              ${['unpaid', 'partial', 'paid', 'refunded'].map((s) => `<option value="${s}" ${payment?.status === s ? 'selected' : ''}>${s}</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="payMethod">Payment method</label>
            <input id="payMethod" value="${esc(payment?.method || '')}" placeholder="e.g. Cash / Bank Transfer / QRIS">
          </div>
          <div class="field">
            <label for="payRef">Transaction ref (optional)</label>
            <input id="payRef" value="${esc(payment?.transaction_ref || '')}" placeholder="Receipt / ref number">
          </div>
        </div>
        <div class="field">
          <label for="payNotes">Notes</label>
          <textarea id="payNotes">${esc(payment?.notes || '')}</textarea>
        </div>
        <button type="submit" class="btn btn-block">${payment ? 'Update Payment' : 'Save Payment'}</button>
      </form>
    `
  );

  document.getElementById('paymentForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const base = {
      amount: Number(document.getElementById('payAmount').value),
      status: document.getElementById('payStatus').value,
      method: document.getElementById('payMethod').value.trim() || null,
      transactionRef: document.getElementById('payRef').value.trim() || null,
      notes: document.getElementById('payNotes').value.trim() || null,
    };
    try {
      if (payment) {
        await apiFetch(`/admin/payments/${payment.id}`, { method: 'PATCH', body: base });
        toast('Payment updated.', 'success');
      } else {
        await apiFetch('/admin/payments', {
          method: 'POST',
          body: { ...base, orderId: document.getElementById('payOrder').value },
        });
        toast('Payment recorded.', 'success');
      }
      closeModal();
      loadCurrentTab();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ---------- 6. Deliveries ----------
async function renderDeliveries(container) {
  const { deliveries } = await apiFetch('/admin/deliveries');
  container.innerHTML = `
    <div class="card">
      <div class="panel-head">
        <h2>Pickup &amp; Delivery Schedule (${deliveries.length})</h2>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Order Ref</th>
              <th>Customer</th>
              <th>Type</th>
              <th>Delivery Status</th>
              <th>Pickup Slot / Address</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            ${
              deliveries
                .map(
                  (d) => `
                <tr>
                  <td><strong>${esc(d.order_ref)}</strong></td>
                  <td>
                    <div>${esc(d.customer_name)}</div>
                    <div class="text-xs muted">${esc(d.customer_phone || '')}</div>
                  </td>
                  <td>${esc(d.type)}</td>
                  <td><span class="badge badge-blue">${esc(d.status)}</span></td>
                  <td class="text-xs">
                    ${d.pickup_slot ? `<div>${esc(d.pickup_slot)}</div>` : ''}
                    <div class="muted">${esc(d.address_snapshot || 'Self drop-off')}</div>
                  </td>
                  <td><button type="button" class="btn btn-secondary btn-sm" data-edit-del="${esc(d.id)}">Update</button></td>
                </tr>
              `
                )
                .join('') || '<tr><td colspan="6" class="muted" style="text-align:center;padding:24px;">No deliveries yet.</td></tr>'
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  container.querySelectorAll('[data-edit-del]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const d = deliveries.find((x) => x.id === btn.dataset.editDel);
      openDeliveryModal(d);
    });
  });
}

function openDeliveryModal(d) {
  const toLocal = (iso) => (iso ? new Date(iso).toISOString().slice(0, 16) : '');
  openModal(
    `Delivery: ${d.order_ref}`,
    `
      <form id="deliveryForm" class="stack-sm">
        <div class="field">
          <label for="delStatus">Delivery status</label>
          <select id="delStatus">
            ${['scheduled', 'picked_up', 'out_for_delivery', 'delivered', 'not_applicable']
              .map((s) => `<option value="${s}" ${d.status === s ? 'selected' : ''}>${s}</option>`)
              .join('')}
          </select>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="delSchedPickup">Scheduled pickup</label>
            <input id="delSchedPickup" type="datetime-local" value="${esc(toLocal(d.scheduled_pickup_at))}">
          </div>
          <div class="field">
            <label for="delSchedDeliver">Scheduled delivery</label>
            <input id="delSchedDeliver" type="datetime-local" value="${esc(toLocal(d.scheduled_delivery_at))}">
          </div>
        </div>
        <div class="field">
          <label for="delNotes">Notes</label>
          <textarea id="delNotes">${esc(d.notes || '')}</textarea>
        </div>
        <button type="submit" class="btn btn-block">Save Delivery Update</button>
      </form>
    `
  );

  document.getElementById('deliveryForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sp = document.getElementById('delSchedPickup').value;
    const sd = document.getElementById('delSchedDeliver').value;
    try {
      await apiFetch(`/admin/deliveries/${d.id}`, {
        method: 'PATCH',
        body: {
          status: document.getElementById('delStatus').value,
          scheduledPickupAt: sp ? new Date(sp).toISOString() : null,
          scheduledDeliveryAt: sd ? new Date(sd).toISOString() : null,
          notes: document.getElementById('delNotes').value.trim() || null,
        },
      });
      toast('Delivery updated.', 'success');
      closeModal();
      loadCurrentTab();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ---------- 7. Reports ----------
async function renderReports(container) {
  const { dailyRevenue, monthlyRevenue, popularServices, orderStatusBreakdown } = await apiFetch('/admin/reports');
  container.innerHTML = `
    <div class="panel-grid equal">
      <section class="card">
        <div class="panel-head"><h2>Daily Revenue (Last 30 Days)</h2></div>
        ${renderBarChart(dailyRevenue, 'day', 'revenue', 'No paid orders in the last 30 days.')}
      </section>
      <section class="card">
        <div class="panel-head"><h2>Monthly Revenue (Last 12 Months)</h2></div>
        ${renderBarChart(monthlyRevenue, 'month', 'revenue', 'No paid revenue recorded yet.')}
      </section>
    </div>

    <div class="panel-grid equal">
      <section class="card">
        <div class="panel-head"><h2>Most Popular Services</h2></div>
        <div class="table-wrap">
          <table class="data-table" style="min-width:420px;">
            <thead>
              <tr>
                <th>Service</th>
                <th>Orders</th>
                <th>Total Qty</th>
                <th>Sales</th>
              </tr>
            </thead>
            <tbody>
              ${
                popularServices
                  .map(
                    (s) => `
                  <tr>
                    <td><strong>${esc(s.service_name)}</strong></td>
                    <td>${s.order_count}</td>
                    <td>${esc(s.total_quantity)} ${esc(s.pricing_unit)}</td>
                    <td><strong>${money(s.total_sales)}</strong></td>
                  </tr>
                `
                  )
                  .join('') || '<tr><td colspan="4" class="muted" style="text-align:center;">No service stats yet.</td></tr>'
              }
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="panel-head"><h2>Order Status Breakdown</h2></div>
        <div class="stack-sm">
          ${
            orderStatusBreakdown
              .map(
                (row) => `
              <div class="row-between" style="padding:8px 0;border-bottom:1px solid var(--border-light);">
                <span class="badge ${statusBadgeClass(row.status)}">${esc(statusLabel(row.status))}</span>
                <strong>${row.count}</strong>
              </div>
            `
              )
              .join('') || '<div class="muted text-sm">No orders yet.</div>'
          }
        </div>
      </section>
    </div>
  `;
}

// ---------- 8. Settings & Activity Logs ----------
async function renderSettings(container) {
  const { logs } = await apiFetch('/admin/activity-logs');
  container.innerHTML = `
    <div class="panel-grid cols-2">
      <section class="card stack-sm">
        <h2 style="margin:0;font-size:1.05rem;">Admin Activity Logs</h2>
        <div class="hist-list">
          ${
            logs
              .map(
                (l) => `
              <div class="hist-item">
                <div class="row-between">
                  <strong>${esc(l.action)}</strong>
                  <span class="text-xs muted">${formatDateTime(l.created_at)}</span>
                </div>
                <div class="text-xs muted">${esc(l.admin_name || 'Admin')} · ${esc(l.entity_type)}</div>
              </div>
            `
              )
              .join('') || '<div class="muted text-sm">No admin activity recorded yet.</div>'
          }
        </div>
      </section>

      <section class="card stack-md">
        <div>
          <h2 style="margin:0 0 8px;font-size:1.05rem;">Signed-In Account</h2>
          <div class="text-sm"><strong>Name:</strong> ${esc(state.user.full_name)}</div>
          <div class="text-sm"><strong>Email:</strong> ${esc(state.user.email)}</div>
          <div class="text-sm"><strong>Role:</strong> <span class="badge badge-green">${esc(state.user.role)}</span></div>
        </div>
        <div class="notice-amber">
          <strong>Before Production Checklist:</strong>
          <ul style="margin:8px 0 0 18px;padding:0;">
            <li>Verify prototype service names, prices, and pickup fees under <em>Services</em>.</li>
            <li>Confirm real business phone, address, operating hours, and accepted payment methods.</li>
            <li>Set <code>NODE_ENV=production</code> and <code>COOKIE_SECURE=true</code> when deploying over HTTPS.</li>
          </ul>
        </div>
      </section>
    </div>
  `;
}

// ---------- Modal Helpers ----------
function openModal(title, bodyHtml) {
  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="modalBackdrop">
      <div class="modal-panel" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="modal-head">
          <h2>${esc(title)}</h2>
          <button type="button" class="modal-close" id="modalCloseBtn" aria-label="Close">&times;</button>
        </div>
        <div>${bodyHtml}</div>
      </div>
    </div>
  `;
  document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
  document.getElementById('modalBackdrop').addEventListener('click', (e) => {
    if (e.target.id === 'modalBackdrop') closeModal();
  });
}

function closeModal() {
  modalRoot.innerHTML = '';
}

init();
