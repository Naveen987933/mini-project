// Reusable UI components for Smart Canteen

import { icon } from './icons.js';
import { renderQrSvg } from './qr.js';
import {
  escapeHtml,
  formatINR,
  getCartCount,
  getCartItemQty,
  getCartSubtotal,
  state,
  statusClass,
  timeAgo,
} from './store.js';

export const ORDER_STEPS = [
  { key: 'Order Placed', label: 'Order Placed', ic: 'ticket' },
  { key: 'Accepted', label: 'Accepted', ic: 'check' },
  { key: 'Preparing', label: 'Preparing', ic: 'chefHat' },
  { key: 'Ready for Pickup', label: 'Ready for Pickup', ic: 'bell' },
  { key: 'Completed', label: 'Completed', ic: 'checkCircle' },
];

export function renderQueueTicker() {
  const { summary, ready, preparing } = state.ticker || {};
  const readyChips = (ready || []).slice(0, 4).map((o) =>
    `<span class="token-chip ready">Token #${String(o.token_number).padStart(2, '0')} (${escapeHtml(o.order_number)})</span>`
  ).join('');
  const prepChips = (preparing || []).slice(0, 3).map((o) =>
    `<span class="token-chip">#${String(o.token_number).padStart(2, '0')}</span>`
  ).join('');

  return `
    <div class="queue-ticker">
      <div class="container queue-ticker-inner">
        <div class="ticker-pills">
          <span style="display:inline-flex;align-items:center;gap:7px;font-weight:700;">
            <span class="live-dot"></span> LIVE QUEUE
          </span>
          <span style="opacity:0.85;">${summary?.active_orders || 0} active • ~${summary?.estimated_wait_min || 6} min est. wait</span>
          <span class="token-chip">${summary?.load_level || 'Low'} Load</span>
        </div>
        <div class="ticker-pills">
          ${readyChips ? `<span style="opacity:0.85;">Ready:</span> ${readyChips}` : `<span style="opacity:0.8;">Express QR Pickup Active</span>`}
          ${prepChips ? `<span style="opacity:0.8;">Preparing:</span> ${prepChips}` : ''}
        </div>
      </div>
    </div>
  `;
}

export function renderNavbar(currentPath) {
  const cartCount = getCartCount();
  const user = state.user;
  const isActive = (p) => (currentPath === p || (p !== '/' && currentPath.startsWith(p)) ? 'active' : '');

  const navLinks = user?.role === 'admin'
    ? `
      <a href="#/admin" class="nav-link">${icon('dashboard', 16)} Admin Panel</a>
      <a href="#/menu" class="nav-link ${isActive('/menu')}">${icon('utensils', 16)} Live Menu</a>
      <a href="#/admin/orders" class="nav-link">${icon('package', 16)} Orders</a>
    `
    : `
      <a href="#/" class="nav-link ${currentPath === '/' ? 'active' : ''}">${icon('home', 16)} Home</a>
      <a href="#/menu" class="nav-link ${isActive('/menu')}">${icon('utensils', 16)} Menu</a>
      ${user ? `<a href="#/student" class="nav-link ${isActive('/student')}">${icon('dashboard', 16)} Dashboard</a>` : ''}
      ${user ? `<a href="#/track" class="nav-link ${isActive('/track') || currentPath.startsWith('/orders/') ? 'active' : ''}">${icon('qr', 16)} Track Order</a>` : ''}
      ${user ? `<a href="#/history" class="nav-link ${isActive('/history')}">${icon('history', 16)} History</a>` : ''}
    `;

  const notifListHtml = state.notifications.length
    ? state.notifications.map((n) => `
        <div class="notif-item ${n.is_read ? '' : 'unread'} ${n.type === 'ready' ? 'ready' : ''}" data-notif-id="${n.id}" data-order-id="${n.order_id || ''}">
          <div class="notif-title">${escapeHtml(n.title)}</div>
          <div class="notif-msg">${escapeHtml(n.message)}</div>
          <div class="notif-time">${timeAgo(n.created_at)}</div>
        </div>
      `).join('')
    : `<div style="padding:26px;text-align:center;color:var(--slate-400);font-size:0.86rem;">No notifications yet</div>`;

  return `
    ${renderQueueTicker()}
    <header class="navbar">
      <div class="container navbar-inner">
        <a href="#/" class="brand">
          <span class="brand-badge">${icon('utensils', 21)}</span>
          <span>Smart Canteen<span class="brand-sub">Skip the Queue</span></span>
        </a>

        <nav class="nav-links ${state.mobileNavOpen ? 'open' : ''}" id="main-nav-links">
          ${navLinks}
          ${!user ? `<a href="#/admin/login" class="nav-link ${isActive('/admin/login')}">${icon('shield', 16)} Staff Login</a>` : ''}
        </nav>

        <div class="nav-actions">
          ${user ? `
            <div class="notif-wrap">
              <button class="icon-btn" id="notif-bell-btn" title="Notifications" aria-label="Notifications">
                ${icon('bell', 18)}
                ${state.unreadCount > 0 ? `<span class="badge-dot">${state.unreadCount > 9 ? '9+' : state.unreadCount}</span>` : ''}
              </button>
              ${state.notifOpen ? `
                <div class="notif-dropdown" id="notif-dropdown">
                  <div class="notif-head">
                    <span>Notifications</span>
                    ${state.unreadCount > 0 ? `<button class="text-xs text-green font-bold" id="notif-read-all-btn">Mark all read</button>` : ''}
                  </div>
                  <div class="notif-list">${notifListHtml}</div>
                </div>
              ` : ''}
            </div>
          ` : ''}

          ${user?.role !== 'admin' ? `
            <a href="#/cart" class="icon-btn" title="Shopping Cart" aria-label="Shopping Cart">
              ${icon('cart', 18)}
              ${cartCount > 0 ? `<span class="badge-dot" id="nav-cart-badge">${cartCount}</span>` : ''}
            </a>
          ` : ''}

          ${user ? `
            <button class="btn btn-ghost btn-sm" id="logout-btn" title="Sign out">
              ${icon('logout', 15)} <span class="hide-xs">Logout</span>
            </button>
          ` : `
            <a href="#/login" class="btn btn-outline btn-sm">Login</a>
            <a href="#/register" class="btn btn-primary btn-sm">Sign Up</a>
          `}

          <button class="icon-btn mobile-toggle" id="mobile-nav-btn" aria-label="Toggle navigation">
            ${icon(state.mobileNavOpen ? 'x' : 'menu', 19)}
          </button>
        </div>
      </div>
    </header>
  `;
}

export function renderFooter() {
  return `
    <footer class="footer">
      <div class="container">
        <div class="footer-grid">
          <div>
            <div style="display:flex;align-items:center;gap:10px;color:#fff;font-weight:800;font-size:1.15rem;margin-bottom:12px;">
              <span class="brand-badge" style="box-shadow:none;">${icon('utensils', 20)}</span>
              Smart Canteen
            </div>
            <p style="color:var(--slate-400);font-size:0.88rem;max-width:300px;margin:0;">
              Built to save students' precious break time. Pre-order campus meals online, book a slot, and pick up instantly using your QR token.
            </p>
          </div>
          <div>
            <h4>Student</h4>
            <a href="#/menu">Browse Menu</a>
            <a href="#/cart">Shopping Cart</a>
            <a href="#/track">Track Live Order</a>
            <a href="#/history">Order History</a>
          </div>
          <div>
            <h4>Campus Info</h4>
            <a href="#/register">Student Sign Up</a>
            <a href="#/login">Student Login</a>
            <a href="#/admin/login">Canteen Admin Portal</a>
            <a href="#/menu">Express Counter Guide</a>
          </div>
          <div>
            <h4>Canteen Hours</h4>
            <p style="color:var(--slate-400);font-size:0.87rem;margin:0 0 8px;">Mon – Sat: 08:00 AM – 06:30 PM</p>
            <p style="color:var(--slate-400);font-size:0.87rem;margin:0 0 8px;">Express QR Pickup: Counter 1 & 2</p>
            <span class="token-chip ready" style="margin-top:6px;">${icon('zap', 13)} Avg Pickup: &lt; 60 sec</span>
          </div>
        </div>
        <div class="footer-bottom">
          <span>© ${new Date().getFullYear()} Smart Canteen – Campus Food Pre-Ordering System.</span>
          <span>Zero Queues • Fresh Meals • Happy Breaks</span>
        </div>
      </div>
    </footer>
  `;
}

export function renderFoodCard(item) {
  const qty = getCartItemQty(item.id);
  const avail = Boolean(item.is_available);
  const isVeg = Boolean(item.is_veg);
  return `
    <article class="food-card ${avail ? '' : 'out-of-stock'}">
      <div class="food-img-wrap">
        <img src="${escapeHtml(item.image_url)}" alt="${escapeHtml(item.name)}" loading="lazy" onerror="this.src='/images/veg-biryani.svg'" />
        <span class="food-veg-badge">
          <span class="veg-dot ${isVeg ? '' : 'nonveg'}"></span>
          <span style="color:${isVeg ? 'var(--green-700)' : 'var(--red-600)'};">${isVeg ? 'VEG' : 'NON-VEG'}</span>
        </span>
        <span class="food-prep-badge">${icon('clock', 12)} ${item.prep_time_min || 5} min</span>
        ${!avail ? `<div class="food-oos-overlay"><span>Out of Stock</span></div>` : ''}
      </div>
      <div class="food-body">
        <div class="food-meta-top">
          <span class="food-cat-label">${escapeHtml(item.category_name || 'Campus Special')}</span>
          <span class="rating-pill">${icon('star', 12)} ${Number(item.rating_avg || 4.6).toFixed(1)}</span>
        </div>
        <h3 class="food-title">${escapeHtml(item.name)}</h3>
        <p class="food-desc">${escapeHtml(item.description || 'Freshly prepared at Smart Canteen.')}</p>
        <div class="food-footer">
          <div class="food-price">
            ${formatINR(item.price)}
            <small>${avail ? (item.calories ? `${item.calories} kcal` : 'Freshly made') : 'Unavailable'}</small>
          </div>
          ${!avail
            ? `<button class="btn btn-ghost btn-sm" disabled>Sold Out</button>`
            : qty > 0
              ? `
                <div class="qty-control" data-item-id="${item.id}">
                  <button class="qty-btn light" data-cart-dec="${item.id}" aria-label="Decrease quantity">${icon('minus', 14)}</button>
                  <span class="qty-num">${qty}</span>
                  <button class="qty-btn" data-cart-inc="${item.id}" aria-label="Increase quantity">${icon('plus', 14)}</button>
                </div>
              `
              : `
                <button class="btn btn-primary btn-sm" data-cart-add="${item.id}">
                  ${icon('plus', 15)} Add
                </button>
              `}
        </div>
      </div>
    </article>
  `;
}

export function renderOrderStepper(order) {
  const status = order.status;
  if (status === 'Rejected' || status === 'Cancelled') {
    return `
      <div style="background:var(--red-50);border:1px solid #fecaca;border-radius:var(--radius-md);padding:16px 18px;display:flex;align-items:center;gap:12px;margin:18px 0;">
        <span style="color:var(--red-600);">${icon('xCircle', 24)}</span>
        <div>
          <strong style="color:var(--red-600);display:block;">Order ${escapeHtml(status)}</strong>
          <span class="text-sm text-muted">${escapeHtml(order.reject_reason || (status === 'Cancelled' ? 'This order was cancelled before preparation started and the pickup slot was released.' : 'Please place a new order.'))}</span>
        </div>
      </div>
    `;
  }
  const currentIdx = ORDER_STEPS.findIndex((s) => s.key === status);
  return `
    <div class="stepper">
      ${ORDER_STEPS.map((step, i) => {
        const cls = i < currentIdx ? 'done' : i === currentIdx ? 'current' : '';
        return `
          <div class="step-node ${cls}">
            <div class="step-circle">${icon(i < currentIdx ? 'check' : step.ic, 18)}</div>
            <div class="step-label">${step.label}</div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

export function renderQrPass(order) {
  const isReady = order.status === 'Ready for Pickup';
  const qrSvg = renderQrSvg(order.qr_payload || order.order_number, { size: 176, color: isReady ? '#9a3412' : '#14532d', bg: '#ffffff', margin: 3 });
  return `
    <div class="qr-pass ${isReady ? 'ready' : ''}">
      <div style="display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,0.18);padding:5px 13px;border-radius:999px;font-size:0.78rem;font-weight:700;">
        ${isReady ? `${icon('bell', 14)} READY FOR PICKUP NOW!` : `${icon('qr', 14)} EXPRESS QR PICKUP PASS`}
      </div>
      <div class="token-huge mt-3">#${String(order.token_number).padStart(2, '0')}</div>
      <div style="font-size:0.9rem;opacity:0.9;margin-top:4px;font-weight:600;">Order ID: ${escapeHtml(order.order_number)}</div>
      <div class="qr-pass-box">${qrSvg}</div>
      <div style="font-size:0.86rem;opacity:0.92;font-weight:600;">
        ${icon('clock', 14)} Pickup Slot: ${escapeHtml(order.slot_label || 'ASAP')}
      </div>
      <div style="font-size:0.76rem;opacity:0.8;margin-top:6px;">
        Show this QR code or Token #${String(order.token_number).padStart(2, '0')} at Express Counter 1 &amp; 2
      </div>
      <div style="margin-top:16px;display:flex;justify-content:center;gap:8px;" class="no-print">
        <button class="btn btn-sm" style="background:rgba(255,255,255,0.2);color:#fff;" onclick="window.print()">
          ${icon('printer', 14)} Print Pass
        </button>
      </div>
    </div>
  `;
}

export function renderFloatingCartBar(currentPath) {
  const count = getCartCount();
  if (!count || currentPath === '/cart' || currentPath === '/checkout' || currentPath.startsWith('/admin') || currentPath === '/login' || currentPath === '/register') {
    return '';
  }
  return `
    <div class="floating-cart-bar">
      <div>
        <strong style="font-size:0.98rem;">${count} item${count > 1 ? 's' : ''} • ${formatINR(getCartSubtotal())}</strong>
        <div style="font-size:0.76rem;opacity:0.88;">Skip the queue — book your pickup slot</div>
      </div>
      <a href="#/cart" class="btn btn-orange btn-sm">View Cart ${icon('arrowRight', 15)}</a>
    </div>
  `;
}

export function renderStatusBadge(status) {
  return `<span class="status-badge ${statusClass(status)}">${escapeHtml(status)}</span>`;
}

export function renderAdminLayout(activePage, title, contentHtml, subtitle = '') {
  const pending = state.pendingAdminCount || 0;
  const user = state.user || { name: 'Admin', email: 'admin@smartcanteen.edu' };
  const items = [
    { id: 'dashboard', href: '#/admin', label: 'Dashboard', ic: 'dashboard' },
    { id: 'orders', href: '#/admin/orders', label: 'Order Queue', ic: 'package', badge: pending > 0 ? pending : '' },
    { id: 'menu', href: '#/admin/menu', label: 'Food Management', ic: 'utensils' },
    { id: 'slots', href: '#/admin/slots', label: 'Pickup Slots', ic: 'clock' },
    { id: 'reports', href: '#/admin/reports', label: 'Sales Reports', ic: 'barChart' },
  ];

  return `
    <div class="admin-shell">
      <div class="sidebar-backdrop ${state.adminSidebarOpen ? 'open' : ''}" id="admin-sidebar-backdrop"></div>
      <aside class="admin-sidebar ${state.adminSidebarOpen ? 'open' : ''}">
        <div class="admin-brand">
          <span class="admin-brand-icon">${icon('chefHat', 20)}</span>
          <div>
            <div>Smart Canteen</div>
            <div style="font-size:0.7rem;font-weight:600;color:#86efac;letter-spacing:0.04em;text-transform:uppercase;">Admin Console</div>
          </div>
        </div>

        <nav class="admin-nav">
          <div class="admin-nav-label">Management</div>
          ${items.map((it) => `
            <a href="${it.href}" class="admin-nav-item ${activePage === it.id ? 'active' : ''}">
              <span class="admin-nav-item-left">${icon(it.ic, 17)} ${it.label}</span>
              ${it.badge ? `<span class="admin-pill">${it.badge}</span>` : ''}
            </a>
          `).join('')}

          <div class="admin-nav-label" style="margin-top:16px;">Quick Links</div>
          <a href="#/menu" class="admin-nav-item">
            <span class="admin-nav-item-left">${icon('eye', 17)} View Student Menu</span>
          </a>
          <a href="#/" class="admin-nav-item">
            <span class="admin-nav-item-left">${icon('home', 17)} Landing Page</span>
          </a>
        </nav>

        <div class="admin-sidebar-foot">
          <div class="admin-user-chip">
            <div class="admin-avatar">${escapeHtml((user.name || 'A').charAt(0).toUpperCase())}</div>
            <div style="min-width:0;">
              <div style="font-weight:700;font-size:0.84rem;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(user.name)}</div>
              <div style="font-size:0.72rem;color:#86efac;">Kitchen Manager</div>
            </div>
          </div>
          <button class="btn btn-sm" style="background:rgba(255,255,255,0.1);color:#fff;" id="admin-logout-btn">
            ${icon('logout', 15)} Sign Out
          </button>
        </div>
      </aside>

      <div class="admin-main">
        <header class="admin-topbar">
          <div style="display:flex;align-items:center;gap:12px;">
            <button class="icon-btn admin-menu-toggle" id="admin-menu-toggle-btn">${icon('menu', 18)}</button>
            <div>
              <h1 class="admin-topbar-title">${escapeHtml(title)}</h1>
              ${subtitle ? `<div class="text-xs text-muted">${escapeHtml(subtitle)}</div>` : ''}
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="status-badge status-completed" style="font-size:0.74rem;">
              <span class="live-dot" style="background:var(--green-600);"></span> Live Sync Active
            </span>
          </div>
        </header>
        <main class="admin-content">${contentHtml}</main>
      </div>
    </div>
  `;
}
