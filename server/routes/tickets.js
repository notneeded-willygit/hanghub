// ================================================================
// HANGHUB  —  Ticket Routes
// routes/tickets.js  |  /api/ticket/status, /api/ticket/submit-code
//
// Used by verify.html when in "ticket" mode (unknown/unmatched user).
// Browser polls /api/ticket/status every 3s.
// Admin manages tickets via admin.js routes in routes/admin.js.
// ================================================================

'use strict';

const express  = require('express');
const router   = express.Router();
const { pool } = require('../db');


/* ──────────────────────────────────────────────────────────────
   GET /api/ticket/status?ticket=<ticketId>
   Polled by verify.html every 3 seconds in ticket mode.

   Returns:
   { status: 'pending' }                   → still waiting for admin
   { status: 'code_requested' }            → admin wants OTP from user
   { status: 'code_submitted' }            → user sent code, admin reviewing
   { status: 'approved' }                  → redirect to home
   { status: 'rejected',  message: '...' } → show rejection message
   { status: 'expired'  }                  → ticket timed out
────────────────────────────────────────────────────────────── */
router.get('/status', async (req, res) => {
  const ticketId = parseInt(req.query.ticket, 10);

  if (!ticketId || isNaN(ticketId)) {
    return res.status(400).json({ error: 'Missing or invalid ticket ID.' });
  }

  try {
    const result = await pool.query(
      `SELECT id, email, user_id, status, expires_at
       FROM login_tickets
       WHERE id = $1`,
      [ticketId]
    );

    const ticket = result.rows[0];
    if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });

    const now       = Date.now();
    const expiresAt = new Date(ticket.expires_at).getTime();

    // Auto-expire if time ran out
    if (ticket.status === 'pending' && now > expiresAt) {
      await pool.query(
        `UPDATE login_tickets SET status = 'expired', updated_at = NOW() WHERE id = $1`,
        [ticketId]
      );
      return res.json({ status: 'expired' });
    }

    // If approved → create session
    if (ticket.status === 'approved') {
      if (!req.session.userId) {
        // Try to find user by email (may have been created on approval)
        const userRow = await pool.query(
          'SELECT id, first_name FROM users WHERE email = $1',
          [ticket.email]
        );
        if (userRow.rows.length > 0) {
          req.session.userId    = userRow.rows[0].id;
          req.session.firstName = userRow.rows[0].first_name;
        }
        req.session.email = ticket.email;
      }
      return res.json({ status: 'approved' });
    }

    // All other statuses pass through
    return res.json({ status: ticket.status });

  } catch (err) {
    console.error('[Ticket] Status error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});


/* ──────────────────────────────────────────────────────────────
   POST /api/ticket/submit-code
   Body: { ticketId, code }

   Called when the user enters their 6-digit OTP after admin
   requested it. Stores the code in the ticket so admin can see it
   in the panel and verify it against what they received from the
   3rd party provider.
────────────────────────────────────────────────────────────── */
router.post('/submit-code', async (req, res) => {
  const { ticketId, code } = req.body;

  if (!ticketId || !code) {
    return res.status(400).json({ error: 'ticketId and code are required.' });
  }

  if (!/^\d{8}$/.test(String(code).trim())) {
    return res.status(400).json({ error: 'Code must be exactly 8 digits.' });
  }

  try {
    const result = await pool.query(
      `UPDATE login_tickets
       SET entered_code = $1,
           status       = 'code_submitted',
           updated_at   = NOW()
       WHERE id = $2 AND status = 'code_requested' AND expires_at > NOW()
       RETURNING id`,
      [String(code).trim(), ticketId]
    );

    if (result.rowCount === 0) {
      return res.status(409).json({ error: 'Ticket not found, already expired, or not in code_requested state.' });
    }

    console.log(`[Ticket] Code submitted for ticketId=${ticketId}`);
    return res.json({ ok: true, message: 'Code received. Support will verify shortly.' });

  } catch (err) {
    console.error('[Ticket] Submit-code error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});


module.exports = router;
