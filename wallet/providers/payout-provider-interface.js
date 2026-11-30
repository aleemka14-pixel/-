/**
 * Abstract Base Class for Real Production Payout Providers.
 * Defines standard contract for withdrawal execution, address validation,
 * status checks, and webhook handling.
 */
export class PayoutProviderInterface {
  constructor() {
    this.name = 'PayoutProviderInterface';
  }

  /**
   * Validates destination wallet address / account details syntax.
   * @param {string} destinationAddress
   * @param {string} network
   * @returns {Promise<{ isValid: boolean, reason?: string }>}
   */
  async validateDestination(destinationAddress, network) {
    throw new Error('PayoutProviderInterface.validateDestination must be implemented by subclass.');
  }

  /**
   * Creates a payout with a legitimate external provider gateway / RPC node.
   * @param {Object} params
   * @returns {Promise<{ success: boolean, payoutId?: string, txHash?: string, status: string, error?: string, errorCode?: string }>}
   */
  async createPayout(params) {
    throw new Error('PayoutProviderInterface.createPayout must be implemented by subclass.');
  }

  /**
   * Retrieves current status of an existing payout from provider gateway.
   * @param {string} payoutId
   * @returns {Promise<{ status: string, txHash?: string, confirmations?: number }>}
   */
  async getPayoutStatus(payoutId) {
    throw new Error('PayoutProviderInterface.getPayoutStatus must be implemented by subclass.');
  }

  /**
   * Verifies and processes provider IPN / webhook payload.
   * @param {Object} headers
   * @param {Object} payload
   * @returns {Promise<{ isValid: boolean, status?: string, payoutId?: string, txHash?: string }>}
   */
  async handleWebhook(headers, payload) {
    throw new Error('PayoutProviderInterface.handleWebhook must be implemented by subclass.');
  }
}

export default PayoutProviderInterface;
