# Rumah Laundry — Deployment & Database Backup Guide

Because Express serves **both** the REST API (`/api/*`) and the responsive frontend (`/` and `/admin.html`) on the same origin, you only need **one Node.js web service** connected to your **Neon PostgreSQL** database.

---

## 1. Pre-Deployment Checklist

- [ ] Confirm `.gitignore` excludes `node_modules/`, `.env`, `backend/.env`, `.env.local`, and `.neon`. *(Already configured!)*
- [ ] Verify prototype service names, prices, and pickup fees inside the Admin Dashboard (**Services** tab) and check *Price & details verified by owner*.
- [ ] Rotate your `JWT_SECRET` for production using a fresh random value:
  ```powershell
  node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
  ```
- [ ] Never commit real database passwords, API keys, or `.env` files to GitHub.

---

## 2. Push to GitHub

From `c:\Users\Lenovo\Documents\LaundryGo_web`:

```powershell
git init
git status   # Confirm NO .env, .env.local, or node_modules appear!
git add .
git commit -m "Initial Rumah Laundry full-stack release"
git branch -M main
git remote add origin https://github.com/<YOUR_USERNAME>/<YOUR_REPO>.git
git push -u origin main
```

---

## 3. Deploy to Render (Recommended Free Tier)

1. Sign in at https://render.com and click **New → Blueprint** (or **New → Web Service** and connect your GitHub repo).
2. Because `render.yaml` is included, Render automatically configures:
   - **Build Command:** `npm --prefix backend install`
   - **Start Command:** `npm --prefix backend start`
   - **Health Check Path:** `/api/health`
3. Set these **Environment Variables** in the Render dashboard (never in code):
   - `NODE_ENV` = `production`
   - `COOKIE_SECURE` = `true`
   - `DATABASE_URL` = your Neon PostgreSQL connection string (prefer `sslmode=verify-full`)
   - `JWT_SECRET` = freshly generated 48-byte hex secret
   - `CLIENT_ORIGIN` = your deployed Render URL (e.g. `https://rumah-laundry.onrender.com`)
   - `DEFAULT_ESTIMATED_DAYS` = `3`
4. Click **Deploy**.
5. Once live, verify:
   - `https://<your-app>.onrender.com/api/health` → `{"status":"ok","database":"connected"}`
   - `https://<your-app>.onrender.com/` → Customer website
   - `https://<your-app>.onrender.com/admin.html` → Admin dashboard

> **Alternative hosts (Railway / Fly.io):** Use the exact same build/start commands (`npm --prefix backend install` and `npm --prefix backend start`) and the same environment variables above.

---

## 4. Database Migrations in Production

Your Neon project (`purple-flower-81400171`) already has all 12 tables and your seeded admin account. When deploying schema changes later:

```powershell
cd backend
npm.cmd run db:migrate
```

*(Never run `db:seed` blindly on production with placeholder passwords; `db:seed` uses `ON CONFLICT DO NOTHING` / existing-email checks so it is safe against duplicates.)*

---

## 5. Neon PostgreSQL Backup & Restore

### Option A: Neon Instant Restore / Branches (Fastest)
In the **Neon Console** (`https://console.neon.tech/app/projects/purple-flower-81400171/`):
- **Branches:** Create a backup branch before risky changes.
- **Snapshots / Restore:** Use Neon's built-in Point-in-Time Restore to recover accidentally deleted or modified rows.

### Option B: Manual SQL Dump (`pg_dump` / `psql`)
Export a full logical backup to a file:

```powershell
pg_dump "$env:DATABASE_URL" --no-owner --no-acl -f backup_rumah_laundry.sql
```

Restore to a fresh database:

```powershell
psql "$env:NEW_DATABASE_URL" -f backup_rumah_laundry.sql
```

> Store backup `.sql` files safely outside your public Git repository because they contain customer data.
