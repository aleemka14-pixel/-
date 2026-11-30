import createDepositHandler from './_handlers/create-deposit.js';
import createPaymentHandler from './_handlers/create-payment.js';
import createWithdrawHandler from './_handlers/create-withdraw.js';
import healthHandler from './_handlers/health.js';
import paymentWebhookHandler from './_handlers/payment-webhook.js';
import webhookHandler from './_handlers/webhook.js';

import adminPaymentsHandler from './_handlers/admin/payments.js';
import adminProcessWithdrawalHandler from './_handlers/admin/process-withdrawal.js';
import adminSystemHealthHandler from './_handlers/admin/system-health.js';
import adminTriggerJobHandler from './_handlers/admin/trigger-job.js';
import adminVerifyAuthHandler from './_handlers/admin/verify-auth.js';
import adminWalletIntegrityHandler from './_handlers/admin/wallet-integrity.js';
import adminWalletStatusHandler from './_handlers/admin/wallet-status.js';
import adminWalletAdjustHandler from './_handlers/admin/wallet/adjust.js';
import adminWalletDepositHandler from './_handlers/admin/wallet/deposit.js';
import adminWalletWithdrawHandler from './_handlers/admin/wallet/withdraw.js';

import walletDepositHandler from './_handlers/wallet/deposit.js';
import walletTransactionHandler from './_handlers/wallet/transaction.js';
import walletWithdrawHandler from './_handlers/wallet/withdraw.js';
import matrixRouter from './_handlers/matrix/router.js';

const routes = {
  '/api/create-deposit': createDepositHandler,
  '/create-deposit': createDepositHandler,
  '/api/create-payment': createPaymentHandler,
  '/create-payment': createPaymentHandler,
  '/api/create-withdraw': createWithdrawHandler,
  '/create-withdraw': createWithdrawHandler,
  '/api/create-withdrawal': createWithdrawHandler,
  '/create-withdrawal': createWithdrawHandler,
  '/api/health': healthHandler,
  '/health': healthHandler,
  '/api/payment-webhook': paymentWebhookHandler,
  '/payment-webhook': paymentWebhookHandler,
  '/api/webhook': webhookHandler,
  '/webhook': webhookHandler,

  '/api/admin/payments': adminPaymentsHandler,
  '/admin/payments': adminPaymentsHandler,
  '/api/admin/process-withdrawal': adminProcessWithdrawalHandler,
  '/admin/process-withdrawal': adminProcessWithdrawalHandler,
  '/api/admin/system-health': adminSystemHealthHandler,
  '/admin/system-health': adminSystemHealthHandler,
  '/api/admin/trigger-job': adminTriggerJobHandler,
  '/admin/trigger-job': adminTriggerJobHandler,
  '/api/admin/verify-auth': adminVerifyAuthHandler,
  '/admin/verify-auth': adminVerifyAuthHandler,
  '/api/admin/wallet-integrity': adminWalletIntegrityHandler,
  '/admin/wallet-integrity': adminWalletIntegrityHandler,
  '/api/admin/wallet-status': adminWalletStatusHandler,
  '/admin/wallet-status': adminWalletStatusHandler,
  '/api/admin/wallet/adjust': adminWalletAdjustHandler,
  '/admin/wallet/adjust': adminWalletAdjustHandler,
  '/api/admin/wallet/deposit': adminWalletDepositHandler,
  '/admin/wallet/deposit': adminWalletDepositHandler,
  '/api/admin/wallet/withdraw': adminWalletWithdrawHandler,
  '/admin/wallet/withdraw': adminWalletWithdrawHandler,

  '/api/wallet/deposit': walletDepositHandler,
  '/wallet/deposit': walletDepositHandler,
  '/api/wallet/transaction': walletTransactionHandler,
  '/wallet/transaction': walletTransactionHandler,
  '/api/wallet/withdraw': walletWithdrawHandler,
  '/wallet/withdraw': walletWithdrawHandler,
};

/**
 * Central Vercel Serverless Gateway Router
 * Consolidates all backend API routes under 1 serverless function to prevent Vercel Hobby tier function limit errors.
 * Compatible with both Express middleware and Vercel Serverless execution.
 */
export async function handler(req, res) {
  if (res.setHeader && !res.headersSent) {
    res.setHeader('Content-Type', 'application/json');
    const origin = req.headers?.origin || req.headers?.Origin;
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
    } else {
      res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET,OPTIONS,PATCH,DELETE,POST,PUT');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, Idempotency-Key, x-idempotency-key, x-admin-passkey, X-Admin-Passkey'
    );
  }

  if (req.method === 'OPTIONS') {
    return res.status(200).json({ success: true });
  }

  try {
    let resolvedPath = '';

    // 1. Check if Vercel rewrite passed __route in query
    if (req.query && req.query.__route) {
      resolvedPath = req.query.__route;
    } else if (req.url && req.url.includes('__route=')) {
      try {
        const dummyBase = 'http://localhost';
        const parsed = new URL(req.url, dummyBase);
        const qRoute = parsed.searchParams.get('__route');
        if (qRoute) resolvedPath = qRoute;
      } catch (e) {
        // ignore url parsing error
      }
    }

    // 2. Check Vercel / reverse proxy incoming headers
    if (!resolvedPath) {
      const forwardedUri = req.headers?.['x-forwarded-uri'] || req.headers?.['x-original-uri'] || req.headers?.['x-matched-path'];
      if (forwardedUri && !forwardedUri.includes('/api/index')) {
        resolvedPath = forwardedUri.split('?')[0];
      }
    }

    // 3. Fallback to Express originalUrl, req.url, or req.path
    if (!resolvedPath) {
      const raw = req.originalUrl || req.url || req.path || '/api';
      const cleanRaw = raw.split('?')[0];
      // If cleanRaw points to /api/index, try to see if x-now-route-matches exists
      if ((cleanRaw === '/api/index' || cleanRaw === '/api/index.js') && req.headers?.['x-now-route-matches']) {
        const matchHeader = String(req.headers['x-now-route-matches']);
        const m = matchHeader.match(/1=([^&]+)/);
        if (m && m[1]) {
          resolvedPath = decodeURIComponent(m[1]);
        }
      } else {
        resolvedPath = cleanRaw;
      }
    }

    let pathname = resolvedPath.startsWith('/') ? resolvedPath : '/' + resolvedPath;

    if (pathname.length > 1 && pathname.endsWith('/')) {
      pathname = pathname.slice(0, -1);
    }
    if (pathname.endsWith('.js')) {
      pathname = pathname.slice(0, -3);
    }

    // Ensure we check with /api prefix
    const apiPath = pathname.startsWith('/api') ? pathname : `/api${pathname}`;
    const nonApiPath = pathname.startsWith('/api') ? pathname.substring(4) : pathname;

    const routeHandler = routes[apiPath] || routes[nonApiPath] || routes[pathname];

    if (routeHandler) {
      return await routeHandler(req, res);
    }

    if (apiPath.startsWith('/api/matrix')) {
      return await matrixRouter(req, res, apiPath);
    }

    if (pathname === '/api' || pathname === '') {
      return res.status(200).json({
        status: 'online',
        gateway: 'Centralized Serverless API Gateway',
        timestamp: Date.now()
      });
    }

    return res.status(404).json({
      success: false,
      error: `API Route '${pathname}' not found.`,
      errorCode: 'NOT_FOUND'
    });
  } catch (err) {
    console.error('[Central API Gateway Error]:', err);
    return res.status(500).json({
      success: false,
      error: err.message || 'Internal Serverless Gateway Error'
    });
  }
}

export { routes };
export default handler;
