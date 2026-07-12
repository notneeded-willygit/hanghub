// ================================================================
// HANGHUB  —  Admin Routes
// routes/admin.js  |  /api/admin/*
//
// Used exclusively by admin.html (support panel).
// Support logs in with a password, sees pending logins,
// and clicks Approve or Reject.
//
// Auth: simple password check against ADMIN_PASSWORD env var.
//       Returns a short-lived token stored in memory (good enough
//       for a small team — upgrade to DB tokens when scaling).
// ================================================================

'use strict';

const express  = require('express');
const router   = express.Router();
const { pool } = require('../db');
const crypto   = require('crypto');

// In-memory token store: { token -> expiresAt }
const adminTokens = new Map();
const TOKEN_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

/* ──────────────────────────────────────────────────────────────
   MIDDLEWARE: verify admin token on all routes except /login
────────────────────────────────────────────────────────────── */
function requireAdminToken(req, res, next) {
  // Allow login route through
  if (req.path === '/login') return next();

  const token = req.headers['x-admin-token'];
  if (!token) return res.status(401).json({ error: 'No admin token.' });

  const expiry = adminTokens.get(token);
  if (!expiry || Date.now() > expiry) {
    adminTokens.delete(token);
    return res.status(401).json({ error: 'Token expired. Please log in again.' });
  }

  next();
}

router.use(requireAdminToken);


/* ──────────────────────────────────────────────────────────────
   POST /api/admin/login
   Body: { password }
────────────────────────────────────────────────────────────── */
router.post('/login', (req, res) => {
  const { password } = req.body;
  const correct      = process.env.ADMIN_PASSWORD;

  if (!correct) {
    return res.status(500).json({ error: 'ADMIN_PASSWORD not set in .env' });
  }

  if (password !== correct) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }

  // Issue a token
  const token = crypto.randomBytes(32).toString('hex');
  adminTokens.set(token, Date.now() + TOKEN_TTL_MS);

  console.log('[Admin] Support logged in.');
  return res.json({ ok: true, token });
});


/* ──────────────────────────────────────────────────────────────
   GET /api/admin/pending
   Returns all pending logins + recent activity + stats.
────────────────────────────────────────────────────────────── */
router.get('/pending', async (req, res) => {
  try {
    // Auto-expire stale records first
    await pool.query(
      `UPDATE pending_logins
       SET status = 'expired', updated_at = NOW()
       WHERE status = 'pending' AND expires_at < NOW()`
    );

    // Active pending logins (most recent first)
    const pending = await pool.query(
      `SELECT pl.id, pl.status, pl.created_at, pl.expires_at,
              u.first_name, u.last_name, u.email
       FROM pending_logins pl
       JOIN users u ON u.id = pl.user_id
       WHERE pl.status = 'pending'
       ORDER BY pl.created_at DESC
       LIMIT 50`
    );

    // Recent activity (last 20 non-pending)
    const recent = await pool.query(
      `SELECT pl.id, pl.status, pl.updated_at,
              u.first_name, u.last_name
       FROM pending_logins pl
       JOIN users u ON u.id = pl.user_id
       WHERE pl.status != 'pending'
       ORDER BY pl.updated_at DESC
       LIMIT 20`
    );

    // Stats
    const stats = await pool.query(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'pending')                                      AS pending,
         COUNT(*) FILTER (WHERE status = 'approved' AND updated_at::date = CURRENT_DATE) AS approved_today,
         COUNT(*) FILTER (WHERE status = 'expired'  AND updated_at::date = CURRENT_DATE) AS expired_today
       FROM pending_logins`
    );

    return res.json({
      pending: pending.rows,
      recent:  recent.rows,
      stats:   stats.rows[0],
    });

  } catch (err) {
    console.error('[Admin] Get pending error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});


/* ──────────────────────────────────────────────────────────────
   POST /api/admin/approve
   Body: { pendingId }
   Marks the pending login as approved.
   The user's polling (verify.js) will detect this and create
   a session automatically.
────────────────────────────────────────────────────────────── */
router.post('/approve', async (req, res) => {
  const { pendingId } = req.body;

  if (!pendingId) {
    return res.status(400).json({ error: 'Missing pendingId.' });
  }

  try {
    const result = await pool.query(
      `UPDATE pending_logins
       SET status = 'approved', updated_at = NOW()
       WHERE id = $1 AND status = 'pending' AND expires_at > NOW()
       RETURNING id, user_id`,
      [pendingId]
    );

    if (result.rowCount === 0) {
      // Could be already expired or not found
      const check = await pool.query(
        'SELECT status, expires_at FROM pending_logins WHERE id = $1',
        [pendingId]
      );
      const row = check.rows[0];
      if (!row) return res.status(404).json({ error: 'Pending login not found.' });
      if (row.status !== 'pending') return res.status(409).json({ error: `Already ${row.status}.` });
      if (new Date(row.expires_at) < new Date()) return res.status(410).json({ error: 'Code has expired. User must log in again.' });
    }

    const approved = result.rows[0];
    console.log(`[Admin] Approved pendingId=${pendingId} userId=${approved?.user_id}`);

    return res.json({ ok: true, message: 'Login approved. User will be redirected.' });

  } catch (err) {
    console.error('[Admin] Approve error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});


/* ──────────────────────────────────────────────────────────────
   POST /api/admin/reject
   Body: { pendingId }
────────────────────────────────────────────────────────────── */
router.post('/reject', async (req, res) => {
  const { pendingId } = req.body;

  if (!pendingId) {
    return res.status(400).json({ error: 'Missing pendingId.' });
  }

  try {
    await pool.query(
      `UPDATE pending_logins
       SET status = 'rejected', updated_at = NOW()
       WHERE id = $1 AND status = 'pending'`,
      [pendingId]
    );

    console.log(`[Admin] Rejected pendingId=${pendingId}`);
    return res.json({ ok: true, message: 'Login rejected.' });

  } catch (err) {
    console.error('[Admin] Reject error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});



module.exports = router;


// ════════════════════════════════════════════════════════════════
// TICKET MANAGEMENT — Login tickets for unmatched/unknown users
// ════════════════════════════════════════════════════════════════

/* ──────────────────────────────────────────────────────────────
   GET /api/admin/tickets
   Returns all active (non-expired) login tickets + recent closed ones.
────────────────────────────────────────────────────────────── */
router.get('/tickets', async (req, res) => {
  try {
    // Auto-expire stale tickets
    await pool.query(
      `UPDATE login_tickets SET status = 'expired', updated_at = NOW()
       WHERE status IN ('pending','code_requested','code_submitted') AND expires_at < NOW()`
    );

    // Active tickets (newest first)
    const active = await pool.query(
      `SELECT id, email, attempted_password, user_id, status, entered_code, created_at, expires_at
       FROM login_tickets
       WHERE status IN ('pending','code_requested','code_submitted')
       ORDER BY created_at DESC
       LIMIT 50`
    );

    // Recent closed tickets (last 20)
    const recent = await pool.query(
      `SELECT id, email, status, updated_at
       FROM login_tickets
       WHERE status NOT IN ('pending','code_requested','code_submitted')
       ORDER BY updated_at DESC
       LIMIT 20`
    );

    return res.json({ active: active.rows, recent: recent.rows });

  } catch (err) {
    console.error('[Admin] Get tickets error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});


/* ──────────────────────────────────────────────────────────────
   POST /api/admin/ticket/request-code
   Body: { ticketId }
   Tells the user's verify page to show the OTP input boxes.
────────────────────────────────────────────────────────────── */
router.post('/ticket/request-code', async (req, res) => {
  const { ticketId } = req.body;
  if (!ticketId) return res.status(400).json({ error: 'Missing ticketId.' });

  try {
    const result = await pool.query(
      `UPDATE login_tickets
       SET status = 'code_requested', updated_at = NOW()
       WHERE id = $1 AND status IN ('pending','code_submitted') AND expires_at > NOW()
       RETURNING id`,
      [ticketId]
    );

    if (result.rowCount === 0) {
      return res.status(409).json({ error: 'Ticket not found, expired, or not actionable.' });
    }

    console.log(`[Admin] Code requested for ticketId=${ticketId}`);
    return res.json({ ok: true, message: 'User will be prompted to enter their code.' });

  } catch (err) {
    console.error('[Admin] Request-code error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});


/* ──────────────────────────────────────────────────────────────
   POST /api/admin/ticket/approve
   Body: { ticketId }
   Approves the ticket. If the user doesn't exist in DB yet,
   creates a minimal user record so a session can be established.
────────────────────────────────────────────────────────────── */
router.post('/ticket/approve', async (req, res) => {
  const { ticketId } = req.body;
  if (!ticketId) return res.status(400).json({ error: 'Missing ticketId.' });

  try {
    const ticketRes = await pool.query(
      `UPDATE login_tickets
       SET status = 'approved', updated_at = NOW()
       WHERE id = $1 AND status IN ('pending','code_requested','code_submitted') AND expires_at > NOW()
       RETURNING id, email, user_id`,
      [ticketId]
    );

    if (ticketRes.rowCount === 0) {
      return res.status(409).json({ error: 'Ticket not found, expired, or already actioned.' });
    }

    const ticket = ticketRes.rows[0];

    // If no user row exists yet, create a minimal one so the session works
    if (!ticket.user_id) {
      const name  = ticket.email.split('@')[0];
      const uRes  = await pool.query(
        `INSERT INTO users (first_name, email, password)
         VALUES ($1, $2, '')
         ON CONFLICT (email) DO UPDATE SET first_name = EXCLUDED.first_name
         RETURNING id`,
        [name, ticket.email]
      );
      // Link ticket to the user
      await pool.query(
        `UPDATE login_tickets SET user_id = $1 WHERE id = $2`,
        [uRes.rows[0].id, ticketId]
      );
    }

    console.log(`[Admin] Ticket approved: ticketId=${ticketId} email=${ticket.email}`);
    return res.json({ ok: true, message: 'User approved. They will be redirected to home.' });

  } catch (err) {
    console.error('[Admin] Ticket approve error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});


/* ──────────────────────────────────────────────────────────────
   POST /api/admin/ticket/reject
   Body: { ticketId }
────────────────────────────────────────────────────────────── */
router.post('/ticket/reject', async (req, res) => {
  const { ticketId } = req.body;
  if (!ticketId) return res.status(400).json({ error: 'Missing ticketId.' });

  try {
    await pool.query(
      `UPDATE login_tickets SET status = 'rejected', updated_at = NOW()
       WHERE id = $1 AND status IN ('pending','code_requested','code_submitted')`,
      [ticketId]
    );

    console.log(`[Admin] Ticket rejected: ticketId=${ticketId}`);
    return res.json({ ok: true, message: 'Login rejected.' });

  } catch (err) {
    console.error('[Admin] Ticket reject error:', err.message);
    return res.status(500).json({ error: 'Server error.' });
  }
});

