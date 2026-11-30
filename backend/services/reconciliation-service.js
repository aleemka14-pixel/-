import { collection, doc, getDoc, updateDoc, setDoc, getDocs, query, where } from 'firebase/firestore';
import { logSecurityEvent } from '../utils/security-logger.js';

/**
 * Transaction Reconciliation & Balance Audit Service
 * Periodically or on-demand audits user wallet integrity by verifying:
 * Deposits + Game Wins - Game Losses - Completed Withdrawals = User Balance
 */

export async function reconcileUserWallet(db, userId) {
  if (!db || !userId) {
    return { success: false, error: 'Missing database reference or userId.' };
  }

  const now = Date.now();

  try {
    // 1. Fetch User and Player records
    const userRef = doc(db, 'users', userId);
    const playerRef = doc(db, 'players', userId);

    const [uSnap, pSnap] = await Promise.all([
      getDoc(userRef),
      getDoc(playerRef)
    ]);

    if (!uSnap.exists() && !pSnap.exists()) {
      return { success: false, error: `User '${userId}' not found.` };
    }

    const uData = uSnap.exists() ? uSnap.data() : {};
    const pData = pSnap.exists() ? pSnap.data() : {};

    const actualBalance = Number(uData.walletBalance ?? uData.balance ?? pData.balance ?? 0);

    // 2. Fetch all completed financial transactions for user
    const depositsRef = collection(db, 'deposits');
    const withdrawalsRef = collection(db, 'withdrawals');
    const txnsRef = collection(db, 'transactions');

    const [depSnap, wdSnap, txnSnap] = await Promise.all([
      getDocs(query(depositsRef, where('userId', '==', userId))),
      getDocs(query(withdrawalsRef, where('userId', '==', userId))),
      getDocs(query(txnsRef, where('userId', '==', userId)))
    ]);

    let totalDeposits = 0;
    let totalWithdrawals = 0;
    let totalGameWins = 0;
    let totalGameLosses = 0;
    let otherCredits = 0;
    let otherDebits = 0;

    const seenTxIds = new Set();
    let duplicateDetected = false;

    // Sum Deposits
    depSnap.forEach((d) => {
      const dep = d.data();
      if (seenTxIds.has(d.id)) duplicateDetected = true;
      seenTxIds.add(d.id);

      if (dep.status === 'completed' || dep.status === 'confirmed') {
        totalDeposits += Number(dep.amount || 0);
      }
    });

    // Sum Withdrawals
    wdSnap.forEach((w) => {
      const wd = w.data();
      if (seenTxIds.has(w.id)) duplicateDetected = true;
      seenTxIds.add(w.id);

      // Include pending/processing/completed as debited from balance
      if (['completed', 'processing', 'pending', 'approved'].includes((wd.status || '').toLowerCase())) {
        totalWithdrawals += Number(wd.amount || 0);
      }
    });

    // Sum Game & General Transactions
    txnSnap.forEach((t) => {
      const tx = t.data();
      const txType = (tx.type || '').toLowerCase();
      const txAmount = Number(tx.amount || 0);

      if (txType === 'game_win' || txType === 'win') {
        totalGameWins += txAmount;
      } else if (txType === 'game_loss' || txType === 'loss' || txType === 'bet') {
        totalGameLosses += txAmount;
      } else if (txType === 'bonus' || txType === 'credit') {
        otherCredits += txAmount;
      } else if (txType === 'debit' || txType === 'fee') {
        otherDebits += txAmount;
      }
    });

    // Expected Balance Formula:
    // Deposits + Game Wins + Other Credits - Game Losses - Withdrawals - Other Debits
    const expectedBalance = totalDeposits + totalGameWins + otherCredits - totalGameLosses - totalWithdrawals - otherDebits;
    const mismatchAmount = Math.abs(actualBalance - expectedBalance);

    // Mismatch threshold: $0.05 tolerance for floating-point math
    const hasMismatch = mismatchAmount > 0.05;
    const isNegative = actualBalance < 0;

    const auditResult = {
      userId,
      actualBalance,
      expectedBalance,
      mismatchAmount,
      isNegative,
      hasMismatch,
      duplicateDetected,
      breakdown: {
        totalDeposits,
        totalWithdrawals,
        totalGameWins,
        totalGameLosses,
        otherCredits,
        otherDebits
      },
      reconciledAt: now
    };

    // 3. Handle Anomaly / Discrepancy
    if (isNegative || hasMismatch || duplicateDetected) {
      console.error(`[Reconciliation ALERT] Wallet anomaly detected for user '${userId}':`, auditResult);

      // Action 1: Freeze account withdrawals
      if (uSnap.exists()) {
        await updateDoc(userRef, {
          withdrawalLocked: true,
          frozen: true,
          lockReason: `Reconciliation Anomaly: actual=${actualBalance.toFixed(2)}, expected=${expectedBalance.toFixed(2)}`,
          updatedAt: now
        });
      }
      if (pSnap.exists()) {
        await updateDoc(playerRef, {
          withdrawalLocked: true,
          updatedAt: now
        });
      }

      // Action 2: Trigger System Alert in Firestore
      const alertId = `ALT-RECON-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
      const alertRef = doc(db, 'system_alerts', alertId);

      await setDoc(alertRef, {
        id: alertId,
        type: isNegative ? 'NEGATIVE_BALANCE' : 'BALANCE_MISMATCH',
        severity: 'HIGH',
        userId,
        actualBalance,
        expectedBalance,
        mismatchAmount,
        duplicateDetected,
        status: 'OPEN',
        createdAt: now,
        details: auditResult
      });

      // Action 3: Log Security Event
      await logSecurityEvent(db, {
        type: 'WALLET_RECONCILIATION_MISMATCH',
        userId,
        message: `Wallet mismatch detected. User frozen. Actual=${actualBalance}, Expected=${expectedBalance}`,
        severity: 'critical'
      });

      return {
        success: false,
        flagged: true,
        actionTaken: 'FREEZE_WITHDRAWALS_AND_ALERT',
        auditResult
      };
    }

    return {
      success: true,
      flagged: false,
      auditResult
    };

  } catch (err) {
    console.error(`[Reconciliation Service Error] Failed for user '${userId}':`, err.message);
    return {
      success: false,
      error: err.message
    };
  }
}

/**
 * Audits all active user accounts in system
 */
export async function reconcileAllWallets(db, limitCount = 50) {
  if (!db) return { success: false, error: 'Database required.' };

  try {
    const usersRef = collection(db, 'users');
    const uSnap = await getDocs(usersRef);

    const results = [];
    let flaggedCount = 0;

    for (const uDoc of uSnap.docs) {
      const res = await reconcileUserWallet(db, uDoc.id);
      results.push(res);
      if (res.flagged) flaggedCount++;
    }

    return {
      success: true,
      auditedUsersCount: uSnap.docs.length,
      flaggedCount,
      results
    };
  } catch (err) {
    console.error('[Reconciliation Service] Error running batch audit:', err.message);
    return { success: false, error: err.message };
  }
}

export default {
  reconcileUserWallet,
  reconcileAllWallets
};
