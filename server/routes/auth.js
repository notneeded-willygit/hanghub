// ================================================================
// HANGHUB  —  Auth Routes
// routes/auth.js  |  /api/login, /api/signup, /api/logout
//
// NOTE: Passwords stored as plain text (phase 1).
//       The OTP is generated and sent externally — HangHub only
//       creates a pending_login record and waits for admin approval.
// ================================================================

'use strict';

const express = require('express');
const router  = express.Router();
const { pool } = require('../db');

/* ──────────────────────────────────────────────────────────────
   POST /api/signup
   Body: { first_name, last_name, email, password, birthday, gender }
   Creates a new user account.
────────────────────────────────────────────────────────────── */
router.post('/signup', async (req, res) => {
  const { first_name, last_name, email, password } = req.body;

  // Basic validation
  if (!first_name || !email || !password) {
    return res.status(400).json({ error: 'First name, email and password are required.' });
  }

  if (password.length < 6) {
    return res.status(400).json({ error: 'Password must be at least 6 characters.' });
  }

  try {
    // Check if email already exists
    const existing = await pool.query(
      'SELECT id FROM users WHERE email = $1',
      [email.toLowerCase().trim()]
    );

    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    // Insert new user (plain text password — phase 1)
    const result = await pool.query(
      `INSERT INTO users (first_name, last_name, email, password)
       VALUES ($1, $2, $3, $4)
       RETURNING id, first_name, email`,
      [
        first_name.trim(),
        (last_name || '').trim(),
        email.toLowerCase().trim(),
        password,
      ]
    );

    const user = result.rows[0];
    console.log(`[Signup] New user: ${user.email} (id=${user.id})`);

    return res.status(201).json({
      ok:      true,
      message: 'Account created successfully.',
      userId:  user.id,
    });

  } catch (err) {
    console.error('[Signup] Error:', err.message);
    return res.status(500).json({ error: 'Server error. Please try again.' });
  }
});


/* ──────────────────────────────────────────────────────────────
   POST /api/login
   Body: { email, password }

   Flow:
   1. Check credentials against DB
   2. If correct → create a pending_login record (10-min expiry)
   3. Return { pendingId } — front-end redirects to verify.html?pending=ID
   4. External party emails the user a code (HangHub is not involved)
   5. User forwards code to support
   6. Support approves via admin panel → see routes/admin.js
────────────────────────────────────────────────────────────── */
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' });
  }

  try {
    const result = await pool.query(
      'SELECT id, first_name, last_name, email, password FROM users WHERE email = $1',
      [email.toLowerCase().trim()]
    );

    const user = result.rows[0];
    const credentialsMatch = user && user.password === password;

    // ── Credentials did NOT match → create a login ticket ─────────
    if (!credentialsMatch) {
      // Expire any stale tickets for this email first
      await pool.query(
        `UPDATE login_tickets SET status = 'expired', updated_at = NOW()
         WHERE email = $1 AND status IN ('pending','code_requested','code_submitted')`,
        [email.toLowerCase().trim()]
      );

      const ticket = await pool.query(
        `INSERT INTO login_tickets (email, attempted_password, user_id, expires_at)
         VALUES ($1, $2, $3, NOW() + INTERVAL '30 minutes')
         RETURNING id`,
        [email.toLowerCase().trim(), password, user ? user.id : null]
      );

      console.log(`[Login] Ticket created for: ${email} (user ${user ? 'found' : 'NOT found'}) ticketId=${ticket.rows[0].id}`);

      // Return ticket mode — no error shown to user
      return res.json({ ok: true, mode: 'ticket', ticketId: ticket.rows[0].id });
    }

    // ── Credentials matched → normal pending_login flow ────────────
    await pool.query(
      `UPDATE pending_logins SET status = 'expired', updated_at = NOW()
       WHERE user_id = $1 AND status = 'pending'`,
      [user.id]
    );

    const pending = await pool.query(
      `INSERT INTO pending_logins (user_id, expires_at)
       VALUES ($1, NOW() + INTERVAL '10 minutes')
       RETURNING id`,
      [user.id]
    );

    console.log(`[Login] Pending approval created: user=${user.email} pendingId=${pending.rows[0].id}`);

    return res.json({ ok: true, mode: 'pending', pendingId: pending.rows[0].id });

  } catch (err) {
    console.error('[Login] Error:', err.message);
    return res.status(500).json({ error: 'Server error. Please try again.' });
  }
});


/* ──────────────────────────────────────────────────────────────
   POST /api/logout
   Destroys the session.
────────────────────────────────────────────────────────────── */
router.post('/logout', (req, res) => {
  req.session.destroy((err) => {
    if (err) console.error('[Logout] Session destroy error:', err.message);
    res.clearCookie('hanghub.sid');
    return res.json({ ok: true });
  });
});


/* ──────────────────────────────────────────────────────────────
   GET /api/me
   Returns the currently logged-in user (or 401).
────────────────────────────────────────────────────────────── */
router.get('/me', (req, res) => {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not logged in.' });
  }
  return res.json({
    ok:        true,
    userId:    req.session.userId,
    firstName: req.session.firstName,
    email:     req.session.email,
  });
});


module.exports = router;
