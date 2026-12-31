// Smart Canteen SPA Entry Point: Hash Router, Auth Guards, Global Bindings & Real-Time SSE

import { api, connectRealtime, disconnectRealtime, getToken, setToken } from './api.js';
import {
  renderAdminDashboard,
  renderAdminMenu,
  renderAdminOrders,
  renderAdminReports,
  renderAdminSlots,
} from './pages-admin.js';
import {
  renderAdminLoginPage,
  renderLandingPage,
  renderStudentLoginPage,
  renderStudentRegisterPage,
} from './pages-public.js';
import {
  renderCartPage,
  renderCheckoutPage,
  renderMenuPage,
  renderOrderHistoryPage,
  renderOrderTrackingPage,
  renderStudentDashboard,
} from './pages-student.js';
import {
  addToCart,
  playReadyChime,
  showToast,
  state,
  updateCartQty,
} from './store.js';

const appEl = document.getElementById('app');
let renderVersion = 0;

function getRoutePath() {
  const hash = window.location.hash || '#/';
  return hash.replace(/^#/, '').split('?')[0] || '/';
}

export function navigate(path) {
  state.mobileNavOpen = false;
  state.adminSidebarOpen = false;
  state.notifOpen = false;
  const target = path.startsWith('#') ? path : `#${path}`;
  if (window.location.hash === target) {
    renderCurrentRoute();
  } else {
    window.location.hash = target;
  }
}

async function refreshSharedData() {
  try {
    const [menuRes, queueRes] = await Promise.all([api('/api/menu'), api('/api/queue/live')]);
    state.menu = menuRes.items || [];
    state.categories = menuRes.categories || [];
    state.ticker = queueRes || state.ticker;
  } catch { /* ignore initial transient */ }
}

async function refreshNotifications() {
  if (!state.user) {
    state.notifications = [];
    state.unreadCount = 0;
    return;
  }
  try {
    const res = await api('/api/notifications');
    state.notifications = res.notifications || [];
    state.unreadCount = res.unread_count || 0;
  } catch { /* ignore */ }
}

async function afterAuthChange() {
  await refreshNotifications();
  if (state.user?.role === 'admin') {
    try {
      const d = await api('/api/admin/dashboard');
      state.pendingAdminCount = (d.stats.pending_orders || 0) + (d.stats.accepted_orders || 0);
    } catch { /* ignore */ }
  }
  setupRealtime();
}

function setupRealtime() {
  connectRealtime({
    connected: (data) => {
      if (data?.summary) state.ticker = data;
    },
    queue_updated: (data) => {
      state.ticker = data;
      const p = getRoutePath();
      if (p === '/' || p === '/student' || p === '/admin') {
        renderCurrentRoute(true);
      } else {
        // Update live ticker strip without losing scroll/form state
        const existingTicker = document.querySelector('.queue-ticker');
        if (existingTicker && data?.summary) {
          existingTicker.querySelector('.ticker-pills span:nth-child(2)')?.replaceWith(
            Object.assign(document.createElement('span'), {
              style: 'opacity:0.85;',
              textContent: `${data.summary.active_orders} active • ~${data.summary.estimated_wait_min} min est. wait`,
            })
          );
        }
      }
    },
    menu_updated: async () => {
      await refreshSharedData();
      const p = getRoutePath();
      if (p === '/' || p === '/menu' || p === '/admin/menu') renderCurrentRoute(true);
    },
    order_created: (order) => {
      if (state.user?.role === 'admin') {
        state.pendingAdminCount += 1;
        playReadyChime();
        showToast(`New Order ${order.order_number} (Token #${String(order.token_number).padStart(2, '0')}) received!`, 'warning', 4800);
        if (getRoutePath().startsWith('/admin')) renderCurrentRoute(true);
      }
    },
    order_updated: (order) => {
      if (order.status === 'Ready for Pickup' && state.user?.role === 'student') {
        playReadyChime();
        showToast(`Order ${order.order_number} (Token #${String(order.token_number).padStart(2, '0')}) is READY FOR PICKUP!`, 'ready', 6500);
      }
      const p = getRoutePath();
      if (p.startsWith('/orders/') || p === '/track' || p === '/student' || p === '/history' || p === '/admin/orders' || p === '/admin') {
        renderCurrentRoute(true);
      }
    },
    notification: (notif) => {
      state.notifications.unshift(notif);
      state.unreadCount += 1;
      if (notif.type === 'ready') {
        playReadyChime();
      }
      const badge = document.querySelector('#notif-bell-btn .badge-dot');
      if (badge) {
        badge.textContent = state.unreadCount > 9 ? '9+' : String(state.unreadCount);
      } else {
        const bell = document.querySelector('#notif-bell-btn');
        if (bell) {
          const dot = document.createElement('span');
          dot.className = 'badge-dot';
          dot.textContent = String(state.unreadCount);
          bell.appendChild(dot);
        }
      }
    },
  });
}

function bindShellControls() {
  document.getElementById('mobile-nav-btn')?.addEventListener('click', () => {
    state.mobileNavOpen = !state.mobileNavOpen;
    document.getElementById('main-nav-links')?.classList.toggle('open', state.mobileNavOpen);
  });

  document.getElementById('admin-menu-toggle-btn')?.addEventListener('click', () => {
    state.adminSidebarOpen = !state.adminSidebarOpen;
    document.querySelector('.admin-sidebar')?.classList.toggle('open', state.adminSidebarOpen);
    document.querySelector('#admin-sidebar-backdrop')?.classList.toggle('open', state.adminSidebarOpen);
  });
  document.getElementById('admin-sidebar-backdrop')?.addEventListener('click', () => {
    state.adminSidebarOpen = false;
    document.querySelector('.admin-sidebar')?.classList.remove('open');
    document.querySelector('#admin-sidebar-backdrop')?.classList.remove('open');
  });

  const handleLogout = () => {
    setToken('');
    state.user = null;
    state.notifications = [];
    state.unreadCount = 0;
    state.pendingAdminCount = 0;
    disconnectRealtime();
    setupRealtime();
    showToast('Signed out successfully.', 'info');
    navigate('/');
  };
  document.getElementById('logout-btn')?.addEventListener('click', handleLogout);
  document.getElementById('admin-logout-btn')?.addEventListener('click', handleLogout);

  // Notification dropdown toggle & actions
  document.getElementById('notif-bell-btn')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    state.notifOpen = !state.notifOpen;
    if (state.notifOpen) await refreshNotifications();
    renderCurrentRoute(true);
  });
  document.getElementById('notif-read-all-btn')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    try {
      await api('/api/notifications/read-all', { method: 'POST' });
      state.notifications = state.notifications.map((n) => ({ ...n, is_read: 1 }));
      state.unreadCount = 0;
      renderCurrentRoute(true);
    } catch { /* ignore */ }
  });
  appEl.querySelectorAll('[data-notif-id]').forEach((el) => {
    el.addEventListener('click', async () => {
      const nid = el.dataset.notifId;
      const oid = el.dataset.orderId;
      try { await api(`/api/notifications/${nid}/read`, { method: 'POST' }); } catch { /* ignore */ }
      state.notifOpen = false;
      await refreshNotifications();
      if (oid && state.user?.role === 'student') navigate(`/orders/${oid}`);
      else if (state.user?.role === 'admin') navigate('/admin/orders');
      else renderCurrentRoute(true);
    });
  });

  // Global Cart Add / Inc / Dec buttons inside food cards
  appEl.querySelectorAll('[data-cart-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = state.menu.find((m) => m.id === Number(btn.dataset.cartAdd));
      if (item) {
        addToCart(item);
        renderCurrentRoute(true);
      }
    });
  });
  appEl.querySelectorAll('[data-cart-inc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateCartQty(Number(btn.dataset.cartInc), 1);
      renderCurrentRoute(true);
    });
  });
  appEl.querySelectorAll('[data-cart-dec]').forEach((btn) => {
    btn.addEventListener('click', () => {
      updateCartQty(Number(btn.dataset.cartDec), -1);
      renderCurrentRoute(true);
    });
  });
}

async function renderCurrentRoute(preserveScroll = false) {
  const version = ++renderVersion;
  const scrollY = window.scrollY;
  const path = getRoutePath();

  // Route Guards
  const studentOnly = ['/student', '/checkout', '/track', '/history'];
  if ((studentOnly.includes(path) || path.startsWith('/orders/')) && !state.user) {
    showToast('Please sign in to continue.', 'warning');
    navigate('/login');
    return;
  }
  if (path.startsWith('/admin') && path !== '/admin/login') {
    if (!state.user || state.user.role !== 'admin') {
      navigate('/admin/login');
      return;
    }
  }

  let page = { html: '', bind: () => {} };

  if (path === '/') {
    page = await renderLandingPage(navigate);
  } else if (path === '/login') {
    page = renderStudentLoginPage(navigate, afterAuthChange);
  } else if (path === '/register') {
    page = renderStudentRegisterPage(navigate, afterAuthChange);
  } else if (path === '/admin/login') {
    page = renderAdminLoginPage(navigate, afterAuthChange);
  } else if (path === '/student') {
    page = await renderStudentDashboard(navigate);
  } else if (path === '/menu') {
    page = await renderMenuPage(navigate);
  } else if (path === '/cart') {
    page = renderCartPage(navigate);
  } else if (path === '/checkout') {
    page = await renderCheckoutPage(navigate);
  } else if (path === '/track') {
    page = await renderOrderTrackingPage(navigate, null);
  } else if (path.startsWith('/orders/')) {
    const oid = path.split('/')[2];
    page = await renderOrderTrackingPage(navigate, oid);
  } else if (path === '/history') {
    page = await renderOrderHistoryPage(navigate);
  } else if (path === '/admin') {
    page = await renderAdminDashboard();
  } else if (path === '/admin/orders') {
    page = await renderAdminOrders();
  } else if (path === '/admin/menu') {
    page = await renderAdminMenu();
  } else if (path === '/admin/slots') {
    page = await renderAdminSlots();
  } else if (path === '/admin/reports') {
    page = await renderAdminReports();
  } else {
    page = await renderLandingPage(navigate);
  }

  if (version !== renderVersion) return;

  appEl.innerHTML = page.html;
  bindShellControls();
  if (typeof page.bind === 'function') {
    page.bind(appEl, () => renderCurrentRoute(true));
  }

  if (preserveScroll) {
    window.scrollTo(0, scrollY);
  } else {
    window.scrollTo(0, 0);
  }
}

document.addEventListener('click', (e) => {
  if (state.notifOpen && !e.target.closest('.notif-wrap')) {
    state.notifOpen = false;
    document.getElementById('notif-dropdown')?.remove();
  }
});

window.addEventListener('hashchange', () => renderCurrentRoute(false));

async function bootstrap() {
  if (getToken()) {
    try {
      const me = await api('/api/auth/me');
      state.user = me.user;
      state.unreadCount = me.unread_notifications || 0;
    } catch {
      setToken('');
      state.user = null;
    }
  }
  await refreshSharedData();
  if (state.user) {
    await refreshNotifications();
    if (state.user.role === 'admin') {
      try {
        const d = await api('/api/admin/dashboard');
        state.pendingAdminCount = (d.stats.pending_orders || 0) + (d.stats.accepted_orders || 0);
      } catch { /* ignore */ }
    }
  }
  setupRealtime();
  await renderCurrentRoute(false);
}

bootstrap();
