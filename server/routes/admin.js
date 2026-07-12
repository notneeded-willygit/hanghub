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
