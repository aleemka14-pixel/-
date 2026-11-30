# MATRIX — Institutional Prediction Market Platform

MATRIX is a full-stack prediction market exchange and financial clearinghouse featuring binary YES/NO and multi-outcome event contracts, central limit order book matching, double-entry margin accounting, compliance & KYC controls, real-time WebSocket updates, and integrated fiat/crypto cash gateway operations.

---

## Key Architecture & Capabilities

- **Prediction Market Engine (`backend/services/market-engine.js`)**
  - Binary YES/NO and Multi-Outcome market formats across Categories (Politics, Crypto, Economics, Technology, Business, Sports, Entertainment, World).
  - Enforced 8-state lifecycle state machine (`Draft` → `Pending Approval` → `Open` → `Paused` → `Closed` → `Under Resolution` → `Resolved` / `Cancelled`).
  - Atomic resolution settlement ($1.00 winning share payout / $0.00 losing share) and full refund cancellation logic.

- **Authoritative Trading & Matching Engine (`backend/services/trading-engine.js`)**
  - Server-authoritative BUY/SELL pricing, fee calculation, and cost basis tracking.
  - Central Limit Order Book with price-time priority matching, partial fills, instant limit cancellation, and liquidity pool backstop.
  - Live unrealized and realized P&L tracking per user position.

- **Double-Entry Financial Ledger (`backend/services/double-entry-ledger.js`)**
  - Separated `demo` ($2,500 sandbox margin) and `production` custody wallets with `availableBalance`, `lockedBalance`, and `pendingBalance`.
  - Immutable `ledger_entries`, per-user/per-market async mutex serialization, idempotency enforcement, and mathematical wallet reconciliation.

- **External Exchange Provider Integration (`backend/providers/exchange-adapter.js`)**
  - Clean provider adapter abstraction distinguishing Native Matrix Execution (`Model A`) from External Exchange Provider Contracts (`Model B`).
  - Built-in rate limiting, exponential backoff retries, circuit breaker, health checks, and honest reporting when third-party credentials are not configured.

- **Payment Gateways (Preserved)**
  - Integrated SunPay UPI (`POST /api/create-deposit` & `POST /api/payment-webhook`) and NOWPayments Crypto (`POST /api/create-deposit` & `POST /api/webhook`) flows, plus withdrawal request management (`POST /api/create-withdrawal`).

- **Real-Time WebSocket Gateway (`backend/services/realtime-ws.js`)**
  - Attached directly to the Express HTTP server (`/ws`) for live order book, price, fill, notification, and announcement streaming, with automatic 15-second REST fallback polling.

- **Security, Compliance & RBAC (`backend/services/auth-rbac-service.js`, `backend/services/compliance-service.js`)**
  - Salted `crypto.scryptSync` + `timingSafeEqual` password hashing, HMAC-SHA256 signed session tokens held strictly in JS memory, MFA challenge support, email verification, password reset, and active session revocation.
  - Five-tier RBAC (`Super Admin`, `Admin`, `Moderator`, `Support Agent`, `Standard User`).
  - Jurisdiction geo-gating, KYC adapter workflow, and responsible trading limits (deposit/loss/exposure caps & self-exclusion).

---

## Local Development & Verification

1. **Install dependencies**
   ```bash
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and fill in your credentials. Never commit real secrets or API keys.

3. **Start the development server (port 3000 + WebSocket `/ws`)**
   ```bash
   npm run dev
   ```

4. **Run static type check, tests, ESLint security rules check, and production build**
   ```bash
   npm run lint
   npx eslint firestore.rules
   npm test
   npm run build
   ```

---

## Production Deployment Checklist

- Set `NODE_ENV=production` and configure a strong 64+ character `MATRIX_AUTH_SECRET` in your hosting environment.
- Configure `TRADING_MODE=production` only after configuring payment gateway webhooks (`PAYIN_API_SECRET`, `NOWPAYMENTS_IPN_SECRET`), KYC provider credentials, and verified Firestore security rules.
- If migrating server-side `firebase/firestore` persistence calls in `api/_handlers/*` under strict client-deny rules, attach a server service account (`firebase-admin`) in your Cloud project before deploying strict rules via Firebase CLI or AI Studio deployment.
- Configure automated daily backups and point-in-time recovery (PITR) on your Firestore database.
- Build and start the production Node server:
  ```bash
  npm run build
  npm start
  ```
