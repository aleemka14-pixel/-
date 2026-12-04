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
      totalDeposited: 0,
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

function computeLedgerRequestHash({
  userId,
  mode,
  entryType,
  debitAccount,
  creditAccount,
  amount,
  availableDelta,
  lockedDelta,
  pendingDelta,
  feeDelta,
  pnlDelta,
  referenceId,
}) {
  const payload = [
    String(userId || ''),
    String(mode || ''),
    String(entryType || ''),
    String(debitAccount || '').trim(),
    String(creditAccount || '').trim(),
    roundMoney(amount),
    roundMoney(availableDelta),
    roundMoney(lockedDelta),
    roundMoney(pendingDelta),
    roundMoney(feeDelta),
    roundMoney(pnlDelta),
    String(referenceId || ''),
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}

function buildBalancedPostings({ entryType, debitAccount, creditAccount, amount, feeDelta }) {
  const cleanDebit = String(debitAccount || '').trim();
  const cleanCredit = String(creditAccount || '').trim();
  const numAmount = roundMoney(amount);
  const fee = roundMoney(feeDelta);

  if (!cleanDebit || !cleanCredit || cleanDebit === cleanCredit) {
    throw new Error(`Invalid double-entry accounts: debit='${cleanDebit}', credit='${cleanCredit}'`);
  }
  if (fee < 0) {
    throw new Error(`Invalid negative fee delta: ${fee}`);
  }

  let postings = [];
  if (entryType === 'trade_fill' && fee > 0) {
    const principal = roundMoney(numAmount - fee);
    if (principal < -0.0001) {
      throw new Error(`Fee (${fee}) cannot exceed trade_fill debit total (${numAmount}).`);
    }
    postings.push({ accountCode: cleanDebit, direction: 'DEBIT', amount: numAmount });
    if (principal > 0) {
      postings.push({ accountCode: cleanCredit, direction: 'CREDIT', amount: principal });
    }
    postings.push({ accountCode: 'matrix:fee_revenue', direction: 'CREDIT', amount: fee });
  } else if (entryType === 'trade_sell_proceeds' && fee > 0) {
    const gross = roundMoney(numAmount + fee);
    postings.push({ accountCode: cleanDebit, direction: 'DEBIT', amount: gross });
    if (numAmount > 0) {
      postings.push({ accountCode: cleanCredit, direction: 'CREDIT', amount: numAmount });
    }
    postings.push({ accountCode: 'matrix:fee_revenue', direction: 'CREDIT', amount: fee });
  } else {
    postings.push({ accountCode: cleanDebit, direction: 'DEBIT', amount: numAmount });
    postings.push({ accountCode: cleanCredit, direction: 'CREDIT', amount: numAmount });
  }

  const totalDebits = roundMoney(
    postings.filter((p) => p.direction === 'DEBIT').reduce((s, p) => s + p.amount, 0)
  );
  const totalCredits = roundMoney(
    postings.filter((p) => p.direction === 'CREDIT').reduce((s, p) => s + p.amount, 0)
  );
  if (Math.abs(totalDebits - totalCredits) > 0.0001 || totalDebits <= 0) {
    throw new Error(`Double-entry journal unbalanced: debits=${totalDebits}, credits=${totalCredits}`);
  }

  return { postings, totalDebits, totalCredits };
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
  const availDelta = roundMoney(availableDelta);
  const lockDelta = roundMoney(lockedDelta);
  const pendDelta = roundMoney(pendingDelta);
  const fDelta = roundMoney(feeDelta);
  const pDelta = roundMoney(pnlDelta);

  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    throw new Error(`Invalid ledger amount: ${amount}`);
  }

  const cleanDebit = String(debitAccount || '').trim();
  const cleanCredit = String(creditAccount || '').trim();
  const requestHash = computeLedgerRequestHash({
    userId,
    mode: m,
    entryType,
    debitAccount: cleanDebit,
    creditAccount: cleanCredit,
    amount: numAmount,
    availableDelta: availDelta,
    lockedDelta: lockDelta,
    pendingDelta: pendDelta,
    feeDelta: fDelta,
    pnlDelta: pDelta,
    referenceId,
  });

  const scopedIdem = idempotencyKey ? `${m}:${userId}:${idempotencyKey}` : null;
  if (scopedIdem && matrixStore.processedIdempotencyKeys.has(scopedIdem)) {
    const existing = matrixStore.ledgerEntries.find((e) => e.idempotencyKey === scopedIdem);
    if (
      !existing ||
      existing.requestHash !== requestHash ||
      existing.entryType !== entryType ||
      existing.debitAccount !== cleanDebit ||
      existing.creditAccount !== cleanCredit ||
      roundMoney(existing.amount) !== numAmount ||
      String(existing.referenceId || '') !== String(referenceId || '')
    ) {
      const err = new Error(
        `Idempotency key conflict (${idempotencyKey}): original transaction parameters do not match replayed request.`
      );
      err.statusCode = 409;
      err.code = 'IDEMPOTENCY_CONFLICT';
      throw err;
    }
    return { duplicate: true, entry: existing, wallet: getOrCreateWallet(userId, m) };
  }

  const { postings, totalDebits, totalCredits } = buildBalancedPostings({
    entryType,
    debitAccount: cleanDebit,
    creditAccount: cleanCredit,
    amount: numAmount,
    feeDelta: fDelta,
  });

  // Verify posting legs strictly reconcile to requested wallet bucket deltas
  const acctAvail = `user:${userId}:available`;
  const acctLocked = `user:${userId}:locked`;
  const acctPending = `user:${userId}:pending`;
  let postAvail = 0;
  let postLocked = 0;
  let postPending = 0;
  for (const leg of postings) {
    const signed = leg.direction === 'CREDIT' ? leg.amount : -leg.amount;
    if (leg.accountCode === acctAvail) postAvail = roundMoney(postAvail + signed);
    else if (leg.accountCode === acctLocked) postLocked = roundMoney(postLocked + signed);
    else if (leg.accountCode === acctPending) postPending = roundMoney(postPending + signed);
  }
  if (
    Math.abs(postAvail - availDelta) > 0.0001 ||
    Math.abs(postLocked - lockDelta) > 0.0001 ||
    Math.abs(postPending - pendDelta) > 0.0001
  ) {
    throw new Error(
      `Accounting validation failed for ${entryType}: posting deltas (${postAvail}, ${postLocked}, ${postPending}) do not match requested deltas (${availDelta}, ${lockDelta}, ${pendDelta}).`
    );
  }

  const wallet = getOrCreateWallet(userId, m);
  const nextAvailable = roundMoney(wallet.availableBalance + availDelta);
  const nextLocked = roundMoney(wallet.lockedBalance + lockDelta);
  const nextPending = roundMoney(wallet.pendingBalance + pendDelta);

  if (nextAvailable < -0.0001) {
    throw new Error(
      `Insufficient available balance in ${m} wallet. Available: $${wallet.availableBalance.toFixed(2)}, required: $${Math.abs(availDelta).toFixed(2)}`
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
  wallet.totalFeesPaid = roundMoney(wallet.totalFeesPaid + fDelta);
  wallet.realizedPnl = roundMoney(wallet.realizedPnl + pDelta);

  if (entryType === 'deposit_confirmed') {
    wallet.totalDeposited = roundMoney(wallet.totalDeposited + numAmount);
  } else if (entryType === 'withdrawal_completed') {
    wallet.totalWithdrawn = roundMoney(wallet.totalWithdrawn + numAmount);
  }
  wallet.updatedAt = Date.now();

  const txId = `LDG-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  if (scopedIdem) {
    matrixStore.processedIdempotencyKeys.add(scopedIdem);
  }

  const entry = {
    id: txId,
    transactionId: txId,
    userId,
    mode: m,
    entryType,
    debitAccount: cleanDebit,
    creditAccount: cleanCredit,
    amount: numAmount,
    totalDebits,
    totalCredits,
    postings,
    requestHash,
    balanceBefore,
    balanceAfter: {
      available: wallet.availableBalance,
      locked: wallet.lockedBalance,
      pending: wallet.pendingBalance,
    },
    referenceId: String(referenceId || ''),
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
    let computedAvail = m === 'demo' ? 2500.0 : 0;
    let computedLocked = 0;
    let computedPending = 0;
    let unbalancedCount = 0;

    const acctAvail = `user:${userId}:available`;
    const acctLocked = `user:${userId}:locked`;
    const acctPending = `user:${userId}:pending`;

    for (const e of entries) {
      if (Array.isArray(e.postings) && e.postings.length > 0) {
        const debSum = roundMoney(e.postings.filter((p) => p.direction === 'DEBIT').reduce((s, p) => s + p.amount, 0));
        const credSum = roundMoney(e.postings.filter((p) => p.direction === 'CREDIT').reduce((s, p) => s + p.amount, 0));
        if (Math.abs(debSum - credSum) > 0.0001) {
          unbalancedCount += 1;
        }
        for (const p of e.postings) {
          const signed = p.direction === 'CREDIT' ? p.amount : -p.amount;
          if (p.accountCode === acctAvail) computedAvail = roundMoney(computedAvail + signed);
          else if (p.accountCode === acctLocked) computedLocked = roundMoney(computedLocked + signed);
          else if (p.accountCode === acctPending) computedPending = roundMoney(computedPending + signed);
        }
      } else {
        if (e.creditAccount === acctAvail) computedAvail = roundMoney(computedAvail + e.amount);
        if (e.debitAccount === acctAvail) computedAvail = roundMoney(computedAvail - e.amount);
        if (e.creditAccount === acctLocked) computedLocked = roundMoney(computedLocked + e.amount);
        if (e.debitAccount === acctLocked) computedLocked = roundMoney(computedLocked - e.amount);
        if (e.creditAccount === acctPending) computedPending = roundMoney(computedPending + e.amount);
        if (e.debitAccount === acctPending) computedPending = roundMoney(computedPending - e.amount);
      }
    }

    const availDisc = roundMoney(wallet.availableBalance - computedAvail);
    const lockedDisc = roundMoney(wallet.lockedBalance - computedLocked);
    const pendingDisc = roundMoney(wallet.pendingBalance - computedPending);
    const discrepancy = roundMoney(Math.abs(availDisc) + Math.abs(lockedDisc) + Math.abs(pendingDisc));

    return {
      userId,
      mode: m,
      actualAvailable: wallet.availableBalance,
      expectedAvailable: computedAvail,
      lockedBalance: wallet.lockedBalance,
      expectedLocked: computedLocked,
      pendingBalance: wallet.pendingBalance,
      expectedPending: computedPending,
      unbalancedJournals: unbalancedCount,
      discrepancy,
      reconciled: Math.abs(availDisc) < 0.01 && Math.abs(lockedDisc) < 0.01 && Math.abs(pendingDisc) < 0.01 && unbalancedCount === 0,
      entryCount: entries.length,
    };
  },

  getUserLedger(userId, mode = null, limit = 100) {
    return matrixStore.ledgerEntries
      .filter((e) => e.userId === userId && (!mode || e.mode === normalizeMode(mode)))
      .slice(0, limit);
  },
};
