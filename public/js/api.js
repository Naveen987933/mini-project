// API client using Firebase Authentication + Local Mock Store (for Vercel static hosting)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updateProfile
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

// TODO: Replace with your Firebase Console > Project Settings > firebaseConfig values
const firebaseConfig = {
  apiKey: "PASTE_YOUR_API_KEY",
  authDomain: "PASTE_YOUR_AUTH_DOMAIN",
  projectId: "PASTE_YOUR_PROJECT_ID",
  storageBucket: "PASTE_YOUR_STORAGE_BUCKET",
  messagingSenderId: "PASTE_YOUR_MESSAGING_SENDER_ID",
  appId: "PASTE_YOUR_APP_ID"
};

let auth = null;
try {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
} catch (e) {
  console.warn('Firebase init skipped until config is pasted:', e.message);
}

const TOKEN_KEY = 'smart_canteen_token';
const USER_KEY = 'smart_canteen_user';
const ORDERS_KEY = 'smart_canteen_orders';

const SEED_MENU = [
  { id: 1, name: 'Veg Biryani', category: 'Biryani', price: 60, is_veg: 1, in_stock: 1, prep_time: 10, image: '/images/veg-biryani.svg' },
  { id: 2, name: 'Chicken Biryani', category: 'Biryani', price: 100, is_veg: 0, in_stock: 1, prep_time: 12, image: '/images/chicken-biryani.jpg' },
  { id: 3, name: 'Samosa', category: 'Snacks', price: 15, is_veg: 1, in_stock: 1, prep_time: 3, image: '/images/samosa.jpg' },
  { id: 4, name: 'Sandwich', category: 'Snacks', price: 40, is_veg: 1, in_stock: 1, prep_time: 5, image: '/images/sandwich.jpg' },
  { id: 5, name: 'Burger', category: 'Fast Food', price: 50, is_veg: 1, in_stock: 1, prep_time: 7, image: '/images/burger.jpg' },
  { id: 6, name: 'Pizza', category: 'Fast Food', price: 80, is_veg: 1, in_stock: 1, prep_time: 10, image: '/images/pizza.svg' },
  { id: 7, name: 'Tea', category: 'Beverages', price: 10, is_veg: 1, in_stock: 1, prep_time: 2, image: '/images/tea.svg' },
  { id: 8, name: 'Coffee', category: 'Beverages', price: 20, is_veg: 1, in_stock: 1, prep_time: 3, image: '/images/coffee.svg' },
  { id: 9, name: 'Fresh Juice', category: 'Beverages', price: 30, is_veg: 1, in_stock: 1, prep_time: 4, image: '/images/fresh-juice.svg' }
];

const SEED_SLOTS = [
  { id: 1, label: '10:30 AM - 10:45 AM', capacity: 20, booked: 6, active: 1 },
  { id: 2, label: '12:45 PM - 01:15 PM', capacity: 30, booked: 14, active: 1 },
  { id: 3, label: '03:15 PM - 03:30 PM', capacity: 20, booked: 4, active: 1 }
];

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* ignore */ }
}

function getSavedUser() {
  try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; }
}

function saveUser(u) {
  try {
    if (u) localStorage.setItem(USER_KEY, JSON.stringify(u));
    else localStorage.removeItem(USER_KEY);
  } catch { /* ignore */ }
}

function getOrders() {
  try { return JSON.parse(localStorage.getItem(ORDERS_KEY) || '[]'); } catch { return []; }
}

function saveOrders(list) {
  try { localStorage.setItem(ORDERS_KEY, JSON.stringify(list)); } catch { /* ignore */ }
}

export async function api(path, { method = 'GET', body = null } = {}) {
  const cleanPath = path.split('?')[0];

  // --- AUTH: REGISTER (Firebase) ---
  if (cleanPath.includes('/register') && method === 'POST') {
    const { name, email, password } = body || {};
    if (!email || !password) throw new Error('Email and password are required');
    if (auth && !firebaseConfig.apiKey.startsWith('PASTE_')) {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      if (name) await updateProfile(cred.user, { displayName: name });
      const token = await cred.user.getIdToken();
      const user = { id: cred.user.uid, name: name || email.split('@')[0], email, role: 'student' };
      setToken(token);
      saveUser(user);
      return { token, user };
    }
    const user = { id: Date.now(), name: name || email.split('@')[0], email, role: 'student' };
    const token = 'local_' + btoa(email);
    setToken(token);
    saveUser(user);
    return { token, user };
  }

  // --- AUTH: LOGIN (Firebase) ---
  if (cleanPath.includes('/login') && method === 'POST') {
    const { email, password } = body || {};
    if (!email || !password) throw new Error('Email and password are required');
    const isAdmin = email.toLowerCase().includes('admin');
    if (auth && !firebaseConfig.apiKey.startsWith('PASTE_')) {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      const token = await cred.user.getIdToken();
      const user = {
        id: cred.user.uid,
        name: cred.user.displayName || email.split('@')[0],
        email,
        role: isAdmin ? 'admin' : 'student'
      };
      setToken(token);
      saveUser(user);
      return { token, user };
    }
    const user = { id: isAdmin ? 1 : 2, name: email.split('@')[0], email, role: isAdmin ? 'admin' : 'student' };
    const token = 'local_' + btoa(email);
    setToken(token);
    saveUser(user);
    return { token, user };
  }

  // --- AUTH: LOGOUT ---
  if (cleanPath.includes('/logout')) {
    if (auth) try { await signOut(auth); } catch { /* ignore */ }
    setToken('');
    saveUser(null);
    return { ok: true };
  }

  // --- AUTH: CURRENT USER ---
  if (cleanPath.includes('/me') || cleanPath.includes('/profile')) {
    const user = getSavedUser();
    if (!user) {
      const err = new Error('Not authenticated');
      err.status = 401;
      throw err;
    }
    return { user, ...user };
  }

  // --- MENU & SLOTS ---
  if (cleanPath.includes('/menu') || cleanPath.includes('/items') || cleanPath.includes('/foods')) {
    return { items: SEED_MENU, menu: SEED_MENU };
  }
  if (cleanPath.includes('/slots')) {
    return { slots: SEED_SLOTS };
  }

  // --- ORDERS ---
  if (cleanPath.includes('/orders') && method === 'POST') {
    const orders = getOrders();
    const newOrder = {
      id: 100 + orders.length + 1,
      token: 'SC-' + (100 + orders.length + 1),
      status: 'Placed',
      created_at: new Date().toISOString(),
      ...(body || {})
    };
    orders.unshift(newOrder);
    saveOrders(orders);
    return { order: newOrder, ...newOrder };
  }
  if (cleanPath.includes('/orders')) {
    const orders = getOrders();
    return { orders };
  }

  // Fallback for any other endpoint (notifications, stats, etc.)
  return { ok: true, items: [], orders: [], notifications: [], stats: {} };
}

export async function downloadCsv(path, filename = 'report.csv') {
  const csv = 'Order ID,Status,Date\n' + getOrders().map(o => `${o.token},${o.status},${o.created_at}`).join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function connectRealtime() {
  return null;
}

export function disconnectRealtime() {
  return null;
}
