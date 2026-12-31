// API client & real-time Server-Sent Events (SSE) listener

const TOKEN_KEY = 'smart_canteen_token';

export function getToken() {
  try { return localStorage.getItem(TOKEN_KEY) || ''; } catch { return ''; }
}

export function setToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* ignore */ }
}

export async function api(path, { method = 'GET', body = null } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  let payload = undefined;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== null) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  const res = await fetch(path, { method, headers, body: payload });
  let data = {};
  const ctype = res.headers.get('content-type') || '';
  if (ctype.includes('application/json')) {
    data = await res.json();
  }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function downloadCsv(path, filename = 'report.csv') {
  const headers = {};
  const token = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(path, { headers });
  if (!res.ok) throw new Error('Failed to export report');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

let activeSource = null;

export function connectRealtime(handlers = {}) {
  disconnectRealtime();
  const token = getToken();
  const url = token ? `/api/events?token=${encodeURIComponent(token)}` : '/api/events';
  try {
    const es = new EventSource(url);
    Object.entries(handlers).forEach(([event, fn]) => {
      es.addEventListener(event, (e) => {
        try {
          fn(JSON.parse(e.data));
        } catch { /* ignore malformed */ }
      });
    });
    activeSource = es;
    return es;
  } catch {
    return null;
  }
}

export function disconnectRealtime() {
  if (activeSource) {
    try { activeSource.close(); } catch { /* ignore */ }
    activeSource = null;
  }
}
