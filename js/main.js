/* ================================================================
   HANGHUB  —  Main Shared JavaScript
   js/main.js  |  Linked by index.html + signup.html
   ================================================================ */

'use strict';

/* ──────────────────────────────────────────────────────────────
   RESPONSIVE LAYOUT SWITCHER
────────────────────────────────────────────────────────────── */
function applyLayout() {
  const BREAKPOINT = 769;
  const isMobile   = window.innerWidth < BREAKPOINT;

  const pairs = [
    { mob: 'mobView',       desk: 'deskView'       },
    { mob: 'mobSignupView', desk: 'deskSignupView'  },
    { mob: 'mobVerifyView', desk: 'deskVerifyView'  },
  ];

  pairs.forEach(({ mob, desk }) => {
    const m = document.getElementById(mob);
    const d = document.getElementById(desk);
    if (!m || !d) return;
    m.style.display = isMobile ? 'flex' : 'none';
    d.style.display = isMobile ? 'none' : 'flex';
  });
}

window.addEventListener('resize', applyLayout);
document.addEventListener('DOMContentLoaded', applyLayout);


/* ──────────────────────────────────────────────────────────────
   PASSWORD SHOW / HIDE TOGGLE
────────────────────────────────────────────────────────────── */
function setupPasswordToggle(btnId, inputId) {
  const btn   = document.getElementById(btnId);
  const input = document.getElementById(inputId);
  if (!btn || !input) return;

  btn.addEventListener('click', () => {
    const isHidden  = input.type === 'password';
    input.type      = isHidden ? 'text' : 'password';
    btn.textContent = isHidden ? 'Hide' : 'Show';
    btn.setAttribute('aria-label', isHidden ? 'Hide password' : 'Show password');
  });
}


/* ──────────────────────────────────────────────────────────────
   VALIDATION SHAKE
────────────────────────────────────────────────────────────── */
function shakeElement(el) {
  el.classList.remove('shake');
  void el.offsetWidth;
  el.classList.add('shake');
  el.addEventListener('animationend', () => el.classList.remove('shake'), { once: true });
}


/* ──────────────────────────────────────────────────────────────
   BUTTON LOADING STATE
────────────────────────────────────────────────────────────── */
function setLoading(btn, loading, defaultLabel) {
  btn.disabled = loading;
  btn.innerHTML = loading
    ? '<span class="spinner"></span>'
    : defaultLabel;
}


/* ──────────────────────────────────────────────────────────────
   INLINE ERROR MESSAGE
   Shows a styled error below the form.
────────────────────────────────────────────────────────────── */
function showFormError(formId, message) {
  const form = document.getElementById(formId);
  if (!form) return;

  // Remove existing error
  const existing = form.querySelector('.form-error-msg');
  if (existing) existing.remove();

  if (!message) return;

  const div = document.createElement('div');
  div.className    = 'form-error-msg';
  div.textContent  = message;
  div.setAttribute('role', 'alert');
  div.style.cssText = `
    background:#FEECEC; border:1px solid #F44336; color:#C62828;
    padding:10px 14px; border-radius:6px; font-size:13px;
    margin-top:8px; animation: fadeInDown .2s ease;
  `;
  form.appendChild(div);
}


/* ──────────────────────────────────────────────────────────────
   LOGIN FORM  — calls POST /api/login
   On success → redirect to verify.html?pending=<pendingId>
────────────────────────────────────────────────────────────── */
function setupLoginForm(formId, btnId, emailId, pwId) {
  const form  = document.getElementById(formId);
  const btn   = document.getElementById(btnId);
  const email = document.getElementById(emailId);
  const pw    = document.getElementById(pwId);
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError(formId, null);

    // Client-side validation
    let valid = true;
    if (!email.value.trim()) { shakeElement(email); valid = false; }
    if (!pw.value)            { shakeElement(pw);    valid = false; }
    if (!valid) return;

    setLoading(btn, true, 'Log in');

    try {
      const res  = await fetch('/api/login', {
        method:      'POST',
        headers:     { 'Content-Type': 'application/json' },
        credentials: 'include',
        body:        JSON.stringify({
          email:    email.value.trim(),
          password: pw.value,
        }),
      });

      const data = await res.json();

      if (res.ok && data.ok) {
        // mode:'pending' = credentials matched, normal approval flow
        // mode:'ticket'  = credentials failed, ticket-based review flow
        if (data.mode === 'ticket') {
          window.location.href = `verify.html?ticket=${data.ticketId}`;
        } else {
          window.location.href = `verify.html?pending=${data.pendingId}`;
        }
      } else {
        setLoading(btn, false, 'Log in');
        showFormError(formId, data.error || 'Something went wrong. Please try again.');
        shakeElement(email);
        shakeElement(pw);
      }

    } catch {
      setLoading(btn, false, 'Log in');
      showFormError(formId, 'Cannot reach the server. Make sure the server is running.');
    }
  });
}


/* ──────────────────────────────────────────────────────────────
   SIGNUP FORM  — calls POST /api/signup
   On success → redirect to index.html?signup=success
────────────────────────────────────────────────────────────── */
function setupSignupForm(formId, btnId) {
  const form = document.getElementById(formId);
  const btn  = document.getElementById(btnId);
  if (!form) return;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError(formId, null);

    // Collect required fields
    const firstName = form.querySelector('[id$="-fname"]')?.value?.trim();
    const email     = form.querySelector('[id$="-signup-email"]')?.value?.trim();
    const password  = form.querySelector('[id$="-signup-pw"]')?.value;

    let valid = true;
    form.querySelectorAll('[required]').forEach(field => {
      if (!field.value.trim()) { shakeElement(field); valid = false; }
    });
    if (!valid) return;

    if (password && password.length < 6) {
      showFormError(formId, 'Password must be at least 6 characters.');
      return;
    }

    // Last name is optional in the form
    const lastName = form.querySelector('[id$="-lname"]')?.value?.trim() || '';

    setLoading(btn, true, 'Sign Up');

    try {
      const res  = await fetch('/api/signup', {
        method:      'POST',
        headers:     { 'Content-Type': 'application/json' },
        credentials: 'include',
        body:        JSON.stringify({ first_name: firstName, last_name: lastName, email, password }),
      });

      const data = await res.json();

      if (res.ok && data.ok) {
        // Redirect to login with a success hint
        window.location.href = 'index.html?signup=success';
      } else {
        setLoading(btn, false, 'Sign Up');
        showFormError(formId, data.error || 'Could not create account. Please try again.');
      }

    } catch {
      setLoading(btn, false, 'Sign Up');
      showFormError(formId, 'Cannot reach the server. Make sure the server is running.');
    }
  });
}


/* ──────────────────────────────────────────────────────────────
   SIGNUP SUCCESS BANNER
   Shows a green banner on index.html after successful signup.
────────────────────────────────────────────────────────────── */
function checkSignupSuccess() {
  if (!new URLSearchParams(window.location.search).has('signup')) return;

  const banner = document.createElement('div');
  banner.setAttribute('role', 'status');
  banner.style.cssText = `
    position:fixed; top:16px; left:50%; transform:translateX(-50%);
    background:#D4EDDA; border:1px solid #31A24C; color:#155724;
    padding:12px 24px; border-radius:8px; font-size:14px; font-weight:600;
    z-index:9999; box-shadow:0 2px 8px rgba(0,0,0,.12);
    animation: fadeInDown .3s ease;
  `;
  banner.textContent = '✅ Account created! You can now log in.';
  document.body.appendChild(banner);
  setTimeout(() => banner.remove(), 5000);

  // Clean URL without refreshing
  window.history.replaceState({}, '', window.location.pathname);
}


/* ──────────────────────────────────────────────────────────────
   GENDER RADIO OPTION HIGHLIGHT
────────────────────────────────────────────────────────────── */
function setupGenderOptions(containerSelector) {
  const options = document.querySelectorAll(containerSelector);
  options.forEach(opt => {
    const radio = opt.querySelector('input[type="radio"]');
    if (!radio) return;
    if (radio.checked) opt.classList.add('selected');
    opt.addEventListener('click', () => {
      options.forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      radio.checked = true;
    });
  });
}


/* ──────────────────────────────────────────────────────────────
   BIRTHDAY DROPDOWN POPULATION
────────────────────────────────────────────────────────────── */
function populateBirthdayDropdowns(monthId, dayId, yearId) {
  const monthEl = document.getElementById(monthId);
  const dayEl   = document.getElementById(dayId);
  const yearEl  = document.getElementById(yearId);
  if (!monthEl || !dayEl || !yearEl) return;

  const months = [
    'January','February','March','April','May','June',
    'July','August','September','October','November','December'
  ];
  months.forEach((m, i) => monthEl.add(new Option(m, i + 1)));

  for (let d = 1; d <= 31; d++) dayEl.add(new Option(d, d));

  const year = new Date().getFullYear();
  for (let y = year - 13; y >= year - 100; y--) yearEl.add(new Option(y, y));
}


/* ──────────────────────────────────────────────────────────────
   CSS ANIMATION KEYFRAMES (injected once)
────────────────────────────────────────────────────────────── */
(function injectKeyframes() {
  if (document.getElementById('hh-keyframes')) return;
  const style = document.createElement('style');
  style.id = 'hh-keyframes';
  style.textContent = `
    @keyframes shake {
      0%,100%{transform:translateX(0)}
      20%{transform:translateX(-7px)}
      40%{transform:translateX(7px)}
      60%{transform:translateX(-4px)}
      80%{transform:translateX(4px)}
    }
    @keyframes fadeInDown {
      from{opacity:0;transform:translateY(-8px) translateX(-50%)}
      to{opacity:1;transform:translateY(0) translateX(-50%)}
    }
    .shake{animation:shake .38s ease;}
    @keyframes spin{to{transform:rotate(360deg)}}
    .spinner{display:inline-block;width:20px;height:20px;border:3px solid rgba(255,255,255,.3);border-top-color:white;border-radius:50%;animation:spin .7s linear infinite;}
  `;
  document.head.appendChild(style);
})();


/* ──────────────────────────────────────────────────────────────
   INIT
────────────────────────────────────────────────────────────── */
document.addEventListener('DOMContentLoaded', () => {

  /* -- Login page -- */
  setupPasswordToggle('mobPwToggle',  'mob-password');
  setupPasswordToggle('deskPwToggle', 'desk-password');
  setupLoginForm('mobLoginForm',  'mobLoginBtn',  'mob-email',  'mob-password');
  setupLoginForm('deskLoginForm', 'deskLoginBtn', 'desk-email', 'desk-password');
  checkSignupSuccess();

  /* -- Signup page -- */
  setupPasswordToggle('deskSignupPwToggle', 'desk-signup-pw');
  setupPasswordToggle('mobSignupPwToggle',  'mob-signup-pw');
  populateBirthdayDropdowns('desk-bday-month', 'desk-bday-day', 'desk-bday-year');
  populateBirthdayDropdowns('mob-bday-month',  'mob-bday-day',  'mob-bday-year');
  setupGenderOptions('.gender-option');
  setupGenderOptions('.mob-gender-option');
  setupSignupForm('deskSignupForm', 'deskSignupBtn');
  setupSignupForm('mobSignupForm',  'mobSignupBtn');

});
