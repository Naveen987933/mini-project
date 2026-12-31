// Canteen Admin Panel Pages: Dashboard, Food Management, Order Queue, Pickup Slots, Sales Reports

import { api, downloadCsv } from './api.js';
import { renderAdminLayout, renderStatusBadge } from './components.js';
import { icon } from './icons.js';
import {
  escapeHtml,
  formatDateTime,
  formatINR,
  openModal,
  showToast,
  state,
} from './store.js';

const PRESET_IMAGES = [
  { label: 'Veg Biryani', url: '/images/veg-biryani.svg' },
  { label: 'Chicken Biryani', url: '/images/chicken-biryani.jpg' },
  { label: 'Samosa', url: '/images/samosa.jpg' },
  { label: 'Sandwich', url: '/images/sandwich.jpg' },
  { label: 'Burger', url: '/images/burger.jpg' },
  { label: 'Pizza', url: '/images/pizza.svg' },
  { label: 'Tea', url: '/images/tea.svg' },
  { label: 'Coffee', url: '/images/coffee.svg' },
  { label: 'Fresh Juice', url: '/images/fresh-juice.svg' },
];

export async function renderAdminDashboard() {
  let data = { stats: {}, daily_sales: [], top_items: [], slots: [], recent_orders: [], queue: {} };
  try {
    data = await api('/api/admin/dashboard');
    state.pendingAdminCount = (data.stats.pending_orders || 0) + (data.stats.accepted_orders || 0);
  } catch (err) {
    showToast(err.message, 'error');
  }

  const s = data.stats || {};
  const maxRev = Math.max(100, ...data.daily_sales.map((d) => d.revenue));
  const maxTopQty = Math.max(1, ...data.top_items.map((t) => t.qty));

  const content = `
    <div class="grid-4 mb-6">
      <div class="stat-card">
        <div class="stat-icon blue">${icon('package', 22)}</div>
        <div>
          <div class="stat-value">${s.total_orders || 0}</div>
          <div class="stat-label">Total Orders (${s.orders_today || 0} today)</div>
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-icon orange">${icon('clock', 22)}</div>
        <div>
          <div class="stat-value">${(s.pending_orders || 0) + (s.accepted_orders || 0) + (s.preparing_orders || 0)}</div>
          <div class="stat-label">Pending / In Kitchen</div>
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-icon green">${icon('checkCircle', 22)}</div>
        <div>
          <div class="stat-value">${s.completed_orders || 0}</div>
          <div class="stat-label">Completed Orders</div>
        </div>
      </div>
      <div class="stat-card">
        <div class="stat-icon amber">${icon('trendingUp', 22)}</div>
        <div>
          <div class="stat-value">${formatINR(s.total_revenue || 0)}</div>
          <div class="stat-label">Revenue (${formatINR(s.revenue_today || 0)} today)</div>
        </div>
      </div>
    </div>

    <div class="two-col-layout mb-6">
      <!-- 7-Day Revenue Bar Chart -->
      <div class="card card-pad">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;flex-wrap:wrap;gap:8px;">
          <div>
            <h3 style="margin:0;font-size:1.08rem;color:var(--slate-900);">7-Day Sales Revenue</h3>
            <span class="text-xs text-muted">Live totals excluding cancelled &amp; rejected orders</span>
          </div>
          <a href="#/admin/reports" class="btn btn-outline btn-sm">Full Reports ${icon('arrowRight', 14)}</a>
        </div>
        <div class="chart-bars">
          ${data.daily_sales.map((d) => {
            const pct = Math.max(4, Math.round((d.revenue / maxRev) * 100));
            return `
              <div class="chart-col" title="${d.date}: ${d.orders} orders • ${formatINR(d.revenue)}">
                <span class="chart-bar-val">${formatINR(d.revenue)}</span>
                <div class="chart-bar" style="height:${pct}%;"></div>
                <span class="chart-label">${escapeHtml(d.label)}</span>
              </div>
            `;
          }).join('')}
        </div>
      </div>

      <!-- Top Selling Items -->
      <div class="card card-pad">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
          <h3 style="margin:0;font-size:1.08rem;color:var(--slate-900);">Top Selling Items</h3>
          <span class="rating-pill">${icon('star', 12)} ${s.avg_rating || 4.8} avg</span>
        </div>
        ${data.top_items.length ? data.top_items.map((it) => `
          <div class="horiz-bar-row">
            <div class="horiz-bar-top">
              <span>${escapeHtml(it.item_name)}</span>
              <span class="text-muted">${it.qty} sold • <strong class="text-green">${formatINR(it.revenue)}</strong></span>
            </div>
            <div class="horiz-bar-track">
              <div class="horiz-bar-fill" style="width:${Math.round((it.qty / maxTopQty) * 100)}%"></div>
            </div>
          </div>
        `).join('') : '<p class="text-muted text-sm">No sales data yet.</p>'}
      </div>
    </div>

    <!-- Live Slot Occupancy Snapshot -->
    <div class="card card-pad mb-6">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px;">
        <div>
          <h3 style="margin:0;font-size:1.08rem;color:var(--slate-900);">Today's Pickup Slot Load</h3>
          <span class="text-xs text-muted">Prevents kitchen bottlenecks during peak breaks</span>
        </div>
        <a href="#/admin/slots" class="btn btn-ghost btn-sm">${icon('sliders', 14)} Manage Slots</a>
      </div>
      <div class="slot-grid">
        ${data.slots.slice(0, 6).map((sl) => `
          <div class="slot-card" style="cursor:default;">
            <span class="slot-time">${escapeHtml(sl.label)}</span>
            <div class="slot-bar">
              <div class="slot-bar-fill ${sl.is_full ? 'full' : sl.is_filling_fast ? 'fast' : ''}" style="width:${sl.occupancy_pct}%"></div>
            </div>
            <div class="slot-meta">
              <span>${sl.booked_count}/${sl.max_capacity} orders</span>
              <span>${sl.occupancy_pct}%</span>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <!-- Recent Orders -->
    <div class="card">
      <div style="padding:18px 20px;border-bottom:1px solid var(--slate-100);display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <h3 style="margin:0;font-size:1.08rem;color:var(--slate-900);">Recent Incoming Orders</h3>
        <a href="#/admin/orders" class="btn btn-primary btn-sm">Open Order Queue ${icon('arrowRight', 14)}</a>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Order</th>
              <th>Student</th>
              <th>Items</th>
              <th>Slot</th>
              <th>Payment</th>
              <th>Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${data.recent_orders.map((o) => `
              <tr>
                <td><strong>${escapeHtml(o.order_number)}</strong><div class="text-xs text-muted">Token #${String(o.token_number).padStart(2, '0')}</div></td>
                <td>${escapeHtml(o.student?.name || 'Student')}<div class="text-xs text-muted">${escapeHtml(o.student?.roll_no || '')}</div></td>
                <td class="text-sm">${o.items.map((i) => `${i.quantity}× ${escapeHtml(i.item_name)}`).join(', ')}</td>
                <td class="text-xs font-semibold">${escapeHtml(o.slot_label)}</td>
                <td class="text-xs">${o.payment_method === 'online' ? 'Online' : 'Cash'} • <strong>${escapeHtml(o.payment_status)}</strong></td>
                <td><strong>${formatINR(o.total_amount)}</strong></td>
                <td>${renderStatusBadge(o.status)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  return {
    html: renderAdminLayout('dashboard', 'Dashboard Overview', content, 'Live canteen performance, queue load & sales metrics'),
    bind: () => {},
  };
}

export async function renderAdminOrders() {
  let orders = [];
  let filter = 'active';
  let search = '';

  const loadOrders = async () => {
    const qs = new URLSearchParams();
    if (filter && filter !== 'all') qs.set('status', filter);
    if (search) qs.set('search', search);
    const res = await api(`/api/admin/orders?${qs.toString()}`);
    orders = res.orders || [];
  };

  try {
    await loadOrders();
  } catch (err) {
    showToast(err.message, 'error');
  }

  const nextActionBtn = (o) => {
    if (o.status === 'Order Placed') {
      return `
        <button class="btn btn-primary btn-sm" data-set-status="${o.id}" data-status="Accepted">${icon('check', 14)} Accept</button>
        <button class="btn btn-danger btn-sm" data-reject="${o.id}">${icon('x', 14)} Reject</button>
      `;
    }
    if (o.status === 'Accepted') {
      return `<button class="btn btn-orange btn-sm" data-set-status="${o.id}" data-status="Preparing">${icon('chefHat', 14)} Start Preparing</button>`;
    }
    if (o.status === 'Preparing') {
      return `<button class="btn btn-primary btn-sm" data-set-status="${o.id}" data-status="Ready for Pickup">${icon('bell', 14)} Mark Ready (Notify)</button>`;
    }
    if (o.status === 'Ready for Pickup') {
      return `<button class="btn btn-primary btn-sm" data-set-status="${o.id}" data-status="Completed">${icon('checkCircle', 14)} Complete Pickup</button>`;
    }
    return '';
  };

  const drawCards = () => {
    if (!orders.length) {
      return `<div class="empty-state"><div class="empty-icon">${icon('package', 28)}</div><h3>No orders in this queue view</h3><p>Switch filters or wait for new student orders to stream in live.</p></div>`;
    }
    return `
      <div style="display:flex;flex-direction:column;gap:14px;">
        ${orders.map((o) => `
          <div class="order-manage-card ${o.status === 'Order Placed' ? 'urgent' : o.status === 'Ready for Pickup' ? 'ready' : ''}">
            <div class="order-manage-head">
              <div>
                <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
                  <strong style="font-size:1.18rem;color:var(--slate-900);">Token #${String(o.token_number).padStart(2, '0')}</strong>
                  <span class="item-pill">${escapeHtml(o.order_number)}</span>
                  ${renderStatusBadge(o.status)}
                </div>
                <div class="text-sm text-muted mt-1">
                  <strong>${escapeHtml(o.student?.name || 'Student')}</strong>
                  ${o.student?.roll_no ? ` (${escapeHtml(o.student.roll_no)})` : ''}
                  ${o.student?.phone ? ` • ${escapeHtml(o.student.phone)}` : ''}
                  • Placed ${formatDateTime(o.created_at)}
                </div>
              </div>
              <div style="text-align:right;">
                <div style="font-size:1.22rem;font-weight:800;color:var(--slate-900);">${formatINR(o.total_amount)}</div>
                <div class="text-xs font-semibold" style="color:${o.payment_status === 'paid' ? 'var(--green-700)' : 'var(--orange-600)'};">
                  ${o.payment_method === 'online' ? 'ONLINE' : 'CASH ON PICKUP'} (${escapeHtml(o.payment_status.toUpperCase())})
                </div>
              </div>
            </div>

            <div class="order-items-inline">
              ${o.items.map((it) => `<span class="item-pill">${it.quantity}× ${escapeHtml(it.item_name)} (${formatINR(it.line_total)})</span>`).join('')}
            </div>

            ${o.notes ? `<div class="text-xs" style="background:var(--amber-50);color:var(--amber-700);padding:7px 10px;border-radius:8px;margin-bottom:10px;"><strong>Student Note:</strong> ${escapeHtml(o.notes)}</div>` : ''}
            ${o.reject_reason ? `<div class="text-xs" style="background:var(--red-50);color:var(--red-600);padding:7px 10px;border-radius:8px;margin-bottom:10px;"><strong>Reason:</strong> ${escapeHtml(o.reject_reason)}</div>` : ''}

            <div class="order-manage-foot">
              <div class="text-sm font-semibold text-muted" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
                <span>${icon('clock', 14)} Slot: ${escapeHtml(o.slot_label)}</span>
                <span>Est. Prep: ${o.estimated_prep_min}m</span>
              </div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                ${nextActionBtn(o)}
                ${!['Cancelled', 'Completed', 'Rejected'].includes(o.status) ? `
                  <select class="form-control" style="padding:6px 10px;width:auto;font-size:0.8rem;" data-select-status="${o.id}">
                    <option value="">Jump to...</option>
                    <option value="Order Placed">Order Placed</option>
                    <option value="Accepted">Accepted</option>
                    <option value="Preparing">Preparing</option>
                    <option value="Ready for Pickup">Ready for Pickup</option>
                    <option value="Completed">Completed</option>
                  </select>
                ` : ''}
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  };

  const content = `
    <!-- Quick QR / Order ID Verifier -->
    <form class="qr-scan-box" id="qr-verify-form">
      <div class="stat-icon green">${icon('qr', 22)}</div>
      <div style="flex:1;min-width:200px;">
        <strong style="display:block;color:var(--slate-900);font-size:0.95rem;">Express QR Code / Order ID Pickup Verification</strong>
        <span class="text-xs text-muted">Paste QR scan string or type order number (e.g. SC-105) to instantly verify &amp; hand over food</span>
      </div>
      <input type="text" id="qr-verify-input" class="form-control" style="max-width:260px;" placeholder="SC-105 or scan QR..." />
      <button type="submit" class="btn btn-primary btn-sm">Verify &amp; Lookup</button>
    </form>

    <div class="filter-bar">
      <div class="filter-top">
        <div class="search-input-wrap">
          ${icon('search', 18)}
          <input type="text" id="admin-order-search" class="form-control" placeholder="Search by Order ID, Student Name, or Roll No..." />
        </div>
        <button class="btn btn-ghost btn-sm" id="admin-orders-refresh">${icon('refresh', 15)} Refresh</button>
      </div>
      <div class="chip-row" id="admin-order-tabs">
        <button class="chip active" data-af="active">Active Queue</button>
        <button class="chip" data-af="Order Placed">Order Placed</button>
        <button class="chip" data-af="Accepted">Accepted</button>
        <button class="chip" data-af="Preparing">Preparing</button>
        <button class="chip" data-af="Ready for Pickup">Ready for Pickup</button>
        <button class="chip" data-af="Completed">Completed</button>
        <button class="chip" data-af="all">All Orders</button>
      </div>
    </div>

    <div id="admin-orders-list">${drawCards()}</div>
  `;

  return {
    html: renderAdminLayout('orders', 'Order Queue Management', content, 'Accept, prepare, notify ready & verify QR pickups in real time'),
    bind: (root) => {
      const rerenderList = async () => {
        try {
          await loadOrders();
          root.querySelector('#admin-orders-list').innerHTML = drawCards();
          bindCardActions();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };

      const updateStatus = async (oid, status, rejectReason = '') => {
        try {
          await api(`/api/admin/orders/${oid}/status`, {
            method: 'PATCH',
            body: { status, reject_reason: rejectReason },
          });
          showToast(`Order updated → ${status}`, status === 'Ready for Pickup' ? 'ready' : 'success');
          await rerenderList();
        } catch (err) {
          showToast(err.message, 'error');
        }
      };

      const bindCardActions = () => {
        root.querySelectorAll('[data-set-status]').forEach((btn) =>
          btn.addEventListener('click', () => updateStatus(btn.dataset.setStatus, btn.dataset.status))
        );
        root.querySelectorAll('[data-select-status]').forEach((sel) =>
          sel.addEventListener('change', () => {
            if (sel.value) updateStatus(sel.dataset.selectStatus, sel.value);
          })
        );
        root.querySelectorAll('[data-reject]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const oid = btn.dataset.reject;
            openModal({
              title: 'Reject Order',
              bodyHtml: `
                <div class="form-group">
                  <label class="form-label">Reason (shown to student)</label>
                  <input type="text" id="reject-reason-input" class="form-control" value="Item temporarily unavailable in kitchen" />
                </div>
              `,
              footHtml: `
                <button class="btn btn-ghost btn-sm" id="rj-cancel">Cancel</button>
                <button class="btn btn-danger btn-sm" id="rj-confirm">Confirm Reject</button>
              `,
              onMount: (mroot, close) => {
                mroot.querySelector('#rj-cancel')?.addEventListener('click', close);
                mroot.querySelector('#rj-confirm')?.addEventListener('click', async () => {
                  const reason = mroot.querySelector('#reject-reason-input').value.trim();
                  close();
                  await updateStatus(oid, 'Rejected', reason);
                });
              },
            });
          });
        });
      };
      bindCardActions();

      root.querySelectorAll('#admin-order-tabs [data-af]').forEach((btn) => {
        btn.addEventListener('click', () => {
          filter = btn.dataset.af;
          root.querySelectorAll('#admin-order-tabs [data-af]').forEach((c) => c.classList.remove('active'));
          btn.classList.add('active');
          rerenderList();
        });
      });

      let timer = null;
      root.querySelector('#admin-order-search')?.addEventListener('input', (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          search = e.target.value.trim();
          rerenderList();
        }, 280);
      });
      root.querySelector('#admin-orders-refresh')?.addEventListener('click', rerenderList);

      root.querySelector('#qr-verify-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const code = root.querySelector('#qr-verify-input').value.trim();
        if (!code) return;
        try {
          const res = await api(`/api/orders/lookup/${encodeURIComponent(code)}`);
          const o = res.order;
          openModal({
            title: `Verified: ${o.order_number} (Token #${String(o.token_number).padStart(2, '0')})`,
            bodyHtml: `
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
                <div><strong>${escapeHtml(o.student?.name || 'Student')}</strong><div class="text-xs text-muted">${escapeHtml(o.student?.roll_no || '')} • ${escapeHtml(o.slot_label)}</div></div>
                ${renderStatusBadge(o.status)}
              </div>
              <div style="background:var(--slate-50);padding:12px;border-radius:10px;margin-bottom:12px;">
                ${o.items.map((it) => `<div style="display:flex;justify-content:space-between;font-size:0.9rem;padding:3px 0;"><span>${it.quantity}× ${escapeHtml(it.item_name)}</span><strong>${formatINR(it.line_total)}</strong></div>`).join('')}
                <div class="summary-row total" style="margin-top:8px;padding-top:8px;"><span>Total (${o.payment_method.toUpperCase()} • ${o.payment_status.toUpperCase()})</span><span>${formatINR(o.total_amount)}</span></div>
              </div>
            `,
            footHtml: `
              <button class="btn btn-ghost btn-sm" id="qv-close">Close</button>
              ${o.status !== 'Completed' && o.status !== 'Cancelled' && o.status !== 'Rejected' ? `<button class="btn btn-primary btn-sm" id="qv-complete">${icon('checkCircle', 15)} Mark Handed Over (Complete)</button>` : ''}
            `,
            onMount: (mroot, close) => {
              mroot.querySelector('#qv-close')?.addEventListener('click', close);
              mroot.querySelector('#qv-complete')?.addEventListener('click', async () => {
                close();
                root.querySelector('#qr-verify-input').value = '';
                await updateStatus(o.id, 'Completed');
              });
            },
          });
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    },
  };
}

export async function renderAdminMenu() {
  let items = [];
  let categories = [];
  try {
    const res = await api('/api/admin/menu');
    items = res.items || [];
    categories = res.categories || [];
  } catch (err) {
    showToast(err.message, 'error');
  }

  const content = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:20px;">
      <div>
        <span class="text-sm text-muted">Total ${items.length} menu items • ${items.filter((i) => i.is_available).length} available</span>
      </div>
      <button class="btn btn-primary" id="add-food-btn">${icon('plus', 17)} Add Food Item</button>
    </div>

    <div class="card">
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Dish</th>
              <th>Category</th>
              <th>Price</th>
              <th>Prep</th>
              <th>Type</th>
              <th>Availability</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${items.map((it) => `
              <tr>
                <td>
                  <div style="display:flex;align-items:center;gap:12px;">
                    <img src="${escapeHtml(it.image_url)}" alt="" class="table-thumb" onerror="this.src='/images/veg-biryani.svg'" />
                    <div>
                      <strong>${escapeHtml(it.name)}</strong>
                      <div class="text-xs text-muted" style="max-width:240px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(it.description || '')}</div>
                    </div>
                  </div>
                </td>
                <td><span class="item-pill">${escapeHtml(it.category_name || 'General')}</span></td>
                <td><strong>${formatINR(it.price)}</strong></td>
                <td class="text-sm">${it.prep_time_min} min</td>
                <td><span class="text-xs font-bold" style="color:${it.is_veg ? 'var(--green-700)' : 'var(--red-600)'};">${it.is_veg ? '🟢 VEG' : '🔴 NON-VEG'}</span></td>
                <td>
                  <label class="toggle">
                    <input type="checkbox" ${it.is_available ? 'checked' : ''} data-toggle-avail="${it.id}" />
                    <span class="toggle-track"></span>
                    <span style="color:${it.is_available ? 'var(--green-700)' : 'var(--red-600)'};">${it.is_available ? 'Available' : 'Out of Stock'}</span>
                  </label>
                </td>
                <td>
                  <div style="display:flex;gap:6px;">
                    <button class="btn btn-ghost btn-sm" data-edit-food="${it.id}" title="Edit">${icon('edit', 14)}</button>
                    <button class="btn btn-danger btn-sm" data-del-food="${it.id}" title="Delete">${icon('trash', 14)}</button>
                  </div>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  const openFoodModal = (existing = null, onSaved) => {
    let uploadedUrl = existing?.image_url || '/images/veg-biryani.svg';
    openModal({
      title: existing ? `Edit: ${existing.name}` : 'Add New Food Item',
      wide: true,
      bodyHtml: `
        <form id="food-item-form">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Food Name *</label>
              <input type="text" id="fi-name" class="form-control" value="${escapeHtml(existing?.name || '')}" required placeholder="e.g. Paneer Tikka Wrap" />
            </div>
            <div class="form-group">
              <label class="form-label">Price (₹) *</label>
              <input type="number" id="fi-price" class="form-control" value="${existing?.price ?? ''}" min="1" step="0.5" required placeholder="e.g. 65" />
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Category</label>
              <select id="fi-cat" class="form-control">
                ${categories.map((c) => `<option value="${c.id}" ${existing?.category_id === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Prep Time (minutes)</label>
              <input type="number" id="fi-prep" class="form-control" value="${existing?.prep_time_min ?? 5}" min="1" max="60" />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Description</label>
            <textarea id="fi-desc" class="form-control" placeholder="Freshly prepared ingredients...">${escapeHtml(existing?.description || '')}</textarea>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label">Diet Type</label>
              <select id="fi-veg" class="form-control">
                <option value="1" ${existing ? (existing.is_veg ? 'selected' : '') : 'selected'}>Vegetarian</option>
                <option value="0" ${existing && !existing.is_veg ? 'selected' : ''}>Non-Vegetarian</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label">Calories (kcal)</label>
              <input type="number" id="fi-cal" class="form-control" value="${existing?.calories ?? 280}" min="0" />
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Food Image (Upload file or enter URL)</label>
            <div class="upload-zone" id="fi-upload-zone">
              <input type="file" id="fi-file-input" accept="image/*" style="display:none;" />
              <div style="color:var(--green-700);font-weight:700;font-size:0.88rem;">${icon('upload', 18)} Click to upload food photo (PNG / JPG / WEBP, max 5MB)</div>
              <img src="${escapeHtml(uploadedUrl)}" id="fi-preview" class="upload-preview" onerror="this.src='/images/veg-biryani.svg'" />
            </div>
            <input type="text" id="fi-image-url" class="form-control mt-2" value="${escapeHtml(uploadedUrl)}" placeholder="/images/... or upload above" />
            <div class="chip-row mt-2">
              ${PRESET_IMAGES.slice(0, 5).map((p) => `<button type="button" class="chip" style="padding:4px 10px;font-size:0.74rem;" data-preset="${p.url}">${p.label}</button>`).join('')}
            </div>
          </div>

          <div style="display:flex;gap:20px;flex-wrap:wrap;margin-top:8px;">
            <label class="toggle">
              <input type="checkbox" id="fi-avail" ${existing ? (existing.is_available ? 'checked' : '') : 'checked'} />
              <span class="toggle-track"></span>
              <span>Available to Order</span>
            </label>
            <label class="toggle">
              <input type="checkbox" id="fi-feat" ${existing?.is_featured ? 'checked' : ''} />
              <span class="toggle-track"></span>
              <span>Featured on Home</span>
            </label>
          </div>
        </form>
      `,
      footHtml: `
        <button class="btn btn-ghost btn-sm" id="fi-cancel">Cancel</button>
        <button class="btn btn-primary btn-sm" id="fi-save">${existing ? 'Save Changes' : 'Add Item'}</button>
      `,
      onMount: (mroot, close) => {
        const preview = mroot.querySelector('#fi-preview');
        const urlInput = mroot.querySelector('#fi-image-url');
        const fileInput = mroot.querySelector('#fi-file-input');

        mroot.querySelector('#fi-upload-zone').addEventListener('click', (e) => {
          if (e.target.tagName !== 'INPUT') fileInput.click();
        });
        fileInput.addEventListener('change', async () => {
          const file = fileInput.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = async () => {
            try {
              const res = await api('/api/admin/upload', {
                method: 'POST',
                body: { filename: file.name, data_url: reader.result },
              });
              uploadedUrl = res.url;
              urlInput.value = res.url;
              preview.src = res.url;
              showToast('Image uploaded!', 'success');
            } catch (err) {
              showToast(err.message, 'error');
            }
          };
          reader.readAsDataURL(file);
        });
        urlInput.addEventListener('input', () => {
          uploadedUrl = urlInput.value.trim();
          preview.src = uploadedUrl;
        });
        mroot.querySelectorAll('[data-preset]').forEach((b) =>
          b.addEventListener('click', () => {
            uploadedUrl = b.dataset.preset;
            urlInput.value = uploadedUrl;
            preview.src = uploadedUrl;
          })
        );
        mroot.querySelector('#fi-cancel').addEventListener('click', close);
        mroot.querySelector('#fi-save').addEventListener('click', async () => {
          const payload = {
            name: mroot.querySelector('#fi-name').value.trim(),
            price: Number(mroot.querySelector('#fi-price').value),
            category_id: Number(mroot.querySelector('#fi-cat').value),
            prep_time_min: Number(mroot.querySelector('#fi-prep').value || 5),
            description: mroot.querySelector('#fi-desc').value.trim(),
            is_veg: mroot.querySelector('#fi-veg').value === '1',
            calories: Number(mroot.querySelector('#fi-cal').value || 0),
            image_url: urlInput.value.trim() || '/images/veg-biryani.svg',
            is_available: mroot.querySelector('#fi-avail').checked,
            is_featured: mroot.querySelector('#fi-feat').checked,
          };
          try {
            if (existing) {
              await api(`/api/admin/menu/${existing.id}`, { method: 'PUT', body: payload });
              showToast('Food item updated!', 'success');
            } else {
              await api('/api/admin/menu', { method: 'POST', body: payload });
              showToast('New food item added to menu!', 'success');
            }
            close();
            onSaved();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      },
    });
  };

  return {
    html: renderAdminLayout('menu', 'Food Management', content, 'Add, edit, upload images, adjust prices & toggle live stock'),
    bind: (root, rerender) => {
      root.querySelector('#add-food-btn')?.addEventListener('click', () => openFoodModal(null, rerender));
      root.querySelectorAll('[data-edit-food]').forEach((btn) =>
        btn.addEventListener('click', () => {
          const found = items.find((i) => i.id === Number(btn.dataset.editFood));
          if (found) openFoodModal(found, rerender);
        })
      );
      root.querySelectorAll('[data-toggle-avail]').forEach((inp) =>
        inp.addEventListener('change', async () => {
          try {
            await api(`/api/admin/menu/${inp.dataset.toggleAvail}/availability`, {
              method: 'PATCH',
              body: { is_available: inp.checked },
            });
            showToast(inp.checked ? 'Marked Available' : 'Marked Out of Stock', inp.checked ? 'success' : 'warning');
            rerender();
          } catch (err) {
            showToast(err.message, 'error');
          }
        })
      );
      root.querySelectorAll('[data-del-food]').forEach((btn) =>
        btn.addEventListener('click', () => {
          const it = items.find((i) => i.id === Number(btn.dataset.delFood));
          openModal({
            title: 'Delete Food Item?',
            bodyHtml: `<p class="text-muted" style="margin:0;">Remove <strong>${escapeHtml(it?.name || '')}</strong> from the canteen menu? Past order receipts will remain intact.</p>`,
            footHtml: `
              <button class="btn btn-ghost btn-sm" id="df-cancel">Cancel</button>
              <button class="btn btn-danger btn-sm" id="df-confirm">Delete Item</button>
            `,
            onMount: (mroot, close) => {
              mroot.querySelector('#df-cancel').addEventListener('click', close);
              mroot.querySelector('#df-confirm').addEventListener('click', async () => {
                try {
                  await api(`/api/admin/menu/${it.id}`, { method: 'DELETE' });
                  close();
                  showToast('Food item deleted.', 'warning');
                  rerender();
                } catch (err) {
                  showToast(err.message, 'error');
                }
              });
            },
          });
        })
      );
    },
  };
}

export async function renderAdminSlots() {
  let slots = [];
  try {
    const res = await api('/api/admin/slots');
    slots = res.slots || [];
  } catch (err) {
    showToast(err.message, 'error');
  }

  const content = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:20px;">
      <div>
        <span class="text-sm text-muted">Prevent canteen rush by capping orders per break window</span>
      </div>
      <button class="btn btn-primary" id="add-slot-btn">${icon('plus', 17)} Add Pickup Slot</button>
    </div>

    <div class="grid-3">
      ${slots.map((s) => `
        <div class="card card-pad" style="opacity:${s.is_active ? '1' : '0.62'};">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:8px;">
            <div>
              <strong style="font-size:1.02rem;color:var(--slate-900);">${escapeHtml(s.label)}</strong>
              <div class="text-xs text-muted">${s.start_time} – ${s.end_time}</div>
            </div>
            <span class="status-badge ${s.is_active ? (s.is_full ? 'status-rejected' : 'status-completed') : 'status-cancelled'}">
              ${s.is_active ? (s.is_full ? 'Full' : 'Active') : 'Paused'}
            </span>
          </div>
          <div class="slot-bar" style="height:8px;">
            <div class="slot-bar-fill ${s.is_full ? 'full' : s.is_filling_fast ? 'fast' : ''}" style="width:${s.occupancy_pct}%"></div>
          </div>
          <div class="slot-meta mb-4">
            <span>${s.booked_count} booked / ${s.max_capacity} max</span>
            <span>${s.remaining} remaining</span>
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-ghost btn-sm" data-edit-slot="${s.id}" style="flex:1;">${icon('edit', 14)} Edit Cap</button>
            <button class="btn btn-${s.is_active ? 'danger' : 'primary'} btn-sm" data-toggle-slot="${s.id}" data-next="${s.is_active ? 0 : 1}">
              ${s.is_active ? 'Pause' : 'Enable'}
            </button>
          </div>
        </div>
      `).join('')}
    </div>
  `;

  const openSlotModal = (existing, onSaved) => {
    openModal({
      title: existing ? `Edit Slot: ${existing.label}` : 'Add Pickup Slot',
      bodyHtml: `
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Start Time</label>
            <input type="time" id="sl-start" class="form-control" value="${existing?.start_time || '11:00'}" required />
          </div>
          <div class="form-group">
            <label class="form-label">End Time</label>
            <input type="time" id="sl-end" class="form-control" value="${existing?.end_time || '11:15'}" required />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Display Label (optional)</label>
          <input type="text" id="sl-label" class="form-control" value="${escapeHtml(existing?.label || '')}" placeholder="Auto-generated if empty" />
        </div>
        <div class="form-group">
          <label class="form-label">Max Orders Allowed in Slot</label>
          <input type="number" id="sl-cap" class="form-control" value="${existing?.max_capacity ?? 10}" min="1" max="100" required />
          <div class="form-hint">Once this limit is reached, students are blocked from booking this slot and suggested the next open window.</div>
        </div>
      `,
      footHtml: `
        <button class="btn btn-ghost btn-sm" id="sl-cancel">Cancel</button>
        <button class="btn btn-primary btn-sm" id="sl-save">${existing ? 'Save Slot' : 'Create Slot'}</button>
      `,
      onMount: (mroot, close) => {
        mroot.querySelector('#sl-cancel').addEventListener('click', close);
        mroot.querySelector('#sl-save').addEventListener('click', async () => {
          const payload = {
            start_time: mroot.querySelector('#sl-start').value,
            end_time: mroot.querySelector('#sl-end').value,
            label: mroot.querySelector('#sl-label').value.trim(),
            max_capacity: Number(mroot.querySelector('#sl-cap').value || 10),
            is_active: existing ? existing.is_active : true,
          };
          try {
            if (existing) await api(`/api/admin/slots/${existing.id}`, { method: 'PUT', body: payload });
            else await api('/api/admin/slots', { method: 'POST', body: payload });
            close();
            showToast('Pickup slot saved!', 'success');
            onSaved();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      },
    });
  };

  return {
    html: renderAdminLayout('slots', 'Pickup Slot Management', content, 'Control smart queue capacity caps for every campus break window'),
    bind: (root, rerender) => {
      root.querySelector('#add-slot-btn')?.addEventListener('click', () => openSlotModal(null, rerender));
      root.querySelectorAll('[data-edit-slot]').forEach((b) =>
        b.addEventListener('click', () => {
          const s = slots.find((x) => x.id === Number(b.dataset.editSlot));
          if (s) openSlotModal(s, rerender);
        })
      );
      root.querySelectorAll('[data-toggle-slot]').forEach((b) =>
        b.addEventListener('click', async () => {
          const s = slots.find((x) => x.id === Number(b.dataset.toggleSlot));
          if (!s) return;
          try {
            await api(`/api/admin/slots/${s.id}`, {
              method: 'PUT',
              body: { ...s, is_active: b.dataset.next === '1' },
            });
            showToast(b.dataset.next === '1' ? 'Slot enabled' : 'Slot paused', 'info');
            rerender();
          } catch (err) {
            showToast(err.message, 'error');
          }
        })
      );
    },
  };
}

export async function renderAdminReports() {
  let days = 7;
  let report = { summary: {}, daily: [], top_items: [], payment_split: [], slot_demand: [] };
  let reviews = [];

  try {
    const [rep, fb] = await Promise.all([api(`/api/admin/reports?days=${days}`), api('/api/admin/feedback')]);
    report = rep;
    reviews = fb.feedback || [];
  } catch (err) {
    showToast(err.message, 'error');
  }

  const drawReportBody = () => {
    const maxRev = Math.max(100, ...report.daily.map((d) => d.revenue));
    const maxSold = Math.max(1, ...report.top_items.map((t) => t.revenue));
    const maxSlot = Math.max(1, ...report.slot_demand.map((x) => x.orders));
    const totalPayRev = Math.max(1, report.payment_split.reduce((s, p) => s + Number(p.revenue || 0), 0));

    return `
      <div class="grid-4 mb-6">
        <div class="stat-card">
          <div class="stat-icon green">${icon('trendingUp', 22)}</div>
          <div><div class="stat-value">${formatINR(report.summary.total_revenue || 0)}</div><div class="stat-label">${report.days}-Day Revenue</div></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon blue">${icon('package', 22)}</div>
          <div><div class="stat-value">${report.summary.total_orders || 0}</div><div class="stat-label">Total Orders</div></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon orange">${icon('rupee', 22)}</div>
          <div><div class="stat-value">${formatINR(report.summary.avg_order_value || 0)}</div><div class="stat-label">Avg. Order Value</div></div>
        </div>
        <div class="stat-card">
          <div class="stat-icon amber">${icon('checkCircle', 22)}</div>
          <div><div class="stat-value">${report.summary.completed_orders || 0}</div><div class="stat-label">Completed</div></div>
        </div>
      </div>

      <div class="card card-pad mb-6">
        <h3 style="margin:0 0 6px;font-size:1.08rem;">Daily Revenue Breakdown</h3>
        <div class="chart-bars">
          ${report.daily.slice(-14).map((d) => `
            <div class="chart-col" title="${d.date}: ${d.total_orders} orders • ${formatINR(d.revenue)}">
              <span class="chart-bar-val">${d.revenue > 0 ? formatINR(d.revenue) : ''}</span>
              <div class="chart-bar ${d.revenue >= maxRev * 0.85 ? 'orange' : ''}" style="height:${Math.max(4, Math.round((d.revenue / maxRev) * 100))}%;"></div>
              <span class="chart-label">${escapeHtml(d.label)}</span>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="two-col-layout mb-6">
        <div class="card card-pad">
          <h3 style="margin:0 0 14px;font-size:1.08rem;">Top Revenue Dishes</h3>
          ${report.top_items.map((it) => `
            <div class="horiz-bar-row">
              <div class="horiz-bar-top"><span>${escapeHtml(it.item_name)} (${it.units_sold})</span><strong class="text-green">${formatINR(it.revenue)}</strong></div>
              <div class="horiz-bar-track"><div class="horiz-bar-fill" style="width:${Math.round((it.revenue / maxSold) * 100)}%"></div></div>
            </div>
          `).join('')}
        </div>

        <div style="display:flex;flex-direction:column;gap:20px;">
          <div class="card card-pad">
            <h3 style="margin:0 0 12px;font-size:1.08rem;">Payment Method Split</h3>
            ${report.payment_split.map((p) => {
              const pct = Math.round((p.revenue / totalPayRev) * 100);
              return `
                <div class="horiz-bar-row">
                  <div class="horiz-bar-top"><span>${p.payment_method === 'online' ? 'Online (UPI/Card)' : 'Cash on Pickup'} (${p.orders} orders)</span><strong>${formatINR(p.revenue)} (${pct}%)</strong></div>
                  <div class="horiz-bar-track"><div class="horiz-bar-fill" style="width:${pct}%;background:${p.payment_method === 'online' ? 'var(--green-600)' : 'var(--orange-500)'};"></div></div>
                </div>
              `;
            }).join('')}
          </div>

          <div class="card card-pad">
            <h3 style="margin:0 0 12px;font-size:1.08rem;">Peak Pickup Slots</h3>
            ${report.slot_demand.slice(0, 5).map((sd) => `
              <div class="horiz-bar-row">
                <div class="horiz-bar-top"><span>${escapeHtml(sd.slot_label)}</span><strong>${sd.orders} orders</strong></div>
                <div class="horiz-bar-track"><div class="horiz-bar-fill" style="width:${Math.round((sd.orders / maxSlot) * 100)}%"></div></div>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="card card-pad">
        <h3 style="margin:0 0 14px;font-size:1.08rem;">Recent Student Feedback &amp; Ratings</h3>
        ${reviews.length ? `
          <div class="grid-3">
            ${reviews.slice(0, 6).map((r) => `
              <div class="review-card">
                <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
                  <div class="stars">${Array(r.rating).fill(icon('star', 14)).join('')}</div>
                  <span class="text-xs text-muted">${escapeHtml(r.order_number)}</span>
                </div>
                <p class="text-sm" style="margin:0 0 8px;">${escapeHtml(r.comment || 'Great experience!')}</p>
                <div class="text-xs text-muted font-semibold">${escapeHtml(r.student_name)} • ${escapeHtml(r.department)}</div>
              </div>
            `).join('')}
          </div>
        ` : '<p class="text-muted text-sm">No reviews yet.</p>'}
      </div>
    `;
  };

  const content = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:20px;">
      <div class="chip-row" id="report-days-chips">
        <button class="chip active" data-days="7">Last 7 Days</button>
        <button class="chip" data-days="14">Last 14 Days</button>
        <button class="chip" data-days="30">Last 30 Days</button>
      </div>
      <button class="btn btn-primary btn-sm" id="export-csv-btn">${icon('download', 15)} Export CSV Report</button>
    </div>
    <div id="report-body-wrap">${drawReportBody()}</div>
  `;

  return {
    html: renderAdminLayout('reports', 'Daily Sales Reports', content, 'Revenue trends, peak break windows, payment split & student ratings'),
    bind: (root) => {
      root.querySelectorAll('[data-days]').forEach((chip) => {
        chip.addEventListener('click', async () => {
          days = Number(chip.dataset.days);
          root.querySelectorAll('[data-days]').forEach((c) => c.classList.remove('active'));
          chip.classList.add('active');
          try {
            report = await api(`/api/admin/reports?days=${days}`);
            root.querySelector('#report-body-wrap').innerHTML = drawReportBody();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
      });
      root.querySelector('#export-csv-btn')?.addEventListener('click', async () => {
        try {
          await downloadCsv(`/api/admin/reports/csv?days=${days}`, `smart-canteen-sales-${days}d.csv`);
          showToast('Sales report exported!', 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
      });
    },
  };
}
