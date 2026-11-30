import { matrixStore } from '../database/matrix-store.js';

/**
 * MATRIX EXTERNAL EXCHANGE PROVIDER ADAPTER ARCHITECTURE
 *
 * Cleanly separates:
 * - Model A: Native Matrix Markets (executed and settled inside Matrix)
 * - Model B: External Provider Markets (discovered in Matrix, routed externally)
 *
 * Strictly uses generic provider identifiers and never fabricates live external connections
 * when API credentials are not configured in server environment variables.
 */

export class ExchangeProviderAdapter {
  constructor(config) {
    this.id = config.id;
    this.name = config.name;
    this.baseUrl = config.baseUrl || '';
    this.apiKeyEnv = config.apiKeyEnv;
    this.apiSecretEnv = config.apiSecretEnv;
    this.baseUrlEnv = config.baseUrlEnv;
    this.rateLimitPerMin = config.rateLimitPerMin || 60;
    this.requestWindow = [];
    this.consecutiveFailures = 0;
    this.circuitOpenUntil = 0;
  }

  getCredentials() {
    const apiKey = this.apiKeyEnv ? process.env[this.apiKeyEnv] || '' : '';
    const apiSecret = this.apiSecretEnv ? process.env[this.apiSecretEnv] || '' : '';
    const baseUrl = (this.baseUrlEnv && process.env[this.baseUrlEnv]) || this.baseUrl || '';
    return {
      apiKey,
      apiSecret,
      baseUrl,
      configured: Boolean(apiKey && baseUrl),
    };
  }

  checkRateLimit() {
    const now = Date.now();
    this.requestWindow = this.requestWindow.filter((ts) => now - ts < 60000);
    if (this.requestWindow.length >= this.rateLimitPerMin) {
      throw new Error(`Provider ${this.name} rate limit reached (${this.rateLimitPerMin}/min).`);
    }
    this.requestWindow.push(now);
  }

  async executeWithRetry(fn, maxRetries = 2) {
    if (Date.now() < this.circuitOpenUntil) {
      throw new Error(`Provider ${this.name} circuit breaker open due to consecutive errors.`);
    }
    let lastError;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        this.checkRateLimit();
        const result = await fn();
        this.consecutiveFailures = 0;
        return result;
      } catch (err) {
        lastError = err;
        this.consecutiveFailures += 1;
        if (this.consecutiveFailures >= 5) {
          this.circuitOpenUntil = Date.now() + 60000;
        }
        if (attempt < maxRetries) {
          const backoffMs = 200 * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, backoffMs));
        }
      }
    }
    throw lastError;
  }

  async healthCheck() {
    const creds = this.getCredentials();
    const record = matrixStore.providers.get(this.id);
    if (!record || !record.enabled) {
      return {
        providerId: this.id,
        status: 'disabled',
        configured: creds.configured,
        latencyMs: 0,
        message: 'Disabled by administrator',
      };
    }
    if (!creds.configured) {
      return {
        providerId: this.id,
        status: 'unconfigured',
        configured: false,
        latencyMs: 0,
        message: `Missing server credentials (${this.apiKeyEnv}, ${this.baseUrlEnv}). Running in catalog discovery mode only.`,
      };
    }

    const start = Date.now();
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const response = await fetch(`${creds.baseUrl.replace(/\/$/, '')}/health`, {
        method: 'GET',
        headers: { 'X-Api-Key': creds.apiKey },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      const latencyMs = Date.now() - start;
      return {
        providerId: this.id,
        status: response.ok ? 'healthy' : 'degraded',
        configured: true,
        latencyMs,
        httpStatus: response.status,
      };
    } catch (err) {
      return {
        providerId: this.id,
        status: 'unreachable',
        configured: true,
        latencyMs: Date.now() - start,
        message: err?.message || 'Connection failed',
      };
    }
  }

  async fetchExternalMarkets() {
    const creds = this.getCredentials();
    if (!creds.configured) {
      return {
        synced: false,
        configured: false,
        reason: `Credentials not provided (${this.apiKeyEnv}). External API sync skipped cleanly.`,
        markets: [],
      };
    }
    return this.executeWithRetry(async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`${creds.baseUrl.replace(/\/$/, '')}/v1/markets`, {
        headers: { 'X-Api-Key': creds.apiKey, Accept: 'application/json' },
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!res.ok) {
        throw new Error(`External provider HTTP ${res.status}`);
      }
      const data = await res.json();
      const rawMarkets = Array.isArray(data?.markets) ? data.markets : [];
      return {
        synced: true,
        configured: true,
        markets: rawMarkets.map((m) => this.mapMarket(m)),
      };
    });
  }

  mapMarket(raw) {
    return {
      externalMarketId: String(raw.id || ''),
      providerId: this.id,
      title: String(raw.title || 'External Event Contract'),
      yesPrice: Number(raw.yesPrice ?? 50),
      noPrice: Number(raw.noPrice ?? 50),
      volume24h: Number(raw.volume ?? 0),
      externalUrl: typeof raw.url === 'string' && raw.url.startsWith('https://') ? raw.url : '',
      syncedAt: Date.now(),
    };
  }

  async syncPrices(marketIds = []) {
    const creds = this.getCredentials();
    if (!creds.configured) {
      return { synced: false, configured: false, updated: 0, message: 'Provider credentials not configured' };
    }
    const res = await this.fetchExternalMarkets();
    return { synced: res.synced, configured: true, updated: res.markets.length };
  }

  async routeOrder({ market, side, shares, price }) {
    const creds = this.getCredentials();
    if (!market.externalUrl || !market.externalUrl.startsWith('https://')) {
      return {
        routed: false,
        mode: 'external_redirect',
        error: 'External provider execution URL is not configured for this contract.',
      };
    }
    return {
      routed: true,
      mode: 'external_redirect',
      providerId: this.id,
      providerConfigured: creds.configured,
      redirectUrl: market.externalUrl,
      orderPreview: { externalMarketId: market.externalMarketId, side, shares, price },
    };
  }
}

const DEFAULT_PROVIDERS = [
  {
    id: 'matrix_native',
    name: 'Matrix Native Clearing Engine',
    type: 'native',
    executionModel: 'native',
    enabled: true,
    apiKeyEnv: null,
    apiSecretEnv: null,
    baseUrlEnv: null,
    description: 'Internal Matrix prediction market order book and automated liquidity clearing engine (Model A).',
    lastSyncAt: Date.now(),
    healthStatus: 'healthy',
  },
  {
    id: 'provider_alpha',
    name: 'External Exchange Provider Alpha',
    type: 'external',
    executionModel: 'external_redirect',
    enabled: true,
    apiKeyEnv: 'EXCHANGE_PROVIDER_ALPHA_API_KEY',
    apiSecretEnv: 'EXCHANGE_PROVIDER_ALPHA_API_SECRET',
    baseUrlEnv: 'EXCHANGE_PROVIDER_ALPHA_BASE_URL',
    description: 'Third-Party Exchange API adapter for macro and global event discovery (Model B).',
    lastSyncAt: null,
    healthStatus: 'unconfigured',
  },
  {
    id: 'provider_beta',
    name: 'External Liquidity Provider Beta',
    type: 'external',
    executionModel: 'external_redirect',
    enabled: false,
    apiKeyEnv: 'EXCHANGE_PROVIDER_BETA_API_KEY',
    apiSecretEnv: 'EXCHANGE_PROVIDER_BETA_API_SECRET',
    baseUrlEnv: 'EXCHANGE_PROVIDER_BETA_BASE_URL',
    description: 'Third-Party Exchange API adapter for institutional sports & climate contracts (Model B).',
    lastSyncAt: null,
    healthStatus: 'disabled',
  },
];

class ProviderRegistry {
  constructor() {
    this.adapters = new Map();
    for (const p of DEFAULT_PROVIDERS) {
      matrixStore.providers.set(p.id, { ...p });
      if (p.type === 'external') {
        this.adapters.set(p.id, new ExchangeProviderAdapter(p));
      }
    }
  }

  listProviders() {
    return Array.from(matrixStore.providers.values()).map((p) => {
      const adapter = this.adapters.get(p.id);
      const creds = adapter ? adapter.getCredentials() : { configured: true };
      return {
        ...p,
        configured: creds.configured,
        healthStatus: !p.enabled ? 'disabled' : creds.configured ? p.healthStatus : 'unconfigured',
      };
    });
  }

  getAdapter(providerId) {
    return this.adapters.get(providerId) || null;
  }

  toggleProvider(providerId, enabled, adminId = 'admin') {
    const provider = matrixStore.providers.get(providerId);
    if (!provider) throw new Error(`Provider '${providerId}' not found.`);
    if (providerId === 'matrix_native' && !enabled) {
      throw new Error('Matrix Native Clearing Engine cannot be disabled.');
    }
    const prev = provider.enabled;
    provider.enabled = Boolean(enabled);
    provider.updatedAt = Date.now();
    matrixStore.persistDoc('providers', providerId, provider);
    matrixStore.addAuditLog({
      actorId: adminId,
      actorRole: 'Admin',
      action: 'provider_toggle',
      module: 'providers',
      targetId: providerId,
      before: { enabled: prev },
      after: { enabled: provider.enabled },
    });
    return provider;
  }

  async syncProvider(providerId, adminId = 'admin') {
    const provider = matrixStore.providers.get(providerId);
    if (!provider) throw new Error(`Provider '${providerId}' not found.`);
    if (!provider.enabled) {
      return { providerId, synced: false, status: 'disabled', message: 'Provider is currently disabled.' };
    }
    if (provider.type === 'native') {
      provider.lastSyncAt = Date.now();
      provider.healthStatus = 'healthy';
      return { providerId, synced: true, status: 'healthy', message: 'Matrix Native Clearing Engine synchronized.' };
    }
    const adapter = this.adapters.get(providerId);
    const health = await adapter.healthCheck();
    provider.healthStatus = health.status;
    provider.lastSyncAt = Date.now();
    matrixStore.persistDoc('providers', providerId, provider);

    if (!health.configured) {
      matrixStore.addAuditLog({
        actorId: adminId,
        actorRole: 'Admin',
        action: 'provider_sync_skipped_unconfigured',
        module: 'providers',
        targetId: providerId,
        after: health,
      });
      return {
        providerId,
        synced: false,
        configured: false,
        status: health.status,
        message: health.message,
      };
    }

    const syncResult = await adapter.syncPrices();
    return {
      providerId,
      synced: syncResult.synced,
      configured: true,
      status: health.status,
      updated: syncResult.updated,
    };
  }
}

export const providerRegistry = new ProviderRegistry();
