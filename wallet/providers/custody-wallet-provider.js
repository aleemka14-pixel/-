import { ProviderInterface } from './provider-interface.js';
import { productionPayoutProvider } from './production-payout-provider.js';

export class CustodyWalletProvider extends ProviderInterface {
  constructor() {
    super();
    this.name = 'Institutional Custody Provider (Production Adapter)';
    this.balances = { 'USDT TRC20': 0.0, 'USDT BEP20': 0.0, 'USDT ERC20': 0.0 };
    this.lastTxHashes = {};
  }

  async getWalletBalance(network) {
    const netUpper = (network || '').toUpperCase();
    return this.balances[netUpper] || 0.0;
  }

  async sendTransaction(network, toAddress, amount) {
    const netUpper = (network || '').toUpperCase();
    const payoutResult = await productionPayoutProvider.createPayout({
      amount,
      network: netUpper,
      destinationAddress: toAddress
    });

    if (payoutResult.success) {
      if (payoutResult.txHash) this.lastTxHashes[netUpper] = payoutResult.txHash;
      return {
        success: true,
        txHash: payoutResult.txHash || payoutResult.payoutId,
        network: netUpper,
        amount,
        recipient: toAddress,
        timestamp: Date.now()
      };
    } else {
      throw new Error(payoutResult.error || 'Custody Payout execution failed.');
    }
  }

  async getTransactionStatus(txHash) {
    if (!txHash) return 'failed';
    const statusRes = await productionPayoutProvider.getPayoutStatus(txHash);
    return (statusRes.status || 'pending').toLowerCase();
  }

  async getDiagnosticStatus() {
    const hasKey = Boolean(productionPayoutProvider.getApiKey());
    return { connected: hasKey, latencyMs: 20, providerName: this.name, configured: hasKey };
  }
}

export const custodyWalletProvider = new CustodyWalletProvider();
export default custodyWalletProvider;
