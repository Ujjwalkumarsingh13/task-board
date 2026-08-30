// ---------- API helper ----------
const API_BASE = '/api';

async function api(path, { method = 'GET', body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = localStorage.getItem('token');
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

// ---------- Auth state ----------
function getToken() { return localStorage.getItem('token'); }
function getUser() {
  const raw = localStorage.getItem('user');
  return raw ? JSON.parse(raw) : null;
}
function isLoggedIn() { return !!getToken(); }
function logout() {
  if (window.socket) window.socket.disconnect();
  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = 'login.html';
}
function requireLogin() {
  if (!isLoggedIn()) {
    window.location.href = 'login.html';
    return false;
  }
  return true;
}

// ---------- Socket.io ----------
function connectSocket() {
  if (!isLoggedIn() || window.socket) return window.socket;
  if (typeof io === 'undefined') {
    console.warn('Socket.io client did not load - real-time updates will be unavailable, but the app still works.');
    return null;
  }
  window.socket = io({ auth: { token: getToken() } });
  window.socket.on('notification:new', () => {
    fetchUnreadCount();
  });
  return window.socket;
}

// ---------- Navbar + notifications ----------
async function renderNavbar() {
  const el = document.getElementById('navbar');
  if (!el) return;

  const user = getUser();
  if (!user) {
    el.innerHTML = `
      <a href="login.html" class="brand">Task<span>Board</span></a>
      <div class="nav-links"><a href="login.html">Log in</a><a href="register.html" class="btn small">Sign up</a></div>
    `;
    return;
  }

  el.innerHTML = `
    <a href="dashboard.html" class="brand">Task<span>Board</span></a>
    <div class="nav-links">
      <a href="dashboard.html">Projects</a>
      <div class="notif-wrap">
        <span class="notif-bell" id="notifBell">&#128276;<span class="notif-count" id="notifCount">0</span></span>
        <div class="notif-dropdown" id="notifDropdown"></div>
      </div>
      <span style="color:var(--muted); font-size:13px;">${escapeHtml(user.name.split(' ')[0])}</span>
      <a href="#" id="logoutBtn">Logout</a>
    </div>
  `;

  document.getElementById('logoutBtn').addEventListener('click', (e) => { e.preventDefault(); logout(); });
  document.getElementById('notifBell').addEventListener('click', toggleNotifDropdown);
  document.addEventListener('click', (e) => {
    const dropdown = document.getElementById('notifDropdown');
    const bell = document.getElementById('notifBell');
    if (dropdown && !dropdown.contains(e.target) && e.target !== bell) dropdown.classList.remove('open');
  });

  connectSocket();
  fetchUnreadCount();
}

async function fetchUnreadCount() {
  try {
    const notifications = await api('/notifications');
    const unread = notifications.filter((n) => !n.is_read).length;
    const badge = document.getElementById('notifCount');
    if (badge) {
      badge.textContent = unread;
      badge.style.display = unread > 0 ? 'inline-block' : 'none';
    }
    window.__lastNotifications = notifications;
  } catch (e) { /* not critical for nav render */ }
}

async function toggleNotifDropdown() {
  const dropdown = document.getElementById('notifDropdown');
  const isOpen = dropdown.classList.contains('open');
  if (isOpen) { dropdown.classList.remove('open'); return; }

  dropdown.classList.add('open');
  const notifications = window.__lastNotifications || (await api('/notifications'));

  if (notifications.length === 0) {
    dropdown.innerHTML = `<div class="notif-empty">No notifications yet.</div>`;
    return;
  }

  dropdown.innerHTML = notifications
    .map(
      (n) => `
      <div class="notif-item ${n.is_read ? '' : 'unread'}" data-id="${n.id}" data-project="${n.project_id || ''}">
        <div>${escapeHtml(n.message)}</div>
        <div class="time">${timeAgo(n.created_at)}</div>
      </div>`
    )
    .join('');

  dropdown.querySelectorAll('.notif-item').forEach((item) => {
    item.addEventListener('click', async () => {
      const id = item.dataset.id;
      const projectId = item.dataset.project;
      await api(`/notifications/${id}/read`, { method: 'PUT' });
      if (projectId) window.location.href = `project.html?id=${projectId}`;
    });
  });
}

// ---------- Small utils ----------
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : str;
  return div.innerHTML;
}
function qs(name) { return new URLSearchParams(window.location.search).get(name); }
function timeAgo(dateStr) {
  const seconds = Math.floor((Date.now() - new Date(dateStr + 'Z')) / 1000);
  if (seconds < 60) return 'just now';
  const mins = Math.floor(seconds / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
function isOverdue(dueDate) {
  if (!dueDate) return false;
  return new Date(dueDate) < new Date(new Date().toDateString());
}

document.addEventListener('DOMContentLoaded', renderNavbar);
