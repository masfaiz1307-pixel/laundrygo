import { apiFetch } from './api.js';
import {
  esc,
  money,
  formatDate,
  formatDateTime,
  statusLabel,
  statusBadgeClass,
  paymentBadgeClass,
  toast,
} from './ui.js';

const WORKFLOW_STEPS = [
  'PENDING_APPROVAL',
  'CONFIRMED',
  'PICKED_UP',
  'WASHING',
  'READY',
  'OUT_FOR_DELIVERY',
  'COMPLETED',
];

const state = {
  user: null,
  screen: 'login', // login | register | forgot | home | services | order | confirmation | track | orderDetail | profile
  profileTab: 'info', // info | addresses | orders | payments | notifications | support
  services: [],
  addresses: [],
  orders: [],
  payments: [],
  notifications: [],
  selectedServiceId: null,
  selectedAddressId: null,
  fulfillmentType: 'pickup_delivery',
  quantity: 3,
  pickupSlot: 'Today, 14:00–16:00',
  customerNotes: '',
  lastOrder: null,
  activeOrderDetail: null,
  returnAfterAddress: 'profile',
  editingAddressId: null,
};

const appView = document.getElementById('appView');
const topNav = document.getElementById('topNav');
const bottomNav = document.getElementById('bottomNav');
const headerActions = document.getElementById('headerActions');
const brandBtn = document.getElementById('brandBtn');

// ---------- Initialization ----------
async function init() {
  brandBtn.addEventListener('click', () => {
    navigate(state.user && state.user.role === 'customer' ? 'home' : 'login');
  });

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.nav));
  });

  await loadServices();

  try {
    const { user } = await apiFetch('/auth/me');
    if (user.role === 'admin') {
      state.user = user;
      renderHeader();
      appView.innerHTML = `
        <div class="auth-shell">
          <div class="card stack-md">
            <h1 style="margin:0;font-size:1.35rem;">Signed in as Admin</h1>
            <p class="muted" style="margin:0;">You are currently signed in with an administrator account (${esc(user.email)}).</p>
            <a class="btn btn-block" href="/admin.html">Go to Admin Dashboard</a>
            <button type="button" class="btn btn-outline btn-block" id="adminLogoutBtn">Log out</button>
          </div>
        </div>
      `;
      document.getElementById('adminLogoutBtn')?.addEventListener('click', logout);
      return;
    }
    state.user = user;
    await refreshCustomerData();
    navigate('home');
  } catch {
    state.user = null;
    navigate('login');
  }
}

async function loadServices() {
  try {
    const data = await apiFetch('/services');
    state.services = data.services || [];
    if (!state.selectedServiceId && state.services.length > 0) {
      state.selectedServiceId = state.services[0].id;
    }
  } catch (err) {
    toast(`Could not load services: ${err.message}`, 'error');
  }
}

async function refreshCustomerData() {
  if (!state.user || state.user.role !== 'customer') return;
  const [addrRes, orderRes, notifRes] = await Promise.all([
    apiFetch('/addresses'),
    apiFetch('/orders'),
    apiFetch('/notifications'),
  ]);
  state.addresses = addrRes.addresses || [];
  state.orders = orderRes.orders || [];
  state.notifications = notifRes.notifications || [];

  if (!state.selectedAddressId || !state.addresses.some((a) => a.id === state.selectedAddressId)) {
    const def = state.addresses.find((a) => a.is_default) || state.addresses[0];
    state.selectedAddressId = def ? def.id : null;
  }
}

function navigate(screen) {
  const publicScreens = ['login', 'register', 'forgot', 'services'];
  if (!state.user && !publicScreens.includes(screen)) {
    state.screen = 'login';
  } else {
    state.screen = screen;
  }
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderHeader() {
  const isAuthedCustomer = Boolean(state.user && state.user.role === 'customer');
  topNav.classList.toggle('hidden', !isAuthedCustomer);
  bottomNav.classList.toggle('hidden', !isAuthedCustomer);

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    const target = btn.dataset.nav;
    const isActive =
      target === state.screen ||
      (target === 'track' && state.screen === 'orderDetail') ||
      (target === 'order' && state.screen === 'confirmation');
    btn.classList.toggle('active', isActive);
  });

  if (isAuthedCustomer) {
    const unread = state.notifications.filter((n) => !n.is_read).length;
    headerActions.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="hdrNotifBtn">
        Alerts${unread > 0 ? ` (${unread})` : ''}
      </button>
      <button type="button" class="btn btn-outline btn-sm" id="hdrLogoutBtn">Log out</button>
    `;
    document.getElementById('hdrNotifBtn')?.addEventListener('click', () => {
      state.profileTab = 'notifications';
      navigate('profile');
    });
    document.getElementById('hdrLogoutBtn')?.addEventListener('click', logout);
  } else {
    headerActions.innerHTML = `
      <button type="button" class="btn btn-secondary btn-sm" id="hdrServicesBtn">Services</button>
      <button type="button" class="btn btn-sm" id="hdrLoginBtn">Sign in</button>
    `;
    document.getElementById('hdrServicesBtn')?.addEventListener('click', () => navigate('services'));
    document.getElementById('hdrLoginBtn')?.addEventListener('click', () => navigate('login'));
  }
}

async function logout() {
  try {
    await apiFetch('/auth/logout', { method: 'POST' });
  } catch {
    // ignore network errors on logout
  }
  state.user = null;
  state.orders = [];
  state.addresses = [];
  state.payments = [];
  state.notifications = [];
  state.activeOrderDetail = null;
  toast('You have been logged out.', 'success');
  navigate('login');
}

function render() {
  renderHeader();
  switch (state.screen) {
    case 'login':
      return renderLogin();
    case 'register':
      return renderRegister();
    case 'forgot':
      return renderForgotPassword();
    case 'home':
      return renderHome();
    case 'services':
      return renderServices();
    case 'order':
      return renderOrderForm();
    case 'confirmation':
      return renderConfirmation();
    case 'track':
      return renderTrack();
    case 'orderDetail':
      return renderOrderDetail();
    case 'profile':
      return renderProfile();
    default:
      return renderHome();
  }
}

// ---------- Auth Screens ----------
function renderLogin() {
  appView.innerHTML = `
    <div class="auth-shell">
      <div class="auth-hero">
        <div class="eyebrow" style="font-size:0.74rem;font-weight:700;letter-spacing:0.08em;opacity:0.88;">RUMAH LAUNDRY</div>
        <h1>Fresh laundry, simpler days.</h1>
        <p>Sign in to place orders, choose pickup or drop-off, and track progress live.</p>
      </div>
      <div class="card">
        <h2 style="margin:0 0 4px;font-size:1.25rem;">Sign in</h2>
        <p class="muted text-sm" style="margin:0 0 16px;">Use your registered email and password.</p>
        <form id="loginForm">
          <div class="field">
            <label for="loginEmail">Email</label>
            <input id="loginEmail" type="email" autocomplete="email" placeholder="you@example.com" required>
          </div>
          <div class="field">
            <label for="loginPassword">Password</label>
            <input id="loginPassword" type="password" autocomplete="current-password" placeholder="Enter password" required>
          </div>
          <div class="row-between" style="margin-bottom:14px;">
            <span class="text-xs muted">Protected by encrypted session cookies</span>
            <button type="button" class="link-btn text-xs" id="goForgot">Forgot password?</button>
          </div>
          <button type="submit" class="btn btn-block" id="loginSubmit">Sign in</button>
        </form>
        <div class="divider"></div>
        <p class="text-sm muted" style="text-align:center;margin:0;">
          New to Rumah Laundry?
          <button type="button" class="link-btn" id="goRegister">Create an account</button>
        </p>
        <p class="text-xs muted" style="text-align:center;margin:12px 0 0;">
          Staff / Owner? <a href="/admin.html" class="link-btn text-xs">Admin dashboard</a>
        </p>
      </div>
    </div>
  `;

  document.getElementById('goRegister').addEventListener('click', () => navigate('register'));
  document.getElementById('goForgot').addEventListener('click', () => navigate('forgot'));
  document.getElementById('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = document.getElementById('loginSubmit');
    btn.disabled = true;
    try {
      const email = document.getElementById('loginEmail').value.trim();
      const password = document.getElementById('loginPassword').value;
      const { user } = await apiFetch('/auth/login', {
        method: 'POST',
        body: { email, password },
      });
      if (user.role === 'admin') {
        window.location.href = '/admin.html';
        return;
      }
      state.user = user;
      await refreshCustomerData();
      toast(`Welcome back, ${user.full_name}!`, 'success');
      navigate('home');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

function renderRegister() {
  appView.innerHTML = `
    <div class="auth-shell">
      <div class="auth-hero">
        <div class="eyebrow" style="font-size:0.74rem;font-weight:700;letter-spacing:0.08em;opacity:0.88;">GET STARTED</div>
        <h1>Create your account</h1>
        <p>Track orders, save addresses, and check estimated completion anytime.</p>
      </div>
      <div class="card">
        <form id="registerForm">
          <div class="field">
            <label for="regName">Full name</label>
            <input id="regName" type="text" placeholder="Your full name" required minlength="2">
          </div>
          <div class="field">
            <label for="regEmail">Email</label>
            <input id="regEmail" type="email" autocomplete="email" placeholder="you@example.com" required>
          </div>
          <div class="field">
            <label for="regPhone">Phone number (optional)</label>
            <input id="regPhone" type="tel" placeholder="08xxxxxxxxxx">
          </div>
          <div class="field">
            <label for="regPassword">Password</label>
            <input id="regPassword" type="password" autocomplete="new-password" minlength="8" placeholder="At least 8 characters" required>
          </div>
          <div class="field">
            <label for="regPassword2">Confirm password</label>
            <input id="regPassword2" type="password" autocomplete="new-password" minlength="8" placeholder="Repeat password" required>
          </div>
          <button type="submit" class="btn btn-block" id="regSubmit">Create account</button>
        </form>
        <div class="divider"></div>
        <p class="text-sm muted" style="text-align:center;margin:0;">
          Already have an account?
          <button type="button" class="link-btn" id="backLogin">Sign in</button>
        </p>
      </div>
    </div>
  `;

  document.getElementById('backLogin').addEventListener('click', () => navigate('login'));
  document.getElementById('registerForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const p1 = document.getElementById('regPassword').value;
    const p2 = document.getElementById('regPassword2').value;
    if (p1 !== p2) {
      toast('Passwords do not match.', 'error');
      return;
    }
    const btn = document.getElementById('regSubmit');
    btn.disabled = true;
    try {
      const { user } = await apiFetch('/auth/register', {
        method: 'POST',
        body: {
          fullName: document.getElementById('regName').value.trim(),
          email: document.getElementById('regEmail').value.trim(),
          phone: document.getElementById('regPhone').value.trim() || null,
          password: p1,
        },
      });
      state.user = user;
      await refreshCustomerData();
      toast('Account created! Welcome to Rumah Laundry.', 'success');
      navigate('home');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

function renderForgotPassword() {
  appView.innerHTML = `
    <div class="auth-shell">
      <div class="card stack-md">
        <div>
          <h1 style="margin:0 0 4px;font-size:1.3rem;">Reset password</h1>
          <p class="muted text-sm" style="margin:0;">Step 1: Request a reset token. Step 2: Enter the token and your new password.</p>
        </div>
        <form id="forgotForm">
          <div class="field">
            <label for="forgotEmail">Account email</label>
            <input id="forgotEmail" type="email" required placeholder="you@example.com">
          </div>
          <button type="submit" class="btn btn-secondary btn-block">Request reset token</button>
        </form>
        <div id="devTokenNote" class="hidden card" style="background:var(--warning-bg);border-color:transparent;padding:12px;"></div>
        <div class="divider" style="margin:4px 0;"></div>
        <form id="resetForm">
          <div class="field">
            <label for="resetEmail">Email</label>
            <input id="resetEmail" type="email" required placeholder="you@example.com">
          </div>
          <div class="field">
            <label for="resetToken">Reset token</label>
            <input id="resetToken" type="text" required placeholder="Paste reset token">
          </div>
          <div class="field">
            <label for="resetPassword">New password</label>
            <input id="resetPassword" type="password" minlength="8" required placeholder="At least 8 characters">
          </div>
          <button type="submit" class="btn btn-block">Update password</button>
        </form>
        <button type="button" class="link-btn" id="backToLogin">Back to sign in</button>
      </div>
    </div>
  `;

  document.getElementById('backToLogin').addEventListener('click', () => navigate('login'));
  document.getElementById('forgotForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const email = document.getElementById('forgotEmail').value.trim();
      const res = await apiFetch('/auth/forgot-password', { method: 'POST', body: { email } });
      toast(res.message, 'success');
      document.getElementById('resetEmail').value = email;
      if (res.devResetToken) {
        const note = document.getElementById('devTokenNote');
        note.classList.remove('hidden');
        note.innerHTML = `<strong class="text-xs">Development mode token:</strong><div class="text-xs" style="word-break:break-all;margin-top:4px;">${esc(res.devResetToken)}</div>`;
        document.getElementById('resetToken').value = res.devResetToken;
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.getElementById('resetForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/auth/reset-password', {
        method: 'POST',
        body: {
          email: document.getElementById('resetEmail').value.trim(),
          token: document.getElementById('resetToken').value.trim(),
          newPassword: document.getElementById('resetPassword').value,
        },
      });
      toast(res.message, 'success');
      navigate('login');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ---------- Home ----------
function renderHome() {
  const firstName = (state.user?.full_name || 'Customer').split(' ')[0];
  const activeOrders = state.orders.filter(
    (o) => !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(o.status)
  );

  appView.innerHTML = `
    <div class="hero">
      <div>
        <div class="eyebrow">Welcome, ${esc(firstName)}</div>
        <h2>Laundry made simple,<br>tracked step by step.</h2>
        <p>Choose pickup &amp; delivery or drop-off. Initial estimated completion is around 3 days.</p>
      </div>
      <div>
        <button type="button" class="btn btn-hero" id="heroOrderBtn">Place new order &rarr;</button>
      </div>
    </div>

    <div class="row-between">
      <div class="section-label" style="margin:0;">Our Services</div>
      <button type="button" class="link-btn text-sm" id="viewAllServices">See details</button>
    </div>
    <div class="service-grid ${state.services.length >= 3 ? 'cols-3' : ''}" style="margin-top:10px;">
      ${state.services
        .map(
          (s) => `
        <button type="button" class="service-card" data-select-service="${esc(s.id)}">
          <div class="row-between">
            <strong>${esc(s.name)}</strong>
            ${s.owner_verified ? '' : '<span class="badge badge-amber">Prototype price</span>'}
          </div>
          <div class="svc-price">${money(s.unit_price)} <span class="text-xs muted">/ ${esc(s.pricing_unit)}</span></div>
          <div class="text-xs muted">${esc(s.description || 'Standard laundry care.')}</div>
        </button>
      `
        )
        .join('') || '<div class="card empty-state">No services are available right now.</div>'}
    </div>

    <div class="row-between" style="margin-top:26px;">
      <div class="section-label" style="margin:0;">Active Orders (${activeOrders.length})</div>
      <button type="button" class="link-btn text-sm" id="viewAllOrders">View all</button>
    </div>
    <div class="stack-sm" style="margin-top:10px;">
      ${
        activeOrders.slice(0, 3).map(renderOrderSummaryCard).join('') ||
        `<div class="card empty-state">
          <div class="empty-icon">&#129530;</div>
          <p style="margin:0 0 12px;">You have no active laundry orders yet.</p>
          <button type="button" class="btn btn-secondary" id="emptyOrderBtn">Create your first order</button>
        </div>`
      }
    </div>
  `;

  document.getElementById('heroOrderBtn')?.addEventListener('click', () => navigate('order'));
  document.getElementById('emptyOrderBtn')?.addEventListener('click', () => navigate('order'));
  document.getElementById('viewAllServices')?.addEventListener('click', () => navigate('services'));
  document.getElementById('viewAllOrders')?.addEventListener('click', () => navigate('track'));

  document.querySelectorAll('[data-select-service]').forEach((card) => {
    card.addEventListener('click', () => {
      state.selectedServiceId = card.dataset.selectService;
      navigate('order');
    });
  });
  bindOrderDetailButtons();
}

// ---------- Services ----------
function renderServices() {
  appView.innerHTML = `
    <div class="page-head">
      <h1>Laundry Services</h1>
      <p>Prices are verified on the server when you submit an order. Prototype prices are flagged until confirmed by the owner.</p>
    </div>
    <div class="service-grid ${state.services.length >= 3 ? 'cols-3' : ''}">
      ${state.services
        .map(
          (s) => `
        <div class="card stack-sm">
          <div class="row-between">
            <strong style="font-size:1.05rem;">${esc(s.name)}</strong>
            ${
              s.owner_verified
                ? '<span class="badge badge-green">Verified</span>'
                : '<span class="badge badge-amber">Owner verification pending</span>'
            }
          </div>
          <div style="font-size:1.25rem;font-weight:800;color:var(--primary);">
            ${money(s.unit_price)} <span class="text-sm muted" style="font-weight:500;">per ${esc(s.pricing_unit)}</span>
          </div>
          <p class="text-sm muted" style="margin:0;">${esc(s.description || 'Quality laundry service handled personally by the owner.')}</p>
          <div class="text-xs muted">Pickup/delivery fee: ${money(s.pickup_fee)} (free if drop-off)</div>
          <button type="button" class="btn btn-secondary btn-block" data-order-svc="${esc(s.id)}">Order ${esc(s.name)}</button>
        </div>
      `
        )
        .join('') || '<div class="card empty-state">No services available.</div>'}
    </div>
  `;

  document.querySelectorAll('[data-order-svc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedServiceId = btn.dataset.orderSvc;
      navigate(state.user ? 'order' : 'login');
    });
  });
}

// ---------- Order Form ----------
function getSelectedService() {
  return state.services.find((s) => s.id === state.selectedServiceId) || state.services[0] || null;
}

function renderOrderForm() {
  const svc = getSelectedService();
  if (!svc) {
    appView.innerHTML = `<div class="card empty-state">No active services available to order right now.</div>`;
    return;
  }

  const unitPrice = Number(svc.unit_price);
  const subtotal = unitPrice * state.quantity;
  const deliveryFee = state.fulfillmentType === 'pickup_delivery' ? Number(svc.pickup_fee) : 0;
  const estimatedTotal = subtotal + deliveryFee;

  appView.innerHTML = `
    <div class="page-head">
      <h1>Place Laundry Order</h1>
      <p>Select a service, fulfillment method, and quantity. Final total is confirmed securely by the server.</p>
    </div>

    <div class="two-col-layout">
      <div class="card stack-md">
        <div>
          <div class="section-label" style="margin-top:0;">1. Choose Service</div>
          <div class="service-grid">
            ${state.services
              .map(
                (s) => `
              <button type="button" class="service-card ${s.id === svc.id ? 'selected' : ''}" data-pick-svc="${esc(s.id)}">
                <strong>${esc(s.name)}</strong>
                <div class="svc-price">${money(s.unit_price)} <span class="text-xs muted">/ ${esc(s.pricing_unit)}</span></div>
              </button>
            `
              )
              .join('')}
          </div>
        </div>

        <div>
          <div class="section-label">2. Estimated Weight / Quantity</div>
          <div class="row-between">
            <div class="stepper">
              <button type="button" id="qtyMinus" aria-label="Decrease quantity">&minus;</button>
              <input type="number" id="qtyInput" min="0.5" max="500" step="0.5" value="${esc(state.quantity)}">
              <button type="button" id="qtyPlus" aria-label="Increase quantity">&plus;</button>
            </div>
            <span class="text-sm" style="font-weight:700;">${esc(svc.pricing_unit)}</span>
          </div>
        </div>

        <div>
          <div class="section-label">3. Fulfillment Method</div>
          <div class="service-grid">
            <button type="button" class="option-card ${state.fulfillmentType === 'pickup_delivery' ? 'selected' : ''}" data-fulfill="pickup_delivery">
              <div>
                <strong class="text-sm">Pickup &amp; Delivery</strong>
                <div class="text-xs muted">Fee: ${money(svc.pickup_fee)}</div>
              </div>
              <span class="option-radio"></span>
            </button>
            <button type="button" class="option-card ${state.fulfillmentType === 'drop_off' ? 'selected' : ''}" data-fulfill="drop_off">
              <div>
                <strong class="text-sm">Self Drop-off</strong>
                <div class="text-xs muted">No delivery fee</div>
              </div>
              <span class="option-radio"></span>
            </button>
          </div>
        </div>

        ${
          state.fulfillmentType === 'pickup_delivery'
            ? `
          <div>
            <div class="row-between">
              <div class="section-label" style="margin:0;">4. Pickup Address</div>
              <button type="button" class="link-btn text-sm" id="addAddrInline">+ Add new address</button>
            </div>
            <div class="stack-sm" style="margin-top:10px;">
              ${
                state.addresses
                  .map(
                    (a) => `
                  <button type="button" class="option-card ${a.id === state.selectedAddressId ? 'selected' : ''}" data-pick-addr="${esc(a.id)}">
                    <div>
                      <strong class="text-sm">${esc(a.label)}${a.is_default ? ' · Default' : ''}</strong>
                      <div class="text-xs muted">${esc(a.full_address)}</div>
                      ${a.recipient_phone ? `<div class="text-xs muted">${esc(a.recipient_phone)}</div>` : ''}
                    </div>
                    <span class="option-radio"></span>
                  </button>
                `
                  )
                  .join('') || '<div class="text-sm muted">No saved address yet. Add one below.</div>'
              }
            </div>
            <div class="field" style="margin-top:14px;">
              <label for="pickupSlot">Preferred pickup time</label>
              <select id="pickupSlot">
                ${[
                  'Today, 14:00–16:00',
                  'Today, 16:00–18:00',
                  'Tomorrow, 09:00–11:00',
                  'Tomorrow, 13:00–15:00',
                ]
                  .map((slot) => `<option value="${esc(slot)}" ${state.pickupSlot === slot ? 'selected' : ''}>${esc(slot)}</option>`)
                  .join('')}
              </select>
              <div class="field-hint">Schedule slots are prototype defaults subject to owner confirmation.</div>
            </div>
          </div>
        `
            : ''
        }

        <div class="field" style="margin-bottom:0;">
          <label for="orderNotes">Special instructions (optional)</label>
          <textarea id="orderNotes" placeholder="Example: separate white clothes, gentle wash...">${esc(state.customerNotes)}</textarea>
        </div>
      </div>

      <aside class="card stack-md">
        <h2 style="margin:0;font-size:1.1rem;">Order Summary</h2>
        <div class="summary-box">
          <div class="summary-line">
            <span>${esc(svc.name)} (${esc(state.quantity)} ${esc(svc.pricing_unit)})</span>
            <strong>${money(subtotal)}</strong>
          </div>
          <div class="summary-line">
            <span>${state.fulfillmentType === 'pickup_delivery' ? 'Pickup & delivery fee' : 'Drop-off'}</span>
            <strong>${money(deliveryFee)}</strong>
          </div>
          <div class="summary-line summary-total">
            <span>Estimated total</span>
            <span>${money(estimatedTotal)}</span>
          </div>
        </div>
        <div class="text-xs muted">
          Initial estimated completion is approximately <strong>3 days</strong> after submission (owner may adjust based on queue/load).
        </div>
        <button type="button" class="btn btn-block" id="submitOrderBtn">Submit order &rarr;</button>
      </aside>
    </div>
  `;

  document.querySelectorAll('[data-pick-svc]').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedServiceId = el.dataset.pickSvc;
      renderOrderForm();
    });
  });

  document.getElementById('qtyMinus').addEventListener('click', () => {
    state.quantity = Math.max(1, Number((state.quantity - 1).toFixed(1)));
    renderOrderForm();
  });
  document.getElementById('qtyPlus').addEventListener('click', () => {
    state.quantity = Math.min(500, Number((state.quantity + 1).toFixed(1)));
    renderOrderForm();
  });
  document.getElementById('qtyInput').addEventListener('change', (e) => {
    const val = Number(e.target.value);
    state.quantity = Number.isFinite(val) && val > 0 ? Math.min(500, val) : 1;
    renderOrderForm();
  });

  document.querySelectorAll('[data-fulfill]').forEach((el) => {
    el.addEventListener('click', () => {
      state.fulfillmentType = el.dataset.fulfill;
      renderOrderForm();
    });
  });

  document.querySelectorAll('[data-pick-addr]').forEach((el) => {
    el.addEventListener('click', () => {
      state.selectedAddressId = el.dataset.pickAddr;
      renderOrderForm();
    });
  });

  document.getElementById('addAddrInline')?.addEventListener('click', () => {
    state.returnAfterAddress = 'order';
    state.profileTab = 'addresses';
    state.editingAddressId = null;
    navigate('profile');
  });

  document.getElementById('pickupSlot')?.addEventListener('change', (e) => {
    state.pickupSlot = e.target.value;
  });

  document.getElementById('orderNotes').addEventListener('input', (e) => {
    state.customerNotes = e.target.value;
  });

  document.getElementById('submitOrderBtn').addEventListener('click', async () => {
    if (state.fulfillmentType === 'pickup_delivery' && !state.selectedAddressId) {
      toast('Please add and select a pickup address first.', 'error');
      return;
    }
    const btn = document.getElementById('submitOrderBtn');
    btn.disabled = true;
    try {
      const { order } = await apiFetch('/orders', {
        method: 'POST',
        body: {
          serviceId: svc.id,
          quantity: Number(state.quantity),
          fulfillmentType: state.fulfillmentType,
          addressId: state.fulfillmentType === 'pickup_delivery' ? state.selectedAddressId : null,
          pickupSlot: state.fulfillmentType === 'pickup_delivery' ? state.pickupSlot : null,
          customerNotes: state.customerNotes.trim() || null,
        },
      });
      state.lastOrder = order;
      state.customerNotes = '';
      await refreshCustomerData();
      toast(`Order ${order.order_ref} submitted!`, 'success');
      navigate('confirmation');
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });
}

function renderConfirmation() {
  const o = state.lastOrder;
  if (!o) return navigate('track');
  appView.innerHTML = `
    <div class="auth-shell">
      <div class="card stack-md" style="text-align:center;">
        <div style="font-size:2.4rem;">&#9989;</div>
        <h1 style="margin:0;font-size:1.4rem;">Order Confirmed!</h1>
        <p class="muted text-sm" style="margin:0;">Your request has been sent to the Rumah Laundry owner for approval.</p>
        <div class="summary-box" style="text-align:left;">
          <div class="summary-line"><span>Order reference</span><strong>${esc(o.order_ref)}</strong></div>
          <div class="summary-line"><span>Status</span><span class="badge badge-amber">${esc(statusLabel(o.status))}</span></div>
          <div class="summary-line"><span>Est. completion</span><strong>${formatDate(o.estimated_completion_at)}</strong></div>
          <div class="summary-line summary-total"><span>Total (server verified)</span><span>${money(o.total_amount)}</span></div>
        </div>
        <button type="button" class="btn btn-block" id="trackThisBtn">Track this order</button>
        <button type="button" class="btn btn-outline btn-block" id="backHomeBtn">Back to home</button>
      </div>
    </div>
  `;
  document.getElementById('trackThisBtn').addEventListener('click', () => openOrderDetail(o.id));
  document.getElementById('backHomeBtn').addEventListener('click', () => navigate('home'));
}

// ---------- Track Orders ----------
function renderOrderSummaryCard(o) {
  return `
    <div class="card order-card">
      <div class="row-between">
        <strong>${esc(o.order_ref)}</strong>
        <span class="badge ${statusBadgeClass(o.status)}">${esc(statusLabel(o.status))}</span>
      </div>
      <div class="order-meta-grid">
        <div><span class="muted">Service:</span> ${esc(o.service_name_snapshot || 'Laundry')} (${esc(o.quantity || '')} ${esc(o.pricing_unit_snapshot || '')})</div>
        <div><span class="muted">Total:</span> <strong>${money(o.total_amount)}</strong></div>
        <div><span class="muted">Payment:</span> <span class="badge ${paymentBadgeClass(o.payment_status)}">${esc(o.payment_status || 'unpaid')}</span></div>
        <div><span class="muted">Est. Done:</span> ${formatDate(o.estimated_completion_at)}</div>
      </div>
      <div class="row-between">
        <span class="text-xs muted">Placed ${formatDateTime(o.created_at)}</span>
        <button type="button" class="btn btn-secondary btn-sm" data-open-order="${esc(o.id)}">View timeline &rarr;</button>
      </div>
    </div>
  `;
}

function bindOrderDetailButtons() {
  document.querySelectorAll('[data-open-order]').forEach((btn) => {
    btn.addEventListener('click', () => openOrderDetail(btn.dataset.openOrder));
  });
}

async function openOrderDetail(orderId) {
  try {
    state.activeOrderDetail = await apiFetch(`/orders/${orderId}`);
    navigate('orderDetail');
  } catch (err) {
    toast(err.message, 'error');
  }
}

function renderTrack() {
  appView.innerHTML = `
    <div class="row-between page-head">
      <div>
        <h1>Track Orders</h1>
        <p>Live status synced from the Rumah Laundry backend.</p>
      </div>
      <button type="button" class="btn btn-outline btn-sm" id="refreshOrdersBtn">Refresh</button>
    </div>
    <div class="stack-sm">
      ${
        state.orders.map(renderOrderSummaryCard).join('') ||
        `<div class="card empty-state">
          <div class="empty-icon">&#128230;</div>
          <p style="margin:0 0 12px;">No orders found yet.</p>
          <button type="button" class="btn" id="trackNewOrder">Place an order</button>
        </div>`
      }
    </div>
  `;

  document.getElementById('refreshOrdersBtn')?.addEventListener('click', async () => {
    await refreshCustomerData();
    renderTrack();
    toast('Orders refreshed.');
  });
  document.getElementById('trackNewOrder')?.addEventListener('click', () => navigate('order'));
  bindOrderDetailButtons();
}

function renderOrderDetail() {
  const detail = state.activeOrderDetail;
  if (!detail) return navigate('track');

  const { order, items, history, payments, delivery, feedback } = detail;
  const isTerminalFail = ['REJECTED', 'CANCELLED'].includes(order.status);
  const currentIdx = WORKFLOW_STEPS.indexOf(order.status);
  const canCancel = ['PENDING_APPROVAL', 'CONFIRMED'].includes(order.status);
  const latestPayment = payments[0] || { status: 'unpaid', amount: order.total_amount };

  appView.innerHTML = `
    <button type="button" class="link-btn" id="backTrackBtn" style="margin-bottom:12px;">&larr; Back to orders</button>

    <div class="row-between page-head">
      <div>
        <h1>${esc(order.order_ref)}</h1>
        <p>Placed ${formatDateTime(order.created_at)}</p>
      </div>
      <span class="badge ${statusBadgeClass(order.status)}">${esc(statusLabel(order.status))}</span>
    </div>

    <div class="two-col-layout">
      <div class="card stack-md">
        <h2 style="margin:0;font-size:1.1rem;">Order Progress</h2>
        <div class="timeline">
          ${
            isTerminalFail
              ? `
            <div class="timeline-step rejected">
              <div class="timeline-dot">&times;</div>
              <div>
                <strong>${esc(statusLabel(order.status))}</strong>
                <div class="text-xs muted">This order is no longer active.</div>
              </div>
            </div>
          `
              : WORKFLOW_STEPS.filter((step) => !(order.fulfillment_type === 'drop_off' && step === 'OUT_FOR_DELIVERY'))
                  .map((step) => {
                    const stepIdx = WORKFLOW_STEPS.indexOf(step);
                    const done = stepIdx < currentIdx || order.status === 'COMPLETED';
                    const current = stepIdx === currentIdx && order.status !== 'COMPLETED';
                    const histEntry = history.find((h) => h.new_status === step);
                    return `
                    <div class="timeline-step ${done ? 'done' : current ? 'current' : ''}">
                      <div class="timeline-dot">${done ? '&#10003;' : current ? '&#9679;' : ''}</div>
                      <div>
                        <strong>${esc(statusLabel(step))}</strong>
                        <div class="text-xs muted">
                          ${histEntry ? `${formatDateTime(histEntry.created_at)}${histEntry.note ? ` · ${esc(histEntry.note)}` : ''}` : 'Waiting'}
                        </div>
                      </div>
                    </div>
                  `;
                  })
                  .join('')
          }
        </div>
        ${
          canCancel
            ? `<button type="button" class="btn btn-danger" id="cancelOrderBtn">Cancel order</button>`
            : ''
        }
      </div>

      <div class="stack-md">
        <div class="card stack-sm">
          <h3 style="margin:0;font-size:1rem;">Order Details</h3>
          ${items
            .map(
              (i) => `
            <div class="row-between text-sm">
              <span>${esc(i.service_name_snapshot)} (${esc(i.quantity)} ${esc(i.pricing_unit_snapshot)})</span>
              <strong>${money(i.line_total)}</strong>
            </div>
          `
            )
            .join('')}
          <div class="row-between text-sm">
            <span class="muted">Delivery fee</span>
            <strong>${money(order.delivery_fee)}</strong>
          </div>
          <div class="divider" style="margin:6px 0;"></div>
          <div class="row-between">
            <strong>Total</strong>
            <strong style="color:var(--primary);">${money(order.total_amount)}</strong>
          </div>
          <div class="text-xs muted">Estimated completion: <strong>${formatDate(order.estimated_completion_at)}</strong></div>
          <div class="text-xs muted">Payment status: <span class="badge ${paymentBadgeClass(latestPayment.status)}">${esc(latestPayment.status)}</span></div>
          <div class="text-xs muted">Delivery status: <span class="badge badge-gray">${esc(delivery?.status || 'n/a')}</span></div>
          ${delivery?.address_snapshot ? `<div class="text-xs muted">Address: ${esc(delivery.address_snapshot)}</div>` : ''}
          ${order.customer_notes ? `<div class="text-xs muted">Notes: ${esc(order.customer_notes)}</div>` : ''}
        </div>

        ${
          order.status === 'COMPLETED' && !feedback
            ? `
          <div class="card">
            <h3 style="margin:0 0 8px;font-size:1rem;">Leave Feedback</h3>
            <form id="feedbackForm">
              <div class="field">
                <label for="fbRating">Rating (1–5)</label>
                <select id="fbRating">
                  <option value="5">5 — Excellent</option>
                  <option value="4">4 — Good</option>
                  <option value="3">3 — Okay</option>
                  <option value="2">2 — Needs improvement</option>
                  <option value="1">1 — Poor</option>
                </select>
              </div>
              <div class="field">
                <label for="fbComment">Comment (optional)</label>
                <textarea id="fbComment" placeholder="How was our service?"></textarea>
              </div>
              <button type="submit" class="btn btn-block">Submit feedback</button>
            </form>
          </div>
        `
            : feedback
            ? `
          <div class="card">
            <h3 style="margin:0 0 4px;font-size:1rem;">Your Feedback</h3>
            <div class="text-sm"><strong>${esc(feedback.rating)} / 5</strong></div>
            <div class="text-sm muted">${esc(feedback.comment || 'No comment.')}</div>
          </div>
        `
            : ''
        }
      </div>
    </div>
  `;

  document.getElementById('backTrackBtn').addEventListener('click', () => navigate('track'));
  document.getElementById('cancelOrderBtn')?.addEventListener('click', async () => {
    if (!confirm(`Cancel order ${order.order_ref}?`)) return;
    try {
      await apiFetch(`/orders/${order.id}/cancel`, { method: 'POST', body: { reason: 'Cancelled by customer' } });
      await refreshCustomerData();
      await openOrderDetail(order.id);
      toast('Order cancelled.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
  document.getElementById('feedbackForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch(`/orders/${order.id}/feedback`, {
        method: 'POST',
        body: {
          rating: Number(document.getElementById('fbRating').value),
          comment: document.getElementById('fbComment').value.trim() || null,
        },
      });
      await openOrderDetail(order.id);
      toast('Thank you for your feedback!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

// ---------- Profile ----------
async function renderProfile() {
  if (state.profileTab === 'payments') {
    try {
      const data = await apiFetch('/payments/my');
      state.payments = data.payments || [];
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  const tabs = [
    ['info', 'Personal Info'],
    ['addresses', 'Addresses'],
    ['orders', 'Order History'],
    ['payments', 'Payments'],
    ['notifications', 'Alerts'],
    ['support', 'Support'],
  ];

  appView.innerHTML = `
    <div class="page-head">
      <h1>My Profile</h1>
      <p>${esc(state.user.full_name)} &middot; ${esc(state.user.email)}</p>
    </div>

    <div class="tab-pills">
      ${tabs
        .map(
          ([key, label]) =>
            `<button type="button" class="${state.profileTab === key ? 'active' : ''}" data-ptab="${key}">${label}</button>`
        )
        .join('')}
    </div>

    <div id="profileTabBody"></div>
  `;

  document.querySelectorAll('[data-ptab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.profileTab = btn.dataset.ptab;
      renderProfile();
    });
  });

  const body = document.getElementById('profileTabBody');
  if (state.profileTab === 'info') renderProfileInfo(body);
  else if (state.profileTab === 'addresses') renderProfileAddresses(body);
  else if (state.profileTab === 'orders') {
    body.innerHTML = `<div class="stack-sm">${
      state.orders.map(renderOrderSummaryCard).join('') || '<div class="card empty-state">No orders yet.</div>'
    }</div>`;
    bindOrderDetailButtons();
  } else if (state.profileTab === 'payments') {
    body.innerHTML = `<div class="stack-sm">${
      state.payments
        .map(
          (p) => `
        <div class="card row-between">
          <div>
            <strong>${esc(p.order_ref)}</strong>
            <div class="text-xs muted">${esc(p.method || 'Method pending')} &middot; ${formatDate(p.paid_at || p.created_at)}</div>
          </div>
          <div style="text-align:right;">
            <strong>${money(p.amount)}</strong>
            <div><span class="badge ${paymentBadgeClass(p.status)}">${esc(p.status)}</span></div>
          </div>
        </div>
      `
        )
        .join('') || '<div class="card empty-state">No payment records yet.</div>'
    }</div>`;
  } else if (state.profileTab === 'notifications') {
    body.innerHTML = `<div class="stack-sm">${
      state.notifications
        .map(
          (n) => `
        <div class="card row-between" style="${n.is_read ? '' : 'border-color:var(--primary);background:var(--primary-light);'}">
          <div>
            <strong>${esc(n.title)}</strong>
            <div class="text-sm muted">${esc(n.message)}</div>
            <div class="text-xs muted">${formatDateTime(n.created_at)}</div>
          </div>
          ${n.is_read ? '' : `<button type="button" class="btn btn-secondary btn-sm" data-read-notif="${esc(n.id)}">Mark read</button>`}
        </div>
      `
        )
        .join('') || '<div class="card empty-state">No notifications yet.</div>'
    }</div>`;
    document.querySelectorAll('[data-read-notif]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await apiFetch(`/notifications/${btn.dataset.readNotif}/read`, { method: 'PATCH' });
        await refreshCustomerData();
        renderProfile();
      });
    });
  } else if (state.profileTab === 'support') {
    body.innerHTML = `
      <div class="card stack-sm">
        <h3 style="margin:0;">Contact &amp; Support</h3>
        <p class="text-sm muted" style="margin:0;">
          Business phone, address, operating hours, and support channels will be added here once confirmed by the Rumah Laundry owner.
        </p>
        <div class="divider"></div>
        <strong class="text-sm">Frequently Asked Questions</strong>
        <p class="text-sm muted" style="margin:0;"><strong>How long does laundry take?</strong> Initial estimated completion is approximately 3 days, and the owner can update it on your order timeline.</p>
        <p class="text-sm muted" style="margin:0;"><strong>How is the price calculated?</strong> Prices are pulled directly from active services and verified on the server when your order is created.</p>
      </div>
    `;
  }
}

function renderProfileInfo(container) {
  container.innerHTML = `
    <div class="two-col-layout equal">
      <div class="card">
        <h3 style="margin:0 0 12px;">Personal Information</h3>
        <form id="profileForm">
          <div class="field">
            <label for="pfName">Full name</label>
            <input id="pfName" value="${esc(state.user.full_name)}" required minlength="2">
          </div>
          <div class="field">
            <label for="pfEmail">Email</label>
            <input id="pfEmail" value="${esc(state.user.email)}" disabled>
          </div>
          <div class="field">
            <label for="pfPhone">Phone number</label>
            <input id="pfPhone" value="${esc(state.user.phone || '')}" placeholder="08xxxxxxxxxx">
          </div>
          <button type="submit" class="btn">Save changes</button>
        </form>
      </div>

      <div class="card">
        <h3 style="margin:0 0 12px;">Change Password</h3>
        <form id="pwForm">
          <div class="field">
            <label for="pwCurrent">Current password</label>
            <input id="pwCurrent" type="password" required>
          </div>
          <div class="field">
            <label for="pwNew">New password</label>
            <input id="pwNew" type="password" minlength="8" required placeholder="At least 8 characters">
          </div>
          <button type="submit" class="btn btn-secondary">Update password</button>
        </form>
      </div>
    </div>
  `;

  document.getElementById('profileForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { profile } = await apiFetch('/profile', {
        method: 'PATCH',
        body: {
          fullName: document.getElementById('pfName').value.trim(),
          phone: document.getElementById('pfPhone').value.trim() || null,
        },
      });
      state.user = profile;
      toast('Profile updated.', 'success');
      renderProfile();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.getElementById('pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/profile/password', {
        method: 'PATCH',
        body: {
          currentPassword: document.getElementById('pwCurrent').value,
          newPassword: document.getElementById('pwNew').value,
        },
      });
      e.target.reset();
      toast('Password updated successfully.', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

function renderProfileAddresses(container) {
  const editing = state.addresses.find((a) => a.id === state.editingAddressId) || null;
  container.innerHTML = `
    <div class="two-col-layout equal">
      <div class="stack-sm">
        ${
          state.addresses
            .map(
              (a) => `
          <div class="card stack-sm">
            <div class="row-between">
              <strong>${esc(a.label)} ${a.is_default ? '<span class="badge badge-green">Default</span>' : ''}</strong>
              <div style="display:flex;gap:8px;">
                <button type="button" class="link-btn text-xs" data-edit-addr="${esc(a.id)}">Edit</button>
                <button type="button" class="link-btn text-xs" style="color:var(--danger);" data-del-addr="${esc(a.id)}">Delete</button>
              </div>
            </div>
            <div class="text-sm muted">${esc(a.full_address)}</div>
            ${a.recipient_phone ? `<div class="text-xs muted">${esc(a.recipient_phone)}</div>` : ''}
          </div>
        `
            )
            .join('') || '<div class="card empty-state">No saved addresses yet.</div>'
        }
      </div>

      <div class="card">
        <h3 style="margin:0 0 12px;">${editing ? 'Edit Address' : 'Add New Address'}</h3>
        <form id="addrForm">
          <div class="field">
            <label for="addrLabel">Label</label>
            <input id="addrLabel" value="${esc(editing?.label || '')}" placeholder="Home / Dorm / Office" required>
          </div>
          <div class="field">
            <label for="addrFull">Full address</label>
            <textarea id="addrFull" placeholder="Street, number, district..." required>${esc(editing?.full_address || '')}</textarea>
          </div>
          <div class="field">
            <label for="addrPhone">Phone number</label>
            <input id="addrPhone" value="${esc(editing?.recipient_phone || '')}" placeholder="08xxxxxxxxxx">
          </div>
          <label style="display:flex;align-items:center;gap:8px;margin-bottom:14px;font-size:0.9rem;cursor:pointer;">
            <input type="checkbox" id="addrDefault" ${editing?.is_default ? 'checked' : ''} style="width:auto;min-height:auto;">
            Set as default pickup address
          </label>
          <div style="display:flex;gap:8px;">
            <button type="submit" class="btn">${editing ? 'Update address' : 'Save address'}</button>
            ${editing ? '<button type="button" class="btn btn-outline" id="cancelEditAddr">Cancel</button>' : ''}
          </div>
        </form>
      </div>
    </div>
  `;

  document.querySelectorAll('[data-edit-addr]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingAddressId = btn.dataset.editAddr;
      renderProfileAddresses(container);
    });
  });

  document.querySelectorAll('[data-del-addr]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('Delete this address?')) return;
      try {
        await apiFetch(`/addresses/${btn.dataset.delAddr}`, { method: 'DELETE' });
        await refreshCustomerData();
        renderProfileAddresses(container);
        toast('Address deleted.', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });

  document.getElementById('cancelEditAddr')?.addEventListener('click', () => {
    state.editingAddressId = null;
    renderProfileAddresses(container);
  });

  document.getElementById('addrForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      label: document.getElementById('addrLabel').value.trim(),
      fullAddress: document.getElementById('addrFull').value.trim(),
      recipientPhone: document.getElementById('addrPhone').value.trim() || null,
      isDefault: document.getElementById('addrDefault').checked,
    };
    try {
      if (editing) {
        await apiFetch(`/addresses/${editing.id}`, { method: 'PATCH', body: payload });
        state.editingAddressId = null;
        toast('Address updated.', 'success');
      } else {
        const { address } = await apiFetch('/addresses', { method: 'POST', body: payload });
        state.selectedAddressId = address.id;
        toast('Address saved.', 'success');
      }
      await refreshCustomerData();
      if (state.returnAfterAddress === 'order') {
        state.returnAfterAddress = 'profile';
        navigate('order');
      } else {
        renderProfileAddresses(container);
      }
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

init();
