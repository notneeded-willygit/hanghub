// ================================================================
// HANGHUB  —  Express Server Entry Point
// server.js
//
// Start with:  npm run dev   (development — auto-restarts)
//              npm start     (production)
//
// Environment:
//   NODE_ENV=production  → set by Render/Railway automatically
//   NODE_ENV=development → local (default)
// ================================================================

'use strict';

require('dotenv').config();

const express      = require('express');
const path         = require('path');
const session      = require('express-session');
const pgSession    = require('connect-pg-simple')(session);
const cors         = require('cors');
const { pool, initSchema } = require('./db');

// ── Route handlers ─────────────────────────────────────────────
const authRoutes    = require('./routes/auth');
const verifyRoutes  = require('./routes/verify');
const adminRoutes   = require('./routes/admin');
const ticketRoutes  = require('./routes/tickets');

const app        = express();
const PORT       = process.env.PORT || 3000;
const IS_PROD    = process.env.NODE_ENV === 'production';

// Trust the first proxy (required on Render, Railway, Heroku, etc.)
// so that secure cookies work behind HTTPS termination
if (IS_PROD) app.set('trust proxy', 1);

// ══════════════════════════════════════════════════════════════
// MIDDLEWARE
// ══════════════════════════════════════════════════════════════

// Parse JSON bodies
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// CORS (allow front-end origin)
app.use(cors({
  origin:      process.env.FRONTEND_URL || `http://localhost:${PORT}`,
  credentials: true,
}));

// Session — stored in PostgreSQL via connect-pg-simple
app.use(session({
  store: new pgSession({
    pool,
    tableName: 'session',
    createTableIfMissing: true,
  }),
  name:              'hanghub.sid',
  secret:            process.env.SESSION_SECRET || 'dev-secret-change-me',
  resave:            false,
  saveUninitialized: false,
  cookie: {
    maxAge:   7 * 24 * 60 * 60 * 1000, // 7 days
    httpOnly: true,
    sameSite: IS_PROD ? 'none' : 'lax',  // 'none' required for cross-site on prod
    secure:   IS_PROD,                   // HTTPS only in production
  },
}));

// ══════════════════════════════════════════════════════════════
// SERVE STATIC FRONT-END FILES
// The HTML/CSS/JS files live one directory up from server/
// ══════════════════════════════════════════════════════════════
const frontendDir = path.join(__dirname, '..');
app.use(express.static(frontendDir));

// ══════════════════════════════════════════════════════════════
// API ROUTES
// ══════════════════════════════════════════════════════════════
app.use('/api',          authRoutes);
app.use('/api/verify',   verifyRoutes);
app.use('/api/admin',    adminRoutes);
app.use('/api/ticket',   ticketRoutes);

// ── Health check ───────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// ── Catch-all: serve index.html for unknown routes ─────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(frontendDir, 'index.html'));
});

// ══════════════════════════════════════════════════════════════
// START SERVER
// ══════════════════════════════════════════════════════════════
async function start() {
  try {
    // Initialise DB schema (creates tables if missing)
    await initSchema();

    app.listen(PORT, () => {
      console.log('');
      console.log('  ██╗  ██╗ █████╗ ███╗   ██╗ ██████╗ ██╗  ██╗██╗   ██╗██████╗ ');
      console.log('  ██║  ██║██╔══██╗████╗  ██║██╔════╝ ██║  ██║██║   ██║██╔══██╗');
      console.log('  ███████║███████║██╔██╗ ██║██║  ███╗███████║██║   ██║██████╔╝');
      console.log('  ██╔══██║██╔══██║██║╚██╗██║██║   ██║██╔══██║██║   ██║██╔══██╗');
      console.log('  ██║  ██║██║  ██║██║ ╚████║╚██████╔╝██║  ██║╚██████╔╝██████╔╝');
      console.log('  ╚═╝  ╚═╝╚═╝  ╚═╝╚═╝  ╚═══╝ ╚═════╝ ╚═╝  ╚═╝ ╚═════╝ ╚═════╝ ');
      console.log('');
      console.log(`  🚀  Server running at http://localhost:${PORT}`);
      console.log(`  🏠  Home          →  http://localhost:${PORT}/home.html`);
      console.log(`  🔑  Admin panel   →  http://localhost:${PORT}/admin.html`);
      console.log(`  ❤️   Health check  →  http://localhost:${PORT}/api/health`);
      console.log('');
    });
  } catch (err) {
    console.error('❌  Failed to start server:', err.message);
    process.exit(1);
  }
}

start();
