import { collection, query, where, getDocs, doc, getDoc } from 'firebase/firestore';

/**
 * Risk Engine for Withdrawal Operations
 * Evaluates risk score (0-100), checks daily limits, account age, suspicious activity,
 * wallet address history, and IP sharing.
 */

export const DEFAULT_RISK_CONFIG = {
  maxWithdrawalAmountPerDay: 5000.0,
  maxWithdrawalCountPerDay: 3,
  accountAgeReviewHours: 24,
  walletChangeLockHours: 24,
  highRiskThreshold: 70,
  mediumRiskThreshold: 40
};

/**
 * Loads dynamic risk & withdrawal limit config from Firestore
 */
export async function getRiskConfig(db) {
  try {
    if (db) {
      const configRef = doc(db, 'config', 'withdrawal_settings');
      const snap = await getDoc(configRef);
      if (snap.exists()) {
        const data = snap.data();
        return {
          maxWithdrawalAmountPerDay: Number(data.maxWithdrawalAmountPerDay || data.dailyWithdrawLimit || DEFAULT_RISK_CONFIG.maxWithdrawalAmountPerDay),
          maxWithdrawalCountPerDay: Number(data.maxWithdrawalCountPerDay || data.dailyCountLimit || DEFAULT_RISK_CONFIG.maxWithdrawalCountPerDay),
          accountAgeReviewHours: Number(data.accountAgeReviewHours || DEFAULT_RISK_CONFIG.accountAgeReviewHours),
          walletChangeLockHours: Number(data.walletChangeLockHours || DEFAULT_RISK_CONFIG.walletChangeLockHours),
          highRiskThreshold: Number(data.highRiskThreshold || DEFAULT_RISK_CONFIG.highRiskThreshold),
          mediumRiskThreshold: Number(data.mediumRiskThreshold || DEFAULT_RISK_CONFIG.mediumRiskThreshold)
        };
      }
    }
  } catch (err) {
    console.warn('[RiskEngine] Could not load dynamic risk config, using defaults:', err.message);
  }
  return DEFAULT_RISK_CONFIG;
}

/**
 * Core Risk Assessment Function
 */
export async function evaluateRisk(db, params = {}) {
  try {
    const {
      userId,
      amount,
      network = 'TRC20',
      destinationAddress = '',
      clientIp = '127.0.0.1'
    } = params;

    const numAmount = Number(amount) || 0;
    const config = await getRiskConfig(db);
    const flags = [];
    let riskScore = 0;

    const now = Date.now();
    const twentyFourHoursAgo = now - (24 * 60 * 60 * 1000);

    // Fetch User and Player records for account age and lifetime stats
    let userCreatedAt = now;
    let currentBalance = 0;
    let userLocked = false;

    if (db && userId) {
      try {
        const userRef = doc(db, 'users', userId);
        const playerRef = doc(db, 'players', userId);

        const [uSnap, pSnap] = await Promise.all([
          getDoc(userRef),
          getDoc(playerRef)
        ]);

        const uData = uSnap.exists() ? uSnap.data() : {};
        const pData = pSnap.exists() ? pSnap.data() : {};

        userCreatedAt = pData.createdAt || uData.createdAt || now;
        currentBalance = Number(uData.walletBalance ?? uData.balance ?? pData.balance ?? 0);
        userLocked = Boolean(uData.withdrawalLocked || uData.frozen || pData.withdrawalLocked);

        if (userLocked) {
          flags.push('ACCOUNT_WITHDRAWAL_LOCKED');
          riskScore += 100;
        }
      } catch (e) {
        console.warn('[RiskEngine] Error fetching user account data:', e.message);
      }
    }

    // 1. Account Age Protection
    const accountAgeHours = Math.max(0, (now - userCreatedAt) / (1000 * 60 * 60));
    if (accountAgeHours < config.accountAgeReviewHours) {
      riskScore += 35;
      flags.push(`ACCOUNT_AGE_UNDER_${config.accountAgeReviewHours}H`);
    }

    // 2. Daily Limits Check (Amount & Count in 24 Hours)
    let dailyAmountSum = 0;
    let dailyWithdrawalCount = 0;
    let recent15mCount = 0;
    const fifteenMinsAgo = now - (15 * 60 * 1000);

    if (db && userId) {
      try {
        const wRef = collection(db, 'withdrawals');
        const wQuery = query(wRef, where('userId', '==', userId));
        const wSnap = await getDocs(wQuery);

        wSnap.forEach((docSnap) => {
          const w = docSnap.data();
          const wTs = w.createdAt || w.timestamp || 0;
          const wStatus = (w.status || '').toLowerCase();

          // Count non-cancelled/non-rejected withdrawals in last 24h
          if (wTs >= twentyFourHoursAgo && wStatus !== 'rejected' && wStatus !== 'cancelled' && wStatus !== 'failed') {
            dailyWithdrawalCount++;
            dailyAmountSum += Number(w.amount || 0);

            if (wTs >= fifteenMinsAgo) {
              recent15mCount++;
            }
          }
        });
      } catch (e) {
        console.warn('[RiskEngine] Error querying 24h withdrawal history:', e.message);
      }
    }

    if ((dailyAmountSum + numAmount) > config.maxWithdrawalAmountPerDay) {
      riskScore += 50;
      flags.push('EXCEEDS_DAILY_AMOUNT_LIMIT');
    }

    if ((dailyWithdrawalCount + 1) > config.maxWithdrawalCountPerDay) {
      riskScore += 40;
      flags.push('EXCEEDS_DAILY_COUNT_LIMIT');
    }

    // 3. High Velocity Consecutive Requests
    if (recent15mCount >= 2) {
      riskScore += 30;
      flags.push('HIGH_VELOCITY_WITHDRAWALS');
    }

    // 4. Large Unusual Transaction Thresholds
    if (numAmount >= 2500 && numAmount < 10000) {
      riskScore += 25;
      flags.push('HIGH_VALUE_TRANSACTION');
    } else if (numAmount >= 10000) {
      riskScore += 45;
      flags.push('LARGE_UNUSUAL_WITHDRAWAL');
    }

    // 5. Recent Wallet Address Change Check
    if (db && userId) {
      try {
        const historyRef = collection(db, 'wallet_address_history');
        const hQuery = query(historyRef, where('userId', '==', userId));
        const hSnap = await getDocs(hQuery);

        let recentChange = false;
        hSnap.forEach((d) => {
          const item = d.data();
          const changedAt = item.changedAt || item.timestamp || 0;
          if (now - changedAt <= config.walletChangeLockHours * 3600 * 1000) {
            recentChange = true;
          }
        });

        if (recentChange) {
          riskScore += 40;
          flags.push('RECENT_WALLET_ADDRESS_CHANGE');
        }
      } catch (e) {
        console.warn('[RiskEngine] Error checking wallet address history:', e.message);
      }
    }

    // 6. Rapid Deposit -> Withdrawal Behavior Check
    if (db && userId) {
      try {
        const depRef = collection(db, 'deposits');
        const depQuery = query(depRef, where('userId', '==', userId));
        const depSnap = await getDocs(depQuery);

        let recentDepositAmount = 0;
        const twoHoursAgo = now - (2 * 60 * 60 * 1000);

        depSnap.forEach((d) => {
          const dep = d.data();
          const depTs = dep.createdAt || dep.timestamp || 0;
          if (depTs >= twoHoursAgo && (dep.status === 'completed' || dep.status === 'confirmed')) {
            recentDepositAmount += Number(dep.amount || 0);
          }
        });

        if (recentDepositAmount > 0 && numAmount >= (recentDepositAmount * 0.8)) {
          riskScore += 30;
          flags.push('RAPID_DEPOSIT_WITHDRAWAL_BEHAVIOR');
        }
      } catch (e) {
        console.warn('[RiskEngine] Error checking deposit history:', e.message);
      }
    }

    // 7. IP Address Multi-Account Correlation Check
    if (db && clientIp && clientIp !== '127.0.0.1' && clientIp !== 'localhost') {
      try {
        const wRef = collection(db, 'withdrawals');
        const ipQuery = query(wRef, where('clientIp', '==', clientIp));
        const ipSnap = await getDocs(ipQuery);

        const distinctUsers = new Set();
        ipSnap.forEach((d) => {
          const item = d.data();
          if (item.userId && item.userId !== userId) {
            distinctUsers.add(item.userId);
          }
        });

        if (distinctUsers.size >= 2) {
          riskScore += 40;
          flags.push('SHARED_IP_MULTIPLE_ACCOUNTS');
        }
      } catch (e) {
        console.warn('[RiskEngine] Error checking IP sharing:', e.message);
      }
    }

    // Cap risk score between 0 and 100
    const finalRiskScore = Math.min(100, Math.max(0, riskScore));

    // Decision categorization
    let decision = 'AUTO_APPROVE';
    if (finalRiskScore >= config.highRiskThreshold) {
      decision = 'BLOCK';
    } else if (finalRiskScore >= config.mediumRiskThreshold) {
      decision = 'MANUAL_REVIEW';
    }

    return {
      riskScore: finalRiskScore,
      decision,
      flags,
      dailyStats: {
        dailyAmountSum,
        dailyWithdrawalCount,
        maxAmountAllowed: config.maxWithdrawalAmountPerDay,
        maxCountAllowed: config.maxWithdrawalCountPerDay
      },
      requiresManualApproval: decision !== 'AUTO_APPROVE'
    };
  } catch (err) {
    console.error('[RiskEngine] Critical error during evaluation, falling back to MANUAL_REVIEW:', err);
    return {
      riskScore: 50,
      decision: 'MANUAL_REVIEW',
      flags: ['RISK_ENGINE_EVALUATION_ERROR'],
      dailyStats: {
        dailyAmountSum: 0,
        dailyWithdrawalCount: 0,
        maxAmountAllowed: DEFAULT_RISK_CONFIG.maxWithdrawalAmountPerDay,
        maxCountAllowed: DEFAULT_RISK_CONFIG.maxWithdrawalCountPerDay
      },
      requiresManualApproval: true
    };
  }
}

export default {
  evaluateRisk,
  getRiskConfig,
  DEFAULT_RISK_CONFIG
};
