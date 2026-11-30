import { db, addPaymentLog } from '../../_services/payment-service.js';
import { 
  collection, 
  query, 
  where, 
  limit as limitDoc, 
  getDocs, 
  doc, 
  getDoc, 
  updateDoc,
  setDoc 
} from 'firebase/firestore';
import walletService from '../../../services/wallet-service.js';
import { withdrawalService } from '../../../backend/services/withdrawal-service.js';
import { reconcileUserWallet, reconcileAllWallets } from '../../../backend/services/reconciliation-service.js';

/**
 * Vercel Serverless Function Handler: admin/payments
 */
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader(
    'Access-Control-Allow-Headers',
    'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, x-admin-token, X-Admin-Passkey'
  );

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  try {
    const action = req.query.action || (req.body && req.body.action) || 'summary';
    const limitVal = Number(req.query.limit || (req.body && req.body.limit) || 50);

    if (action === 'summary') {
      const depositsRef = collection(db, 'deposits');
      const withdrawalsRef = collection(db, 'withdrawals');

      const recentDepositsSnap = await getDocs(query(depositsRef, limitDoc(100)));
      const recentWithdrawalsSnap = await getDocs(query(withdrawalsRef, limitDoc(100)));

      let totalDepositVol = 0;
      let totalWithdrawalVol = 0;
      let pendingDeposits = 0;
      let pendingWithdrawals = 0;
      let completedDeposits = 0;
      let completedWithdrawals = 0;

      recentDepositsSnap.forEach((dSnap) => {
        const d = dSnap.data();
        if (d.status === 'completed' || d.status === 'confirmed') {
          totalDepositVol += Number(d.amount || 0);
          completedDeposits++;
        } else if (d.status === 'pending') {
          pendingDeposits++;
        }
      });

      recentWithdrawalsSnap.forEach((wSnap) => {
        const w = wSnap.data();
        const st = (w.status || '').toLowerCase();
        if (st === 'completed') {
          totalWithdrawalVol += Number(w.amount || 0);
          completedWithdrawals++;
        } else if (st === 'pending' || st === 'pending_review' || st === 'processing' || st === 'approved') {
          pendingWithdrawals++;
        }
      });

      return res.status(200).json({
        success: true,
        summary: {
          totalDepositVol,
          totalWithdrawalVol,
          pendingDeposits,
          pendingWithdrawals,
          completedDeposits,
          completedWithdrawals,
          timestamp: Date.now()
        }
      });
    }

    if (action === 'list_deposits') {
      const { status, method, userId, search } = req.body || req.query || {};
      const depositsRef = collection(db, 'deposits');

      let q = query(depositsRef, limitDoc(limitVal));
      if (status) {
        q = query(depositsRef, where('status', '==', status), limitDoc(limitVal));
      }

      const snap = await getDocs(q);
      let deposits = [];
      snap.forEach((dDoc) => {
        const data = dDoc.data();
        if (userId && data.userId !== userId && data.playerId !== userId) return;
        if (method && data.method !== method && data.network !== method) return;
        if (search) {
          const s = search.toLowerCase();
          const matchId = (data.depositId || dDoc.id || '').toLowerCase().includes(s);
          const matchUser = (data.userId || '').toLowerCase().includes(s);
          const matchTx = (data.paymentId || data.utr || '').toLowerCase().includes(s);
          if (!matchId && !matchUser && !matchTx) return;
        }
        deposits.push({ id: dDoc.id, ...data });
      });

      deposits.sort((a, b) => (b.createdAt || b.timestamp || 0) - (a.createdAt || a.timestamp || 0));

      return res.status(200).json({
        success: true,
        count: deposits.length,
        deposits
      });
    }

    if (action === 'list_withdrawals') {
      const { status, network, userId, search } = req.body || req.query || {};
      const withdrawalsRef = collection(db, 'withdrawals');

      let q = query(withdrawalsRef, limitDoc(limitVal));
      if (status) {
        q = query(withdrawalsRef, where('status', '==', status), limitDoc(limitVal));
      }

      const snap = await getDocs(q);
      let withdrawals = [];
      snap.forEach((wDoc) => {
        const data = wDoc.data();
        if (userId && data.userId !== userId && data.playerId !== userId) return;
        if (network && data.network !== network && data.blockchain !== network) return;
        if (search) {
          const s = search.toLowerCase();
          const matchId = (data.withdrawalId || wDoc.id || '').toLowerCase().includes(s);
          const matchUser = (data.userId || '').toLowerCase().includes(s);
          const matchAddr = (data.destinationAddress || data.walletAddress || '').toLowerCase().includes(s);
          if (!matchId && !matchUser && !matchAddr) return;
        }
        withdrawals.push({ id: wDoc.id, ...data });
      });

      withdrawals.sort((a, b) => (b.createdAt || b.timestamp || 0) - (a.createdAt || a.timestamp || 0));

      return res.status(200).json({
        success: true,
        count: withdrawals.length,
        withdrawals
      });
    }

    if (action === 'get_withdrawal_details') {
      const { withdrawalId } = req.body || req.query || {};
      if (!withdrawalId) {
        return res.status(400).json({ success: false, error: 'Missing withdrawalId parameter.' });
      }

      const wRef = doc(db, 'withdrawals', withdrawalId);
      const wSnap = await getDoc(wRef);

      if (!wSnap.exists()) {
        return res.status(404).json({ success: false, error: `Withdrawal '${withdrawalId}' not found.` });
      }

      const withdrawalData = { id: wSnap.id, ...wSnap.data() };
      const userId = withdrawalData.userId || withdrawalData.playerId;

      // Fetch status timeline history
      const historyRef = collection(db, 'withdrawal_status_history');
      const hQuery = query(historyRef, where('withdrawalId', '==', withdrawalId));
      const hSnap = await getDocs(hQuery);

      const statusTimeline = [];
      hSnap.forEach((d) => statusTimeline.push({ id: d.id, ...d.data() }));
      statusTimeline.sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0));

      // Fetch user wallet address history
      const addrRef = collection(db, 'wallet_address_history');
      const aQuery = query(addrRef, where('userId', '==', userId));
      const aSnap = await getDocs(aQuery);

      const addressHistory = [];
      aSnap.forEach((d) => addressHistory.push({ id: d.id, ...d.data() }));
      addressHistory.sort((a, b) => (b.changedAt || b.timestamp || 0) - (a.changedAt || a.timestamp || 0));

      return res.status(200).json({
        success: true,
        withdrawal: withdrawalData,
        statusTimeline,
        addressHistory
      });
    }

    if (action === 'run_reconciliation') {
      const { userId } = req.body || req.query || {};

      if (userId) {
        const result = await reconcileUserWallet(db, userId);
        return res.status(200).json({ success: true, result });
      } else {
        const batchResult = await reconcileAllWallets(db, limitVal);
        return res.status(200).json({ success: true, batchResult });
      }
    }

    if (action === 'update_risk_settings') {
      const {
        maxWithdrawalAmountPerDay,
        maxWithdrawalCountPerDay,
        accountAgeReviewHours,
        walletChangeLockHours,
        highRiskThreshold,
        mediumRiskThreshold,
        autoWithdrawEnabled
      } = req.body || {};

      const settingsRef = doc(db, 'config', 'withdrawal_settings');
      const updatedData = {
        maxWithdrawalAmountPerDay: Number(maxWithdrawalAmountPerDay || 5000),
        maxWithdrawalCountPerDay: Number(maxWithdrawalCountPerDay || 3),
        accountAgeReviewHours: Number(accountAgeReviewHours || 24),
        walletChangeLockHours: Number(walletChangeLockHours || 24),
        highRiskThreshold: Number(highRiskThreshold || 70),
        mediumRiskThreshold: Number(mediumRiskThreshold || 40),
        autoWithdrawEnabled: autoWithdrawEnabled !== undefined ? Boolean(autoWithdrawEnabled) : true,
        updatedAt: Date.now()
      };

      await setDoc(settingsRef, updatedData, { merge: true });

      return res.status(200).json({
        success: true,
        message: 'Risk Engine and Withdrawal settings updated successfully.',
        settings: updatedData
      });
    }

    if (action === 'retry_deposit') {
      const { depositId, adminId, reason } = req.body || {};

      if (!depositId) {
        return res.status(400).json({
          success: false,
          error: 'Missing depositId for retry action.'
        });
      }

      const depositRef = doc(db, 'deposits', depositId);
      const depositSnap = await getDoc(depositRef);

      if (!depositSnap.exists()) {
        return res.status(404).json({
          success: false,
          error: `Deposit '${depositId}' not found.`
        });
      }

      const data = depositSnap.data();
      const resolvedUserId = data.userId || data.playerId;
      const amount = Number(data.amount);

      if (data.status === 'completed' && data.credited) {
        return res.status(400).json({
          success: false,
          error: `Deposit '${depositId}' is already credited.`
        });
      }

      const walletRes = await walletService.deposit(
        resolvedUserId,
        amount,
        {
          depositId,
          adminId: adminId || 'admin_manual',
          reason: reason || 'Manual Admin Credit Override',
          source: 'admin_retry',
          description: `Manual Deposit Credit by Admin (${adminId || 'admin'}): $${amount}`
        },
        `manual_dep_${depositId}`,
        db
      );

      const timestampNow = Date.now();
      await updateDoc(depositRef, {
        status: 'completed',
        credited: true,
        creditedAt: timestampNow,
        completedAt: timestampNow,
        adminNotes: `Manually credited by admin ${adminId || 'admin'}: ${reason || 'N/A'}`,
        updatedAt: timestampNow
      });

      await addPaymentLog(
        'info',
        'admin',
        `Deposit ${depositId} manually credited by admin ${adminId || 'admin'}. Amount: $${amount}`,
        `Reason: ${reason || 'Manual override'}`
      );

      return res.status(200).json({
        success: true,
        message: `Deposit ${depositId} successfully credited to user ${resolvedUserId}.`,
        newBalance: walletRes.balanceAfter
      });
    }

    if (action === 'payment_logs') {
      const logsRef = collection(db, 'paymentLogs');
      const snap = await getDocs(query(logsRef, limitDoc(limitVal)));
      let logs = [];
      snap.forEach((lDoc) => logs.push({ id: lDoc.id, ...lDoc.data() }));
      logs.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

      return res.status(200).json({
        success: true,
        count: logs.length,
        logs
      });
    }

    return res.status(400).json({
      success: false,
      error: `Unknown admin action '${action}'. Supported: summary, list_deposits, list_withdrawals, get_withdrawal_details, run_reconciliation, update_risk_settings, retry_deposit, payment_logs`
    });

  } catch (err) {
    console.error('[Admin Payments API Error]:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Failed to execute admin payment action.'
    });
  }
}
