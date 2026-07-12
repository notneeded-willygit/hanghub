/* ================================================================
   HANGHUB  —  Verify Page Logic
   js/verify.js  |  Linked by verify.html only

   Flow:
   1. On page load, read ?pending=ID from URL
   2. Start 10-minute countdown
   3. Poll /api/verify/status every 3 seconds
   4. On approved → redirect to home.html
   5. On expired  → show expired state
   ================================================================ */

'use strict';

const POLL_INTERVAL_MS = 3000;  // Poll every 3 seconds
const CODE_DURATION_S  = 600;   // 10 minutes in seconds

let countdownInterval = null;
let pollInterval      = null;
let secondsRemaining  = CODE_DURATION_S;

/* ──────────────────────────────────────────────────────────────
   READ URL PARAMS
────────────────────────────────────────────────────────────── */
function getPendingId() {
  return new URLSearchParams(window.location.search).get('pending');
}

/* ──────────────────────────────────────────────────────────────
   COUNTDOWN TIMER
────────────────────────────────────────────────────────────── */
function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function updateAllCountdowns(seconds) {
  document.querySelectorAll('.countdown-value').forEach(el => {
    el.textContent = formatTime(seconds);
    // Turn red when under 2 minutes
    el.classList.toggle('urgent', seconds < 120);
  });
}

function startCountdown() {
  updateAllCountdowns(secondsRemaining);

  countdownInterval = setInterval(() => {
    secondsRemaining--;
    updateAllCountdowns(secondsRemaining);

    if (secondsRemaining <= 0) {
      clearInterval(countdownInterval);
      clearInterval(pollInterval);
      showExpired();
    }
  }, 1000);
}

/* ──────────────────────────────────────────────────────────────
   RESEND COOLDOWN (30 seconds before resend is allowed)
────────────────────────────────────────────────────────────── */
function startResendCooldown() {
  const btns = document.querySelectorAll('.resend-btn');
  let cooldown = 30;

  btns.forEach(btn => {
    btn.disabled = true;
    btn.textContent = `Resend in ${cooldown}s`;
  });

  const interval = setInterval(() => {
    cooldown--;
    if (cooldown <= 0) {
      clearInterval(interval);
      btns.forEach(btn => {
        btn.disabled = false;
        btn.textContent = "Didn't receive the code? Resend";
      });
    } else {
      btns.forEach(btn => {
        btn.textContent = `Resend in ${cooldown}s`;
      });
    }
  }, 1000);
}

/* ──────────────────────────────────────────────────────────────
   POLL SERVER FOR APPROVAL STATUS
   GET /api/verify/status?pending=<pendingId>
   Expected responses:
   { status: 'pending'  }
   { status: 'approved' }
   { status: 'expired'  }
────────────────────────────────────────────────────────────── */
async function pollStatus(pendingId) {
  try {
    const res = await fetch(`/api/verify/status?pending=${encodeURIComponent(pendingId)}`);

    if (!res.ok) return; // Backend not up yet — keep polling silently

    const data = await res.json();

    if (data.status === 'approved') {
      clearInterval(countdownInterval);
      clearInterval(pollInterval);
      showApproved();
      // Short delay so user sees the "approved" animation
      setTimeout(() => {
        window.location.href = 'home.html';
      }, 1200);
    } else if (data.status === 'expired') {
      clearInterval(countdownInterval);
      clearInterval(pollInterval);
      showExpired();
    }
    // If 'pending' → do nothing, keep polling
  } catch {
    // Network error or backend offline — fail silently, keep polling
  }
}

/* ──────────────────────────────────────────────────────────────
   UI STATE TRANSITIONS
────────────────────────────────────────────────────────────── */
function showApproved() {
  document.querySelectorAll('.status-dot').forEach(el => {
    el.style.background = '#1877F2';
    el.style.animation  = 'none';
  });
  document.querySelectorAll('.status-text').forEach(el => {
    el.textContent = '✅ Approved! Redirecting...';
  });
}

function showExpired() {
  // Hide waiting content, show expired state
  document.querySelectorAll('.waiting-content').forEach(el => {
    el.style.display = 'none';
  });
  document.querySelectorAll('.expired-state').forEach(el => {
    el.style.display = 'flex';
  });
}

/* ──────────────────────────────────────────────────────────────
   RESEND HANDLER  (calls /api/verify/resend)
────────────────────────────────────────────────────────────── */
async function handleResend(pendingId) {
  if (!pendingId) return;
  try {
    await fetch('/api/verify/resend', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pendingId })
    });
  } catch {
    // Silently ignore — backend may not be ready
  }
  startResendCooldown();
}

/* ──────────────────────────────────────────────────────────────
   INIT
────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {
  const pendingId = getPendingId();

  // Wire up resend buttons
  document.querySelectorAll('.resend-btn').forEach(btn => {
    btn.addEventListener('click', () => handleResend(pendingId));
  });

  // Start countdown
  startCountdown();
  startResendCooldown();

  if (pendingId) {
    // Start polling immediately then every 3 seconds
    pollStatus(pendingId);
    pollInterval = setInterval(() => pollStatus(pendingId), POLL_INTERVAL_MS);
  }
  // If no pendingId (e.g. direct navigation), still show the UI — just no polling
});
