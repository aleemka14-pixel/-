import { collection, doc, setDoc, query, where, getDocs } from 'firebase/firestore';
import { validateDestinationAddress } from './withdrawal-validator.js';

/**
 * Wallet Address Security & Change Protection Service
 */

/**
 * Records a wallet address update event in `wallet_address_history`
 */
export async function recordAddressChange(db, userId, oldAddress, newAddress, network = 'TRC20') {
  if (!db || !userId) return;

  const trimmedOld = (oldAddress || '').trim();
  const trimmedNew = (newAddress || '').trim();

  if (trimmedOld === trimmedNew) {
    return; // No change
  }

  try {
    const historyId = `WAH-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
    const historyRef = doc(db, 'wallet_address_history', historyId);
    const now = Date.now();

    await setDoc(historyRef, {
      id: historyId,
      userId,
      oldAddress: trimmedOld,
      newAddress: trimmedNew,
      network: (network || 'TRC20').toUpperCase(),
      changedAt: now,
      timestamp: now
    });

    console.log(`[WalletAddressSecurity] Recorded wallet address change for user ${userId}: '${trimmedOld}' -> '${trimmedNew}'`);
  } catch (err) {
    console.error('[WalletAddressSecurity] Error writing address change log:', err.message);
  }
}

/**
 * Checks if user changed wallet address within lock period (e.g. 24 hours)
 */
export async function checkAddressLockPeriod(db, userId, lockPeriodHours = 24) {
  if (!db || !userId) {
    return { isLocked: false };
  }

  const now = Date.now();
  const lockThreshold = now - (lockPeriodHours * 3600 * 1000);

  try {
    const historyRef = collection(db, 'wallet_address_history');
    const q = query(historyRef, where('userId', '==', userId));
    const snap = await getDocs(q);

    let lastChange = null;
    snap.forEach((d) => {
      const item = d.data();
      const changedAt = item.changedAt || item.timestamp || 0;
      if (changedAt >= lockThreshold) {
        if (!lastChange || changedAt > lastChange.changedAt) {
          lastChange = { ...item, changedAt };
        }
      }
    });

    if (lastChange) {
      const remainingMs = (lastChange.changedAt + (lockPeriodHours * 3600 * 1000)) - now;
      const remainingHours = (remainingMs / (3600 * 1000)).toFixed(1);
      return {
        isLocked: true,
        reason: `Wallet address was recently changed. Withdrawal security lock active for ${remainingHours} more hours.`,
        lastChange,
        remainingMs
      };
    }
  } catch (err) {
    console.warn('[WalletAddressSecurity] Error checking address lock period:', err.message);
  }

  return { isLocked: false };
}

/**
 * Validates wallet address format for supported networks (TRC20, BEP20, ERC20, BTC, SOL)
 */
export function validateAddressFormat(address, network) {
  return validateDestinationAddress(address, network);
}

export default {
  recordAddressChange,
  checkAddressLockPeriod,
  validateAddressFormat
};
