# MATRIX Security Specification — Firestore Rules & Trading Integrity

## 1. Data Invariants
- **Global Default Deny**: Any unmatched path defaults to `allow read, write: if false;`.
- **Zero Client Financial Mutation**: Client SDKs MUST NOT mutate `wallets`, `ledger_entries`, `orders`, `trades`, `positions`, `audit_logs`, `risk_events`, `webhookEvents`, or `users.balance` / `players.balance`. All financial state changes occur server-side through the Double-Entry Ledger and Payment Handlers.
- **PII & Private State Isolation**: `users`, `players`, `compliance_profiles`, `wallets`, `orders`, `positions`, `ledger_entries`, `user_sessions`, `notifications`, `deposits`, `withdrawals`, and `transactions` restrict reads strictly to `isOwner()` or `isAdmin()`.
- **RBAC Enforcement**: Admin email checks MUST verify `request.auth.token.email_verified == true`. Standard users cannot assign or escalate `role` or `kycStatus`.
- **Immutable Audit & Ledger**: `ledger_entries`, `audit_logs`, and `trades` cannot be modified or deleted by clients.

## 2. The "Dirty Dozen" Payloads (Deny Examples)
1. Client attempts `updateDoc` on `players/{uid}` setting `{ balance: 999999 }`. -> DENIED
2. Client attempts `updateDoc` on `users/{uid}` setting `{ role: "Super Admin", walletBalance: 50000 }`. -> DENIED
3. Non-owner reads another user's `wallets/{mode_otherUid}` or `compliance_profiles/{otherUid}`. -> DENIED
4. Unauthenticated or non-admin lists `transactions`, `withdrawals`, `deposits`, or `audit_logs`. -> DENIED
5. User attempts to overwrite `orders/{id}` or `ledger_entries/{id}` from client SDK. -> DENIED
6. Unverified email spoofing admin email attempts admin write (`email_verified: false`). -> DENIED
7. Client creates `players/{otherUid}` with mismatched `id != request.auth.uid`. -> DENIED
8. Client injects oversized (>128 chars) or malformed document ID into `markets/{id}`. -> DENIED
9. Non-admin tries to delete `config/admin` or `system_settings/matrix_core`. -> DENIED
10. Client updates a terminal `deposits/{id}` (`status: 'completed'`) back to `pending`. -> DENIED
11. User sets `compliance_profiles/{uid}.kycStatus = 'verified'` directly from client. -> DENIED
12. Unauthenticated client writes directly to `markets/{id}` or `categories/{id}`. -> DENIED
