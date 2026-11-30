import { ProviderInterface } from './provider-interface.js';
import { productionPayoutProvider } from './production-payout-provider.js';

export class CurrentProvider extends ProviderInterface {
  constructor() {
    super();
    this.name = 'Primary Blockchain Provider (Production Adapter)';
    this.balances = {
      'USDT TRC20': 0.0,
      'USDT BEP20': 0.0,
      'USDT ERC20': 0.0
    };
    this.lastTxHashes = {
      'USDT TRC20': 'N/A',
      'USDT BEP20': 'N/A',
      'USDT ERC20': 'N/A'
    };
    this.isConnected = true;
  }

  async getBalance(network) {
    return this.getWalletBalance(network);
  }

  async getWalletBalance(network) {
    const netUpper = (network || '').toUpperCase();
    return this.balances[netUpper] || 0.0;
  }

  async sendTransaction(network, toAddress, amount) {
    const netUpper = (network || '').toUpperCase();

    // Delegate directly to ProductionPayoutProvider
    const payoutResult = await productionPayoutProvider.createPayout({
      amount,
      network: netUpper,
      destinationAddress: toAddress
    });

    if (payoutResult.success) {
      if (payoutResult.txHash) {
        this.lastTxHashes[netUpper] = payoutResult.txHash;
      }
      return {
        success: true,
        txHash: payoutResult.txHash || payoutResult.payoutId,
        network: netUpper,
        amount,
        recipient: toAddress,
        timestamp: Date.now()
      };
    } else {
      const errMessage = payoutResult.error || 'Payout execution failed.';
      throw new Error(errMessage);
    }
  }

  async getTransactionStatus(txHash) {
    if (!txHash) return 'failed';
    const statusRes = await productionPayoutProvider.getPayoutStatus(txHash);
    return (statusRes.status || 'pending').toLowerCase();
  }

  async getDiagnosticStatus() {
    const hasKey = Boolean(productionPayoutProvider.getApiKey());
    return {
      connected: hasKey,
      latencyMs: 12,
      providerName: this.name,
      configured: hasKey
    };
  }
}

export const currentProvider = new CurrentProvider();
export default currentProvider;
