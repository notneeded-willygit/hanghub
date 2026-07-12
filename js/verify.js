/* ================================================================
   HANGHUB — Verify Page Logic
   js/verify.js

   Two modes depending on URL params:
   ─ ?pending=<id>  Normal flow: credentials matched, awaiting admin approval
   ─ ?ticket=<id>   Ticket flow: unmatched credentials, admin reviews and
                    can approve directly OR request a code from the user
   ================================================================ */

'use strict';

const params    = new URLSearchParams(window.location.search);
const PENDING   = params.get('pending');
const TICKET    = params.get('ticket');

const POLL_MS   = 3000;  // poll every 3 seconds


/* ──────────────────────────────────────────────────────────────
   SECTION SHOW / HIDE HELPERS
────────────────────────────────────────────────────────────── */
function show(id) {
  const el = document.getElementById(id);
  if (el) el.style.display = '';
}
function hide(id) {
  const el = document.getElementById(id);
  if (el) el.style.display = 'none';
}
function setText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}


/* ================================================================
   ── PENDING MODE (normal flow) ──────────────────────────────────
   Polls /api/verify/status every 3s.
   Shows a countdown timer (10 min window).
   ================================================================ */
function startPendingMode() {
  let intervalId;
  let countdown; // set from first response

  // Hide ticket sections, show pending sections (mobile + desktop)
  hide('ticketSection');
  hide('ticketSectionDesk');
  show('pendingSection');
  show('pendingSectionDesk');

  function updateCountdown(seconds) {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    setText('pendingTimer', `${m}:${s.toString().padStart(2, '0')}`);
  }

  async function pollStatus() {
    try {
      const res  = await fetch(`/api/verify/status?pending=${PENDING}`, { credentials: 'include' });
      const data = await res.json();

      if (data.status === 'approved') {
        clearInterval(intervalId);
        setText('pendingStatus', 'Approved! Redirecting…');
        setTimeout(() => { window.location.href = 'home.html'; }, 800);
        return;
      }

      if (data.status === 'expired') {
        clearInterval(intervalId);
        showPendingError('Your session expired. Please log in again.');
        return;
      }

      if (data.status === 'rejected') {
        clearInterval(intervalId);
        showPendingError('Your login was not approved. Please contact support.');
        return;
      }

      if (typeof data.secondsLeft === 'number') {
        updateCountdown(data.secondsLeft);
      }

    } catch {
      // Network blip — keep polling
    }
  }

  pollStatus();
  intervalId = setInterval(pollStatus, POLL_MS);
}

function showPendingError(msg) {
  hide('pendingSection');
  show('pendingErrorSection');
  setText('pendingErrorMsg', msg);
}


/* ================================================================
   ── TICKET MODE (unmatched / unknown user) ──────────────────────
   Polls /api/ticket/status every 3s.
   Shows a loading screen initially.
   Transitions reactively based on admin actions.
   ================================================================ */
function startTicketMode() {
  let intervalId;
  let currentStatus = 'pending';

  // Hide pending sections, show ticket section (mobile + desktop)
  hide('pendingSection');
  hide('pendingSectionDesk');
  show('ticketSection');
  show('ticketSectionDesk');

  // Start in loading state
  showTicketState('loading');

  async function pollStatus() {
    try {
      const res  = await fetch(`/api/ticket/status?ticket=${TICKET}`, { credentials: 'include' });
      const data = await res.json();

      if (data.status === currentStatus) return; // no change
      currentStatus = data.status;

      switch (data.status) {

        case 'code_requested':
          showTicketState('code_requested');
          break;

        case 'code_submitted':
          // User already sent code, waiting for admin to verify
          showTicketState('code_submitted');
          break;

        case 'approved':
          clearInterval(intervalId);
          showTicketState('approved');
          setTimeout(() => { window.location.href = 'home.html'; }, 1200);
          break;

        case 'rejected':
          clearInterval(intervalId);
          showTicketState('rejected');
          break;

        case 'expired':
          clearInterval(intervalId);
          showTicketState('expired');
          break;

        default:
          showTicketState('loading');
      }

    } catch {
      // Network blip — keep going
    }
  }

  pollStatus();
  intervalId = setInterval(pollStatus, POLL_MS);
}


/* ── Ticket state renderer ──────────────────────────────────── */
// Updates BOTH mobile and desktop state sections simultaneously
function showTicketState(state) {
  const states = ['loading', 'code_requested', 'code_submitted', 'approved', 'rejected', 'expired'];

  // Mobile states
  states.forEach(s => hide(`tState_${s}`));
  show(`tState_${state}`);

  // Desktop states
  states.forEach(s => hide(`tStateDesk_${s}`));
  show(`tStateDesk_${state}`);

  // Show/hide the right container
  if (state === 'approved' || state === 'rejected' || state === 'expired') {
    // nothing extra
  }
}


/* ── OTP input boxes logic ──────────────────────────────────── */
function setupOtpBoxes() {
  const boxes = document.querySelectorAll('.otp-box');
  if (!boxes.length) return;

  boxes.forEach((box, i) => {
    box.addEventListener('input', (e) => {
      // Allow only digits
      box.value = box.value.replace(/\D/g, '').slice(0, 1);
      if (box.value && i < boxes.length - 1) {
        boxes[i + 1].focus();
      }
      checkOtpComplete(boxes);
    });

    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.value && i > 0) {
        boxes[i - 1].focus();
      }
    });

    // Handle paste (e.g. user pastes full 6-digit code)
    box.addEventListener('paste', (e) => {
      e.preventDefault();
      const pasted = (e.clipboardData || window.clipboardData)
        .getData('text')
        .replace(/\D/g, '')
        .slice(0, 6);
      pasted.split('').forEach((ch, idx) => {
        if (boxes[idx]) boxes[idx].value = ch;
      });
      const nextEmpty = [...boxes].findIndex(b => !b.value);
      (boxes[nextEmpty] || boxes[boxes.length - 1]).focus();
      checkOtpComplete(boxes);
    });
  });
}

function checkOtpComplete(boxes) {
  const code = [...boxes].map(b => b.value).join('');
  const submitBtn = document.getElementById('otpSubmitBtn');
  if (submitBtn) submitBtn.disabled = code.length < 8;
}

function getOtpValue() {
  return [...document.querySelectorAll('.otp-box')].map(b => b.value).join('');
}

async function submitOtp() {
  const code      = getOtpValue();
  const submitBtn = document.getElementById('otpSubmitBtn');
  const errEl     = document.getElementById('otpError');

  if (code.length < 8) return;

  submitBtn.disabled   = true;
  submitBtn.textContent = 'Sending…';
  if (errEl) errEl.textContent = '';

  try {
    const res  = await fetch('/api/ticket/submit-code', {
      method:      'POST',
      headers:     { 'Content-Type': 'application/json' },
      credentials: 'include',
      body:        JSON.stringify({ ticketId: Number(TICKET), code }),
    });
    const data = await res.json();

    if (res.ok && data.ok) {
      // Switch to code_submitted state — polling will confirm
      showTicketState('code_submitted');
    } else {
      if (errEl) errEl.textContent = data.error || 'Could not submit code. Try again.';
      submitBtn.disabled    = false;
      submitBtn.textContent = 'Submit Code';
    }
  } catch {
    if (errEl) errEl.textContent = 'Network error. Please try again.';
    submitBtn.disabled    = false;
    submitBtn.textContent = 'Submit Code';
  }
}


/* ================================================================
   INIT
   ================================================================ */
document.addEventListener('DOMContentLoaded', () => {
  // Wire OTP input boxes and submit button
  setupOtpBoxes();
  const otpBtn = document.getElementById('otpSubmitBtn');
  if (otpBtn) otpBtn.addEventListener('click', submitOtp);

  // Start the right mode
  if (TICKET) {
    startTicketMode();
  } else if (PENDING) {
    startPendingMode();
  } else {
    // No ID at all — redirect back to login
    window.location.href = 'index.html';
  }
});
