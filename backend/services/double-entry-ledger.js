import crypto from 'node:crypto';
import { matrixStore, storeMutex } from '../database/matrix-store.js';

/**
 * MATRIX DOUBLE-ENTRY FINANCIAL LEDGER SERVICE
 *
 * Guarantees:
 * - Immutable ledger entries with debitAccount / creditAccount
 * - Unique transaction IDs & idempotency key deduplication
 * - Atomic per-user balance mutations via storeMutex
 * - Strict separation between "demo" and "production" wallets
 * - Available, Locked (reserved for open orders), and Pending (unsettled deposits/withdrawals) balances
 */

const VALID_MODES = ['demo', 'production'];

function normalizeMode(mode) {
  return mode === 'production' ? 'production' : 'demo';
}

function walletKey(userId, mode = 'demo') {
  return `${normalizeMode(mode)}:${userId}`;
}

export function getOrCreateWallet(userId, mode = 'demo') {
  const m = normalizeMode(mode);
  const key = walletKey(userId, m);
  let wallet = matrixStore.wallets.get(key);
  if (!wallet) {
    const initialAvailable = m === 'demo' ? 2500.0 : 0.0;
    wallet = {
      id: key,
      userId,
      mode: m,
      currency: 'USD',
      availableBalance: initialAvailable,
      lockedBalance: 0,
      pendingBalance: 0,
      totalDeposited: m === 'demo' ? 2500.0 : 0,
      totalWithdrawn: 0,
      totalFeesPaid: 0,
      realizedPnl: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    matrixStore.wallets.set(key, wallet);
    matrixStore.persistDoc('wallets', key, wallet);
  }
  return wallet;
}

function roundMoney(val) {
  return Math.round((Number(val) + Number.EPSILON) * 10000) / 10000;
}

/**
 * Records an immutable double-entry ledger row and updates wallet atomically.
 * Must be called inside storeMutex.runExclusive(`wallet:${mode}:${userId}`, ...)
 */
function recordDoubleEntry({
  userId,
  mode,
  entryType,
  debitAccount,
  creditAccount,
  amount,
  availableDelta = 0,
  lockedDelta = 0,
  pendingDelta = 0,
  feeDelta = 0,
  pnlDelta = 0,
  referenceId = '',
  idempotencyKey = null,
  description = '',
  metadata = {},
}) {
  const m = normalizeMode(mode);
  const numAmount = roundMoney(amount);
  if (!Number.isFinite(numAmount) || numAmount < 0) {
    throw new Error(`Invalid ledger amount: ${amount}`);
  }

  if (idempotencyKey) {
    const scopedIdem = `${m}:${userId}:${idempotencyKey}`;
    if (matrixStore.processedIdempotencyKeys.has(scopedIdem)) {
      const existing = matrixStore.ledgerEntries.find(
        (e) => e.idempotencyKey === scopedIdem
      );
      return { duplicate: true, entry: existing, wallet: getOrCreateWallet(userId, m) };
    }
  }

  const wallet = getOrCreateWallet(userId, m);
  const nextAvailable = roundMoney(wallet.availableBalance + availableDelta);
  const nextLocked = roundMoney(wallet.lockedBalance + lockedDelta);
  const nextPending = roundMoney(wallet.pendingBalance + pendingDelta);

  if (nextAvailable < -0.0001) {
    throw new Error(
      `Insufficient available balance in ${m} wallet. Available: $${wallet.availableBalance.toFixed(2)}, required: $${Math.abs(availableDelta).toFixed(2)}`
    );
  }
  if (nextLocked < -0.0001) {
    throw new Error(
      `Insufficient locked balance in ${m} wallet. Locked: $${wallet.lockedBalance.toFixed(2)}`
    );
  }
  if (nextPending < -0.0001) {
    throw new Error(`Insufficient pending balance in ${m} wallet.`);
  }

  const balanceBefore = {
    available: wallet.availableBalance,
    locked: wallet.lockedBalance,
    pending: wallet.pendingBalance,
  };

  wallet.availableBalance = Math.max(0, nextAvailable);
  wallet.lockedBalance = Math.max(0, nextLocked);
  wallet.pendingBalance = Math.max(0, nextPending);
  wallet.totalFeesPaid = roundMoney(wallet.totalFeesPaid + feeDelta);
  wallet.realizedPnl = roundMoney(wallet.realizedPnl + pnlDelta);

  if (entryType === 'deposit_confirmed') {
    wallet.totalDeposited = roundMoney(wallet.totalDeposited + numAmount);
  } else if (entryType === 'withdrawal_completed') {
    wallet.totalWithdrawn = roundMoney(wallet.totalWithdrawn + numAmount);
  }
  wallet.updatedAt = Date.now();

  const txId = `LDG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const scopedIdem = idempotencyKey ? `${m}:${userId}:${idempotencyKey}` : null;
  if (scopedIdem) {
    matrixStore.processedIdempotencyKeys.add(scopedIdem);
  }

  const entry = {
    id: txId,
    transactionId: txId,
    userId,
    mode: m,
    entryType,
    debitAccount,
    creditAccount,
    amount: numAmount,
    balanceBefore,
    balanceAfter: {
      available: wallet.availableBalance,
      locked: wallet.lockedBalance,
      pending: wallet.pendingBalance,
    },
    referenceId,
    idempotencyKey: scopedIdem,
    description,
    metadata,
    timestamp: Date.now(),
    createdAt: new Date().toISOString(),
  };

  matrixStore.ledgerEntries.unshift(entry);
  if (matrixStore.ledgerEntries.length > 5000) matrixStore.ledgerEntries.length = 5000;

  matrixStore.persistDoc('wallets', wallet.id, wallet);
  matrixStore.persistDoc('ledger_entries', entry.id, entry);

  return { duplicate: false, entry, wallet };
}

export const doubleEntryLedger = {
  getWallet(userId, mode = 'demo') {
    return getOrCreateWallet(userId, mode);
  },

  async reserveFunds({ userId, mode = 'demo', amount, referenceId, idempotencyKey = null, description = 'Order margin reservation' }) {
    const m = normalizeMode(mode);
    return storeMutex.runExclusive(`wallet:${m}:${userId}`, () =>
      recordDoubleEntry({
        userId,
        mode: m,
        entryType: 'trade_reserve',
        debitAccount: `user:${userId}:available`,
        creditAccount: `user:${userId}:locked`,
        amount,
        availableDelta: -amount,
        lockedDelta: amount,
        referenceId,
        idempotencyKey,
        description,
      })
    );
  },

  async releaseFunds({ userId, mode = 'demo', amount, referenceId, idempotencyKey = null, description = 'Order margin release' }) {
    const m = normalizeMode(mode);
    return storeMutex.runExclusive(`wallet:${m}:${userId}`, () =>
      recordDoubleEntry({
        userId,
        mode: m,
        entryType: 'trade_release',
        debitAccount: `user:${userId}:locked`,
        creditAccount: `user:${userId}:available`,
        amount,
        availableDelta: amount,
        lockedDelta: -amount,
        referenceId,
        idempotencyKey,
        description,
      })
    );
  },

  async debitImmediateTrade({ userId, mode = 'demo', principal, fee = 0, fromLocked = false, referenceId, idempotencyKey = null, description = 'Order execution fill' }) {
    const m = normalizeMode(mode);
    const total = roundMoney(principal + fee);
    return storeMutex.runExclusive(`wallet:${m}:${userId}`, () =>
      recordDoubleEntry({
        userId,
        mode: m,
        entryType: 'trade_fill',
        debitAccount: fromLocked ? `user:${userId}:locked` : `user:${userId}:available`,
        creditAccount: 'matrix:clearing_escrow',
        amount: total,
        availableDelta: fromLocked ? 0 : -total,
        lockedDelta: fromLocked ? -total : 0,
        feeDelta: fee,
        referenceId,
        idempotencyKey,
        description,
        metadata: { principal, fee },
      })
    );
  },

  async creditTradeProceeds({ userId, mode = 'demo', grossProceeds, fee = 0, realizedPnl = 0, referenceId, idempotencyKey = null, description = 'Position sell proceeds' }) {
    const m = normalizeMode(mode);
    const net = roundMoney(Math.max(0, grossProceeds - fee));
    return storeMutex.runExclusive(`wallet:${m}:${userId}`, () =>
      recordDoubleEntry({
        userId,
        mode: m,
        entryType: 'trade_sell_proceeds',
        debitAccount: 'matrix:clearing_escrow',
        creditAccount: `user:${userId}:available`,
        amount: net,
        availableDelta: net,
        feeDelta: fee,
        pnlDelta: realizedPnl,
        referenceId,
        idempotencyKey,
        description,
        metadata: { grossProceeds, fee, realizedPnl },
      })
    );
  },

  async creditSettlement({ userId, mode = 'demo', amount, realizedPnl = 0, referenceId, idempotencyKey = null, description = 'Market settlement payout' }) {
    const m = normalizeMode(mode);
    return storeMutex.runExclusive(`wallet:${m}:${userId}`, () =>
      recordDoubleEntry({
        userId,
        mode: m,
        entryType: 'settlement_payout',
        debitAccount: 'matrix:clearing_escrow',
        creditAccount: `user:${userId}:available`,
        amount,
        availableDelta: amount,
        pnlDelta: realizedPnl,
        referenceId,
        idempotencyKey,
        description,
      })
    );
  },

  async creditDeposit({ userId, mode = 'production', amount, referenceId, idempotencyKey = null, description = 'Verified deposit credit' }) {
    const m = normalizeMode(mode);
    return storeMutex.runExclusive(`wallet:${m}:${userId}`, () =>
      recordDoubleEntry({
        userId,
        mode: m,
        entryType: 'deposit_confirmed',
        debitAccount: 'matrix:payment_settlement',
        creditAccount: `user:${userId}:available`,
        amount,
        availableDelta: amount,
        referenceId,
        idempotencyKey,
        description,
      })
    );
  },

  async adminAdjustBalance({ userId, mode = 'demo', delta, adminId, reason, idempotencyKey = null }) {
    const m = normalizeMode(mode);
    const numDelta = roundMoney(delta);
    if (!Number.isFinite(numDelta) || numDelta === 0) {
      throw new Error('Adjustment delta must be a non-zero number.');
    }
    return storeMutex.runExclusive(`wallet:${m}:${userId}`, () => {
      const res = recordDoubleEntry({
        userId,
        mode: m,
        entryType: 'adjustment',
        debitAccount: numDelta > 0 ? 'matrix:treasury_adjustment' : `user:${userId}:available`,
        creditAccount: numDelta > 0 ? `user:${userId}:available` : 'matrix:treasury_adjustment',
        amount: Math.abs(numDelta),
        availableDelta: numDelta,
        referenceId: `adj_${Date.now()}`,
        idempotencyKey,
        description: `Admin adjustment: ${reason || 'Operational correction'}`,
        metadata: { adminId, reason, delta: numDelta },
      });
      matrixStore.addAuditLog({
        actorId: adminId,
        actorRole: 'Admin',
        action: 'wallet_balance_adjustment',
        module: 'ledger',
        targetId: userId,
        before: res.entry.balanceBefore,
        after: res.entry.balanceAfter,
        metadata: { mode: m, delta: numDelta, reason, ledgerId: res.entry.id },
      });
      return res;
    });
  },

  reconcileWallet(userId, mode = 'demo') {
    const m = normalizeMode(mode);
    const wallet = getOrCreateWallet(userId, m);
    const entries = matrixStore.ledgerEntries.filter((e) => e.userId === userId && e.mode === m);
    let computedCredits = m === 'demo' ? 2500.0 : 0;
    let computedDebits = 0;

    for (const e of entries) {
      if (e.creditAccount === `user:${userId}:available`) {
        computedCredits += e.amount;
      }
      if (e.debitAccount === `user:${userId}:available`) {
        computedDebits += e.amount;
      }
    }
    const expectedAvailable = roundMoney(computedCredits - computedDebits);
    const discrepancy = roundMoney(wallet.availableBalance - expectedAvailable);
    return {
      userId,
      mode: m,
      actualAvailable: wallet.availableBalance,
      expectedAvailable,
      lockedBalance: wallet.lockedBalance,
      pendingBalance: wallet.pendingBalance,
      discrepancy,
      reconciled: Math.abs(discrepancy) < 0.01,
      entryCount: entries.length,
    };
  },

  getUserLedger(userId, mode = null, limit = 100) {
    return matrixStore.ledgerEntries
      .filter((e) => e.userId === userId && (!mode || e.mode === normalizeMode(mode)))
      .slice(0, limit);
  },
};
