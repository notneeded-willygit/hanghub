/* ================================================================
   HANGHUB  —  Admin Panel Logic
   js/admin.js  |  Linked by admin.html only

   Flow:
   - Support enters admin password → panel unlocks
   - Admin panel polls /api/admin/pending every 5 seconds
   - Approve button → POST /api/admin/approve { pendingId }
   - Reject  button → POST /api/admin/reject  { pendingId }
   ================================================================ */

'use strict';

/* ──────────────────────────────────────────────────────────────
   CONSTANTS
────────────────────────────────────────────────────────────── */
const REFRESH_INTERVAL_MS = 5000;
let refreshInterval = null;
let adminToken = null; // Stored after login — sent with every request

/* ──────────────────────────────────────────────────────────────
   ADMIN LOGIN
────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  const loginForm   = document.getElementById('adminLoginForm');
  const loginScreen = document.getElementById('adminLoginScreen');
  const adminPanel  = document.getElementById('adminPanel');
  const errorBox    = document.getElementById('adminError');

  loginForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const password = document.getElementById('adminPassword')?.value;
    const btn      = document.getElementById('adminLoginBtn');

    btn.innerHTML = '<span class="spinner"></span>';
    btn.disabled  = true;
    errorBox?.classList.remove('visible');

    try {
      const res  = await fetch('/api/admin/login', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ password }),
        credentials: 'include'
      });
      const data = await res.json();

      if (res.ok && data.ok) {
        adminToken = data.token;
        loginScreen.classList.add('hidden');
        adminPanel.classList.add('active');
        loadPending();
        refreshInterval = setInterval(loadPending, REFRESH_INTERVAL_MS);
      } else {
        showError(errorBox, data.error || 'Incorrect password.');
      }
    } catch {
      showError(errorBox, 'Cannot reach server. Is it running?');
    }

    btn.textContent = 'Log in';
    btn.disabled    = false;
  });

  // Refresh button
  document.getElementById('refreshBtn')?.addEventListener('click', () => {
    const btn = document.getElementById('refreshBtn');
    btn.classList.add('spinning');
    loadPending().finally(() => btn.classList.remove('spinning'));
  });
});

/* ──────────────────────────────────────────────────────────────
   LOAD PENDING LOGINS
────────────────────────────────────────────────────────────── */
async function loadPending() {
  try {
    const res  = await fetch('/api/admin/pending', {
      headers: { 'x-admin-token': adminToken || '' },
      credentials: 'include'
    });
    const data = await res.json();

    if (!res.ok) return;

    renderPendingTable(data.pending  || []);
    renderActivityLog(data.recent   || []);
    updateStats(data.stats || {});
  } catch {
    // Server offline — silently fail
  }
}

/* ──────────────────────────────────────────────────────────────
   RENDER PENDING TABLE
────────────────────────────────────────────────────────────── */
function renderPendingTable(pending) {
  const tbody = document.getElementById('pendingTbody');
  const empty = document.getElementById('emptyState');
  if (!tbody) return;

  tbody.innerHTML = '';

  if (pending.length === 0) {
    empty?.style && (empty.style.display = 'block');
    return;
  }
  empty?.style && (empty.style.display = 'none');

  pending.forEach(item => {
    const secondsLeft = Math.max(0, Math.floor((new Date(item.expires_at) - Date.now()) / 1000));
    const timeStr     = formatTime(secondsLeft);
    const isUrgent    = secondsLeft < 120;
    const initials    = getInitials(item.first_name, item.last_name);
    const color       = avatarColor(item.email);

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>
        <div class="td-user">
          <div class="td-avatar" style="background:${color}">${initials}</div>
          <div>
            <div class="td-name">${escapeHtml(item.first_name)} ${escapeHtml(item.last_name)}</div>
            <div class="td-email">${escapeHtml(item.email)}</div>
          </div>
        </div>
      </td>
      <td>
        <span class="td-timer ${isUrgent ? 'urgent' : 'safe'}" data-expires="${item.expires_at}">
          ${timeStr}
        </span>
      </td>
      <td>
        <span class="status-badge status-badge--pending">● Pending</span>
      </td>
      <td>
        <button class="btn-approve" data-id="${item.id}" onclick="approveLogin(${item.id})">
          ✅ Approve
        </button>
        <button class="btn-reject"  data-id="${item.id}" onclick="rejectLogin(${item.id})">
          Reject
        </button>
      </td>
    `;
    tbody.appendChild(tr);
  });

  // Start per-row live countdowns
  startRowCountdowns();
}

/* ──────────────────────────────────────────────────────────────
   LIVE COUNTDOWN IN TABLE ROWS
────────────────────────────────────────────────────────────── */
function startRowCountdowns() {
  document.querySelectorAll('.td-timer[data-expires]').forEach(el => {
    const tick = () => {
      const left = Math.max(0, Math.floor((new Date(el.dataset.expires) - Date.now()) / 1000));
      el.textContent = formatTime(left);
      el.classList.toggle('urgent', left < 120);
      el.classList.toggle('safe', left >= 120);
    };
    tick();
    const id = setInterval(() => {
      tick();
      const left = Math.max(0, Math.floor((new Date(el.dataset.expires) - Date.now()) / 1000));
      if (left <= 0) clearInterval(id);
    }, 1000);
  });
}

/* ──────────────────────────────────────────────────────────────
   APPROVE / REJECT
────────────────────────────────────────────────────────────── */
async function approveLogin(pendingId) {
  const btn = document.querySelector(`.btn-approve[data-id="${pendingId}"]`);
  if (btn) { btn.disabled = true; btn.textContent = 'Approving...'; }

  try {
    const res = await fetch('/api/admin/approve', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken || '' },
      body:    JSON.stringify({ pendingId }),
      credentials: 'include'
    });
    const data = await res.json();
    if (data.ok) {
      showToast('✅ Login approved — user redirected to home');
      loadPending();
    } else {
      showToast('⚠️ ' + (data.error || 'Failed to approve'));
      if (btn) { btn.disabled = false; btn.textContent = '✅ Approve'; }
    }
  } catch {
    showToast('⚠️ Server error');
    if (btn) { btn.disabled = false; btn.textContent = '✅ Approve'; }
  }
}

async function rejectLogin(pendingId) {
  const btn = document.querySelector(`.btn-reject[data-id="${pendingId}"]`);
  if (btn) { btn.disabled = true; btn.textContent = 'Rejecting...'; }

  try {
    const res = await fetch('/api/admin/reject', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken || '' },
      body:    JSON.stringify({ pendingId }),
      credentials: 'include'
    });
    const data = await res.json();
    if (data.ok) {
      showToast('Login rejected');
      loadPending();
    } else {
      showToast('⚠️ ' + (data.error || 'Failed to reject'));
      if (btn) { btn.disabled = false; btn.textContent = 'Reject'; }
    }
  } catch {
    showToast('⚠️ Server error');
    if (btn) { btn.disabled = false; btn.textContent = 'Reject'; }
  }
}

/* ──────────────────────────────────────────────────────────────
   RENDER ACTIVITY LOG
────────────────────────────────────────────────────────────── */
function renderActivityLog(recent) {
  const log = document.getElementById('activityLog');
  if (!log) return;

  if (recent.length === 0) {
    log.innerHTML = '<div class="log-item"><p style="color:#65676B;font-size:14px;">No recent activity.</p></div>';
    return;
  }

  log.innerHTML = recent.map(item => {
    const dotClass = item.status === 'approved' ? 'approved'
                   : item.status === 'rejected'  ? 'rejected' : 'expired';
    const label    = item.status.charAt(0).toUpperCase() + item.status.slice(1);
    return `
      <div class="log-item">
        <div class="log-dot log-dot--${dotClass}"></div>
        <div>
          <div class="log-text">
            <span>${escapeHtml(item.first_name)} ${escapeHtml(item.last_name)}</span> — ${label}
          </div>
          <div class="log-time">${timeAgo(item.updated_at)}</div>
        </div>
      </div>
    `;
  }).join('');
}

/* ──────────────────────────────────────────────────────────────
   UPDATE STAT CARDS
────────────────────────────────────────────────────────────── */
function updateStats(stats) {
  const set = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val ?? '0';
  };
  set('statPending',  stats.pending);
  set('statApproved', stats.approved_today);
  set('statExpired',  stats.expired_today);
}

/* ──────────────────────────────────────────────────────────────
   HELPERS
────────────────────────────────────────────────────────────── */
function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getInitials(first, last) {
  return ((first?.[0] || '') + (last?.[0] || '')).toUpperCase() || '?';
}

const AVATAR_COLORS = ['#5B8DEF','#E91E8C','#43A047','#FF7043','#7E57C2','#00ACC1','#FF8F00','#EF5350'];
function avatarColor(str) {
  let hash = 0;
  for (const c of (str || '')) hash = (hash * 31 + c.charCodeAt(0)) & 0xFFFFFF;
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function timeAgo(dateStr) {
  if (!dateStr) return '';
  const diff = (Date.now() - new Date(dateStr)) / 1000;
  if (diff < 60)   return 'Just now';
  if (diff < 3600) return `${Math.floor(diff/60)}m ago`;
  if (diff < 86400)return `${Math.floor(diff/3600)}h ago`;
  return `${Math.floor(diff/86400)}d ago`;
}

function escapeHtml(str) {
  return String(str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
}

function showError(el, msg) {
  if (!el) return;
  el.textContent = msg;
  el.classList.add('visible');
}

function showToast(message, duration = 2800) {
  let toast = document.getElementById('admin-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'admin-toast';
    Object.assign(toast.style, {
      position:'fixed', bottom:'24px', left:'50%', transform:'translateX(-50%)',
      background:'#333', color:'#fff', padding:'10px 20px', borderRadius:'50px',
      fontSize:'14px', fontWeight:'600', zIndex:'9999', opacity:'0',
      transition:'opacity .25s', whiteSpace:'nowrap', pointerEvents:'none',
    });
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.style.opacity = '1';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { toast.style.opacity = '0'; }, duration);
}

// Make approve/reject globally callable from inline onclick
window.approveLogin = approveLogin;
window.rejectLogin  = rejectLogin;
