// Student Panel Pages: Dashboard, Food Menu, Cart, Checkout, Order Tracking, Order History

import { api } from './api.js';
import {
  renderFloatingCartBar,
  renderFoodCard,
  renderFooter,
  renderNavbar,
  renderOrderStepper,
  renderQrPass,
  renderStatusBadge,
} from './components.js';
import { icon } from './icons.js';
import {
  addToCart,
  clearCart,
  escapeHtml,
  formatDateTime,
  formatINR,
  getCartCount,
  getCartPrepEstimate,
  getCartSubtotal,
  openModal,
  removeFromCart,
  showToast,
  state,
  updateCartQty,
} from './store.js';

export async function renderStudentDashboard(navigate) {
  let orders = [];
  let slots = [];
  try {
    const [ordRes, slotRes] = await Promise.all([api('/api/orders/my'), api('/api/slots')]);
    orders = ordRes.orders || [];
    slots = slotRes.slots || [];
    state.slots = slots;
  } catch (err) {
    showToast(err.message, 'error');
  }

  const activeOrders = orders.filter((o) =>
    ['Order Placed', 'Accepted', 'Preparing', 'Ready for Pickup'].includes(o.status)
  );
  const completedCount = orders.filter((o) => o.status === 'Completed').length;
  const totalSpent = orders
    .filter((o) => !['Cancelled', 'Rejected'].includes(o.status))
    .reduce((s, o) => s + Number(o.total_amount || 0), 0);
  const q = state.ticker?.summary || {};
  const user = state.user || {};

  const html = `
    ${renderNavbar('/student')}
    <main class="page-wrap">
      <div class="container">
        <div class="welcome-banner">
          <div>
            <span style="display:inline-flex;align-items:center;gap:6px;background:rgba(255,255,255,0.16);padding:4px 12px;border-radius:999px;font-size:0.78rem;font-weight:700;margin-bottom:10px;">
              ${icon('sparkles', 13)} ${escapeHtml(user.department || 'Campus Student')} ${user.roll_no ? `• ${escapeHtml(user.roll_no)}` : ''}
            </span>
            <h1>Hey ${escapeHtml((user.name || 'Student').split(' ')[0])}! Ready to skip today's queue?</h1>
            <p>Live canteen wait time is ~${q.estimated_wait_min || 6} min (${q.load_level || 'Low'} load) — ${q.active_orders || 0} order(s) currently in queue.</p>
          </div>
          <div style="display:flex;gap:10px;flex-wrap:wrap;">
            <a href="#/menu" class="btn btn-orange btn-lg">${icon('utensils', 18)} Order Food</a>
            ${activeOrders.length ? `<a href="#/orders/${activeOrders[0].id}" class="btn btn-lg" style="background:rgba(255,255,255,0.18);color:#fff;">${icon('qr', 18)} My Active QR</a>` : ''}
          </div>
        </div>

        <div class="grid-4 mb-6">
          <div class="stat-card">
            <div class="stat-icon orange">${icon('bell', 22)}</div>
            <div>
              <div class="stat-value">${activeOrders.length}</div>
              <div class="stat-label">Active Orders</div>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon green">${icon('checkCircle', 22)}</div>
            <div>
              <div class="stat-value">${completedCount}</div>
              <div class="stat-label">Orders Completed</div>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon blue">${icon('clock', 22)}</div>
            <div>
              <div class="stat-value">~${q.estimated_wait_min || 6}m</div>
              <div class="stat-label">Est. Canteen Wait</div>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon amber">${icon('wallet', 22)}</div>
            <div>
              <div class="stat-value">${formatINR(totalSpent)}</div>
              <div class="stat-label">Total Ordered</div>
            </div>
          </div>
        </div>

        ${activeOrders.length ? `
          <div class="section-header" style="margin-bottom:14px;">
            <div>
              <h2 class="section-title" style="font-size:1.35rem;">Live Active Orders</h2>
              <p class="section-sub">Updates automatically in real time as the kitchen cooks your food.</p>
            </div>
          </div>
          <div class="grid-2 mb-6">
            ${activeOrders.map((o) => `
              <div class="card card-pad" style="border-left:4px solid ${o.status === 'Ready for Pickup' ? 'var(--orange-500)' : 'var(--green-600)'};">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
                  <div>
                    <div style="font-size:1.15rem;font-weight:800;color:var(--slate-900);">Token #${String(o.token_number).padStart(2, '0')} • ${escapeHtml(o.order_number)}</div>
                    <div class="text-sm text-muted">${icon('clock', 13)} Slot: ${escapeHtml(o.slot_label)}</div>
                  </div>
                  ${renderStatusBadge(o.status)}
                </div>
                <div class="queue-metrics" style="margin:14px 0;">
                  <div class="qm-box"><strong>${o.orders_ahead}</strong><span>Orders Ahead</span></div>
                  <div class="qm-box orange"><strong>${o.status === 'Ready for Pickup' ? 'NOW' : `~${o.estimated_wait_min}m`}</strong><span>Est. Wait</span></div>
                  <div class="qm-box"><strong>${formatINR(o.total_amount)}</strong><span>${o.payment_method === 'online' ? 'Paid' : 'Cash'}</span></div>
                </div>
                <div class="text-sm text-muted mb-2">${o.items.map((i) => `${i.quantity}× ${escapeHtml(i.item_name)}`).join(', ')}</div>
                <a href="#/orders/${o.id}" class="btn btn-${o.status === 'Ready for Pickup' ? 'orange' : 'primary'} btn-sm btn-block">
                  ${icon('qr', 15)} ${o.status === 'Ready for Pickup' ? 'Open QR Pass to Collect' : 'Track Live Status & QR Pass'}
                </a>
              </div>
            `).join('')}
          </div>
        ` : `
          <div class="card card-pad mb-6" style="display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap;background:var(--green-50);border-color:var(--green-200);">
            <div style="display:flex;align-items:center;gap:14px;">
              <div class="stat-icon green">${icon('utensils', 22)}</div>
              <div>
                <h3 style="margin:0;color:var(--green-900);font-size:1.08rem;">No active order right now</h3>
                <p style="margin:2px 0 0;color:var(--green-800);font-size:0.88rem;">Beat the lunch rush — pick your next break slot before it fills up!</p>
              </div>
            </div>
            <a href="#/menu" class="btn btn-primary">Browse Menu ${icon('arrowRight', 16)}</a>
          </div>
        `}

        <div class="section-header" style="margin-bottom:14px;">
          <div>
            <h2 class="section-title" style="font-size:1.35rem;">Today's Pickup Slot Availability</h2>
            <p class="section-sub">Smart capacity caps prevent overcrowding during college breaks.</p>
          </div>
        </div>
        <div class="slot-grid mb-6">
          ${slots.slice(0, 6).map((s) => `
            <div class="slot-card ${s.is_full ? 'full' : ''}" onclick="location.hash='#/menu'">
              <span class="slot-time">${escapeHtml(s.label)}</span>
              <div class="slot-bar">
                <div class="slot-bar-fill ${s.is_full ? 'full' : s.is_filling_fast ? 'fast' : ''}" style="width:${s.occupancy_pct}%"></div>
              </div>
              <div class="slot-meta">
                <span>${s.booked_count}/${s.max_capacity} booked</span>
                <span style="color:${s.is_full ? 'var(--red-600)' : s.is_filling_fast ? 'var(--orange-600)' : 'var(--green-700)'};">${s.is_full ? 'Full' : `${s.remaining} left`}</span>
              </div>
            </div>
          `).join('')}
        </div>

        <div class="section-header" style="margin-bottom:14px;">
          <div>
            <h2 class="section-title" style="font-size:1.35rem;">Quick Re-Order Favorites</h2>
          </div>
          <a href="#/menu" class="btn btn-outline btn-sm">See All Items</a>
        </div>
        <div class="grid-3">
          ${state.menu.slice(0, 3).map(renderFoodCard).join('')}
        </div>
      </div>
    </main>
    ${renderFloatingCartBar('/student')}
    ${renderFooter()}
  `;

  return { html, bind: () => {} };
}

export async function renderMenuPage(navigate) {
  const f = state.menuFilter;
  const params = new URLSearchParams();
  if (f.search) params.set('search', f.search);
  if (f.category && f.category !== 'all') params.set('category', f.category);
  if (f.veg && f.veg !== 'all') params.set('veg', f.veg);
  if (f.available && f.available !== 'all') params.set('available', f.available);
  if (f.sort) params.set('sort', f.sort);

  let items = state.menu;
  try {
    const res = await api(`/api/menu?${params.toString()}`);
    items = res.items || [];
    state.categories = res.categories || state.categories;
  } catch (err) {
    showToast(err.message, 'error');
  }

  const html = `
    ${renderNavbar('/menu')}
    <main class="page-wrap">
      <div class="container">
        <div class="section-header" style="margin-bottom:20px;">
          <div>
            <span class="section-eyebrow">${icon('flame', 13)} Fresh &amp; Affordable</span>
            <h1 class="section-title">Campus Canteen Menu</h1>
            <p class="section-sub">Real-time stock availability • Add items and choose your break pickup slot at checkout.</p>
          </div>
          <div style="display:flex;gap:10px;align-items:center;">
            <span class="status-badge status-completed">${icon('clock', 13)} Est. queue wait: ~${state.ticker?.summary?.estimated_wait_min || 6} min</span>
          </div>
        </div>

        <div class="filter-bar">
          <div class="filter-top">
            <div class="search-input-wrap">
              ${icon('search', 18)}
              <input type="text" id="menu-search" class="form-control" placeholder="Search Biryani, Samosa, Pizza, Coffee..." value="${escapeHtml(f.search)}" />
            </div>
            <select id="menu-sort" class="form-control" style="max-width:210px;">
              <option value="popular" ${f.sort === 'popular' ? 'selected' : ''}>Sort: Popular</option>
              <option value="price_asc" ${f.sort === 'price_asc' ? 'selected' : ''}>Price: Low to High</option>
              <option value="price_desc" ${f.sort === 'price_desc' ? 'selected' : ''}>Price: High to Low</option>
              <option value="prep_time" ${f.sort === 'prep_time' ? 'selected' : ''}>Fastest Prep Time</option>
              <option value="rating" ${f.sort === 'rating' ? 'selected' : ''}>Highest Rated</option>
            </select>
          </div>

          <div class="chip-row">
            <button class="chip ${f.category === 'all' ? 'active' : ''}" data-cat="all">All Categories</button>
            ${state.categories.map((c) => `
              <button class="chip ${f.category === c.slug ? 'active' : ''}" data-cat="${escapeHtml(c.slug)}">${escapeHtml(c.name)}</button>
            `).join('')}

            <span style="width:1px;height:22px;background:var(--slate-200);margin:0 4px;"></span>

            <button class="chip orange ${f.veg === 'all' ? 'active' : ''}" data-veg="all">All</button>
            <button class="chip ${f.veg === 'veg' ? 'active' : ''}" data-veg="veg">🟢 Veg Only</button>
            <button class="chip orange ${f.veg === 'nonveg' ? 'active' : ''}" data-veg="nonveg">🔴 Non-Veg</button>
            <button class="chip ${f.available === '1' ? 'active' : ''}" id="avail-toggle-chip">${icon('check', 13)} In Stock Only</button>
          </div>
        </div>

        ${items.length ? `
          <div class="grid-3">${items.map(renderFoodCard).join('')}</div>
        ` : `
          <div class="empty-state">
            <div class="empty-icon">${icon('search', 28)}</div>
            <h3>No matching food items found</h3>
            <p>Try clearing your search or switching category filters.</p>
            <button class="btn btn-primary" id="reset-filters-btn">Reset All Filters</button>
          </div>
        `}
      </div>
    </main>
    ${renderFloatingCartBar('/menu')}
    ${renderFooter()}
  `;

  return {
    html,
    bind: (root, rerender) => {
      const searchEl = root.querySelector('#menu-search');
      let timer = null;
      searchEl?.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          state.menuFilter.search = searchEl.value.trim();
          rerender();
        }, 280);
      });
      root.querySelector('#menu-sort')?.addEventListener('change', (e) => {
        state.menuFilter.sort = e.target.value;
        rerender();
      });
      root.querySelectorAll('[data-cat]').forEach((btn) =>
        btn.addEventListener('click', () => {
          state.menuFilter.category = btn.dataset.cat;
          rerender();
        })
      );
      root.querySelectorAll('[data-veg]').forEach((btn) =>
        btn.addEventListener('click', () => {
          state.menuFilter.veg = btn.dataset.veg;
          rerender();
        })
      );
      root.querySelector('#avail-toggle-chip')?.addEventListener('click', () => {
        state.menuFilter.available = state.menuFilter.available === '1' ? 'all' : '1';
        rerender();
      });
      root.querySelector('#reset-filters-btn')?.addEventListener('click', () => {
        state.menuFilter = { search: '', category: 'all', veg: 'all', available: 'all', sort: 'popular' };
        rerender();
      });
    },
  };
}

export function renderCartPage(navigate) {
  const cart = state.cart;
  const subtotal = getCartSubtotal();
  const estPrep = getCartPrepEstimate();
  const count = getCartCount();

  const html = `
    ${renderNavbar('/cart')}
    <main class="page-wrap">
      <div class="container">
        <div class="section-header" style="margin-bottom:22px;">
          <div>
            <h1 class="section-title">Your Food Cart</h1>
            <p class="section-sub">${count ? `${count} item(s) ready for pre-order` : 'Add delicious campus dishes to skip the queue'}</p>
          </div>
          ${cart.length ? `<button class="btn btn-ghost btn-sm" id="clear-cart-btn">${icon('trash', 15)} Clear Cart</button>` : ''}
        </div>

        ${cart.length ? `
          <div class="two-col-layout">
            <div class="card">
              ${cart.map((it) => `
                <div class="cart-item-row">
                  <img src="${escapeHtml(it.image_url)}" alt="${escapeHtml(it.name)}" class="cart-thumb" onerror="this.src='/images/veg-biryani.svg'" />
                  <div style="flex:1;min-width:0;">
                    <div style="display:flex;align-items:center;gap:6px;">
                      <span class="veg-dot ${it.is_veg ? '' : 'nonveg'}"></span>
                      <strong style="font-size:1rem;color:var(--slate-900);">${escapeHtml(it.name)}</strong>
                    </div>
                    <div class="text-xs text-muted mt-1">${formatINR(it.price)} each • ${icon('clock', 12)} ${it.prep_time_min || 5} min prep</div>
                    <div style="display:flex;align-items:center;gap:12px;margin-top:10px;flex-wrap:wrap;">
                      <div class="qty-control">
                        <button class="qty-btn light" data-cdec="${it.id}">${icon('minus', 14)}</button>
                        <span class="qty-num">${it.quantity}</span>
                        <button class="qty-btn" data-cinc="${it.id}">${icon('plus', 14)}</button>
                      </div>
                      <button class="text-xs text-red font-bold" data-crem="${it.id}" style="display:inline-flex;align-items:center;gap:4px;">
                        ${icon('trash', 13)} Remove
                      </button>
                    </div>
                  </div>
                  <div style="text-align:right;font-weight:800;font-size:1.08rem;color:var(--slate-900);">
                    ${formatINR(it.price * it.quantity)}
                  </div>
                </div>
              `).join('')}
            </div>

            <div class="card card-pad summary-sticky">
              <h3 style="margin:0 0 14px;font-size:1.12rem;color:var(--slate-900);">Order Summary</h3>
              <div class="summary-row"><span>Items Subtotal (${count})</span><strong>${formatINR(subtotal)}</strong></div>
              <div class="summary-row"><span>Platform / Queue Fee</span><strong class="text-green">FREE</strong></div>
              <div class="summary-row"><span>Est. Total Ready Time</span><strong class="text-orange">~${estPrep} min</strong></div>
              <div class="summary-row total"><span>Total Payable</span><span>${formatINR(subtotal)}</span></div>

              <div style="background:var(--green-50);border:1px solid var(--green-200);border-radius:var(--radius-md);padding:11px 13px;font-size:0.81rem;color:var(--green-900);margin:14px 0;">
                ${icon('zap', 14)} Choose your preferred break pickup slot on the next step to guarantee zero waiting line!
              </div>

              <button class="btn btn-primary btn-block btn-lg" id="proceed-checkout-btn">
                Proceed to Checkout ${icon('arrowRight', 17)}
              </button>
              <a href="#/menu" class="btn btn-ghost btn-block btn-sm mt-2">Add More Items</a>
            </div>
          </div>
        ` : `
          <div class="empty-state">
            <div class="empty-icon">${icon('cart', 30)}</div>
            <h3>Your cart is empty</h3>
            <p>Explore Veg Biryani, Chicken Biryani, Samosas, Burgers, Tea, Coffee &amp; more!</p>
            <a href="#/menu" class="btn btn-primary btn-lg">Browse Food Menu</a>
          </div>
        `}
      </div>
    </main>
    ${renderFooter()}
  `;

  return {
    html,
    bind: (root, rerender) => {
      root.querySelector('#clear-cart-btn')?.addEventListener('click', () => {
        clearCart();
        showToast('Cart cleared', 'warning');
        rerender();
      });
      root.querySelectorAll('[data-cdec]').forEach((b) =>
        b.addEventListener('click', () => {
          updateCartQty(Number(b.dataset.cdec), -1);
          rerender();
        })
      );
      root.querySelectorAll('[data-cinc]').forEach((b) =>
        b.addEventListener('click', () => {
          updateCartQty(Number(b.dataset.cinc), 1);
          rerender();
        })
      );
      root.querySelectorAll('[data-crem]').forEach((b) =>
        b.addEventListener('click', () => {
          removeFromCart(Number(b.dataset.crem));
          rerender();
        })
      );
      root.querySelector('#proceed-checkout-btn')?.addEventListener('click', () => {
        if (!state.user) {
          showToast('Please log in as a student to place your order.', 'warning');
          navigate('/login');
          return;
        }
        navigate('/checkout');
      });
    },
  };
}

export async function renderCheckoutPage(navigate) {
  if (!state.cart.length) {
    navigate('/cart');
    return { html: '', bind: () => {} };
  }
  let slots = [];
  try {
    const res = await api('/api/slots');
    slots = res.slots || [];
    state.slots = slots;
  } catch (err) {
    showToast(err.message, 'error');
  }

  const firstOpen = slots.find((s) => !s.is_full);
  let selectedSlotId = firstOpen ? firstOpen.id : null;
  let paymentMethod = 'online';
  let paymentChannel = 'UPI';

  const subtotal = getCartSubtotal();
  const estPrep = getCartPrepEstimate();
  const q = state.ticker?.summary || {};

  const html = `
    ${renderNavbar('/checkout')}
    <main class="page-wrap">
      <div class="container">
        <div class="section-header" style="margin-bottom:20px;">
          <div>
            <a href="#/cart" class="text-sm text-green font-bold" style="display:inline-flex;align-items:center;gap:5px;margin-bottom:6px;">
              ${icon('arrowLeft', 15)} Back to Cart
            </a>
            <h1 class="section-title">Checkout &amp; Pickup Slot</h1>
            <p class="section-sub">Reserve your break slot and generate your Express QR pickup token.</p>
          </div>
        </div>

        <div class="two-col-layout">
          <div style="display:flex;flex-direction:column;gap:20px;">
            <!-- Step 1: Smart Pickup Slot -->
            <div class="card card-pad">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px;">
                <h3 style="margin:0;font-size:1.1rem;color:var(--slate-900);display:flex;align-items:center;gap:8px;">
                  <span class="step-num" style="margin:0;width:28px;height:28px;font-size:0.82rem;">1</span>
                  Select Pickup Time Slot (Today)
                </h3>
                <span class="text-xs text-muted font-semibold">Auto-capped to prevent queues</span>
              </div>
              <div class="slot-grid" id="checkout-slot-grid">
                ${slots.map((s) => `
                  <button type="button" class="slot-card ${s.is_full ? 'full' : ''} ${s.id === selectedSlotId ? 'selected' : ''}" data-slot-id="${s.id}" ${s.is_full ? 'disabled' : ''}>
                    <span class="slot-time">${escapeHtml(s.label)}</span>
                    <div class="slot-bar">
                      <div class="slot-bar-fill ${s.is_full ? 'full' : s.is_filling_fast ? 'fast' : ''}" style="width:${s.occupancy_pct}%"></div>
                    </div>
                    <div class="slot-meta">
                      <span>${s.booked_count}/${s.max_capacity} orders</span>
                      <span style="color:${s.is_full ? 'var(--red-600)' : s.is_filling_fast ? 'var(--orange-600)' : 'var(--green-700)'};">
                        ${s.is_full ? 'FULL' : s.is_filling_fast ? `Fast! ${s.remaining} left` : `${s.remaining} open`}
                      </span>
                    </div>
                  </button>
                `).join('')}
              </div>
            </div>

            <!-- Step 2: Payment Method -->
            <div class="card card-pad">
              <h3 style="margin:0 0 14px;font-size:1.1rem;color:var(--slate-900);display:flex;align-items:center;gap:8px;">
                <span class="step-num" style="margin:0;width:28px;height:28px;font-size:0.82rem;">2</span>
                Payment Method
              </h3>
              <div class="pay-options">
                <div class="pay-card selected" data-pay="online">
                  <div class="stat-icon green" style="width:42px;height:42px;">${icon('smartphone', 20)}</div>
                  <div>
                    <strong style="display:block;color:var(--slate-900);">Pay Online (Instant)</strong>
                    <span class="text-xs text-muted">UPI, GPay, PhonePe, Card — demo instant confirmation</span>
                  </div>
                </div>
                <div class="pay-card" data-pay="cash">
                  <div class="stat-icon orange" style="width:42px;height:42px;">${icon('wallet', 20)}</div>
                  <div>
                    <strong style="display:block;color:var(--slate-900);">Cash on Pickup</strong>
                    <span class="text-xs text-muted">Pay exact amount at Express Counter when collecting</span>
                  </div>
                </div>
              </div>

              <div id="online-channels-wrap" class="pay-channels">
                <button type="button" class="chip active" data-channel="UPI">⚡ UPI / GPay</button>
                <button type="button" class="chip" data-channel="PhonePe">📱 PhonePe</button>
                <button type="button" class="chip" data-channel="Card">💳 Campus / Debit Card</button>
              </div>
            </div>

            <!-- Step 3: Notes -->
            <div class="card card-pad">
              <h3 style="margin:0 0 10px;font-size:1.1rem;color:var(--slate-900);display:flex;align-items:center;gap:8px;">
                <span class="step-num" style="margin:0;width:28px;height:28px;font-size:0.82rem;">3</span>
                Kitchen Note (Optional)
              </h3>
              <textarea id="order-notes" class="form-control" placeholder="e.g. Less spicy, extra raita, pack separately, toast crisp..."></textarea>
            </div>
          </div>

          <!-- Sticky Summary -->
          <div class="card card-pad summary-sticky">
            <h3 style="margin:0 0 14px;font-size:1.12rem;color:var(--slate-900);">Final Review</h3>
            <div style="max-height:220px;overflow-y:auto;margin-bottom:12px;">
              ${state.cart.map((it) => `
                <div style="display:flex;justify-content:space-between;align-items:center;padding:6px 0;font-size:0.88rem;border-bottom:1px solid var(--slate-100);">
                  <span><strong>${it.quantity}×</strong> ${escapeHtml(it.name)}</span>
                  <span class="font-semibold">${formatINR(it.price * it.quantity)}</span>
                </div>
              `).join('')}
            </div>

            <div class="queue-metrics" style="margin:12px 0;">
              <div class="qm-box"><strong>${q.active_orders || 0}</strong><span>In Queue</span></div>
              <div class="qm-box orange"><strong>~${estPrep}m</strong><span>Est. Prep</span></div>
              <div class="qm-box"><strong>#QR</strong><span>Auto Token</span></div>
            </div>

            <div class="summary-row"><span>Subtotal</span><strong>${formatINR(subtotal)}</strong></div>
            <div class="summary-row"><span>Taxes &amp; Queue Fee</span><strong class="text-green">₹0</strong></div>
            <div class="summary-row total"><span>Payable Total</span><span>${formatINR(subtotal)}</span></div>

            <button class="btn btn-primary btn-block btn-lg mt-3" id="place-order-btn" ${!selectedSlotId ? 'disabled' : ''}>
              ${icon('checkCircle', 18)} Confirm &amp; Place Order
            </button>
            <p class="text-xs text-muted" style="text-align:center;margin-top:10px;">
              You can cancel for free before the kitchen starts preparing.
            </p>
          </div>
        </div>
      </div>
    </main>
    ${renderFooter()}
  `;

  return {
    html,
    bind: (root, rerender) => {
      root.querySelectorAll('[data-slot-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.disabled) return;
          selectedSlotId = Number(btn.dataset.slotId);
          root.querySelectorAll('[data-slot-id]').forEach((b) => b.classList.remove('selected'));
          btn.classList.add('selected');
          root.querySelector('#place-order-btn').disabled = false;
        });
      });
      root.querySelectorAll('[data-pay]').forEach((card) => {
        card.addEventListener('click', () => {
          paymentMethod = card.dataset.pay;
          root.querySelectorAll('[data-pay]').forEach((c) => c.classList.remove('selected'));
          card.classList.add('selected');
          root.querySelector('#online-channels-wrap').classList.toggle('hidden', paymentMethod !== 'online');
        });
      });
      root.querySelectorAll('[data-channel]').forEach((ch) => {
        ch.addEventListener('click', () => {
          paymentChannel = ch.dataset.channel;
          root.querySelectorAll('[data-channel]').forEach((c) => c.classList.remove('active'));
          ch.classList.add('active');
        });
      });
      root.querySelector('#place-order-btn')?.addEventListener('click', async () => {
        if (!selectedSlotId) return showToast('Please choose an available pickup slot.', 'warning');
        const btn = root.querySelector('#place-order-btn');
        btn.disabled = true;
        btn.innerHTML = paymentMethod === 'online' ? 'Processing payment...' : 'Placing order...';
        try {
          const res = await api('/api/orders', {
            method: 'POST',
            body: {
              items: state.cart.map((c) => ({ menu_item_id: c.id, quantity: c.quantity })),
              slot_id: selectedSlotId,
              payment_method: paymentMethod,
              payment_channel: paymentChannel,
              notes: root.querySelector('#order-notes').value.trim(),
            },
          });
          clearCart();
          showToast(`Order ${res.order.order_number} placed! Token #${String(res.order.token_number).padStart(2, '0')}`, 'success', 4500);
          navigate(`/orders/${res.order.id}`);
        } catch (err) {
          showToast(err.message, 'error', 4800);
          if (err.status === 409) rerender();
          else {
            btn.disabled = false;
            btn.innerHTML = `${icon('checkCircle', 18)} Confirm &amp; Place Order`;
          }
        }
      });
    },
  };
}

export async function renderOrderTrackingPage(navigate, orderId = null) {
  let order = null;
  let errorMsg = '';

  try {
    if (orderId) {
      const res = await api(`/api/orders/${orderId}`);
      order = res.order;
    } else if (state.user) {
      const res = await api('/api/orders/my');
      const all = res.orders || [];
      order = all.find((o) => ['Order Placed', 'Accepted', 'Preparing', 'Ready for Pickup'].includes(o.status)) || all[0] || null;
    }
  } catch (err) {
    errorMsg = err.message;
  }

  const html = `
    ${renderNavbar(orderId ? `/orders/${orderId}` : '/track')}
    <main class="page-wrap">
      <div class="container">
        <div class="section-header" style="margin-bottom:20px;">
          <div>
            <span class="section-eyebrow">${icon('qr', 13)} Real-Time Tracking</span>
            <h1 class="section-title">Track Order &amp; QR Pickup Pass</h1>
            <p class="section-sub">Live status updates automatically — no refresh needed.</p>
          </div>
          <form id="track-lookup-form" style="display:flex;gap:8px;flex-wrap:wrap;" class="no-print">
            <input type="text" id="track-code-input" class="form-control" style="width:200px;" placeholder="Order ID (e.g. SC-105)" />
            <button type="submit" class="btn btn-primary btn-sm">${icon('search', 15)} Find Order</button>
          </form>
        </div>

        ${order ? `
          <div class="two-col-layout">
            <div style="display:flex;flex-direction:column;gap:20px;">
              <div class="card card-pad">
                <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;">
                  <div>
                    <h2 style="margin:0;font-size:1.45rem;font-weight:900;color:var(--slate-900);">Order ${escapeHtml(order.order_number)}</h2>
                    <div class="text-sm text-muted mt-1">Placed ${formatDateTime(order.created_at)} • Token #${String(order.token_number).padStart(2, '0')}</div>
                  </div>
                  ${renderStatusBadge(order.status)}
                </div>

                ${renderOrderStepper(order)}

                ${order.status === 'Ready for Pickup' ? `
                  <div style="background:linear-gradient(120deg,var(--orange-50),#fef3c7);border:2px solid var(--orange-400);border-radius:var(--radius-md);padding:14px 18px;display:flex;align-items:center;gap:12px;margin-top:12px;">
                    <span style="color:var(--orange-600);">${icon('bell', 24)}</span>
                    <div>
                      <strong style="color:var(--orange-700);display:block;">Your food is hot &amp; ready!</strong>
                      <span class="text-sm" style="color:var(--slate-700);">Walk straight to Express Counter 1 &amp; 2 and show your QR code or Token #${String(order.token_number).padStart(2, '0')}.</span>
                    </div>
                  </div>
                ` : ''}

                <div class="queue-metrics">
                  <div class="qm-box">
                    <strong>${order.orders_ahead}</strong>
                    <span>Orders Ahead</span>
                  </div>
                  <div class="qm-box orange">
                    <strong>${order.status === 'Ready for Pickup' ? 'READY' : order.status === 'Completed' ? 'DONE' : `~${order.estimated_wait_min} min`}</strong>
                    <span>Est. Wait Time</span>
                  </div>
                  <div class="qm-box">
                    <strong>${escapeHtml(order.payment_status.toUpperCase())}</strong>
                    <span>${order.payment_method === 'online' ? 'Online Pay' : 'Cash on Pickup'}</span>
                  </div>
                </div>

                <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:16px;" class="no-print">
                  ${order.can_cancel ? `
                    <button class="btn btn-danger btn-sm" id="cancel-order-btn" data-oid="${order.id}">
                      ${icon('xCircle', 15)} Cancel Order
                    </button>
                  ` : ''}
                  <button class="btn btn-ghost btn-sm" id="refresh-order-btn">${icon('refresh', 14)} Refresh Status</button>
                  <a href="#/history" class="btn btn-outline btn-sm">${icon('history', 14)} Order History</a>
                </div>
              </div>

              <!-- Ordered Items -->
              <div class="card card-pad">
                <h3 style="margin:0 0 14px;font-size:1.08rem;color:var(--slate-900);">Items in this Order</h3>
                ${order.items.map((it) => `
                  <div style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--slate-100);">
                    <img src="${escapeHtml(it.item_image || '/images/veg-biryani.svg')}" alt="" style="width:52px;height:52px;border-radius:10px;object-fit:cover;" onerror="this.src='/images/veg-biryani.svg'" />
                    <div style="flex:1;">
                      <strong style="color:var(--slate-900);">${escapeHtml(it.item_name)}</strong>
                      <div class="text-xs text-muted">${it.quantity} × ${formatINR(it.unit_price)}</div>
                    </div>
                    <strong style="color:var(--slate-900);">${formatINR(it.line_total)}</strong>
                  </div>
                `).join('')}
                ${order.notes ? `<div class="mt-3 text-sm" style="background:var(--slate-50);padding:10px 12px;border-radius:var(--radius-sm);"><strong>Note:</strong> ${escapeHtml(order.notes)}</div>` : ''}
                <div class="summary-row total">
                  <span>Total Amount</span>
                  <span>${formatINR(order.total_amount)}</span>
                </div>
                ${order.payment_ref ? `<div class="text-xs text-muted">Payment Ref: <code>${escapeHtml(order.payment_ref)}</code></div>` : ''}
              </div>

              <!-- Feedback Card -->
              ${order.status === 'Completed' ? (order.feedback ? `
                <div class="card card-pad" style="background:var(--green-50);border-color:var(--green-200);">
                  <div style="display:flex;justify-content:space-between;align-items:center;">
                    <strong style="color:var(--green-900);">Thanks for your feedback!</strong>
                    <div class="stars">${Array(order.feedback.rating).fill(icon('star', 16)).join('')}</div>
                  </div>
                  ${order.feedback.comment ? `<p class="text-sm mt-2" style="margin-bottom:0;color:var(--green-800);">"${escapeHtml(order.feedback.comment)}"</p>` : ''}
                </div>
              ` : `
                <div class="card card-pad no-print">
                  <h3 style="margin:0 0 6px;font-size:1.08rem;">Rate Your Experience</h3>
                  <p class="text-sm text-muted" style="margin:0 0 12px;">Help us keep food tasty and queues super short.</p>
                  <div class="star-input mb-2" id="fb-stars">
                    ${[1, 2, 3, 4, 5].map((n) => `<button type="button" class="star-btn active" data-star="${n}">${icon('star', 26)}</button>`).join('')}
                  </div>
                  <textarea id="fb-comment" class="form-control mb-2" placeholder="How was the food quality and pickup speed?"></textarea>
                  <button class="btn btn-primary btn-sm" id="fb-submit-btn" data-oid="${order.id}">Submit Rating</button>
                </div>
              `) : ''}
            </div>

            <!-- QR Pass Column -->
            <div class="summary-sticky">
              ${renderQrPass(order)}
              <div class="card card-pad mt-4 no-print" style="font-size:0.84rem;">
                <strong style="display:flex;align-items:center;gap:6px;color:var(--slate-900);margin-bottom:6px;">${icon('zap', 15)} Zero-Queue Tip</strong>
                <p class="text-muted" style="margin:0;">Stay seated in class or the corridor until your notification turns <strong class="text-orange">Ready for Pickup</strong>. Just scan your QR at the counter and go!</p>
              </div>
            </div>
          </div>
        ` : `
          <div class="empty-state">
            <div class="empty-icon">${icon('qr', 30)}</div>
            <h3>${errorMsg ? escapeHtml(errorMsg) : 'No orders to track yet'}</h3>
            <p>Place an order from the menu to get your live queue tracker and Express QR Pickup Pass.</p>
            <a href="#/menu" class="btn btn-primary">Explore Food Menu</a>
          </div>
        `}
      </div>
    </main>
    ${renderFooter()}
  `;

  return {
    html,
    bind: (root, rerender) => {
      root.querySelector('#track-lookup-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = root.querySelector('#track-code-input').value.trim();
        if (!code) return;
        try {
          const res = await api(`/api/orders/lookup/${encodeURIComponent(code)}`);
          navigate(`/orders/${res.order.id}`);
        } catch (err) {
          showToast(err.message, 'error');
        }
      });

      root.querySelector('#refresh-order-btn')?.addEventListener('click', () => rerender());

      root.querySelector('#cancel-order-btn')?.addEventListener('click', (e) => {
        const oid = e.currentTarget.dataset.oid;
        openModal({
          title: 'Cancel Order?',
          bodyHtml: `<p class="text-muted" style="margin:0;">Since preparation hasn't started yet, cancelling will immediately release your pickup slot${order?.payment_status === 'paid' ? ' and mark your online payment for instant refund' : ''}.</p>`,
          footHtml: `
            <button class="btn btn-ghost btn-sm" id="modal-keep-btn">Keep Order</button>
            <button class="btn btn-danger btn-sm" id="modal-confirm-cancel">Yes, Cancel Order</button>
          `,
          onMount: (mroot, close) => {
            mroot.querySelector('#modal-keep-btn')?.addEventListener('click', close);
            mroot.querySelector('#modal-confirm-cancel')?.addEventListener('click', async () => {
              try {
                await api(`/api/orders/${oid}/cancel`, { method: 'POST' });
                close();
                showToast('Order cancelled & pickup slot released.', 'warning');
                rerender();
              } catch (err) {
                showToast(err.message, 'error');
              }
            });
          },
        });
      });

      let chosenRating = 5;
      root.querySelectorAll('#fb-stars [data-star]').forEach((b) => {
        b.addEventListener('click', () => {
          chosenRating = Number(b.dataset.star);
          root.querySelectorAll('#fb-stars [data-star]').forEach((s) => {
            s.classList.toggle('active', Number(s.dataset.star) <= chosenRating);
          });
        });
      });
      root.querySelector('#fb-submit-btn')?.addEventListener('click', async (e) => {
        const oid = e.currentTarget.dataset.oid;
        try {
          await api(`/api/orders/${oid}/feedback`, {
            method: 'POST',
            body: {
              rating: chosenRating,
              food_quality: chosenRating,
              speed_rating: chosenRating,
              comment: root.querySelector('#fb-comment').value.trim(),
            },
          });
          showToast('Thank you for rating Smart Canteen!', 'success');
          rerender();
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    },
  };
}

export async function renderOrderHistoryPage(navigate) {
  let orders = [];
  let filter = 'all';
  try {
    const res = await api('/api/orders/my');
    orders = res.orders || [];
  } catch (err) {
    showToast(err.message, 'error');
  }

  const drawList = () => {
    const filtered = orders.filter((o) => {
      if (filter === 'active') return ['Order Placed', 'Accepted', 'Preparing', 'Ready for Pickup'].includes(o.status);
      if (filter === 'completed') return o.status === 'Completed';
      if (filter === 'closed') return ['Cancelled', 'Rejected'].includes(o.status);
      return true;
    });
    if (!filtered.length) {
      return `
        <div class="empty-state">
          <div class="empty-icon">${icon('history', 28)}</div>
          <h3>No orders found in this tab</h3>
          <p>Your past and active Smart Canteen orders appear here.</p>
          <a href="#/menu" class="btn btn-primary">Order Now</a>
        </div>
      `;
    }
    return `
      <div style="display:flex;flex-direction:column;gap:14px;">
        ${filtered.map((o) => `
          <div class="card card-pad">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:10px;">
              <div>
                <strong style="font-size:1.1rem;color:var(--slate-900);">${escapeHtml(o.order_number)} • Token #${String(o.token_number).padStart(2, '0')}</strong>
                <div class="text-xs text-muted mt-1">${formatDateTime(o.created_at)} • Slot: ${escapeHtml(o.slot_label)}</div>
              </div>
              <div style="display:flex;align-items:center;gap:10px;">
                ${renderStatusBadge(o.status)}
                <strong style="font-size:1.1rem;color:var(--slate-900);">${formatINR(o.total_amount)}</strong>
              </div>
            </div>
            <div class="order-items-inline">
              ${o.items.map((it) => `<span class="item-pill">${it.quantity}× ${escapeHtml(it.item_name)}</span>`).join('')}
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;padding-top:10px;border-top:1px solid var(--slate-100);">
              <span class="text-xs text-muted">Payment: <strong>${o.payment_method === 'online' ? 'Online' : 'Cash on Pickup'}</strong> (${escapeHtml(o.payment_status)})</span>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                <a href="#/orders/${o.id}" class="btn btn-outline btn-sm">${icon('qr', 14)} View Details / QR</a>
                <button class="btn btn-primary btn-sm" data-reorder="${o.id}">${icon('refresh', 14)} Re-order</button>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  };

  const html = `
    ${renderNavbar('/history')}
    <main class="page-wrap">
      <div class="container">
        <div class="section-header" style="margin-bottom:20px;">
          <div>
            <span class="section-eyebrow">${icon('history', 13)} Past &amp; Present</span>
            <h1 class="section-title">Order History</h1>
            <p class="section-sub">View receipts, pickup QR tokens, ratings, or quickly re-order favorites.</p>
          </div>
        </div>

        <div class="chip-row mb-6" id="history-filter-chips">
          <button class="chip active" data-hf="all">All Orders (${orders.length})</button>
          <button class="chip" data-hf="active">Active</button>
          <button class="chip" data-hf="completed">Completed</button>
          <button class="chip" data-hf="closed">Cancelled / Rejected</button>
        </div>

        <div id="history-list-container">${drawList()}</div>
      </div>
    </main>
    ${renderFloatingCartBar('/history')}
    ${renderFooter()}
  `;

  return {
    html,
    bind: (root) => {
      const bindReorder = () => {
        root.querySelectorAll('[data-reorder]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const ord = orders.find((x) => x.id === Number(btn.dataset.reorder));
            if (!ord) return;
            let added = 0;
            for (const it of ord.items) {
              const live = state.menu.find((m) => m.id === it.menu_item_id);
              if (live && live.is_available) {
                for (let k = 0; k < it.quantity; k++) addToCart(live);
                added += it.quantity;
              }
            }
            if (added > 0) navigate('/cart');
            else showToast('Those items are currently unavailable.', 'warning');
          });
        });
      };
      bindReorder();

      root.querySelectorAll('[data-hf]').forEach((chip) => {
        chip.addEventListener('click', () => {
          filter = chip.dataset.hf;
          root.querySelectorAll('[data-hf]').forEach((c) => c.classList.remove('active'));
          chip.classList.add('active');
          root.querySelector('#history-list-container').innerHTML = drawList();
          bindReorder();
        });
      });
    },
  };
}
