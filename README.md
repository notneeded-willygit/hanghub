# HangHub — Setup Guide

## Project Structure

```
hanghub/
├── index.html          ← Login page
├── signup.html         ← Create account
├── verify.html         ← Waiting for approval
├── home.html           ← Home feed (after login)
├── admin.html          ← Support approval panel
│
├── css/
│   ├── style.css       ← Global shared styles
│   ├── verify.css      ← Verify page styles
│   ├── home.css        ← Home page styles
│   └── admin.css       ← Admin panel styles
│
├── js/
│   ├── main.js         ← Login/signup forms → API calls
│   ├── verify.js       ← Countdown + polling
│   ├── home.js         ← Feed interactions
│   └── admin.js        ← Pending approvals + approve/reject
│
└── server/
    ├── server.js       ← Express entry point
    ├── db.js           ← PostgreSQL pool + schema init
    ├── package.json
    ├── .env.example    ← Copy to .env and fill in
    └── routes/
        ├── auth.js     ← /api/login, /api/signup, /api/logout
        ├── verify.js   ← /api/verify/status (polled by browser)
        └── admin.js    ← /api/admin/* (support panel)
```

---

## Login Flow (step by step)

```
User enters email + password
        │
        ▼
POST /api/login
  → Checks password against DB
  → Creates pending_login record (10-min expiry)
  → Returns { pendingId }
        │
        ▼
Browser redirects to verify.html?pending=<pendingId>
  → Countdown starts
  → Browser polls GET /api/verify/status?pending=<id> every 3s
        │
        ├── User receives code from 3rd party via email
        ├── User forwards code to support (WhatsApp/Telegram/etc.)
        │
        ▼
Support opens admin.html
  → Logs in with ADMIN_PASSWORD
  → Sees pending login with countdown
  → Clicks ✅ Approve
        │
        ▼
POST /api/admin/approve → sets status = 'approved'
        │
        ▼
Browser polling detects 'approved'
  → Session created automatically
  → Redirects to home.html  🎉
```

---

## 1. PostgreSQL Setup

Create the database (run in psql):

```sql
CREATE DATABASE hanghub;
```

That's it — the server auto-creates all tables on first start.

---

## 2. Server Setup

```bash
cd hanghub/server

# Install dependencies
npm install

# Copy env file and fill in your values
copy .env.example .env
```

Edit `.env`:
```
DB_HOST=localhost
DB_PORT=5432
DB_NAME=hanghub
DB_USER=postgres
DB_PASSWORD=<your postgres password>
SESSION_SECRET=<any long random string>
ADMIN_PASSWORD=<password for the support panel>
PORT=3000
```

---

## 3. Start the Server

```bash
# Development (auto-restarts on file changes)
npm run dev

# Production
npm start
```

Server starts at **http://localhost:3000**

---

## 4. Access Points

| Page | URL |
|---|---|
| Login | http://localhost:3000/index.html |
| Sign up | http://localhost:3000/signup.html |
| Verify | http://localhost:3000/verify.html |
| Home feed | http://localhost:3000/home.html |
| **Support panel** | http://localhost:3000/admin.html |

---

## 5. Admin Panel (Support Team)

1. Go to `http://localhost:3000/admin.html`
2. Enter `ADMIN_PASSWORD` from your `.env`
3. When a user tries to log in, they appear in the **Pending Login Requests** table with a live countdown
4. Click **✅ Approve** — the user's browser detects it within 3 seconds and redirects to home

The panel auto-refreshes every 5 seconds.

---

## Phase 2 Upgrade Notes (for later)

- [ ] Hash passwords with `bcrypt` before storing
- [ ] Add HTTPS (`app.set('trust proxy', 1)` + `secure: true` on cookie)
- [ ] Rate-limit login attempts (`express-rate-limit`)
- [ ] Add email notifications when a pending login is approved/rejected
