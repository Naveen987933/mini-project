// Reactive client-side store, cart persistence, toasts, modal & Web Audio chime

import { icon } from './icons.js';

const CART_KEY = 'smart_canteen_cart_v1';

function loadCart() {
  try {
    const raw = localStorage.getItem(CART_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const state = {
  user: null,
  categories: [],
  menu: [],
  slots: [],
  ticker: { summary: { active_orders: 0, preparing_count: 0, ready_count: 0, estimated_wait_min: 6, load_level: 'Low', time_saved_min: 0 }, ready: [], preparing: [] },
  cart: loadCart(),
  notifications: [],
  unreadCount: 0,
  menuFilter: { search: '', category: 'all', veg: 'all', available: 'all', sort: 'popular' },
  mobileNavOpen: false,
  adminSidebarOpen: false,
  notifOpen: false,
  pendingAdminCount: 0,
};

export function saveCart() {
  try { localStorage.setItem(CART_KEY, JSON.stringify(state.cart)); } catch { /* ignore */ }
}

export function getCartCount() {
  return state.cart.reduce((sum, it) => sum + it.quantity, 0);
}

export function getCartSubtotal() {
  return state.cart.reduce((sum, it) => sum + Number(it.price) * it.quantity, 0);
}

export function getCartPrepEstimate() {
  if (!state.cart.length) return 0;
  const maxItem = Math.max(...state.cart.map((it) => Number(it.prep_time_min || 5)));
  const extraQty = state.cart.reduce((sum, it) => sum + Math.max(0, it.quantity - 1), 0);
  const queueExtra = Math.min(20, (state.ticker.summary?.active_orders || 0) * 2);
  return Math.min(45, maxItem + extraQty + queueExtra);
}

export function getCartItemQty(itemId) {
  const found = state.cart.find((c) => c.id === itemId);
  return found ? found.quantity : 0;
}

export function addToCart(item) {
  if (!item.is_available) {
    showToast(`${item.name} is currently out of stock.`, 'error');
    return;
  }
  const existing = state.cart.find((c) => c.id === item.id);
  if (existing) {
    if (existing.quantity >= 25) return showToast('Max 25 per item in one order.', 'warning');
    existing.quantity += 1;
    existing.price = item.price;
  } else {
    state.cart.push({
      id: item.id,
      name: item.name,
      price: Number(item.price),
      image_url: item.image_url,
      is_veg: Boolean(item.is_veg),
      prep_time_min: Number(item.prep_time_min || 5),
      category_name: item.category_name || '',
      quantity: 1,
    });
  }
  saveCart();
  showToast(`${item.name} added to cart`, 'success');
}

export function updateCartQty(itemId, delta) {
  const idx = state.cart.findIndex((c) => c.id === itemId);
  if (idx === -1) return;
  const next = state.cart[idx].quantity + delta;
  if (next <= 0) state.cart.splice(idx, 1);
  else if (next <= 25) state.cart[idx].quantity = next;
  saveCart();
}

export function removeFromCart(itemId) {
  state.cart = state.cart.filter((c) => c.id !== itemId);
  saveCart();
}

export function clearCart() {
  state.cart = [];
  saveCart();
}

export function formatINR(amount) {
  const num = Number(amount || 0);
  return `₹${Number.isInteger(num) ? num : num.toFixed(2)}`;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function timeAgo(isoStr) {
  if (!isoStr) return '';
  const dt = new Date(isoStr.replace(' ', 'T'));
  const sec = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 1000));
  if (sec < 60) return 'Just now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return dt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function formatDateTime(isoStr) {
  if (!isoStr) return '';
  const dt = new Date(isoStr.replace(' ', 'T'));
  return dt.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function statusClass(status) {
  const map = {
    'Order Placed': 'status-placed',
    'Accepted': 'status-accepted',
    'Preparing': 'status-preparing',
    'Ready for Pickup': 'status-ready',
    'Completed': 'status-completed',
    'Rejected': 'status-rejected',
    'Cancelled': 'status-cancelled',
  };
  return map[status] || 'status-placed';
}

export function showToast(message, type = 'success', duration = 3400) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const ic = type === 'error' ? 'xCircle' : type === 'warning' ? 'alert' : type === 'ready' ? 'bell' : 'checkCircle';
  el.innerHTML = `${icon(ic, 18)}<span>${escapeHtml(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateX(18px)';
    el.style.transition = 'all 0.22s ease';
    setTimeout(() => el.remove(), 240);
  }, duration);
}

// Gentle Web Audio chime when an order becomes Ready for Pickup
export function playReadyChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.08, ctx.currentTime + i * 0.12);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.12 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.12);
      osc.stop(ctx.currentTime + i * 0.12 + 0.36);
    });
  } catch { /* ignore blocked autoplay */ }
}

export function openModal({ title, bodyHtml, footHtml = '', wide = false, onMount = null }) {
  const root = document.getElementById('modal-root');
  if (!root) return;
  root.innerHTML = `
    <div class="modal-backdrop" id="active-modal-backdrop">
      <div class="modal-card ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
        <div class="modal-head">
          <h3>${escapeHtml(title)}</h3>
          <button class="icon-btn" id="modal-close-btn" aria-label="Close modal">${icon('x', 18)}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}
      </div>
    </div>
  `;
  const close = () => closeModal();
  document.getElementById('modal-close-btn')?.addEventListener('click', close);
  document.getElementById('active-modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'active-modal-backdrop') close();
  });
  if (typeof onMount === 'function') onMount(root, close);
}

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (root) root.innerHTML = '';
}
