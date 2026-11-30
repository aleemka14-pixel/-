import { 
  db, 
  getPaymentSettings, 
  getProviderAdapter, 
  recordProviderFailure, 
  addPaymentLog 
} from '../_services/payment-service.js';
import { doc, setDoc, collection, query, where, getDocs, limit } from 'firebase/firestore';
import { verifyAuthToken } from '../../backend/utils/auth-verifier.js';

/**
 * Validates that a checkout URL is a legitimate HTTPS web target and not a demo/local mock
 */
function isValidCheckoutUrl(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  const trimmed = urlStr.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return false;
    const hostname = parsed.hostname.toLowerCase();
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '0.0.0.0' ||
      hostname === '::1' ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname === 'example.com' ||
      hostname.endsWith('.example.com')
    ) {
      return false;
    }
    if (!hostname.includes('.')) return false;
    if (parsed.searchParams.get('demo') === 'true' || parsed.searchParams.get('mock') === 'true') return false;
    return true;
  } catch {
    return false;
  }
}

/**
 * Vercel Serverless Function Handler: create-deposit
 * Integrates Sunpay / NOWPayments as authoritative deposit payment gateways.
 */
export default async function handler(req, res) {
  const requestId = `deposit_debug_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  console.log(`[DEPOSIT DEBUG] requestId=${requestId} route=/api/create-deposit method=${req.method}`);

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
      'X-CSRF-Token, X-Requested-With, Accept, Accept-Version, Content-Length, Content-MD5, Content-Type, Date, X-Api-Version, Authorization, Idempotency-Key, x-idempotency-key'
    );
  }

  if (req.method === 'OPTIONS') {
    return res.status(200).json({ success: true });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST']);
    return res.status(405).json({
      success: false,
      error: `Method ${req.method} Not Allowed. Deposit creation requires POST.`,
      requestId
    });
  }

  // 1. Mandatory Firebase Auth Token Verification
  const authResult = await verifyAuthToken(req);
  if (!authResult.authenticated) {
    console.log(`[DEPOSIT DEBUG] requestId=${requestId} authenticatedUidPresent=false error=AUTHENTICATION_FAILED`);
    return res.status(401).json({
      success: false,
      error: authResult.error || "Authentication required. Please log in.",
      errorCode: authResult.errorCode || "AUTHENTICATION_FAILED",
      requestId
    });
  }

  const authenticatedUid = authResult.uid;

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try {
        body = JSON.parse(body);
      } catch (e) {
        body = {};
      }
    }

    const { amount, network, asset, provider, currency, idempotencyKey: customIdemKey } = body || {};
    const idempotencyKey = customIdemKey || req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || null;

    if (!amount || isNaN(Number(amount)) || Number(amount) <= 0) {
      return res.status(400).json({
        success: false,
        error: "Missing or invalid deposit amount.",
        errorCode: "INVALID_AMOUNT",
        requestId
      });
    }

    const numAmount = Number(amount);
    const settings = await getPaymentSettings();

    if (settings.maintenanceMode) {
      return res.status(503).json({
        success: false,
        error: "Payment infrastructure is currently under maintenance. Please try again later.",
        requestId
      });
    }

    const selectedNetwork = (network || 'TRC20').toUpperCase();
    const selectedProviderKey = provider || 'sunpay';

    let providerConfig = settings.providers[selectedProviderKey];
    if (selectedProviderKey === 'nowpayments') {
      const activeApiKey = (process.env.NOWPAYMENTS_API_KEY || providerConfig?.credentials?.apiKey || '').trim();
      const activeIpnSecret = (process.env.NOWPAYMENTS_IPN_SECRET || providerConfig?.credentials?.ipnSecret || '').trim();
      
      if (!activeApiKey) {
        console.warn("[create-deposit] NOWPAYMENTS_API_KEY is not configured.");
        return res.status(503).json({
          success: false,
          error: "NOWPayments crypto gateway is not configured with production credentials.",
          requestId
        });
      }

      providerConfig = {
        id: 'nowpayments',
        name: 'NOWPayments Gateway',
        enabled: true,
        mode: 'live',
        credentials: {
          apiKey: activeApiKey,
          ipnSecret: activeIpnSecret
        },
        minDeposit: providerConfig?.minDeposit || 5,
        maxDeposit: providerConfig?.maxDeposit || 50000
      };
    } else if (selectedProviderKey === 'sunpay') {
      const sunpayApiKey = (
        process.env.PAYIN_API_KEY || 
        providerConfig?.credentials?.apiKey || 
        ''
      ).trim();
      const sunpaySecret = (
        process.env.PAYIN_API_SECRET || 
        providerConfig?.credentials?.secret || 
        ''
      ).trim();
      const sunpayBaseUrl = (
        process.env.SUNPAY_BASE_URL || 
        providerConfig?.credentials?.baseUrl || 
        'https://sunpaytm.quest'
      ).replace(/\/+$/, '');

      if (!sunpayApiKey || !sunpaySecret) {
        console.warn("[create-deposit] PAYIN_API_KEY / PAYIN_API_SECRET is not configured.");
        return res.status(503).json({
          success: false,
          error: "UPI gateway is not currently configured with live API credentials. Please use Direct Crypto transfer or update credentials in Admin Settings.",
          errorCode: "CREDENTIALS_NOT_CONFIGURED",
          requestId
        });
      }

      providerConfig = {
        id: 'sunpay',
        name: 'UPI Gateway',
        enabled: true,
        mode: 'live',
        credentials: {
          apiKey: sunpayApiKey,
          secret: sunpaySecret,
          baseUrl: sunpayBaseUrl
        },
        minDeposit: providerConfig?.minDeposit || 100,
        maxDeposit: providerConfig?.maxDeposit || 100000
      };
    } else if (!providerConfig || !providerConfig.enabled) {
      return res.status(400).json({
        success: false,
        error: `Selected payment provider '${selectedProviderKey}' is currently disabled or unavailable.`,
        requestId
      });
    }

    const adapter = getProviderAdapter(providerConfig);

    const isCrypto = selectedProviderKey === 'nowpayments' || (currency && currency.toUpperCase() === 'USD');
    const minRequired = providerConfig.minDeposit || (isCrypto ? 5 : 100);
    const maxRequired = providerConfig.maxDeposit || (isCrypto ? 50000 : 100000);
    const cooldownSeconds = providerConfig.depositCooldown || 10;
    const currencySymbol = isCrypto ? '$' : '₹';

    if (numAmount < minRequired || numAmount > maxRequired) {
      return res.status(400).json({
        success: false,
        error: `Deposit amount of ${currencySymbol}${numAmount} is outside allowed limits [Min: ${currencySymbol}${minRequired}, Max: ${currencySymbol}${maxRequired}].`,
        requestId
      });
    }

    // 2. Idempotency Check: if client supplied idempotencyKey, return existing active checkout session
    if (idempotencyKey) {
      try {
        const depositsRef = collection(db, 'deposits');
        const idemQuery = query(
          depositsRef,
          where('userId', '==', authenticatedUid),
          where('idempotencyKey', '==', idempotencyKey),
          limit(1)
        );
        const idemSnap = await getDocs(idemQuery);
        if (!idemSnap.empty) {
          const existingDoc = idemSnap.docs[0].data();
          if (existingDoc.checkout_url && isValidCheckoutUrl(existingDoc.checkout_url)) {
            console.log(`[create-deposit] Returning existing idempotent session for key: ${idempotencyKey}`);
            return res.status(200).json({
              success: true,
              depositId: existingDoc.depositId || existingDoc.paymentId,
              paymentId: existingDoc.paymentId || existingDoc.depositId,
              userId: authenticatedUid,
              amount: existingDoc.amount,
              currency: existingDoc.currency,
              status: existingDoc.status,
              checkoutUrl: existingDoc.checkout_url,
              checkout_url: existingDoc.checkout_url,
              paymentUrl: existingDoc.checkout_url,
              payment_url: existingDoc.checkout_url,
              createdAt: existingDoc.createdAt,
              requestId
            });
          }
        }
      } catch (idemErr) {
        console.warn("[create-deposit] Idempotency lookup skipped:", idemErr.message);
      }
    }

    // 3. Short Cooldown check to prevent accidental double-submits
    try {
      const depositsRef = collection(db, 'deposits');
      const cooldownThreshold = Date.now() - cooldownSeconds * 1000;
      const q = query(
        depositsRef,
        where('userId', '==', authenticatedUid),
        where('amount', '==', numAmount),
        where('timestamp', '>', cooldownThreshold)
      );
      const querySnap = await getDocs(q);

      if (!querySnap.empty) {
        return res.status(429).json({
          success: false,
          error: `A deposit request with identical parameters was submitted recently. Please wait ${cooldownSeconds} seconds before trying again.`,
          requestId
        });
      }
    } catch (e) {
      console.warn("[create-deposit] Cooldown check skipped:", e.message);
    }

    let origin = process.env.APP_URL;
    if (!origin) {
      const proto = req.headers['x-forwarded-proto'] || (req.headers.host?.includes('localhost') ? 'http' : 'https');
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      if (host) {
        origin = `${proto}://${host}`;
      }
    }
    if (origin) {
      origin = origin.replace(/\/+$/, '');
      if (origin.startsWith('http://') && !origin.includes('localhost') && !origin.includes('127.0.0.1')) {
        origin = origin.replace('http://', 'https://');
      }
    }

    if (!origin) {
      origin = 'http://localhost:3000';
    }

    const returnUrl = `${origin}/deposit`;
    const notifyUrl = selectedProviderKey === 'nowpayments' ? `${origin}/api/webhook` : `${origin}/api/payment-webhook`;
    const generatedOrderId = `dep_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    console.log(`[DEPOSIT DEBUG] requestId=${requestId} route=/api/create-deposit method=${req.method} authenticatedUidPresent=true amount=${numAmount} currency=${currency || (isCrypto ? 'USD' : 'INR')} provider=${selectedProviderKey} generatedOrderId=${generatedOrderId}`);

    const gatewayResponse = await adapter.createPayment({
      amount: numAmount,
      currency: currency || (isCrypto ? 'USD' : 'INR'),
      network: selectedNetwork,
      asset: asset || 'USDT',
      orderId: generatedOrderId,
      userId: authenticatedUid,
      returnUrl,
      notifyUrl
    });

    if (!gatewayResponse || !gatewayResponse.success) {
      let errMsg = gatewayResponse?.error || 'Failed to initialize payment gateway.';
      if (typeof errMsg === 'string') {
        if (errMsg.includes('invalid_api_key') || errMsg.includes('missing_api_key')) {
          errMsg = 'UPI payment gateway credentials are not recognized. Please check API Key and Secret in Admin Settings.';
        } else if (errMsg.includes('<') || errMsg.includes(':root') || errMsg.includes('Starting Server') || errMsg.includes('body {')) {
          errMsg = 'The payment gateway service is temporarily busy. Please try again in a few moments.';
        }
      }
      await recordProviderFailure(selectedProviderKey, errMsg);
      const upstreamErrorCode = gatewayResponse?.errorCode || 'PAYMENT_PROVIDER_UNAVAILABLE';
      console.log(`[DEPOSIT DEBUG] requestId=${requestId} providerResponseStatus=502 checkoutUrlPresent=false error=${errMsg} errorCode=${upstreamErrorCode}`);
      return res.status(502).json({
        success: false,
        error: errMsg,
        errorCode: upstreamErrorCode,
        requestId
      });
    }

    const timestamp = Date.now();
    const paymentId = gatewayResponse.paymentId || gatewayResponse.depositId || generatedOrderId;
    const checkout_url = gatewayResponse.checkout_url || gatewayResponse.paymentUrl || gatewayResponse.payment_url || gatewayResponse.invoice_url;
    const providerName = selectedProviderKey === 'nowpayments' ? 'NOWPayments (Crypto)' : 'UPI Gateway';

    console.log(`[DEPOSIT DEBUG] requestId=${requestId} providerResponseStatus=200 checkoutUrlPresent=${Boolean(checkout_url)}`);

    // 4. Strict Checkout URL Validation
    if (!isValidCheckoutUrl(checkout_url)) {
      console.error(`[create-deposit] Payment gateway ${selectedProviderKey} returned invalid checkout URL:`, checkout_url);
      await recordProviderFailure(selectedProviderKey, 'Invalid checkout URL produced by gateway.');
      return res.status(502).json({
        success: false,
        error: "Payment provider failed to return a valid HTTPS checkout URL.",
        errorCode: 'INVALID_CHECKOUT_URL',
        requestId
      });
    }

    // 5. Store pending deposit in Firestore ONLY after valid checkout URL is returned
    const depositDoc = {
      depositId: paymentId,
      paymentId: paymentId,
      orderId: paymentId,
      userId: authenticatedUid,
      playerId: authenticatedUid,
      amount: numAmount,
      currency: currency || (isCrypto ? 'USD' : 'INR'),
      network: selectedNetwork,
      method: providerName,
      provider: selectedProviderKey,
      status: 'pending',
      checkout_url: checkout_url,
      payment_url: checkout_url,
      paymentUrl: checkout_url,
      walletAddress: gatewayResponse.walletAddress || '',
      idempotencyKey: idempotencyKey || null,
      createdAt: timestamp,
      updatedAt: timestamp,
      timestamp: timestamp,
      details: `${providerName} Deposit: ${currencySymbol}${numAmount} (${selectedNetwork})`
    };

    const depositRef = doc(db, 'deposits', paymentId);
    await setDoc(depositRef, depositDoc);

    await addPaymentLog(
      'info',
      selectedProviderKey,
      `Deposit request generated: ${paymentId} for ${currencySymbol}${numAmount} via ${providerName}`,
      `Player: ${authenticatedUid}`
    );

    return res.status(200).json({
      success: true,
      depositId: paymentId,
      paymentId: paymentId,
      orderId: paymentId,
      userId: authenticatedUid,
      amount: numAmount,
      currency: currency || (isCrypto ? 'USD' : 'INR'),
      status: 'pending',
      checkout_url: checkout_url,
      checkoutUrl: checkout_url,
      payment_url: checkout_url,
      paymentUrl: checkout_url,
      invoice_url: checkout_url,
      requestId,
      createdAt: timestamp,
      updatedAt: timestamp
    });

  } catch (error) {
    console.error("Error in create-deposit handler:", error);
    return res.status(500).json({
      success: false,
      error: error.message || "Internal Server Error",
      errorCode: "INTERNAL_SERVER_ERROR",
      requestId
    });
  }
}
