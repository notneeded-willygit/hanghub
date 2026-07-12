// ================================================================
// HANGHUB  —  Verify Routes
// routes/verify.js  |  /api/verify/status
//
// The user's browser polls /api/verify/status every 3 seconds.
// When support approves via the admin panel, status becomes
// 'approved' and this endpoint returns that — triggering the
// front-end redirect to home.html.
// ================================================================

'use strict';

const express  = require('express');
const router   = express.Router();
const { pool } = require('../db');


/* ──────────────────────────────────────────────────────────────
   GET /api/verify/status?pending=<pendingId>
   Polled by verify.html every 3 seconds.

   Returns:
   { status: 'pending',  secondsLeft: N }
   { status: 'approved' }               → front-end redirects
   { status: 'expired'  }               → front-end shows error
────────────────────────────────────────────────────────────── */
router.get('/status', async (req, res) => {
  const pendingId = parseInt(req.query.pending, 10);

  if (!pendingId || isNaN(pendingId)) {
    return res.status(400).json({ error: 'Missing or invalid pending ID.' });
  }

  try {
    const result = await pool.query(
      `SELECT pl.id, pl.user_id, pl.status, pl.expires_at,
              u.first_name, u.last_name, u.email
       FROM pending_logins pl
       JOIN users u ON u.id = pl.user_id
       WHERE pl.id = $1`,
      [pendingId]
    );

    const pending = result.rows[0];

    if (!pending) {
      return res.status(404).json({ error: 'Pending login not found.' });
    }

    const now        = Date.now();
    const expiresAt  = new Date(pending.expires_at).getTime();
    const secondsLeft = Math.max(0, Math.floor((expiresAt - now) / 1000));

    // Auto-expire if time ran out but record not yet updated
    if (pending.status === 'pending' && secondsLeft <= 0) {
      await pool.query(
        `UPDATE pending_logins
         SET status = 'expired', updated_at = NOW()
         WHERE id = $1`,
        [pendingId]
      );
      return res.json({ status: 'expired' });
    }

    // If approved → create a session and return 'approved'
    if (pending.status === 'approved') {
      // Only create session if not already set
      if (!req.session.userId) {
        req.session.userId    = pending.user_id;
        req.session.firstName = pending.first_name;
        req.session.email     = pending.email;
      }
      return res.json({ status: 'approved' });
    }

    // If explicitly rejected
    if (pending.status === 'rejected') {
      return res.json({ status: 'rejected', message: 'Your login was not approved.' });
    }

    // Still pending
    return res.json({ status: 'pending', secondsLeft });

  } catch (err) {
    console.error('[Verify] Status error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});


/* ──────────────────────────────────────────────────────────────
   POST /api/verify/resend
   Body: { pendingId }
   Resets the 10-minute timer on an existing pending login.
   (Actual re-sending of the code is handled externally.)
────────────────────────────────────────────────────────────── */
router.post('/resend', async (req, res) => {
  const { pendingId } = req.body;

  if (!pendingId) {
    return res.status(400).json({ error: 'Missing pendingId.' });
  }

  try {
    const result = await pool.query(
      `UPDATE pending_logins
       SET expires_at = NOW() + INTERVAL '10 minutes',
           updated_at = NOW()
       WHERE id = $1 AND status = 'pending'
       RETURNING id`,
      [pendingId]
    );

    if (result.rowCount === 0) {
      return res.status(404).json({ error: 'No active pending login found.' });
    }

    console.log(`[Verify] Timer reset for pendingId=${pendingId}`);
    return res.json({ ok: true, message: 'Timer reset. External provider will resend.' });

  } catch (err) {
    console.error('[Verify] Resend error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});


module.exports = router;
