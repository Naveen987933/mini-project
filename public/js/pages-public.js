// Public & Authentication Pages: Landing, Student Register, Student Login, Admin Login

import { api, setToken } from './api.js';
import { renderFoodCard, renderFooter, renderNavbar } from './components.js';
import { icon } from './icons.js';
import { escapeHtml, showToast, state } from './store.js';

export async function renderLandingPage(navigate) {
  let reviews = [];
  let avgRating = 4.8;
  try {
    const fb = await api('/api/feedback/recent');
    reviews = fb.reviews || [];
    avgRating = fb.avg_rating || 4.8;
  } catch { /* ignore */ }

  const featured = (state.menu || []).filter((m) => m.is_featured).slice(0, 6);
  const categories = state.categories || [];
  const q = state.ticker?.summary || {};

  const html = `
    ${renderNavbar('/')}
    <main>
      <!-- Hero Section -->
      <section class="hero">
        <div class="container hero-grid">
          <div>
            <div class="hero-badge">
              <span class="live-dot"></span> Smart Queue Management • Live on Campus
            </div>
            <h1 class="hero-title">
              Save Your Break Time.<br />
              <span class="accent-green">Order Smart.</span>
              <span class="accent-orange">Skip Queues.</span>
            </h1>
            <p class="hero-desc">
              Pre-order hot biryanis, crispy samosas, fresh sandwiches, coffee &amp; juices right from your phone. Pick a break slot, track live prep status, and collect instantly using your QR pickup pass.
            </p>
            <div class="hero-cta">
              <a href="#/menu" class="btn btn-primary btn-lg">${icon('utensils', 19)} Explore Food Menu</a>
              ${state.user
                ? `<a href="#/${state.user.role === 'admin' ? 'admin' : 'student'}" class="btn btn-orange btn-lg">${icon('dashboard', 19)} Open Dashboard</a>`
                : `<a href="#/register" class="btn btn-outline btn-lg">${icon('sparkles', 19)} Create Student Account</a>`}
            </div>
            <div class="hero-stats">
              <div class="hero-stat">
                <strong>~${q.estimated_wait_min || 6} min</strong>
                <span>Current Est. Wait</span>
              </div>
              <div class="hero-stat">
                <strong>${q.time_saved_min || 120}+ min</strong>
                <span>Break Time Saved Today</span>
              </div>
              <div class="hero-stat">
                <strong>${avgRating} ★</strong>
                <span>Avg. Student Rating</span>
              </div>
            </div>
          </div>

          <div class="hero-visual">
            <div class="hero-img-frame">
              <img src="/images/hero-banner.jpg" alt="Fresh campus canteen spread with biryani, samosas, sandwich, masala tea and orange juice" />
            </div>
            <div class="hero-float-card top-left">
              <div class="float-icon green">${icon('qr', 20)}</div>
              <div>
                <strong>Instant QR Pass</strong>
                <small>Zero ordering line needed</small>
              </div>
            </div>
            <div class="hero-float-card bottom-right">
              <div class="float-icon orange">${icon('bell', 20)}</div>
              <div>
                <strong>${q.ready_count || 1} Order(s) Ready Now</strong>
                <small>Real-time ready alerts</small>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- Categories -->
      <section class="section section-tint">
        <div class="container">
          <div class="section-header">
            <div>
              <span class="section-eyebrow">${icon('sparkles', 13)} Fresh Categories</span>
              <h2 class="section-title">What are you craving this break?</h2>
              <p class="section-sub">Tap a category to jump straight into freshly cooked campus favorites.</p>
            </div>
            <a href="#/menu" class="btn btn-outline btn-sm">Full Menu ${icon('arrowRight', 15)}</a>
          </div>
          <div class="grid-3">
            ${categories.map((cat, idx) => `
              <div class="category-card" data-jump-cat="${escapeHtml(cat.slug)}">
                <div class="cat-icon cat-${idx % 3}">${icon(cat.icon || 'utensils', 28)}</div>
                <div>
                  <h3>${escapeHtml(cat.name)}</h3>
                  <p>${escapeHtml(cat.description)}</p>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      </section>

      <!-- Featured Food -->
      <section class="section section-alt">
        <div class="container">
          <div class="section-header">
            <div>
              <span class="section-eyebrow">${icon('flame', 13)} Student Favorites</span>
              <h2 class="section-title">Popular picks right now</h2>
              <p class="section-sub">Affordable campus pricing with live kitchen availability.</p>
            </div>
            <a href="#/menu" class="btn btn-primary btn-sm">View All 9+ Items ${icon('arrowRight', 15)}</a>
          </div>
          <div class="grid-3">
            ${(featured.length ? featured : state.menu.slice(0, 6)).map(renderFoodCard).join('')}
          </div>
        </div>
      </section>

      <!-- Smart Queue Management Explainer -->
      <section class="section">
        <div class="container">
          <div class="section-header">
            <div>
              <span class="section-eyebrow">${icon('zap', 13)} Smart Queue Management</span>
              <h2 class="section-title">How Smart Canteen saves your break</h2>
              <p class="section-sub">No more spending 20 minutes of a 30-minute break standing in line.</p>
            </div>
          </div>
          <div class="grid-4">
            <div class="step-card">
              <div class="step-num">1</div>
              <h3>Order Between Classes</h3>
              <p>Browse live availability, customize your cart, and pay online or choose Cash on Pickup.</p>
            </div>
            <div class="step-card">
              <div class="step-num">2</div>
              <h3>Pick an Open Break Slot</h3>
              <p>Slot capacity caps prevent overcrowding — every break window stays smooth and fast.</p>
            </div>
            <div class="step-card">
              <div class="step-num">3</div>
              <h3>Track Orders Ahead Live</h3>
              <p>See exact queue position, estimated prep time, and receive an instant alert when ready.</p>
            </div>
            <div class="step-card">
              <div class="step-num">4</div>
              <h3>Scan QR &amp; Grab Food</h3>
              <p>Walk straight to the Express Counter with your unique token &amp; QR code. Enjoy your meal!</p>
            </div>
          </div>
        </div>
      </section>

      <!-- Student Reviews -->
      ${reviews.length ? `
        <section class="section section-alt">
          <div class="container">
            <div class="section-header">
              <div>
                <span class="section-eyebrow">${icon('star', 13)} Student Voices</span>
                <h2 class="section-title">Loved across campus</h2>
                <p class="section-sub">Verified ratings from students after collecting their orders.</p>
              </div>
            </div>
            <div class="grid-3">
              ${reviews.slice(0, 3).map((r) => `
                <div class="review-card">
                  <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
                    <div class="stars">${Array(r.rating).fill(icon('star', 15)).join('')}</div>
                    <span class="text-xs text-muted font-semibold">${escapeHtml(r.order_number)}</span>
                  </div>
                  <p style="margin:0 0 14px;color:var(--slate-700);font-size:0.93rem;">"${escapeHtml(r.comment)}"</p>
                  <div style="font-weight:700;font-size:0.86rem;color:var(--slate-900);">${escapeHtml(r.student_name)}</div>
                  <div class="text-xs text-muted">${escapeHtml(r.department || 'Campus Student')}</div>
                </div>
              `).join('')}
            </div>
          </div>
        </section>
      ` : ''}

      <!-- CTA Banner -->
      <section class="section">
        <div class="container">
          <div style="background:linear-gradient(125deg, var(--green-900) 0%, var(--green-700) 60%, var(--orange-600) 140%);color:#fff;border-radius:28px;padding:48px 36px;display:flex;justify-content:space-between;align-items:center;gap:24px;flex-wrap:wrap;box-shadow:var(--shadow-lg);">
            <div style="max-width:560px;">
              <h2 style="margin:0 0 10px;font-size:clamp(1.6rem,3vw,2.2rem);font-weight:900;">Ready for queue-free lunch breaks?</h2>
              <p style="margin:0;color:rgba(255,255,255,0.88);font-size:1rem;">Join fellow students pre-ordering meals with Smart Canteen today. Takes under 30 seconds to sign up.</p>
            </div>
            <div style="display:flex;gap:12px;flex-wrap:wrap;">
              <a href="#/menu" class="btn btn-orange btn-lg">Order Now ${icon('arrowRight', 18)}</a>
              <a href="#/admin/login" class="btn btn-lg" style="background:rgba(255,255,255,0.16);color:#fff;">Staff Portal</a>
            </div>
          </div>
        </div>
      </section>
    </main>
    ${renderFooter()}
  `;

  return {
    html,
    bind: (root) => {
      root.querySelectorAll('[data-jump-cat]').forEach((el) => {
        el.addEventListener('click', () => {
          state.menuFilter.category = el.dataset.jumpCat;
          navigate('/menu');
        });
      });
    },
  };
}

export function renderStudentLoginPage(navigate, afterLogin) {
  const html = `
    ${renderNavbar('/login')}
    <div class="auth-page">
      <div class="auth-card">
        <div class="auth-head">
          <div class="auth-icon">${icon('user', 26)}</div>
          <h1>Student Login</h1>
          <p>Sign in to pre-order food and track your live pickup token</p>
        </div>

        <form id="student-login-form">
          <div class="form-group">
            <label class="form-label" for="login-email">Campus Email</label>
            <input type="email" id="login-email" class="form-control" placeholder="arjun@campus.edu" required autocomplete="email" />
          </div>
          <div class="form-group">
            <label class="form-label" for="login-password">Password</label>
            <input type="password" id="login-password" class="form-control" placeholder="Enter your password" required autocomplete="current-password" />
          </div>
          <button type="submit" class="btn btn-primary btn-block btn-lg mt-3" id="login-submit-btn">
            Sign In ${icon('arrowRight', 17)}
          </button>
        </form>

        <div class="demo-box">
          <strong>Quick Demo Student Accounts</strong>
          <div class="demo-box-row">
            <span><code>arjun@campus.edu</code> / <code>student123</code></span>
            <button type="button" class="btn btn-outline btn-sm" id="fill-arjun-btn">Use Demo</button>
          </div>
          <div class="demo-box-row">
            <span><code>priya@campus.edu</code> / <code>student123</code></span>
            <button type="button" class="btn btn-outline btn-sm" id="fill-priya-btn">Use Demo</button>
          </div>
        </div>

        <p class="text-sm text-muted" style="text-align:center;margin-top:20px;">
          New to Smart Canteen? <a href="#/register" class="text-green font-bold">Create an account</a>
        </p>
        <p class="text-xs text-muted" style="text-align:center;margin-top:8px;">
          Canteen staff? <a href="#/admin/login" class="text-orange font-bold">Go to Admin Login →</a>
        </p>
      </div>
    </div>
    ${renderFooter()}
  `;

  return {
    html,
    bind: (root) => {
      const emailEl = root.querySelector('#login-email');
      const passEl = root.querySelector('#login-password');
      root.querySelector('#fill-arjun-btn')?.addEventListener('click', () => {
        emailEl.value = 'arjun@campus.edu';
        passEl.value = 'student123';
      });
      root.querySelector('#fill-priya-btn')?.addEventListener('click', () => {
        emailEl.value = 'priya@campus.edu';
        passEl.value = 'student123';
      });
      root.querySelector('#student-login-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = root.querySelector('#login-submit-btn');
        btn.disabled = true;
        btn.textContent = 'Signing in...';
        try {
          const data = await api('/api/auth/login', {
            method: 'POST',
            body: { email: emailEl.value.trim(), password: passEl.value, expected_role: 'student' },
          });
          setToken(data.token);
          state.user = data.user;
          await afterLogin();
          showToast(`Welcome back, ${data.user.name}!`, 'success');
          navigate(state.cart.length ? '/checkout' : '/student');
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
          btn.innerHTML = `Sign In ${icon('arrowRight', 17)}`;
        }
      });
    },
  };
}

export function renderStudentRegisterPage(navigate, afterLogin) {
  const html = `
    ${renderNavbar('/register')}
    <div class="auth-page">
      <div class="auth-card wide">
        <div class="auth-head">
          <div class="auth-icon">${icon('sparkles', 26)}</div>
          <h1>Student Registration</h1>
          <p>Create your free Smart Canteen account and start skipping lines</p>
        </div>

        <form id="student-register-form">
          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="reg-name">Full Name</label>
              <input type="text" id="reg-name" class="form-control" placeholder="e.g. Karthik Rao" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="reg-roll">Roll Number / Student ID</label>
              <input type="text" id="reg-roll" class="form-control" placeholder="e.g. CS2025012" required />
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="reg-email">Campus Email</label>
              <input type="email" id="reg-email" class="form-control" placeholder="you@campus.edu" required />
            </div>
            <div class="form-group">
              <label class="form-label" for="reg-phone">Phone Number</label>
              <input type="tel" id="reg-phone" class="form-control" placeholder="9876543210" />
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label class="form-label" for="reg-dept">Department</label>
              <select id="reg-dept" class="form-control">
                <option value="Computer Science">Computer Science</option>
                <option value="Information Tech">Information Tech</option>
                <option value="Electronics">Electronics</option>
                <option value="Mechanical">Mechanical</option>
                <option value="Civil Engineering">Civil Engineering</option>
                <option value="Management / BBA">Management / BBA</option>
                <option value="Sciences">Sciences</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="reg-pass">Password</label>
              <input type="password" id="reg-pass" class="form-control" placeholder="Min. 6 characters" minlength="6" required />
            </div>
          </div>

          <button type="submit" class="btn btn-primary btn-block btn-lg mt-2" id="reg-submit-btn">
            Create Account &amp; Order ${icon('arrowRight', 17)}
          </button>
        </form>

        <p class="text-sm text-muted" style="text-align:center;margin-top:20px;">
          Already registered? <a href="#/login" class="text-green font-bold">Sign in here</a>
        </p>
      </div>
    </div>
    ${renderFooter()}
  `;

  return {
    html,
    bind: (root) => {
      root.querySelector('#student-register-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = root.querySelector('#reg-submit-btn');
        btn.disabled = true;
        btn.textContent = 'Creating account...';
        try {
          const data = await api('/api/auth/register', {
            method: 'POST',
            body: {
              name: root.querySelector('#reg-name').value.trim(),
              roll_no: root.querySelector('#reg-roll').value.trim(),
              email: root.querySelector('#reg-email').value.trim(),
              phone: root.querySelector('#reg-phone').value.trim(),
              department: root.querySelector('#reg-dept').value,
              password: root.querySelector('#reg-pass').value,
            },
          });
          setToken(data.token);
          state.user = data.user;
          await afterLogin();
          showToast('Account created! Welcome to Smart Canteen.', 'success');
          navigate('/student');
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
          btn.innerHTML = `Create Account &amp; Order ${icon('arrowRight', 17)}`;
        }
      });
    },
  };
}

export function renderAdminLoginPage(navigate, afterLogin) {
  const html = `
    ${renderNavbar('/admin/login')}
    <div class="auth-page">
      <div class="auth-card">
        <div class="auth-head">
          <div class="auth-icon orange">${icon('shield', 28)}</div>
          <h1>Canteen Admin Login</h1>
          <p>Secure kitchen &amp; order queue management console</p>
        </div>

        <form id="admin-login-form">
          <div class="form-group">
            <label class="form-label" for="admin-email">Staff Email</label>
            <input type="email" id="admin-email" class="form-control" placeholder="admin@smartcanteen.edu" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="admin-password">Password</label>
            <input type="password" id="admin-password" class="form-control" placeholder="Enter admin password" required />
          </div>
          <button type="submit" class="btn btn-orange btn-block btn-lg mt-3" id="admin-submit-btn">
            Enter Admin Console ${icon('arrowRight', 17)}
          </button>
        </form>

        <div class="demo-box orange">
          <strong>Demo Canteen Manager Credentials</strong>
          <div class="demo-box-row">
            <span><code>admin@smartcanteen.edu</code> / <code>admin123</code></span>
            <button type="button" class="btn btn-orange btn-sm" id="fill-admin-btn">Fill Demo</button>
          </div>
        </div>

        <p class="text-xs text-muted" style="text-align:center;margin-top:20px;">
          Are you a student? <a href="#/login" class="text-green font-bold">Student Login →</a>
        </p>
      </div>
    </div>
    ${renderFooter()}
  `;

  return {
    html,
    bind: (root) => {
      const emailEl = root.querySelector('#admin-email');
      const passEl = root.querySelector('#admin-password');
      root.querySelector('#fill-admin-btn')?.addEventListener('click', () => {
        emailEl.value = 'admin@smartcanteen.edu';
        passEl.value = 'admin123';
      });
      root.querySelector('#admin-login-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const btn = root.querySelector('#admin-submit-btn');
        btn.disabled = true;
        btn.textContent = 'Verifying...';
        try {
          const data = await api('/api/auth/login', {
            method: 'POST',
            body: { email: emailEl.value.trim(), password: passEl.value, expected_role: 'admin' },
          });
          setToken(data.token);
          state.user = data.user;
          await afterLogin();
          showToast('Signed in to Canteen Admin Console', 'success');
          navigate('/admin');
        } catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false;
          btn.innerHTML = `Enter Admin Console ${icon('arrowRight', 17)}`;
        }
      });
    },
  };
}
