# Rumah Laundry Backend API

REST API built with **Node.js**, **Express.js**, and **Neon PostgreSQL (`pg`)**.

## Setup Steps

1. Install **Node.js LTS** (>= 18.18) from https://nodejs.org and restart your terminal.
2. Open a terminal inside `backend/`:
   ```powershell
   cd backend
   npm install
   ```
3. Copy `.env.example` to `.env` and fill in:
   - `DATABASE_URL` (from your Neon PostgreSQL console)
   - `JWT_SECRET` (generate with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`)
   - `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (for your initial owner/admin account)
4. Run the schema migration (creates all 12 tables and indexes):
   ```powershell
   npm run db:migrate
   ```
5. Seed the initial admin account and prototype services (`owner_verified = false`):
   ```powershell
   npm run db:seed
   ```
6. Start the development server:
   ```powershell
   npm run dev
   ```
7. Verify health: open `http://localhost:4000/api/health` → expect `{"status":"ok","database":"connected"}`.
