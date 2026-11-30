import crypto from 'crypto';

/**
 * Validates that a checkout URL is a legitimate HTTPS web target and not a demo/local mock
 * @param {string} urlStr - The URL string to validate
 * @returns {boolean}
 */
export function isValidCheckoutUrl(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return false;
  const trimmed = urlStr.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    // Protocol must strictly be HTTPS
    if (parsed.protocol !== 'https:') return false;

    // Hostname must exist and cannot be localhost / internal / loopback / demo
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

    // Must have at least one dot in hostname (valid domain)
    if (!hostname.includes('.')) return false;

    // Reject explicit demo/mock query flags
    if (parsed.searchParams.get('demo') === 'true' || parsed.searchParams.get('mock') === 'true') {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Sunpay (Sunpays) Payment Gateway Service Driver
 * Implements the official Sunpays API (v1 pay-ins) with HMAC-SHA256 signature verification.
 * Authoritative production driver for UPI/Sunpay pay-in operations.
 */
export class SunpayService {
  constructor() {
    this.name = 'sunpay';
    // Strictly use production environment variables
    this.apiKey = (process.env.PAYIN_API_KEY || '').trim();
    this.secret = (process.env.PAYIN_API_SECRET || '').trim();
    this.baseUrl = (process.env.SUNPAY_BASE_URL || 'https://sunpaytm.quest').trim();
  }

  /**
   * Generates HMAC-SHA256 hex signature for raw JSON payload
   * @param {string|Object} payload - Raw string or JS object payload
   * @param {string} secretKey - Sunpays secret key
   * @returns {string} HMAC-SHA256 hex signature
   */
  generateHmacSignature(payload, secretKey) {
    if (!secretKey) return '';
    const rawBody = typeof payload === 'string' ? payload : JSON.stringify(payload);
    return crypto.createHmac('sha256', secretKey).update(rawBody).digest('hex');
  }

  /**
   * Initiates a deposit payment order with Sunpays API
   * @param {Object} options - { userId, amount, currency, orderId, returnUrl, notifyUrl, apiKey, secret, baseUrl, customerName, customerPhone, customerEmail, method }
   * @returns {Promise<Object>} { success, depositId, paymentId, orderId, paymentUrl, checkout_url, amount, currency, status, error, errorCode }
   */
  async createPayment(options = {}) {
    const { 
      userId, 
      amount, 
      currency = 'INR', 
      orderId, 
      returnUrl, 
      notifyUrl,
      apiKey: optApiKey,
      secret: optSecret,
      baseUrl: optBaseUrl,
      customerName,
      customerPhone,
      customerEmail,
      method = 'upi'
    } = typeof options === 'object' && options !== null ? options : {};

    // Production credential resolution: explicit argument -> production env var -> instance config
    const apiKey = (optApiKey || process.env.PAYIN_API_KEY || this.apiKey || '').trim();
    const secret = (optSecret || process.env.PAYIN_API_SECRET || this.secret || '').trim();
    const baseUrl = (optBaseUrl || process.env.SUNPAY_BASE_URL || this.baseUrl || 'https://sunpaytm.quest').replace(/\/+$/, '').trim();

    const txnOrderId = orderId || `sun_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    if (!apiKey || !secret) {
      const missingCredsMsg = "PAYIN_API_KEY and PAYIN_API_SECRET are missing. Please configure Sunpay production credentials in environment variables or Admin Settings.";
      console.error('[Sunpay Order Creation Error]', missingCredsMsg);
      return {
        success: false,
        error: missingCredsMsg,
        errorCode: 'CREDENTIALS_NOT_CONFIGURED',
        depositId: txnOrderId,
        orderId: txnOrderId,
        status: 'failed'
      };
    }

    const numAmount = Number(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      return {
        success: false,
        error: "Invalid deposit amount for Sunpay payment creation.",
        errorCode: 'INVALID_AMOUNT',
        depositId: txnOrderId,
        orderId: txnOrderId,
        status: 'failed'
      };
    }

    // Official Sunpays Pay-in Payload Schema
    const payload = {
      order_id: txnOrderId,
      amount: numAmount,
      currency: currency || 'INR',
      method: method || 'upi',
      customer_name: customerName || 'Customer',
      customer_phone: customerPhone || '9999999999',
      customer_email: customerEmail || 'customer@example.com',
      notify_url: notifyUrl || `${process.env.APP_URL || ''}/api/payment-webhook`,
      return_url: returnUrl || `${process.env.APP_URL || ''}/deposit`,
      redirect_url: returnUrl || `${process.env.APP_URL || ''}/deposit`,
      metadata: {
        depositId: txnOrderId,
        userId: userId || '',
        return_url: returnUrl || `${process.env.APP_URL || ''}/deposit`
      }
    };

    // RAW JSON Body signing via HMAC-SHA256 (Preserved strictly)
    const rawBody = JSON.stringify(payload);
    const signature = this.generateHmacSignature(rawBody, secret);

    // Safe outgoing request logging (NO secrets, keys, or customer PII)
    console.log('[Sunpay Order Creation] Outgoing Request:', {
      endpoint: `${baseUrl}/api/public/v1/payins`,
      hasApiKey: Boolean(apiKey),
      hasSecret: Boolean(secret),
      order_id: txnOrderId,
      amount: numAmount
    });

    let response;
    try {
      response = await fetch(`${baseUrl}/api/public/v1/payins`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'x-api-key': apiKey,
          'x-signature': signature
        },
        body: rawBody,
        signal: AbortSignal.timeout(10000)
      });
    } catch (fetchErr) {
      const isTimeout = fetchErr.name === 'TimeoutError' || fetchErr.name === 'AbortError';
      const errMessage = isTimeout 
        ? 'Sunpay gateway timed out after 10 seconds. Please try again.'
        : (fetchErr.message || 'Network error while connecting to Sunpay API');

      console.log('[Sunpay Response Diagnostics]', {
        order_id: txnOrderId,
        amount: numAmount,
        httpStatus: isTimeout ? 504 : 502,
        contentType: 'none',
        gatewayCode: null,
        gatewayStatus: 'fetch_error',
        checkoutUrlExists: false,
        error: errMessage
      });

      return {
        success: false,
        error: errMessage,
        errorCode: isTimeout ? 'GATEWAY_TIMEOUT' : 'GATEWAY_NETWORK_ERROR',
        depositId: txnOrderId,
        orderId: txnOrderId,
        status: 'failed'
      };
    }

    const httpStatus = response.status;
    const contentType = response.headers.get('content-type') || '';

    // Handle non-JSON responses (HTML error pages, gateway maintenance pages, etc.)
    if (!contentType.includes('application/json')) {
      const resText = await response.text();
      const isHtml = resText.includes('<') || resText.includes(':root') || resText.includes('<!DOCTYPE') || resText.includes('<html');
      const sanitizedError = isHtml 
        ? `Payment gateway service returned an unexpected HTML response (HTTP ${httpStatus}).`
        : `Payment gateway returned non-JSON response (HTTP ${httpStatus}).`;

      console.log('[Sunpay Response Diagnostics]', {
        order_id: txnOrderId,
        amount: numAmount,
        httpStatus,
        contentType,
        gatewayCode: null,
        gatewayStatus: 'non_json_response',
        checkoutUrlExists: false,
        error: sanitizedError
      });

      return {
        success: false,
        error: sanitizedError,
        errorCode: 'GATEWAY_INVALID_RESPONSE_FORMAT',
        depositId: txnOrderId,
        orderId: txnOrderId,
        status: 'failed'
      };
    }

    // Parse JSON body safely
    let resData;
    try {
      resData = await response.json();
    } catch {
      const parseError = `Payment gateway returned unparseable JSON (HTTP ${httpStatus}).`;
      console.log('[Sunpay Response Diagnostics]', {
        order_id: txnOrderId,
        amount: numAmount,
        httpStatus,
        contentType,
        gatewayCode: null,
        gatewayStatus: 'malformed_json',
        checkoutUrlExists: false,
        error: parseError
      });
      return {
        success: false,
        error: parseError,
        errorCode: 'GATEWAY_MALFORMED_JSON',
        depositId: txnOrderId,
        orderId: txnOrderId,
        status: 'failed'
      };
    }

    if (!resData || typeof resData !== 'object') {
      return {
        success: false,
        error: `Payment gateway returned invalid response data structure (HTTP ${httpStatus}).`,
        errorCode: 'GATEWAY_INVALID_RESPONSE',
        depositId: txnOrderId,
        orderId: txnOrderId,
        status: 'failed'
      };
    }

    // Check upstream HTTP error status (4xx, 5xx)
    if (httpStatus < 200 || httpStatus >= 300) {
      const gatewayErrorMsg = resData.message || resData.msg || resData.error || resData.data?.message || `Gateway returned HTTP ${httpStatus}`;
      console.log('[Sunpay Response Diagnostics]', {
        order_id: txnOrderId,
        amount: numAmount,
        httpStatus,
        contentType,
        gatewayCode: resData.code !== undefined ? resData.code : null,
        gatewayStatus: resData.status || resData.data?.status || null,
        checkoutUrlExists: false,
        error: String(gatewayErrorMsg).substring(0, 150)
      });
      return {
        success: false,
        error: `Payment gateway error (HTTP ${httpStatus}): ${gatewayErrorMsg}`,
        errorCode: 'GATEWAY_HTTP_ERROR',
        depositId: txnOrderId,
        orderId: txnOrderId,
        status: 'failed'
      };
    }

    // =========================================================================
    // HTTP 200 Handling: HTTP 200 alone must NEVER mean success.
    // Validate the gateway's application-level success/status/code field.
    // =========================================================================

    // 1. Explicit boolean success check
    if (resData.success === false) {
      const errMsg = resData.error || resData.message || resData.msg || "Payment gateway reported order creation failure.";
      console.log('[Sunpay Response Diagnostics]', {
        order_id: txnOrderId,
        amount: numAmount,
        httpStatus,
        contentType,
        gatewayCode: resData.code !== undefined ? resData.code : null,
        gatewayStatus: 'success_false',
        checkoutUrlExists: false,
        error: String(errMsg).substring(0, 150)
      });
      return {
        success: false,
        error: `Gateway application failure: ${errMsg}`,
        errorCode: 'GATEWAY_APPLICATION_FAILURE',
        depositId: txnOrderId,
        orderId: txnOrderId,
        status: 'failed'
      };
    }

    // 2. Gateway application response code check (e.g. code: 200, 0, 'SUCCESS')
    if (resData.code !== undefined && resData.code !== null) {
      const codeStr = String(resData.code).trim().toUpperCase();
      const validSuccessCodes = ['200', '0', '0000', 'SUCCESS', 'OK', 'TRUE'];
      if (!validSuccessCodes.includes(codeStr)) {
        const errMsg = resData.message || resData.msg || resData.error || `Gateway response code indicates failure: ${resData.code}`;
        console.log('[Sunpay Response Diagnostics]', {
          order_id: txnOrderId,
          amount: numAmount,
          httpStatus,
          contentType,
          gatewayCode: resData.code,
          gatewayStatus: 'error_code',
          checkoutUrlExists: false,
          error: String(errMsg).substring(0, 150)
        });
        return {
          success: false,
          error: `Gateway application error (Code ${resData.code}): ${errMsg}`,
          errorCode: 'GATEWAY_APPLICATION_FAILURE',
          depositId: txnOrderId,
          orderId: txnOrderId,
          status: 'failed'
        };
      }
    }

    // 3. Top-level status check (e.g. status: 'error', 'failed')
    if (resData.status !== undefined && resData.status !== null) {
      const statusStr = String(resData.status).trim().toLowerCase();
      const failureStatuses = ['error', 'failed', 'failure', 'fail', 'rejected', 'false', '0', 'cancelled'];
      if (failureStatuses.includes(statusStr)) {
        const errMsg = resData.message || resData.msg || resData.error || `Gateway returned failure status: ${resData.status}`;
        console.log('[Sunpay Response Diagnostics]', {
          order_id: txnOrderId,
          amount: numAmount,
          httpStatus,
          contentType,
          gatewayCode: resData.code !== undefined ? resData.code : null,
          gatewayStatus: resData.status,
          checkoutUrlExists: false,
          error: String(errMsg).substring(0, 150)
        });
        return {
          success: false,
          error: `Gateway reported status failure: ${errMsg}`,
          errorCode: 'GATEWAY_STATUS_FAILED',
          depositId: txnOrderId,
          orderId: txnOrderId,
          status: 'failed'
        };
      }
    }

    // 4. Nested data.status check if present
    if (resData.data && typeof resData.data === 'object' && resData.data.status !== undefined && resData.data.status !== null) {
      const dataStatusStr = String(resData.data.status).trim().toLowerCase();
      const failureStatuses = ['error', 'failed', 'failure', 'fail', 'rejected', 'false', '0', 'cancelled'];
      if (failureStatuses.includes(dataStatusStr)) {
        const errMsg = resData.data.message || resData.data.error || resData.message || `Gateway returned failure status: ${resData.data.status}`;
        console.log('[Sunpay Response Diagnostics]', {
          order_id: txnOrderId,
          amount: numAmount,
          httpStatus,
          contentType,
          gatewayCode: resData.code !== undefined ? resData.code : null,
          gatewayStatus: resData.data.status,
          checkoutUrlExists: false,
          error: String(errMsg).substring(0, 150)
        });
        return {
          success: false,
          error: `Gateway reported nested status failure: ${errMsg}`,
          errorCode: 'GATEWAY_STATUS_FAILED',
          depositId: txnOrderId,
          orderId: txnOrderId,
          status: 'failed'
        };
      }
    }

    // 5. Extract order/payment identifiers from gateway response
    const gatewayOrderId = 
      resData.data?.order_id || 
      resData.data?.orderId || 
      resData.order_id || 
      resData.orderId || 
      txnOrderId;

    const gatewayPaymentId = 
      resData.data?.payment_id || 
      resData.data?.paymentId || 
      resData.data?.payin_id || 
      resData.payment_id || 
      resData.paymentId || 
      gatewayOrderId;

    // 6. Extract checkout URL ONLY from explicit gateway properties.
    // NEVER fabricate or construct a checkout URL locally.
    const rawCheckoutUrl = 
      (typeof resData.checkout_url === 'string' && resData.checkout_url) ||
      (typeof resData.data?.checkout_url === 'string' && resData.data.checkout_url) ||
      (typeof resData.payment_url === 'string' && resData.payment_url) ||
      (typeof resData.data?.payment_url === 'string' && resData.data.payment_url) ||
      (typeof resData.pay_url === 'string' && resData.pay_url) ||
      (typeof resData.data?.pay_url === 'string' && resData.data.pay_url) ||
      '';

    const checkoutUrl = rawCheckoutUrl.trim();
    const urlValid = isValidCheckoutUrl(checkoutUrl);

    console.log('[Sunpay Response Diagnostics]', {
      order_id: txnOrderId,
      amount: numAmount,
      httpStatus,
      contentType,
      gatewayCode: resData.code !== undefined ? resData.code : null,
      gatewayStatus: resData.status || resData.data?.status || 'ok',
      checkoutUrlExists: Boolean(checkoutUrl),
      error: urlValid ? null : (!checkoutUrl ? 'Missing checkout URL' : 'Invalid/Insecure checkout URL')
    });

    // Validate checkout URL existence
    if (!checkoutUrl) {
      console.error('[Sunpay Order Creation Error] Gateway returned HTTP 200 without checkout_url:', resData);
      return {
        success: false,
        error: "Payment gateway returned HTTP 200 but did not provide a usable checkout URL.",
        errorCode: 'MISSING_CHECKOUT_URL',
        depositId: txnOrderId,
        orderId: txnOrderId,
        status: 'failed'
      };
    }

    // Validate checkout URL validity (must be HTTPS, valid domain, not localhost/internal/demo)
    if (!urlValid) {
      console.error('[Sunpay Order Creation Error] Gateway returned invalid checkout URL:', checkoutUrl);
      return {
        success: false,
        error: "Payment gateway returned an invalid or non-HTTPS checkout URL.",
        errorCode: 'INVALID_CHECKOUT_URL',
        depositId: txnOrderId,
        orderId: txnOrderId,
        status: 'failed'
      };
    }

    console.log('[Sunpay Order Creation] Success:', {
      paymentId: gatewayPaymentId,
      order_id: gatewayOrderId,
      checkout_url_verified: true
    });

    return {
      success: true,
      depositId: gatewayPaymentId,
      paymentId: gatewayPaymentId,
      orderId: gatewayOrderId,
      checkout_url: checkoutUrl,
      paymentUrl: checkoutUrl,
      amount: numAmount,
      currency: currency || 'INR',
      provider: 'sunpay',
      status: 'pending'
    };
  }

  /**
   * Queries Sunpay pay-in status
   * @param {string} orderId 
   */
  async verifyPayment(orderId) {
    const apiKey = (process.env.PAYIN_API_KEY || this.apiKey || '').trim();
    const secret = (process.env.PAYIN_API_SECRET || this.secret || '').trim();
    const baseUrl = (process.env.SUNPAY_BASE_URL || this.baseUrl || 'https://sunpaytm.quest').replace(/\/+$/, '').trim();

    const endpoint = `${baseUrl}/api/public/v1/payins/${orderId}`;
    const signature = this.generateHmacSignature(JSON.stringify({ order_id: orderId }), secret);

    try {
      const response = await fetch(endpoint, {
        method: 'GET',
        headers: {
          'Accept': 'application/json',
          'x-api-key': apiKey,
          'x-signature': signature
        }
      });

      if (response.ok) {
        const data = await response.json();
        return {
          success: true,
          status: data.status || data.data?.status || 'pending',
          raw: data
        };
      }
    } catch (e) {
      console.warn("[Sunpay verifyPayment] Query failed:", e.message);
    }

    return { success: false, status: 'unknown' };
  }

  /**
   * Processes and validates an incoming Sunpay Webhook using HMAC-SHA256
   * @param {Object} headers - Request headers
   * @param {Object} body - Parsed JSON request body
   * @param {string} [rawBodyString] - Optional raw string body
   */
  processWebhook(headers = {}, body = {}, rawBodyString = '', customSecret = '') {
    if (!body || typeof body !== 'object') {
      return { isValid: false, error: 'Invalid or missing webhook body' };
    }

    const secret = (customSecret || process.env.PAYIN_API_SECRET || this.secret || '').trim();

    // Read signature header (x-signature or X-Signature)
    const headerKeys = Object.keys(headers);
    const sigKey = headerKeys.find(k => k.toLowerCase() === 'x-signature');
    const receivedSignature = sigKey ? headers[sigKey] : '';

    if (secret && receivedSignature) {
      const stringToSign = rawBodyString || JSON.stringify(body);
      const computedSignature = this.generateHmacSignature(stringToSign, secret);

      if (computedSignature.toLowerCase() !== String(receivedSignature).toLowerCase()) {
        console.warn(`[Sunpay Webhook] HMAC Signature Mismatch. Expected: ${computedSignature}, Received: ${receivedSignature}`);
        return { isValid: false, error: 'Signature verification failed' };
      }
    }

    const orderId = body.order_id || body.depositId || body.orderId || body.out_trade_no || body.metadata?.depositId;
    const amount = Number(body.amount || 0);
    const statusRaw = String(body.status || '').toLowerCase();

    const isConfirmed = ['success', 'paid', 'completed', 'confirmed', 'trade_success', '1'].includes(statusRaw);

    return {
      isValid: true,
      orderId,
      amount,
      status: isConfirmed ? 'confirmed' : statusRaw,
      raw: body
    };
  }
}

export const sunpayService = new SunpayService();
export default sunpayService;
