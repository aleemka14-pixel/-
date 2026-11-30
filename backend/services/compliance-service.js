import { matrixStore } from '../database/matrix-store.js';

/**
 * MATRIX LEGAL, COMPLIANCE & RISK MANAGEMENT SERVICE
 *
 * Provides:
 * - Configurable jurisdiction/geographic restrictions
 * - KYC & AML verification adapter interface
 * - Responsible trading controls (self-exclusion, cooling-off, daily limits)
 * - Market exposure & order risk surveillance
 */

export const SUPPORTED_JURISDICTIONS = [
  { code: 'US', name: 'United States', restricted: false, requiresKycForRealMoney: true },
  { code: 'GB', name: 'United Kingdom', restricted: false, requiresKycForRealMoney: true },
  { code: 'CA', name: 'Canada', restricted: false, requiresKycForRealMoney: true },
  { code: 'DE', name: 'Germany', restricted: false, requiresKycForRealMoney: true },
  { code: 'SG', name: 'Singapore', restricted: false, requiresKycForRealMoney: true },
  { code: 'IN', name: 'India', restricted: false, requiresKycForRealMoney: true },
  { code: 'AE', name: 'United Arab Emirates', restricted: false, requiresKycForRealMoney: true },
  { code: 'KP', name: 'North Korea', restricted: true, requiresKycForRealMoney: true },
  { code: 'IR', name: 'Iran', restricted: true, requiresKycForRealMoney: true },
  { code: 'SY', name: 'Syria', restricted: true, requiresKycForRealMoney: true },
  { code: 'CU', name: 'Cuba', restricted: true, requiresKycForRealMoney: true },
];

export const complianceService = {
  getOrCreateProfile(userId) {
    let profile = matrixStore.complianceProfiles.get(userId);
    if (!profile) {
      profile = {
        userId,
        countryCode: 'US',
        ageVerified: false,
        kycStatus: 'unverified', // unverified | pending | verified | rejected
        kycLevel: 0, // 0: Demo only, 1: Basic ID, 2: Enhanced AML
        riskTier: 'low', // low | medium | high | restricted
        selfExcluded: false,
        coolingOffUntil: null,
        dailyDepositLimitUsd: 5000,
        dailyLossLimitUsd: 2500,
        maxOrderExposureUsd: 10000,
        amlFlagged: false,
        updatedAt: Date.now(),
      };
      matrixStore.complianceProfiles.set(userId, profile);
      matrixStore.persistDoc('compliance_profiles', userId, profile);
    }
    return profile;
  },

  isJurisdictionAllowed(countryCode) {
    const code = String(countryCode || 'US').toUpperCase();
    const blocked = matrixStore.systemSettings.blockedJurisdictions || [];
    if (blocked.includes(code)) {
      return {
        allowed: false,
        reason: `Jurisdiction '${code}' is currently restricted under Matrix compliance policy.`,
      };
    }
    return { allowed: true, countryCode: code };
  },

  /**
   * Validates compliance & risk eligibility prior to order execution or real-money deposits.
   */
  validateTradingEligibility({ userId, mode = 'demo', orderNotionalUsd = 0, marketId = '' }) {
    const settings = matrixStore.systemSettings;
    if (settings.maintenanceMode) {
      return { allowed: false, errorCode: 'MAINTENANCE_MODE', reason: 'Platform is in scheduled maintenance.' };
    }
    if (settings.tradingHalted) {
      return { allowed: false, errorCode: 'TRADING_HALTED', reason: 'Trading is temporarily halted by Risk Operations.' };
    }

    const user = matrixStore.users.get(userId);
    if (user && (user.status === 'suspended' || user.status === 'banned' || user.tradingRestricted)) {
      return { allowed: false, errorCode: 'ACCOUNT_RESTRICTED', reason: 'Trading is restricted on this account.' };
    }

    const profile = this.getOrCreateProfile(userId);
    if (profile.selfExcluded) {
      return { allowed: false, errorCode: 'SELF_EXCLUDED', reason: 'Responsible trading self-exclusion is active on your account.' };
    }
    if (profile.coolingOffUntil && Date.now() < profile.coolingOffUntil) {
      return {
        allowed: false,
        errorCode: 'COOLING_OFF',
        reason: `Cooling-off period active until ${new Date(profile.coolingOffUntil).toLocaleString()}.`,
      };
    }

    const geoCheck = this.isJurisdictionAllowed(profile.countryCode);
    if (!geoCheck.allowed) {
      return { allowed: false, errorCode: 'JURISDICTION_RESTRICTED', reason: geoCheck.reason };
    }

    // Production real-money guard
    if (mode === 'production') {
      if (settings.tradingMode !== 'production') {
        return {
          allowed: false,
          errorCode: 'PRODUCTION_TRADING_DISABLED',
          reason: 'Real-money production trading requires legal/regulatory approval and TRADING_MODE=production.',
        };
      }
      if (settings.requireKycForProduction && profile.kycStatus !== 'verified') {
        return {
          allowed: false,
          errorCode: 'KYC_REQUIRED',
          reason: 'Identity & KYC verification is required before placing production real-money orders.',
        };
      }
    }

    if (orderNotionalUsd > profile.maxOrderExposureUsd) {
      matrixStore.addRiskEvent({
        userId,
        marketId,
        eventType: 'EXPOSURE_LIMIT_BREACH',
        severity: 'medium',
        message: `Order notional $${orderNotionalUsd.toFixed(2)} exceeded user cap $${profile.maxOrderExposureUsd}.`,
        details: { orderNotionalUsd, cap: profile.maxOrderExposureUsd },
      });
      return {
        allowed: false,
        errorCode: 'EXPOSURE_LIMIT_EXCEEDED',
        reason: `Order exceeds your single-order risk limit of $${profile.maxOrderExposureUsd.toLocaleString()}.`,
      };
    }

    if (orderNotionalUsd > settings.maxMarketExposureUsd) {
      return {
        allowed: false,
        errorCode: 'SYSTEM_EXPOSURE_CAP',
        reason: `Order exceeds platform market exposure limit of $${settings.maxMarketExposureUsd.toLocaleString()}.`,
      };
    }

    return { allowed: true, profile };
  },

  submitKyc({ userId, fullName, countryCode, dateOfBirth, documentType, documentLast4 }) {
    const profile = this.getOrCreateProfile(userId);
    const kycProviderConfigured = Boolean(process.env.KYC_PROVIDER_API_KEY);
    profile.countryCode = String(countryCode || profile.countryCode).toUpperCase();
    profile.ageVerified = Boolean(dateOfBirth);
    profile.kycStatus = 'pending';
    profile.kycSubmittedAt = Date.now();
    profile.kycSummary = {
      fullName: String(fullName || '').slice(0, 80),
      documentType: String(documentType || 'passport'),
      documentLast4: String(documentLast4 || '').slice(-4),
      providerMode: kycProviderConfigured ? 'external_provider' : 'adapter_sandbox',
    };
    profile.updatedAt = Date.now();
    matrixStore.persistDoc('compliance_profiles', userId, profile);
    matrixStore.addAuditLog({
      actorId: userId,
      actorRole: 'Standard User',
      action: 'kyc_submitted',
      module: 'compliance',
      targetId: userId,
      after: { countryCode: profile.countryCode, kycStatus: profile.kycStatus },
    });
    return {
      profile,
      providerConfigured: kycProviderConfigured,
      message: kycProviderConfigured
        ? 'KYC submitted to external verification provider.'
        : 'KYC application recorded in adapter queue (external KYC provider key not configured; requires Admin review).',
    };
  },

  updateResponsibleLimits(userId, { dailyDepositLimitUsd, dailyLossLimitUsd, maxOrderExposureUsd, selfExcluded, coolingOffHours, countryCode }) {
    const profile = this.getOrCreateProfile(userId);
    if (dailyDepositLimitUsd !== undefined) profile.dailyDepositLimitUsd = Math.max(10, Math.min(100000, Number(dailyDepositLimitUsd)));
    if (dailyLossLimitUsd !== undefined) profile.dailyLossLimitUsd = Math.max(10, Math.min(100000, Number(dailyLossLimitUsd)));
    if (maxOrderExposureUsd !== undefined) profile.maxOrderExposureUsd = Math.max(10, Math.min(50000, Number(maxOrderExposureUsd)));
    if (selfExcluded !== undefined) profile.selfExcluded = Boolean(selfExcluded);
    if (coolingOffHours && Number(coolingOffHours) > 0) {
      profile.coolingOffUntil = Date.now() + Number(coolingOffHours) * 3600 * 1000;
    }
    if (countryCode) profile.countryCode = String(countryCode).toUpperCase();
    profile.updatedAt = Date.now();
    matrixStore.persistDoc('compliance_profiles', userId, profile);
    return profile;
  },

  adminReviewKyc({ userId, decision, riskTier, adminId }) {
    const profile = this.getOrCreateProfile(userId);
    const prev = { kycStatus: profile.kycStatus, riskTier: profile.riskTier };
    if (['verified', 'rejected', 'pending', 'unverified'].includes(decision)) {
      profile.kycStatus = decision;
      profile.kycLevel = decision === 'verified' ? 2 : 0;
    }
    if (['low', 'medium', 'high', 'restricted'].includes(riskTier)) {
      profile.riskTier = riskTier;
    }
    profile.updatedAt = Date.now();
    matrixStore.persistDoc('compliance_profiles', userId, profile);
    matrixStore.addAuditLog({
      actorId: adminId,
      actorRole: 'Admin',
      action: 'kyc_reviewed',
      module: 'compliance',
      targetId: userId,
      before: prev,
      after: { kycStatus: profile.kycStatus, riskTier: profile.riskTier },
    });
    return profile;
  },
};
