import { 
  doc, 
  getDoc, 
  setDoc, 
  updateDoc, 
  collection, 
  query, 
  where, 
  getDocs, 
  runTransaction 
} from 'firebase/firestore';
import { validateDestinationAddress } from './withdrawal-validator.js';
import { evaluateRisk } from '../../services/risk-engine/index.js';
import { checkAddressLockPeriod } from './wallet-address-security.js';
import { recordStatusTransition, isValidTransition, WITHDRAWAL_STATES } from './withdrawal-state-machine.js';
import { checkWithdrawalRateLimit } from '../utils/rate-limiter.js';
import { logSecurityEvent } from '../utils/security-logger.js';
import { productionPayoutProvider } from '../../wallet/providers/production-payout-provider.js';

/**
 * Helper to record a user notification record in Firestore
 */
async function notifyUser(db, userId, title, message) {
  if (!db || !userId) return;
  try {
    const notificationId = 'NTF-' + Math.random().toString(36).substr(2, 9).toUpperCase();
    const notificationRef = doc(db, 'notifications', notificationId);
    await setDoc(notificationRef, {
      id: notificationId,
      userId,
      title,
      message,
      type: 'withdrawal',
      status: 'unread',
      createdAt: Date.now()
    });
  } catch (err) {
    console.error(`[Notification Error] Failed to write user notification:`, err.message);
  }
}

export const withdrawalService = {
  /**
   * Creates a new withdrawal request with atomic balance reservation in a single Firestore transaction,
   * server-side fee calculations, risk engine analysis, address security lock checks, idempotency enforcement,
   * and real payout provider execution.
   */
  async createWithdrawal(db, payload, ip = '127.0.0.1') {
    const { 
      authenticatedUid,
      userId, 
      playerId, 
      amount, 
      network, 
      walletAddress, 
      withdrawalAddress,
      paymentId,
      preferredCurrency, 
      exchangeRate, 
      preferredAmount, 
      settlementCurrency,
      idempotencyKey
    } = payload;

    const resolvedUserId = userId || playerId || authenticatedUid;
    const resolvedAddress = (walletAddress || withdrawalAddress || '').trim();
    const netUpper = (network || 'TRC20').toUpperCase();
    const numAmount = Number(amount);

    // 1. Authenticated User & User Identity Match Check
    if (!resolvedUserId) {
      await logSecurityEvent(db, {
        type: 'UNAUTHORIZED_WITHDRAWAL_ATTEMPT',
        message: 'Withdrawal attempt failed: missing user identifier',
        ip,
        severity: 'warning'
      });
      return {
        statusCode: 401,
        body: { success: false, error: "Authentication required. Missing user identifier.", errorCode: "UNAUTHORIZED" }
      };
    }

    if (authenticatedUid && authenticatedUid !== resolvedUserId) {
      await logSecurityEvent(db, {
        type: 'USER_MISMATCH_ATTEMPT',
        userId: authenticatedUid,
        message: `Attempted to create withdrawal for mismatched user '${resolvedUserId}'`,
        ip,
        severity: 'critical'
      });
      return {
        statusCode: 403,
        body: { success: false, error: "Forbidden: You are not authorized to perform actions on behalf of another user account.", errorCode: "USER_MISMATCH" }
      };
    }

    // 2. Input Validations
    if (!numAmount || isNaN(numAmount) || numAmount <= 0) {
      return {
        statusCode: 400,
        body: { success: false, error: "Invalid withdrawal amount. Must be a positive number.", errorCode: "INVALID_AMOUNT" }
      };
    }

    // 3. Address Format Validation
    const addrValidation = validateDestinationAddress(resolvedAddress, netUpper);
    if (!addrValidation.isValid) {
      await logSecurityEvent(db, {
        type: 'INVALID_WALLET_ADDRESS',
        userId: resolvedUserId,
        message: addrValidation.reason,
        details: { network: netUpper, address: resolvedAddress },
        ip,
        severity: 'warning'
      });
      return {
        statusCode: 400,
        body: { success: false, error: addrValidation.reason, errorCode: "INVALID_ADDRESS" }
      };
    }

    // 4. Wallet Address Lock Period Check (Security Protection)
    const addressLockCheck = await checkAddressLockPeriod(db, resolvedUserId, 24);
    if (addressLockCheck.isLocked) {
      await logSecurityEvent(db, {
        type: 'WALLET_CHANGE_SECURITY_LOCK',
        userId: resolvedUserId,
        message: addressLockCheck.reason,
        ip,
        severity: 'warning'
      });
      return {
        statusCode: 400,
        body: {
          success: false,
          error: addressLockCheck.reason,
          errorCode: "WALLET_CHANGE_SECURITY_LOCK"
        }
      };
    }

    // 5. Rate Limiting Check
    const rateLimitCheck = await checkWithdrawalRateLimit(db, resolvedUserId);
    if (!rateLimitCheck.allowed) {
      await logSecurityEvent(db, {
        type: 'RATE_LIMIT_EXCEEDED',
        userId: resolvedUserId,
        message: rateLimitCheck.error,
        ip,
        severity: 'warning'
      });
      return {
        statusCode: 429,
        body: { 
          success: false, 
          error: rateLimitCheck.error, 
          errorCode: rateLimitCheck.errorCode,
          cooldownRemainingMs: rateLimitCheck.cooldownRemainingMs
        }
      };
    }

    // 6. Dynamic Limits & Auto-Withdraw Configuration
    let minLimit = 10.0;
    let maxLimit = 10000.0;
    let autoWithdrawEnabled = true;

    try {
      const settingsRef = doc(db, 'config', 'withdrawal_settings');
      const settingsSnap = await getDoc(settingsRef);
      if (settingsSnap.exists()) {
        const s = settingsSnap.data();
        if (s.minWithdraw) minLimit = Number(s.minWithdraw);
        if (s.maxWithdraw) maxLimit = Number(s.maxWithdraw);
        if (s.autoWithdrawEnabled !== undefined) autoWithdrawEnabled = s.autoWithdrawEnabled;
      }
    } catch (e) {
      console.warn("[WithdrawalService] Could not load withdrawal settings, using standard defaults:", e.message);
    }

    if (numAmount < minLimit) {
      return {
        statusCode: 400,
        body: { success: false, error: `Withdrawal amount is below the minimum allowed limit of ${minLimit} USDT.`, errorCode: "BELOW_MIN_LIMIT" }
      };
    }

    if (numAmount > maxLimit) {
      return {
        statusCode: 400,
        body: { success: false, error: `Withdrawal amount exceeds the maximum single transaction limit of ${maxLimit} USDT.`, errorCode: "EXCEEDS_MAX_LIMIT" }
      };
    }

    // 7. Comprehensive Risk Engine Evaluation
    const riskEval = await evaluateRisk(db, {
      userId: resolvedUserId,
      amount: numAmount,
      network: netUpper,
      destinationAddress: resolvedAddress,
      clientIp: ip
    });

    if (riskEval.decision === 'BLOCK') {
      await logSecurityEvent(db, {
        type: 'RISK_ENGINE_BLOCKED_WITHDRAWAL',
        userId: resolvedUserId,
        message: `Withdrawal blocked by Risk Engine. Risk score: ${riskEval.riskScore}`,
        details: { flags: riskEval.flags },
        ip,
        severity: 'critical'
      });
      return {
        statusCode: 403,
        body: {
          success: false,
          error: "Withdrawal request blocked by automated security controls due to high risk indicators.",
          errorCode: "RISK_ENGINE_BLOCK",
          riskFlags: riskEval.flags
        }
      };
    }

    // 8. Fee Calculations (Server-Side)
    let networkFee = 1.0;
    if (netUpper.includes('BEP20')) networkFee = 0.5;
    if (netUpper.includes('ERC20')) networkFee = 5.0;
    const finalAmount = Math.max(0, numAmount - networkFee);

    // Identifiers & Setup
    const rawId = payload.withdrawalId || paymentId || payload.id;
    const withdrawalId = rawId ? String(rawId).trim() : 'WID-' + Math.random().toString(36).substr(2, 9).toUpperCase();
    const txnId = 'TXN-' + withdrawalId.replace(/[^a-zA-Z0-9-]/g, '');
    const resolvedIdempotencyKey = (idempotencyKey || `wd_${withdrawalId}`).trim();
    const timestampNow = Date.now();

    const initialStatus = riskEval.requiresManualApproval ? 'pending_review' : 'pending';

    let withdrawalDocData = null;
    let transactionDocData = null;

    // 9. Atomic Balance Reservation in Firestore Single Transaction
    try {
      await runTransaction(db, async (transaction) => {
        // Check Idempotency Key
        const idempotencyRef = doc(db, 'idempotencyKeys', resolvedIdempotencyKey);
        const idempotencySnap = await transaction.get(idempotencyRef);
        if (idempotencySnap.exists()) {
          throw new Error('IDEMPOTENCY_EXISTS');
        }

        // Check Withdrawal Doc
        const withdrawalRef = doc(db, 'withdrawals', withdrawalId);
        const existingWithdrawalSnap = await transaction.get(withdrawalRef);
        if (existingWithdrawalSnap.exists()) {
          throw new Error('WITHDRAWAL_EXISTS');
        }

        // Fetch User and Player Records
        const userRef = doc(db, 'users', resolvedUserId);
        const playerRef = doc(db, 'players', resolvedUserId);

        const userSnap = await transaction.get(userRef);
        const playerSnap = await transaction.get(playerRef);

        const userData = userSnap.exists() ? userSnap.data() : {};
        const playerData = playerSnap.exists() ? playerSnap.data() : {};

        // Calculate authoritative balance
        const currentBalance = Number(
          userData.walletBalance !== undefined 
            ? userData.walletBalance 
            : (userData.balance !== undefined ? userData.balance : (playerData.balance || 0))
        );

        if (currentBalance < numAmount) {
          throw new Error(`INSUFFICIENT_FUNDS: Current balance is ${currentBalance.toFixed(2)} USDT, requested ${numAmount.toFixed(2)} USDT.`);
        }

        const updatedBalance = currentBalance - numAmount;

        // Construct Documents
        withdrawalDocData = {
          id: withdrawalId,
          withdrawalId: withdrawalId,
          userId: resolvedUserId,
          playerId: resolvedUserId,
          playerName: playerData.name || playerData.username || userData.name || resolvedUserId,
          amount: numAmount,
          network: netUpper,
          blockchain: netUpper,
          method: netUpper,
          details: `USDT Withdrawal to ${resolvedAddress}`,
          walletAddress: resolvedAddress,
          withdrawalAddress: resolvedAddress,
          destinationAddress: resolvedAddress,
          clientIp: ip,
          status: initialStatus,
          createdAt: timestampNow,
          updatedAt: timestampNow,
          timestamp: timestampNow,
          processedAt: null,
          playerBalanceAtRequest: currentBalance,
          balanceBefore: currentBalance,
          balanceAfter: updatedBalance,
          fee: networkFee,
          finalAmount: finalAmount,
          transactionHash: '',
          blockchainTxHash: '',
          riskScore: riskEval.riskScore,
          riskDecision: riskEval.decision,
          riskFlags: riskEval.flags,
          requiresManualApproval: riskEval.requiresManualApproval,
          idempotencyKey: resolvedIdempotencyKey,
          preferredCurrency: preferredCurrency || 'USD',
          exchangeRate: exchangeRate ? Number(exchangeRate) : 1.0,
          preferredAmount: preferredAmount ? Number(preferredAmount) : numAmount,
          settlementCurrency: settlementCurrency || 'USDT'
        };

        transactionDocData = {
          id: txnId,
          transactionId: txnId,
          withdrawalId: withdrawalId,
          userId: resolvedUserId,
          playerId: resolvedUserId,
          type: 'withdrawal',
          amount: numAmount,
          network: netUpper,
          destinationAddress: resolvedAddress,
          balanceBefore: currentBalance,
          balanceAfter: updatedBalance,
          blockchainTxHash: '',
          status: initialStatus,
          createdAt: timestampNow,
          processedAt: null,
          timestamp: timestampNow,
          referenceId: withdrawalId
        };

        // Apply Balance Deductions
        if (userSnap.exists()) {
          transaction.update(userRef, {
            walletBalance: updatedBalance,
            balance: updatedBalance,
            updatedAt: timestampNow
          });
        } else {
          transaction.set(userRef, {
            uid: resolvedUserId,
            walletBalance: updatedBalance,
            balance: updatedBalance,
            updatedAt: timestampNow
          });
        }

        if (playerSnap.exists()) {
          transaction.update(playerRef, {
            balance: updatedBalance,
            updatedAt: timestampNow
          });
        } else {
          transaction.set(playerRef, {
            id: resolvedUserId,
            balance: updatedBalance,
            updatedAt: timestampNow
          });
        }

        // Save Documents
        transaction.set(withdrawalRef, withdrawalDocData);
        transaction.set(doc(db, 'transactions', txnId), transactionDocData);
        transaction.set(idempotencyRef, {
          idempotencyKey: resolvedIdempotencyKey,
          userId: resolvedUserId,
          withdrawalId,
          createdAt: timestampNow
        });

        const auditLogId = `AUD-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
        transaction.set(doc(db, 'auditLogs', auditLogId), {
          logId: auditLogId,
          transactionId: txnId,
          withdrawalId: withdrawalId,
          userId: resolvedUserId,
          action: 'withdrawal_reserved_atomic',
          module: 'withdrawal',
          oldValue: currentBalance.toFixed(4),
          newValue: updatedBalance.toFixed(4),
          riskScore: riskEval.riskScore,
          ipAddress: ip,
          timestamp: timestampNow
        });
      });

    } catch (txError) {
      const errMsg = txError.message || String(txError);

      if (errMsg.includes('IDEMPOTENCY_EXISTS') || errMsg.includes('WITHDRAWAL_EXISTS')) {
        return {
          statusCode: 409,
          body: { success: false, error: "Duplicate request. Withdrawal ID or idempotency key already exists.", errorCode: "IDEMPOTENCY_CONFLICT" }
        };
      }

      if (errMsg.includes('INSUFFICIENT_FUNDS')) {
        return {
          statusCode: 400,
          body: { success: false, error: errMsg, errorCode: "INSUFFICIENT_FUNDS" }
        };
      }

      await logSecurityEvent(db, {
        type: 'WITHDRAWAL_CREATION_FAILED',
        userId: resolvedUserId,
        message: errMsg,
        ip,
        severity: 'warning'
      });

      return {
        statusCode: 400,
        body: { success: false, error: `Transaction failed: ${errMsg}`, errorCode: "TRANSACTION_FAILED" }
      };
    }

    // Log State Machine Creation Entry
    await recordStatusTransition(db, {
      withdrawalId,
      previousStatus: 'created',
      newStatus: initialStatus,
      actor: 'system',
      reason: `Withdrawal created. Risk score: ${riskEval.riskScore} (${riskEval.decision})`
    });

    // 10. Attempt Real Production Payout Execution if Auto-Approved
    const shouldAutoProcess = autoWithdrawEnabled && (riskEval.decision === 'AUTO_APPROVE');

    if (shouldAutoProcess) {
      console.log(`[WithdrawalService] Attempting production payout for withdrawal '${withdrawalId}'...`);

      const payoutResult = await productionPayoutProvider.createPayout({
        withdrawalId,
        amount: finalAmount,
        network: netUpper,
        destinationAddress: resolvedAddress
      });

      const nowTs = Date.now();
      const withdrawalRef = doc(db, 'withdrawals', withdrawalId);
      const txnRef = doc(db, 'transactions', txnId);

      if (payoutResult.success && payoutResult.status === 'COMPLETED') {
        const txHash = payoutResult.txHash || payoutResult.payoutId;
        await updateDoc(withdrawalRef, {
          status: 'completed',
          transactionHash: txHash,
          blockchainTxHash: txHash,
          processedAt: nowTs,
          completedAt: nowTs,
          updatedAt: nowTs,
          adminNotes: 'Successfully processed via Production Payout Provider.'
        });
        await updateDoc(txnRef, { status: 'completed', blockchainTxHash: txHash, processedAt: nowTs });
        
        await recordStatusTransition(db, {
          withdrawalId,
          previousStatus: initialStatus,
          newStatus: 'completed',
          actor: 'provider',
          reason: `Dispatched & completed by Production Payout Gateway. TxHash: ${txHash}`
        });

        withdrawalDocData.status = 'completed';
        withdrawalDocData.blockchainTxHash = txHash;
        await notifyUser(db, resolvedUserId, 'Withdrawal Completed', `Your withdrawal of ${numAmount} USDT was completed. TxHash: ${txHash}`);

      } else if (payoutResult.success && payoutResult.status === 'PROCESSING') {
        await updateDoc(withdrawalRef, {
          status: 'provider_submitted',
          payoutProviderId: payoutResult.payoutId,
          adminNotes: 'Submitted to Production Payout Gateway; awaiting network confirmation.',
          updatedAt: nowTs
        });
        await updateDoc(txnRef, { status: 'processing', processedAt: nowTs });

        await recordStatusTransition(db, {
          withdrawalId,
          previousStatus: initialStatus,
          newStatus: 'provider_submitted',
          actor: 'provider',
          reason: `Submitted to gateway. Payout ID: ${payoutResult.payoutId}`
        });

        withdrawalDocData.status = 'provider_submitted';
        await notifyUser(db, resolvedUserId, 'Withdrawal Processing', `Your withdrawal of ${numAmount} USDT was submitted to the payout provider and is processing.`);

      } else if (payoutResult.errorCode === 'PAYOUT_PROVIDER_NOT_CONFIGURED') {
        // Safe Fallback: Hold in 'pending_review' queue without faking payout!
        await updateDoc(withdrawalRef, {
          status: 'pending_review',
          adminNotes: 'Real payout provider credentials (NOWPAYMENTS_API_KEY) are missing. Request held safely in administrative review queue.',
          updatedAt: nowTs
        });

        await recordStatusTransition(db, {
          withdrawalId,
          previousStatus: initialStatus,
          newStatus: 'pending_review',
          actor: 'system',
          reason: 'Payout provider credentials not configured. Moved to review queue.'
        });

        withdrawalDocData.status = 'pending_review';
        await notifyUser(db, resolvedUserId, 'Withdrawal Pending Review', `Your withdrawal request of ${numAmount} USDT is safely reserved and pending administrative payout configuration.`);

      } else {
        // Payout Gateway Response Ambiguous / Failed / Timeout
        console.warn(`[WithdrawalService] Payout execution for '${withdrawalId}' returned non-completed status: ${payoutResult.error || payoutResult.status}. Transitioning to PROVIDER_UNKNOWN...`);

        await updateDoc(withdrawalRef, {
          status: 'provider_unknown',
          payoutProviderId: payoutResult.payoutId || null,
          adminNotes: `Payout gateway execution response inconclusive (${payoutResult.error || payoutResult.status}). Awaiting automated status reconciliation. DO NOT REFUND AUTOMATICALLY.`,
          updatedAt: nowTs
        });
        await updateDoc(txnRef, { status: 'processing', processedAt: nowTs });

        await recordStatusTransition(db, {
          withdrawalId,
          previousStatus: initialStatus,
          newStatus: 'provider_unknown',
          actor: 'system',
          reason: `Payout response ambiguous (${payoutResult.error || 'timeout/unknown'}). Set to provider_unknown pending provider status lookup.`
        });

        withdrawalDocData.status = 'provider_unknown';
        await notifyUser(db, resolvedUserId, 'Withdrawal Pending Provider Confirmation', `Your withdrawal request of ${numAmount} USDT is processing and awaiting provider network confirmation.`);
        
        return {
          statusCode: 400,
          body: {
            success: false,
            error: `Payout provider execution response ambiguous (${payoutResult.error || 'timeout/unknown'}). Balance remains safely reserved pending provider verification.`,
            errorCode: payoutResult.errorCode || 'PAYOUT_EXECUTION_FAILED'
          }
        };
      }
    } else {
      await notifyUser(db, resolvedUserId, 'Withdrawal Pending Security Review', `Your withdrawal request of ${numAmount} USDT is safely reserved and undergoing security review.`);
    }

    return {
      statusCode: 200,
      body: {
        success: true,
        message: withdrawalDocData.status === 'completed'
          ? "Withdrawal processed and dispatched successfully."
          : "Withdrawal request created and balance safely reserved.",
        withdrawal: withdrawalDocData,
        transaction: transactionDocData
      }
    };
  },

  /**
   * Admin / Authorized processing of an existing withdrawal request.
   */
  async processWithdrawal(db, options = {}) {
    const { 
      withdrawalId, 
      action, 
      notes = '', 
      transactionHash = '', 
      adminId = 'Admin', 
      adminRole = 'Super Admin', 
      ip = '127.0.0.1' 
    } = options;

    if (!withdrawalId) {
      return {
        statusCode: 400,
        body: { success: false, error: "Missing required parameter: withdrawalId.", errorCode: "MISSING_ID" }
      };
    }

    if (!['approve', 'reject', 'complete', 'retry', 'cancel'].includes(action)) {
      return {
        statusCode: 400,
        body: { success: false, error: `Invalid action '${action}'. Supported actions: approve, reject, complete, retry, cancel.`, errorCode: "INVALID_ACTION" }
      };
    }

    if (adminRole === 'Support') {
      await logSecurityEvent(db, {
        type: 'UNAUTHORIZED_ADMIN_ACTION',
        userId: adminId,
        message: `Support role attempted financial action '${action}' on withdrawal ${withdrawalId}`,
        ip,
        severity: 'warning'
      });
      return {
        statusCode: 403,
        body: { success: false, error: "Forbidden: Support role does not have financial execution permissions.", errorCode: "FORBIDDEN" }
      };
    }

    const withdrawalRef = doc(db, 'withdrawals', withdrawalId);
    const withdrawalSnap = await getDoc(withdrawalRef);

    if (!withdrawalSnap.exists()) {
      return {
        statusCode: 404,
        body: { success: false, error: `Withdrawal request '${withdrawalId}' not found.`, errorCode: "NOT_FOUND" }
      };
    }

    const withdrawal = withdrawalSnap.data();
    const currentStatus = withdrawal.status || 'created';
    const resolvedUserId = withdrawal.userId || withdrawal.playerId;
    const txnId = 'TXN-' + withdrawalId.replace(/[^a-zA-Z0-9-]/g, '');
    const txnRef = doc(db, 'transactions', txnId);

    // Validate State Transition
    let targetStatus = 'approved';
    if (action === 'reject') targetStatus = 'rejected';
    if (action === 'cancel') targetStatus = 'cancelled';
    if (action === 'complete') targetStatus = 'completed';

    if (!isValidTransition(currentStatus, targetStatus) && action !== 'retry') {
      return {
        statusCode: 400,
        body: {
          success: false,
          error: `Illegal state transition from '${currentStatus}' to '${targetStatus}'.`,
          errorCode: "INVALID_STATE_TRANSITION"
        }
      };
    }

    // A. REJECT / CANCEL Action (Atomic Balance Refund)
    if (action === 'reject' || action === 'cancel') {
      const newStatus = action === 'reject' ? 'rejected' : 'cancelled';
      const nowTs = Date.now();

      await runTransaction(db, async (txn) => {
        const freshSnap = await txn.get(withdrawalRef);
        if (!freshSnap.exists()) throw new Error('WITHDRAWAL_NOT_FOUND');
        const freshData = freshSnap.data();

        if (['rejected', 'cancelled', 'completed'].includes(freshData.status)) {
          throw new Error(`ALREADY_TERMINAL_${freshData.status}`);
        }

        const refundAmount = Number(freshData.amount || 0);
        const uRef = doc(db, 'users', resolvedUserId);
        const pRef = doc(db, 'players', resolvedUserId);

        const uSnap = await txn.get(uRef);
        const pSnap = await txn.get(pRef);

        const currentBal = uSnap.exists() ? Number(uSnap.data().walletBalance || uSnap.data().balance || 0) : 0;
        const newBal = currentBal + refundAmount;

        if (uSnap.exists()) {
          txn.update(uRef, { walletBalance: newBal, balance: newBal, updatedAt: nowTs });
        }
        if (pSnap.exists()) {
          txn.update(pRef, { balance: newBal, updatedAt: nowTs });
        }

        txn.update(withdrawalRef, {
          status: newStatus,
          adminNotes: notes || `Withdrawal ${newStatus} by admin '${adminId}'. Balance refunded.`,
          processedAt: nowTs,
          updatedAt: nowTs
        });

        const txnSnap = await txn.get(txnRef);
        if (txnSnap.exists()) {
          txn.update(txnRef, { status: newStatus, processedAt: nowTs });
        }

        const auditLogId = `AUD-${newStatus.toUpperCase()}-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
        txn.set(doc(db, 'auditLogs', auditLogId), {
          logId: auditLogId,
          transactionId: txnId,
          withdrawalId: withdrawalId,
          userId: resolvedUserId,
          adminId,
          action: `withdrawal_${newStatus}_refund`,
          module: 'admin_withdrawal',
          oldValue: freshData.status,
          newValue: newStatus,
          ipAddress: ip,
          timestamp: nowTs
        });
      });

      await recordStatusTransition(db, {
        withdrawalId,
        previousStatus: currentStatus,
        newStatus,
        actor: adminId,
        reason: notes || `Withdrawal ${newStatus} by admin.`
      });

      await notifyUser(db, resolvedUserId, `Withdrawal Request ${newStatus === 'rejected' ? 'Rejected' : 'Cancelled'}`, `Your withdrawal request of ${withdrawal.amount} USDT was ${newStatus}. Balance refunded.`);

      return {
        statusCode: 200,
        body: { success: true, message: `Withdrawal successfully ${newStatus} and user balance refunded.` }
      };
    }

    // B. MANUAL COMPLETE Action
    if (action === 'complete') {
      const nowTs = Date.now();
      const finalTxHash = (transactionHash || '').trim();

      if (!finalTxHash) {
        return {
          statusCode: 400,
          body: { success: false, error: "Manual completion requires a valid external blockchain transaction hash (transactionHash).", errorCode: "MISSING_TX_HASH" }
        };
      }

      // Basic txHash validation: reject obvious fake/short/placeholder hashes
      const isPlaceholderHash = /^(tx12345|123456|test|0x123|fake|null|undefined|demo)$/i.test(finalTxHash) || finalTxHash.length < 10;
      if (isPlaceholderHash) {
        return {
          statusCode: 400,
          body: { success: false, error: "Invalid transaction hash. Dummy or placeholder hashes are rejected.", errorCode: "INVALID_TX_HASH" }
        };
      }

      // Check transaction hash uniqueness across existing completed withdrawals
      const withdrawalsCol = collection(db, 'withdrawals');
      const dupTxQuery = query(withdrawalsCol, where('blockchainTxHash', '==', finalTxHash));
      const dupTxSnap = await getDocs(dupTxQuery);
      if (!dupTxSnap.empty) {
        const existingDoc = dupTxSnap.docs.find(d => d.id !== withdrawalId);
        if (existingDoc) {
          return {
            statusCode: 400,
            body: { success: false, error: `Transaction hash '${finalTxHash}' has already been used for another withdrawal (${existingDoc.id}).`, errorCode: "DUPLICATE_TX_HASH" }
          };
        }
      }

      await runTransaction(db, async (txn) => {
        txn.update(withdrawalRef, {
          status: 'completed',
          blockchainTxHash: finalTxHash,
          transactionHash: finalTxHash,
          adminNotes: notes || `Manually completed by admin '${adminId}' with external txHash.`,
          processedAt: nowTs,
          completedAt: nowTs,
          completedDate: nowTs,
          updatedAt: nowTs
        });

        txn.update(txnRef, {
          status: 'completed',
          blockchainTxHash: finalTxHash,
          processedAt: nowTs
        });

        const auditLogId = `AUD-MAN-COM-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
        txn.set(doc(db, 'auditLogs', auditLogId), {
          logId: auditLogId,
          transactionId: txnId,
          withdrawalId: withdrawalId,
          userId: resolvedUserId,
          adminId,
          action: 'withdrawal_manual_completion',
          module: 'admin_withdrawal',
          oldValue: withdrawal.status,
          newValue: 'completed',
          ipAddress: ip,
          timestamp: nowTs
        });
      });

      await recordStatusTransition(db, {
        withdrawalId,
        previousStatus: currentStatus,
        newStatus: 'completed',
        actor: adminId,
        reason: `Manually completed with external TxHash: ${finalTxHash}`
      });

      await notifyUser(db, resolvedUserId, 'Withdrawal Completed', `Your withdrawal request of ${withdrawal.amount} USDT has been completed. TxHash: ${finalTxHash}`);

      return {
        statusCode: 200,
        body: { success: true, message: "Withdrawal marked as completed with confirmed external transaction hash." }
      };
    }

    // C. APPROVE / RETRY Action (Dispatch to Production Payout Provider safely)
    if (action === 'approve' || action === 'retry') {
      // Guard: Do NOT allow retry or approve on completed, provider_submitted, or provider_unknown without prior reconciliation!
      if (['completed', 'provider_submitted', 'provider_unknown', 'processing'].includes(currentStatus)) {
        return {
          statusCode: 400,
          body: {
            success: false,
            error: `Cannot ${action} a withdrawal currently in '${currentStatus}' status. Reconcile provider status first.`,
            errorCode: "ACTION_BLOCKED_FOR_STATUS"
          }
        };
      }

      const destAddress = withdrawal.walletAddress || withdrawal.withdrawalAddress || withdrawal.destinationAddress;
      const amountToSend = Number(withdrawal.finalAmount || withdrawal.amount);
      const netToUse = withdrawal.network || withdrawal.blockchain || 'TRC20';

      const payoutResult = await productionPayoutProvider.createPayout({
        withdrawalId,
        amount: amountToSend,
        network: netToUse,
        destinationAddress: destAddress
      });

      const nowTs = Date.now();

      if (payoutResult.success) {
        const finalTxHash = payoutResult.txHash || payoutResult.payoutId;
        const newStatus = payoutResult.status === 'COMPLETED' ? 'completed' : 'provider_submitted';

        await runTransaction(db, async (txn) => {
          txn.update(withdrawalRef, {
            status: newStatus,
            blockchainTxHash: finalTxHash,
            transactionHash: finalTxHash,
            adminNotes: notes || `Approved & dispatched by admin '${adminId}' via Payout Provider.`,
            processedAt: nowTs,
            completedAt: newStatus === 'completed' ? nowTs : null,
            updatedAt: nowTs
          });

          txn.update(txnRef, {
            status: newStatus === 'completed' ? 'completed' : 'processing',
            blockchainTxHash: finalTxHash,
            processedAt: nowTs
          });

          const auditLogId = `AUD-APP-${Math.random().toString(36).substr(2, 9).toUpperCase()}`;
          txn.set(doc(db, 'auditLogs', auditLogId), {
            logId: auditLogId,
            transactionId: txnId,
            withdrawalId: withdrawalId,
            userId: resolvedUserId,
            adminId,
            action: `withdrawal_${action}_dispatched`,
            module: 'admin_withdrawal',
            oldValue: withdrawal.status,
            newValue: newStatus,
            ipAddress: ip,
            timestamp: nowTs
          });
        });

        await recordStatusTransition(db, {
          withdrawalId,
          previousStatus: currentStatus,
          newStatus,
          actor: adminId,
          reason: `Approved & dispatched by admin via payout provider. TxHash: ${finalTxHash}`
        });

        await notifyUser(db, resolvedUserId, 'Withdrawal Dispatched', `Your withdrawal of ${withdrawal.amount} USDT was dispatched by admin. Status: ${newStatus}`);

        return {
          statusCode: 200,
          body: { success: true, message: `Withdrawal successfully approved and dispatched (${newStatus}).`, txHash: finalTxHash }
        };
      } else {
        return {
          statusCode: 400,
          body: { success: false, error: `Payout Provider Error: ${payoutResult.error}`, errorCode: payoutResult.errorCode || 'PAYOUT_DISPATCH_FAILED' }
        };
      }
    }

    return {
      statusCode: 400,
      body: { success: false, error: `Unsupported action '${action}'.`, errorCode: "UNSUPPORTED_ACTION" }
    };
  }
};

export default withdrawalService;
