import { doc, setDoc } from 'firebase/firestore';

/**
 * Withdrawal State Machine & Audit History Service
 */

export const WITHDRAWAL_STATES = {
  CREATED: 'created',
  PENDING_REVIEW: 'pending_review',
  APPROVED: 'approved',
  PROCESSING: 'processing',
  PROVIDER_SUBMITTED: 'provider_submitted',
  PROVIDER_UNKNOWN: 'provider_unknown',
  COMPLETED: 'completed',
  REJECTED: 'rejected',
  FAILED: 'failed',
  CANCELLED: 'cancelled'
};

// Valid state transitions map
const VALID_TRANSITIONS = {
  'created': ['pending_review', 'approved', 'rejected', 'cancelled', 'processing', 'failed', 'provider_unknown'],
  'pending_review': ['approved', 'rejected', 'cancelled', 'processing', 'failed', 'provider_unknown'],
  'pending': ['pending_review', 'approved', 'rejected', 'cancelled', 'processing', 'failed', 'completed', 'provider_unknown'],
  'approved': ['processing', 'provider_submitted', 'provider_unknown', 'completed', 'failed', 'cancelled'],
  'processing': ['provider_submitted', 'provider_unknown', 'completed', 'failed', 'cancelled'],
  'provider_submitted': ['completed', 'failed', 'cancelled', 'provider_unknown'],
  'provider_unknown': ['provider_submitted', 'completed', 'failed', 'cancelled'],
  'completed': [], // Terminal
  'rejected': [],  // Terminal
  'failed': ['processing', 'approved'], // Retry allowed from failed ONLY if provider confirms non-execution
  'cancelled': []  // Terminal
};

/**
 * Validates if a state transition is legal
 */
export function isValidTransition(currentStatus, nextStatus) {
  const current = (currentStatus || 'created').toLowerCase();
  const next = (nextStatus || '').toLowerCase();

  if (current === next) return true; // Idempotent same-state

  const allowed = VALID_TRANSITIONS[current] || [];
  return allowed.includes(next);
}

/**
 * Records a state transition entry in `withdrawal_status_history`
 */
export async function recordStatusTransition(db, options = {}) {
  const {
    withdrawalId,
    previousStatus = 'created',
    newStatus,
    actor = 'system',
    reason = '',
    metadata = {}
  } = options;

  if (!db || !withdrawalId || !newStatus) return;

  try {
    const historyId = `WSH-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
    const historyRef = doc(db, 'withdrawal_status_history', historyId);
    const now = Date.now();

    await setDoc(historyRef, {
      id: historyId,
      historyId,
      withdrawalId,
      previousStatus: (previousStatus || 'created').toLowerCase(),
      newStatus: (newStatus || '').toLowerCase(),
      actor,
      reason,
      metadata,
      timestamp: now,
      createdAt: now
    });

    console.log(`[WithdrawalStateMachine] Transition logged for '${withdrawalId}': ${previousStatus} -> ${newStatus} (actor: ${actor})`);
  } catch (err) {
    console.error(`[WithdrawalStateMachine] Failed to record status history:`, err.message);
  }
}

export default {
  WITHDRAWAL_STATES,
  isValidTransition,
  recordStatusTransition
};
