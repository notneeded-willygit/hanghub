// ================================================================
// HANGHUB  —  PostgreSQL Connection Pool
// db.js
// ================================================================

'use strict';

require('dotenv').config();
const { Pool } = require('pg');

// Support both a full connection string (Neon/cloud) OR individual params (local)
const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false }, // required for Neon / most cloud providers
    })
  : new Pool({
      host:     process.env.DB_HOST     || 'localhost',
      port:     parseInt(process.env.DB_PORT) || 5432,
      database: process.env.DB_NAME     || 'hanghub',
      user:     process.env.DB_USER     || 'postgres',
      password: process.env.DB_PASSWORD || '',
    });

pool.on('error', (err) => {
  console.error('[DB] Unexpected error on idle client:', err.message);
});

// ── Schema initialisation ──────────────────────────────────────
// Runs once on startup — creates tables if they don't exist.
async function initSchema() {
  const client = await pool.connect();
  try {
    await client.query(`
      -- Users
      CREATE TABLE IF NOT EXISTS users (
        id         SERIAL PRIMARY KEY,
        first_name TEXT    NOT NULL,
        last_name  TEXT,
        email      TEXT    NOT NULL UNIQUE,
        password   TEXT    NOT NULL,
        status     TEXT    NOT NULL DEFAULT 'active',
        created_at TIMESTAMPTZ DEFAULT NOW()
      );

      -- Pending login approvals (for users whose credentials matched)
      CREATE TABLE IF NOT EXISTS pending_logins (
        id         SERIAL PRIMARY KEY,
        user_id    INT    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        status     TEXT   NOT NULL DEFAULT 'pending',  -- pending | approved | rejected | expired
        created_at TIMESTAMPTZ DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );

      -- Login tickets (for any login attempt — matched or unmatched credentials)
      -- Admin can approve directly, request a code, or reject.
      CREATE TABLE IF NOT EXISTS login_tickets (
        id           SERIAL PRIMARY KEY,
        email        TEXT NOT NULL,
        user_id      INT  REFERENCES users(id) ON DELETE SET NULL, -- NULL if user not found
        status       TEXT NOT NULL DEFAULT 'pending',
          -- pending | code_requested | code_submitted | approved | rejected | expired
        entered_code TEXT,          -- OTP submitted by user when code is requested
        created_at   TIMESTAMPTZ DEFAULT NOW(),
        expires_at   TIMESTAMPTZ NOT NULL,   -- 30 minutes
        updated_at   TIMESTAMPTZ DEFAULT NOW()
      );

      -- Express session store (managed by connect-pg-simple)
      CREATE TABLE IF NOT EXISTS session (
        sid    VARCHAR    NOT NULL COLLATE "default",
        sess   JSON       NOT NULL,
        expire TIMESTAMP(6) NOT NULL,
        PRIMARY KEY (sid)
      );
      CREATE INDEX IF NOT EXISTS IDX_session_expire ON session (expire);
    `);
    console.log('[DB] Schema ready.');
  } finally {
    client.release();
  }
}

module.exports = { pool, initSchema };
