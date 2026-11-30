import { PayoutProviderInterface } from './payout-provider-interface.js';
import { validateDestinationAddress } from '../../backend/services/withdrawal-validator.js';
import crypto from 'crypto';

/**
 * Production-Safe Payout Provider Adapter
 * Strictly interacts with real external payout gateways (NOWPayments Payouts API / RPC nodes).
 * Zero mock payout behavior: If credentials are missing, returns controlled `NOT_CONFIGURED`
 * error rather than pretending a payout succeeded or generating fake transaction hashes.
 */
export class ProductionPayoutProvider extends PayoutProviderInterface {
  constructor() {
    super();
    this.name = 'Production Payout Provider (NOWPayments / Crypto Gateway)';
  }

  /**
   * Helper to resolve active NOWPayments API Key
   */
  getApiKey(customKey = '') {
    const key = (customKey || process.env.NOWPAYMENTS_API_KEY || process.env.PAYOUT_API_KEY || '').trim();
    return key;
  }

  /**
   * Helper to resolve active IPN Secret
   */
  getIpnSecret(customSecret = '') {
    const secret = (customSecret || process.env.NOWPAYMENTS_IPN_SECRET || process.env.PAYOUT_IPN_SECRET || '').trim();
    return secret;
  }

  /**
   * Validates destination wallet address syntax
   */
  async validateDestination(destinationAddress, network) {
    const validation = validateDestinationAddress(destinationAddress, network);
    return {
      isValid: validation.isValid,
      reason: validation.reason || null
    };
  }

  /**
   * Creates a payout with the real payout provider gateway
   */
  async createPayout(params = {}) {
    const { 
      withdrawalId, 
      amount, 
      network = 'TRC20', 
      destinationAddress, 
      currency = 'USDT',
      apiKeyOverride = ''
    } = params;

    const apiKey = this.getApiKey(apiKeyOverride);

    // 1. Destination Address Validation
    const destCheck = await this.validateDestination(destinationAddress, network);
    if (!destCheck.isValid) {
      return {
        success: false,
        status: 'FAILED',
        error: destCheck.reason || 'Invalid destination address syntax.',
        errorCode: 'INVALID_DESTINATION_ADDRESS'
      };
    }

    // 2. Production Safety Guard: Check API Credentials
    if (!apiKey) {
      console.warn(`[ProductionPayoutProvider] Real payout provider API key (NOWPAYMENTS_API_KEY) is not configured. Holding withdrawal '${withdrawalId}' in PENDING state.`);
      return {
        success: false,
        status: 'NOT_CONFIGURED',
        error: 'PAYOUT_PROVIDER_NOT_CONFIGURED: Real payout provider credentials (e.g. NOWPAYMENTS_API_KEY) are missing or not configured in environment.',
        errorCode: 'PAYOUT_PROVIDER_NOT_CONFIGURED'
      };
    }

    // 3. Execute Real External Payout API Call (NOWPayments V1 Payout API)
    const endpoint = 'https://api.nowpayments.io/v1/payout';
    const payCurrencyMap = {
      'TRC20': 'usdttrc20',
      'BEP20': 'usdtbep20',
      'ERC20': 'usdterc20',
      'BTC': 'btc',
      'TRX': 'trx',
      'SOL': 'sol'
    };

    const netUpper = (network || '').toUpperCase();
    const payCurrency = payCurrencyMap[netUpper] || 'usdttrc20';

    const payload = {
      withdrawals: [
        {
          address: destinationAddress,
          amount: Number(amount),
          currency: payCurrency,
          ipn_callback_url: params.notifyUrl || process.env.PAYOUT_WEBHOOK_URL || '',
          extra_id: withdrawalId
        }
      ]
    };

    console.log(`[ProductionPayoutProvider] Sending real payout request for withdrawal '${withdrawalId}' to ${endpoint}:`, JSON.stringify({ ...payload, apiKey: '[PROTECTED]' }));

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      const responseText = await response.text();
      let data = {};
      try {
        data = JSON.parse(responseText);
      } catch (e) {
        console.error('[ProductionPayoutProvider] Failed to parse JSON response:', responseText.substring(0, 300));
      }

      if (response.ok && (data.id || data.withdrawals)) {
        const payoutItem = (data.withdrawals && data.withdrawals[0]) || data;
        const providerPayoutId = String(payoutItem.id || data.id || withdrawalId);
        const providerStatus = (payoutItem.status || 'processing').toLowerCase();
        const txHash = payoutItem.hash || payoutItem.txHash || null;

        console.log(`[ProductionPayoutProvider] Payout request accepted by provider! Payout ID: ${providerPayoutId}, Status: ${providerStatus}, TxHash: ${txHash || 'Pending confirmation'}`);

        return {
          success: true,
          status: providerStatus === 'finished' ? 'COMPLETED' : 'PROCESSING',
          payoutId: providerPayoutId,
          txHash: txHash || null,
          rawResponse: data
        };
      } else {
        const errMsg = data.message || data.error || `HTTP ${response.status}: ${responseText}`;
        console.error(`[ProductionPayoutProvider API Error]: ${errMsg}`);
        return {
          success: false,
          status: 'FAILED',
          error: `Provider API Error: ${errMsg}`,
          errorCode: 'PROVIDER_API_ERROR'
        };
      }

    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError') {
        console.error('[ProductionPayoutProvider] Gateway request timed out after 15 seconds.');
        return {
          success: false,
          status: 'TIMEOUT',
          error: 'Payout Gateway request timed out. Status pending asynchronous confirmation.',
          errorCode: 'GATEWAY_TIMEOUT'
        };
      }
      console.error('[ProductionPayoutProvider Exception]:', err.message);
      return {
        success: false,
        status: 'FAILED',
        error: `Payout Network Exception: ${err.message}`,
        errorCode: 'NETWORK_EXCEPTION'
      };
    }
  }

  /**
   * Retrieves payout status from real provider
   */
  async getPayoutStatus(payoutId, apiKeyOverride = '') {
    const apiKey = this.getApiKey(apiKeyOverride);
    if (!apiKey) {
      return {
        status: 'NOT_CONFIGURED',
        error: 'PAYOUT_PROVIDER_NOT_CONFIGURED'
      };
    }

    const endpoint = `https://api.nowpayments.io/v1/payout/${payoutId}`;
    try {
      const response = await fetch(endpoint, {
        method: 'GET',
        headers: { 'x-api-key': apiKey }
      });
      const data = await response.json();
      if (response.ok) {
        return {
          status: (data.status || 'processing').toUpperCase(),
          txHash: data.hash || data.txHash || null,
          confirmations: data.confirmations || 0
        };
      }
      return { status: 'UNKNOWN', error: data.message };
    } catch (err) {
      return { status: 'ERROR', error: err.message };
    }
  }

  /**
   * Handles webhook verification for payout IPN
   */
  async handleWebhook(headers = {}, payload = {}, customSecret = '') {
    const signature = headers['x-nowpayments-sig'] || headers['np-sig'] || headers['X-Nowpayments-Sig'];
    const secret = this.getIpnSecret(customSecret);

    if (!secret) {
      return { isValid: false, reason: 'Missing NOWPAYMENTS_IPN_SECRET' };
    }
    if (!signature) {
      return { isValid: false, reason: 'Missing x-nowpayments-sig signature header' };
    }

    try {
      const sortedKeys = Object.keys(payload).sort();
      const sortedObj = {};
      for (const key of sortedKeys) {
        sortedObj[key] = payload[key];
      }
      const stringifiedPayload = JSON.stringify(sortedObj);

      const calculatedSignature = crypto
        .createHmac('sha512', secret)
        .update(stringifiedPayload)
        .digest('hex');

      const isValid = calculatedSignature.toLowerCase() === String(signature).toLowerCase();
      return {
        isValid,
        status: (payload.status || payload.payment_status || '').toUpperCase(),
        payoutId: payload.id || payload.payout_id || payload.extra_id,
        txHash: payload.hash || payload.txHash || null
      };
    } catch (err) {
      return { isValid: false, reason: err.message };
    }
  }
}

export const productionPayoutProvider = new ProductionPayoutProvider();
export default productionPayoutProvider;
