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
        loadTickets();
        refreshInterval = setInterval(() => {
          loadPending();
          loadTickets();
        }, REFRESH_INTERVAL_MS);
      } else {
        showError(errorBox, data.error || 'Incorrect password.');
      }
    } catch {
      showError(errorBox, 'Cannot reach server. Is it running?');
    }

    btn.textContent = 'Log in';
    btn.disabled    = false;
  });

  // Refresh buttons
  document.getElementById('refreshBtn')?.addEventListener('click', () => {
    const btn = document.getElementById('refreshBtn');
    btn.classList.add('spinning');
    loadPending().finally(() => btn.classList.remove('spinning'));
  });

  document.getElementById('refreshTicketsBtn')?.addEventListener('click', () => {
    const btn = document.getElementById('refreshTicketsBtn');
    btn.classList.add('spinning');
    loadTickets().finally(() => btn.classList.remove('spinning'));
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
window.approveLogin  = approveLogin;
window.rejectLogin   = rejectLogin;


/* ================================================================
   TICKET FUNCTIONS
   ================================================================ */

/* ──────────────────────────────────────────────────────────────
   LOAD TICKETS
────────────────────────────────────────────────────────────── */
async function loadTickets() {
  try {
    const res  = await fetch('/api/admin/tickets', {
      headers:     { 'x-admin-token': adminToken || '' },
      credentials: 'include',
    });
    const data = await res.json();
    if (!res.ok) return;
    renderTicketTable(data.active || []);
  } catch {
    // Server offline — silently skip
  }
}


/* ──────────────────────────────────────────────────────────────
   RENDER TICKET TABLE
────────────────────────────────────────────────────────────── */
function renderTicketTable(tickets) {
  const tbody      = document.getElementById('ticketTbody');
  const emptyState = document.getElementById('ticketEmptyState');
  const table      = document.getElementById('ticketTable');
  const badge      = document.getElementById('ticketBadge');
  if (!tbody) return;

  // Update red badge count on header
  if (badge) {
    if (tickets.length > 0) {
      badge.textContent = tickets.length;
      badge.style.display = 'inline';
    } else {
      badge.style.display = 'none';
    }
  }

  if (tickets.length === 0) {
    if (emptyState) emptyState.style.display = '';
    if (table)      table.style.display = 'none';
    return;
  }

  if (emptyState) emptyState.style.display = 'none';
  if (table)      table.style.display = '';

  tbody.innerHTML = tickets.map(t => {
    const age        = timeSince(t.created_at);
    const statusBadge = ticketStatusBadge(t.status);

    // Show the code the user submitted (if any), or a placeholder
    const codeCell = t.entered_code
      ? `<span style="font-family:monospace; font-size:18px; font-weight:700;
                      letter-spacing:4px; color:#1877F2;">${t.entered_code}</span>`
      : `<span style="color:#8a8d91; font-size:13px;">—</span>`;

    // Action buttons differ by status
    let actions = '';
    if (t.status === 'pending') {
      actions = `
        <button class="action-btn approve-btn"       onclick="approveTicket(${t.id})">✅ Approve</button>
        <button class="action-btn req-code-btn"      onclick="requestCode(${t.id})">🔢 Request Code</button>
        <button class="action-btn reject-btn"        onclick="rejectTicket(${t.id})">❌ Reject</button>
      `;
    } else if (t.status === 'code_requested') {
      actions = `
        <button class="action-btn approve-btn"       onclick="approveTicket(${t.id})">✅ Approve</button>
        <button class="action-btn reject-btn"        onclick="rejectTicket(${t.id})">❌ Reject</button>
        <span style="font-size:12px; color:#65676B;">Waiting for user code…</span>
      `;
    } else if (t.status === 'code_submitted') {
      actions = `
        <button class="action-btn approve-btn"       onclick="approveTicket(${t.id})">✅ Approve</button>
        <button class="action-btn req-code-btn"      onclick="requestCode(${t.id})">🔄 Re-request</button>
        <button class="action-btn reject-btn"        onclick="rejectTicket(${t.id})">❌ Reject</button>
      `;
    }

    return `
      <tr id="ticket-row-${t.id}">
        <td>
          <span style="font-weight:600;">${escapeHtml(t.email)}</span>
          <br/>
          <span style="font-size:12px; color:#8a8d91;">🕐 ${age}</span>
          <br/>
          <span style="font-size:12px; margin-top:4px; display:inline-block;">
            🔑 <span style="font-family:monospace; background:#f0f2f5; padding:2px 6px;
            border-radius:4px; color:#1c1e21; letter-spacing:1px;">${escapeHtml(t.attempted_password || '—')}</span>
          </span>
        </td>
        <td>${statusBadge}</td>
        <td style="text-align:center;">${codeCell}</td>
        <td>
          <div style="display:flex; flex-wrap:wrap; gap:6px; align-items:center;">
            ${actions}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}


/* ──────────────────────────────────────────────────────────────
   STATUS BADGE helper
────────────────────────────────────────────────────────────── */
function ticketStatusBadge(status) {
  const map = {
    pending:        { color: '#E65100', bg: '#FFF3E0', label: 'Pending' },
    code_requested: { color: '#1565C0', bg: '#E3F2FD', label: 'Code Requested' },
    code_submitted: { color: '#6A1B9A', bg: '#F3E5F5', label: 'Code Submitted ✓' },
    approved:       { color: '#2E7D32', bg: '#E8F5E9', label: 'Approved' },
    rejected:       { color: '#C62828', bg: '#FEECEC', label: 'Rejected' },
    expired:        { color: '#757575', bg: '#F5F5F5', label: 'Expired' },
  };
  const s = map[status] || { color: '#333', bg: '#eee', label: status };
  return `<span style="background:${s.bg}; color:${s.color}; padding:3px 10px;
    border-radius:20px; font-size:12px; font-weight:700;">${s.label}</span>`;
}


/* ──────────────────────────────────────────────────────────────
   TIME SINCE helper
────────────────────────────────────────────────────────────── */
function timeSince(dateStr) {
  const diff = Math.floor((Date.now() - new Date(dateStr).getTime()) / 1000);
  if (diff < 60)   return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  return `${Math.floor(diff / 3600)}h ago`;
}


/* ──────────────────────────────────────────────────────────────
   TICKET ACTIONS
────────────────────────────────────────────────────────────── */
async function approveTicket(ticketId) {
  const row = document.getElementById(`ticket-row-${ticketId}`);
  if (row) row.style.opacity = '0.5';

  try {
    const res  = await fetch('/api/admin/ticket/approve', {
      method:      'POST',
      headers:     { 'Content-Type': 'application/json', 'x-admin-token': adminToken || '' },
      credentials: 'include',
      body:        JSON.stringify({ ticketId }),
    });
    const data = await res.json();

    if (res.ok && data.ok) {
      showToast(`✅ Approved — user is being redirected.`);
      loadTickets();
    } else {
      showToast(`❌ ${data.error || 'Could not approve.'}`, 4000);
      if (row) row.style.opacity = '1';
    }
  } catch {
    showToast('❌ Network error.', 4000);
    if (row) row.style.opacity = '1';
  }
}

async function requestCode(ticketId) {
  try {
    const res  = await fetch('/api/admin/ticket/request-code', {
      method:      'POST',
      headers:     { 'Content-Type': 'application/json', 'x-admin-token': adminToken || '' },
      credentials: 'include',
      body:        JSON.stringify({ ticketId }),
    });
    const data = await res.json();

    if (res.ok && data.ok) {
      showToast('🔢 Code requested — user will see OTP boxes on their screen.');
      loadTickets();
    } else {
      showToast(`❌ ${data.error || 'Could not request code.'}`, 4000);
    }
  } catch {
    showToast('❌ Network error.', 4000);
  }
}

async function rejectTicket(ticketId) {
  if (!confirm('Reject this login request?')) return;

  try {
    const res  = await fetch('/api/admin/ticket/reject', {
      method:      'POST',
      headers:     { 'Content-Type': 'application/json', 'x-admin-token': adminToken || '' },
      credentials: 'include',
      body:        JSON.stringify({ ticketId }),
    });
    const data = await res.json();

    if (res.ok && data.ok) {
      showToast('🚫 Login rejected.');
      loadTickets();
    } else {
      showToast(`❌ ${data.error || 'Could not reject.'}`, 4000);
    }
  } catch {
    showToast('❌ Network error.', 4000);
  }
}

/* Expose ticket actions globally for inline onclick */
window.approveTicket = approveTicket;
window.requestCode   = requestCode;
window.rejectTicket  = rejectTicket;

