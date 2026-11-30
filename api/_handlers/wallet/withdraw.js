import walletService from '../../../services/wallet-service.js';
import { verifyAuthToken } from '../../../backend/utils/auth-verifier.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,POST');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  // Mandatory Authentication Check
  const authResult = await verifyAuthToken(req);
  if (!authResult.authenticated) {
    return res.status(401).json({
      success: false,
      error: authResult.error,
      errorCode: authResult.errorCode
    });
  }

  try {
    const { userId, amount, metadata, idempotencyKey } = req.body || {};
    const targetUserId = userId || authResult.uid;

    if (authResult.uid !== targetUserId) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: You are not authorized to withdraw on behalf of another user account.'
      });
    }

    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
      return res.status(400).json({ success: false, error: 'Valid withdrawal amount is required' });
    }

    const result = await walletService.withdraw(
      targetUserId,
      Number(amount),
      metadata || {},
      idempotencyKey || null
    );

    return res.status(200).json({
      success: true,
      ...result
    });
  } catch (err) {
    console.error('[API Wallet Withdraw Error]:', err);
    return res.status(400).json({
      success: false,
      error: err.message || 'Withdrawal processing failed'
    });
  }
}
