import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { authRbacService } from '../backend/services/auth-rbac-service.js';
import { marketEngine } from '../backend/services/market-engine.js';
import { tradingEngine } from '../backend/services/trading-engine.js';
import { doubleEntryLedger } from '../backend/services/double-entry-ledger.js';
import { complianceService } from '../backend/services/compliance-service.js';
import { providerRegistry } from '../backend/providers/exchange-adapter.js';
import matrixRouter from '../api/_handlers/matrix/router.js';
import { matrixStore } from '../backend/database/matrix-store.js';

function mockRes() {
  const out = { statusCode: 200, body: null, headers: {} };
  return {
    out,
    setHeader(k, v) {
      out.headers[k] = v;
    },
    status(code) {
      out.statusCode = code;
      return this;
    },
    json(data) {
      out.body = data;
      return this;
    },
  };
}

describe('MATRIX Prediction Market Platform — End-to-End Verification', () => {
  let traderAToken = '';
  let traderAId = '';
  let traderBToken = '';
  let traderBId = '';
  let adminToken = '';
  let adminId = '';

  it('01. Registers users with scrypt password hashing, email verification, MFA, password reset & session revocation', async () => {
    const suffix = Date.now();
    const regA = authRbacService.register({
      email: `trader_a_${suffix}@matrix.test`,
      password: 'StrongPassword123!',
      displayName: 'Trader Alpha',
    });
    assert.ok(regA.token.startsWith('mtx.'));
    assert.equal(regA.user.role, 'Standard User');
    assert.ok(!regA.user.passwordHash, 'Sanitized user must not expose passwordHash');
    traderAToken = regA.token;
    traderAId = regA.user.id;

    // Verify stored password uses salted scrypt format
    const rawUser = matrixStore.users.get(traderAId);
    assert.ok(rawUser.passwordHash.includes(':'));
    assert.notEqual(rawUser.passwordHash, 'StrongPassword123!');

    // Verify email code flow
    const verifiedUser = authRbacService.verifyEmailCode(traderAId, regA.devVerificationCode);
    assert.equal(verifiedUser.emailVerified, true);

    // Enable MFA and confirm login requires MFA code
    authRbacService.toggleMfa(traderAId, true, '246810');
    const challenge = authRbacService.login({
      email: `trader_a_${suffix}@matrix.test`,
      password: 'StrongPassword123!',
    });
    assert.equal(challenge.mfaRequired, true);
    const completed = authRbacService.login({
      email: `trader_a_${suffix}@matrix.test`,
      password: 'StrongPassword123!',
      mfaCode: '246810',
    });
    assert.equal(completed.mfaRequired, false);
    traderAToken = completed.token;

    // Session revocation rejects revoked token
    const regTemp = authRbacService.register({
      email: `temp_${suffix}@matrix.test`,
      password: 'TempPassword123!',
      displayName: 'Temp User',
    });
    authRbacService.revokeSession(regTemp.user.id, regTemp.session.id);
    const revokedCheck = await authRbacService.authenticateRequest({
      headers: { authorization: `Bearer ${regTemp.token}` },
    });
    assert.equal(revokedCheck.authenticated, false);

    // Password reset
    const resetReq = authRbacService.requestPasswordReset(`temp_${suffix}@matrix.test`);
    const resetConfirm = authRbacService.confirmPasswordReset({
      email: `temp_${suffix}@matrix.test`,
      token: resetReq.devResetToken,
      newPassword: 'UpdatedPassword999!',
    });
    assert.equal(resetConfirm.reset, true);

    // Provision second trader and Super Admin
    const regB = authRbacService.register({
      email: `trader_b_${suffix}@matrix.test`,
      password: 'StrongPassword456!',
      displayName: 'Trader Beta',
    });
    traderBToken = regB.token;
    traderBId = regB.user.id;

    const adm = authRbacService.getOrProvisionUser({
      uid: `admin_${suffix}`,
      email: 'aleemka14@gmail.com',
      displayName: 'Matrix Admin',
    });
    adminId = adm.id;
    adminToken = authRbacService.createSession(adm).token;
    assert.equal(adm.role, 'Super Admin');
  });

  it('02. Enforces RBAC permissions on Admin API endpoints', async () => {
    const r1 = mockRes();
    await matrixRouter(
      { method: 'GET', headers: { authorization: `Bearer ${traderAToken}` }, query: {} },
      r1,
      '/api/matrix/admin/overview'
    );
    assert.equal(r1.out.statusCode, 403);

    const r2 = mockRes();
    await matrixRouter(
      {
        method: 'POST',
        headers: { authorization: `Bearer ${traderAToken}` },
        body: { title: 'Unauthorized market' },
        query: {},
      },
      r2,
      '/api/matrix/markets'
    );
    assert.equal(r2.out.statusCode, 403);

    const r3 = mockRes();
    await matrixRouter(
      { method: 'GET', headers: { authorization: `Bearer ${adminToken}` }, query: {} },
      r3,
      '/api/matrix/admin/overview'
    );
    assert.equal(r3.out.statusCode, 200);
    assert.equal(r3.out.body.success, true);
  });

  it('03. Enforces market lifecycle state transitions and rejects invalid transitions', () => {
    const created = marketEngine.createMarket({
      title: 'Will Matrix Test Market Reach 100% Uptime?',
      description: 'Verification test contract checking full market lifecycle transitions cleanly.',
      resolutionRules: 'Settled upon automated monitoring telemetry passing 100% uptime.',
      category: 'Technology',
      format: 'binary',
      status: 'Draft',
      initialYesPrice: 55,
      creatorId: adminId,
      creatorName: 'Matrix Admin',
    });
    assert.equal(created.status, 'Draft');

    // Cannot jump straight from Draft -> Resolved
    assert.throws(() => marketEngine.updateMarket(created.id, { status: 'Resolved' }, adminId));

    // Valid transition path: Draft -> Pending Approval -> Open -> Paused -> Open
    const pending = marketEngine.updateMarket(created.id, { status: 'Pending Approval' }, adminId);
    assert.equal(pending.status, 'Pending Approval');
    const opened = marketEngine.updateMarket(created.id, { status: 'Open' }, adminId);
    assert.equal(opened.status, 'Open');
    const paused = marketEngine.updateMarket(created.id, { status: 'Paused' }, adminId);
    assert.equal(paused.status, 'Paused');
    const reopened = marketEngine.updateMarket(created.id, { status: 'Open' }, adminId);
    assert.equal(reopened.status, 'Open');
  });

  it('04. Executes Market Buy/Sell, Limit Order Book partial fills, cancellation & position P&L', async () => {
    const market = marketEngine.createMarket({
      title: 'Order Book Matching Integration Test Contract',
      description: 'Integration contract testing limit order book resting liquidity and partial fills.',
      resolutionRules: 'Resolves YES if matching engine executes bids against asks cleanly.',
      category: 'Economics',
      format: 'binary',
      status: 'Open',
      initialYesPrice: 50,
      creatorId: adminId,
    });

    // Trader B buys 100 YES shares at Market
    const buyB = await tradingEngine.placeOrder({
      userId: traderBId,
      marketId: market.id,
      outcomeId: 'yes',
      action: 'BUY',
      orderType: 'MARKET',
      shares: 100,
      mode: 'demo',
      idempotencyKey: `buyb_${Date.now()}`,
    });
    assert.equal(buyB.order.status, 'filled');
    assert.equal(buyB.position.shares, 100);

    // Trader A places a Limit BUY below market ask (45c) -> rests on book, locking margin
    const limitBuyA = await tradingEngine.placeOrder({
      userId: traderAId,
      marketId: market.id,
      outcomeId: 'yes',
      action: 'BUY',
      orderType: 'LIMIT',
      shares: 100,
      limitPrice: 45,
      mode: 'demo',
    });
    assert.equal(limitBuyA.order.status, 'open');
    const walletAfterLock = doubleEntryLedger.getUserLedger(traderAId, 'demo', 1)[0];
    assert.equal(walletAfterLock.entryType, 'trade_reserve');

    // Trader B places Limit SELL for 40 YES @ 44c -> matches 40 shares against Trader A's 45c resting bid!
    const limitSellB = await tradingEngine.placeOrder({
      userId: traderBId,
      marketId: market.id,
      outcomeId: 'yes',
      action: 'SELL',
      orderType: 'LIMIT',
      shares: 40,
      limitPrice: 44,
      mode: 'demo',
    });
    assert.equal(limitSellB.order.status, 'filled');
    assert.equal(limitSellB.order.filledShares, 40);

    const updatedOrderA = matrixStore.orders.get(limitBuyA.order.id);
    assert.equal(updatedOrderA.status, 'partial');
    assert.equal(updatedOrderA.filledShares, 40);

    // Trader A cancels remaining 60 shares -> lockedBalance returns to zero
    const cancelledA = await tradingEngine.cancelOrder({ userId: traderAId, orderId: limitBuyA.order.id });
    assert.equal(cancelledA.order.status, 'cancelled');
    const portfolioA = tradingEngine.getUserPortfolio(traderAId, 'demo');
    assert.equal(portfolioA.wallet.lockedBalance, 0);
    assert.equal(portfolioA.positions.find((p) => p.marketId === market.id).shares, 40);

    // Order book depth returns bids & asks cleanly
    const book = tradingEngine.getOrderBook(market.id, 'yes');
    assert.ok(book.bids.length > 0 && book.asks.length > 0);
  });

  it('05. Enforces server-side idempotency, balance checks, concurrent atomicity, and wallet reconciliation', async () => {
    const market = marketEngine.createMarket({
      title: 'Concurrency & Idempotency Verification Contract',
      description: 'Stress contract testing concurrent balance locking and idempotent order submission.',
      resolutionRules: 'Resolves YES when mutex prevents double spend under concurrent orders.',
      category: 'Crypto',
      format: 'binary',
      status: 'Open',
      initialYesPrice: 80,
      creatorId: adminId,
    });

    const idemKey = `idem_key_${Date.now()}`;
    const first = await tradingEngine.placeOrder({
      userId: traderAId,
      marketId: market.id,
      outcomeId: 'yes',
      action: 'BUY',
      orderType: 'MARKET',
      shares: 10,
      mode: 'demo',
      idempotencyKey: idemKey,
    });
    const second = await tradingEngine.placeOrder({
      userId: traderAId,
      marketId: market.id,
      outcomeId: 'yes',
      action: 'BUY',
      orderType: 'MARKET',
      shares: 10,
      mode: 'demo',
      idempotencyKey: idemKey,
    });
    assert.equal(second.duplicate, true);
    assert.equal(second.order.id, first.order.id);

    // Order exceeding available balance ($3,200 > $2,500) must fail cleanly even within $10k exposure cap
    await assert.rejects(
      () =>
        tradingEngine.placeOrder({
          userId: traderAId,
          marketId: market.id,
          outcomeId: 'yes',
          action: 'BUY',
          orderType: 'MARKET',
          shares: 4000,
          mode: 'demo',
        }),
      /Insufficient/
    );

    // Concurrent race condition check on fresh tightly funded account
    const suffix = Date.now();
    const raceUser = authRbacService.register({
      email: `race_${suffix}@matrix.test`,
      password: 'RacePassword123!',
      displayName: 'Race User',
    });
    // Drain demo balance down to $50
    await doubleEntryLedger.adminAdjustBalance({
      userId: raceUser.user.id,
      mode: 'demo',
      delta: -2450,
      adminId,
      reason: 'Tight concurrency test cap',
    });

    const results = await Promise.allSettled([
      tradingEngine.placeOrder({ userId: raceUser.user.id, marketId: market.id, outcomeId: 'yes', action: 'BUY', orderType: 'MARKET', shares: 40, mode: 'demo' }),
      tradingEngine.placeOrder({ userId: raceUser.user.id, marketId: market.id, outcomeId: 'yes', action: 'BUY', orderType: 'MARKET', shares: 40, mode: 'demo' }),
      tradingEngine.placeOrder({ userId: raceUser.user.id, marketId: market.id, outcomeId: 'yes', action: 'BUY', orderType: 'MARKET', shares: 40, mode: 'demo' }),
    ]);

    const fulfilledCount = results.filter((r) => r.status === 'fulfilled').length;
    assert.equal(fulfilledCount, 1, 'Only one concurrent order can fit in $50 budget');

    const reconciliation = doubleEntryLedger.reconcileWallet(raceUser.user.id, 'demo');
    assert.equal(reconciliation.reconciled, true);
    assert.equal(reconciliation.discrepancy, 0);
  });

  it('06. Settles winning outcome payouts and refunds cancelled markets cleanly', async () => {
    const mWin = marketEngine.createMarket({
      title: 'Settlement Winner Test Contract',
      description: 'Contract verifying winning shares settle at $1.00 each on resolution.',
      resolutionRules: 'Official committee settles outcome yes on verification pass.',
      category: 'Sports',
      format: 'binary',
      status: 'Open',
      initialYesPrice: 50,
      creatorId: adminId,
    });
    await tradingEngine.placeOrder({
      userId: traderAId,
      marketId: mWin.id,
      outcomeId: 'yes',
      action: 'BUY',
      orderType: 'MARKET',
      shares: 20,
      mode: 'demo',
    });
    const balBeforeSettle = doubleEntryLedger.reconcileWallet(traderAId, 'demo').actualAvailable;
    const settlement = await marketEngine.resolveMarket({
      marketId: mWin.id,
      winningOutcomeId: 'yes',
      actorId: adminId,
      actorRole: 'Super Admin',
      resolutionNote: 'Confirmed official result',
    });
    assert.equal(settlement.market.status, 'Resolved');
    assert.equal(settlement.resolution.settledPositionsCount >= 1, true);
    const balAfterSettle = doubleEntryLedger.reconcileWallet(traderAId, 'demo').actualAvailable;
    assert.equal(Math.round((balAfterSettle - balBeforeSettle) * 100) / 100, 20);

    // Cancelled market refund test
    const mCancel = marketEngine.createMarket({
      title: 'Cancelled Refund Test Contract',
      description: 'Contract verifying full margin unlock and refund on market cancellation.',
      resolutionRules: 'Cancelled when underlying event is postponed indefinitely.',
      category: 'World',
      format: 'binary',
      status: 'Open',
      initialYesPrice: 40,
      creatorId: adminId,
    });
    await tradingEngine.placeOrder({
      userId: traderBId,
      marketId: mCancel.id,
      outcomeId: 'yes',
      action: 'LIMIT',
      orderType: 'LIMIT',
      shares: 10,
      limitPrice: 35,
      mode: 'demo',
    }).catch(() => {});

    const orderCancel = await tradingEngine.placeOrder({
      userId: traderBId,
      marketId: mCancel.id,
      outcomeId: 'yes',
      action: 'BUY',
      orderType: 'LIMIT',
      shares: 10,
      limitPrice: 35,
      mode: 'demo',
    });
    assert.equal(orderCancel.order.status, 'open');

    const cancelRes = await marketEngine.resolveMarket({
      marketId: mCancel.id,
      cancel: true,
      actorId: adminId,
      actorRole: 'Super Admin',
      resolutionNote: 'Event postponed indefinitely',
    });
    assert.equal(cancelRes.market.status, 'Cancelled');
    assert.equal(doubleEntryLedger.reconcileWallet(traderBId, 'demo').reconciled, true);
  });

  it('07. Enforces geo-gating, KYC production mode gating, self-exclusion & honest provider adapters', async () => {
    const mkt = marketEngine.listMarkets()[0];

    // Production mode requires regulatory TRADING_MODE=production first
    const prodDisabled = complianceService.validateTradingEligibility({
      userId: traderAId,
      mode: 'production',
      orderNotionalUsd: 25,
      marketId: mkt.id,
    });
    assert.equal(prodDisabled.allowed, false);
    assert.equal(prodDisabled.errorCode, 'PRODUCTION_TRADING_DISABLED');

    // When production mode is active, unverified KYC users are strictly gated
    const prevMode = matrixStore.systemSettings.tradingMode;
    matrixStore.systemSettings.tradingMode = 'production';
    const kycBlocked = complianceService.validateTradingEligibility({
      userId: traderAId,
      mode: 'production',
      orderNotionalUsd: 25,
      marketId: mkt.id,
    });
    matrixStore.systemSettings.tradingMode = prevMode;
    assert.equal(kycBlocked.allowed, false);
    assert.equal(kycBlocked.errorCode, 'KYC_REQUIRED');

    // Geo-restriction check
    complianceService.updateResponsibleLimits(traderBId, { countryCode: 'KP' });
    const geoBlocked = complianceService.validateTradingEligibility({
      userId: traderBId,
      mode: 'demo',
      orderNotionalUsd: 10,
      marketId: mkt.id,
    });
    assert.equal(geoBlocked.allowed, false);
    assert.equal(geoBlocked.errorCode, 'JURISDICTION_RESTRICTED');
    assert.match(geoBlocked.reason, /restricted/i);
    complianceService.updateResponsibleLimits(traderBId, { countryCode: 'US' });

    // Unconfigured external exchange provider reports honestly without mocking fake success
    const extAlpha = providerRegistry.getAdapter('provider_alpha');
    assert.equal(extAlpha.getCredentials().configured, false);
    const health = await extAlpha.healthCheck();
    assert.equal(health.status, 'unconfigured');
  });

  it('08. Exposes live /stats and /leaderboard telemetry endpoints from matrixStore', async () => {
    const statsRes = mockRes();
    await matrixRouter({ method: 'GET', headers: {}, query: {} }, statsRes, '/api/matrix/stats');
    assert.equal(statsRes.out.statusCode, 200);
    assert.equal(statsRes.out.body.success, true);
    assert.equal(typeof statsRes.out.body.stats.activeUsers, 'number');
    assert.ok(statsRes.out.body.stats.totalTradingVolume > 0);

    const lbRes = mockRes();
    await matrixRouter({ method: 'GET', headers: {}, query: {} }, lbRes, '/api/matrix/leaderboard');
    assert.equal(lbRes.out.statusCode, 200);
    assert.equal(lbRes.out.body.success, true);
    assert.ok(Array.isArray(lbRes.out.body.leaderboard));
  });

  it('09. Filters markets accurately for Elections, Culture, and Trending slider categories', async () => {
    const elections = marketEngine.listMarkets({ category: 'Elections' });
    assert.ok(elections.length >= 1, 'Expected at least 1 election contract');
    assert.ok(
      elections.some((m) => m.title.toLowerCase().includes('election')),
      'Expected US Presidential Election market under Elections filter'
    );

    const culture = marketEngine.listMarkets({ category: 'Culture' });
    assert.ok(culture.length >= 1, 'Expected at least 1 culture/entertainment contract');

    const trending = marketEngine.listMarkets({ category: 'Trending', filter: 'trending' });
    assert.ok(trending.length >= 8, 'Expected Trending slider tab to return full sorted market list');
    assert.ok(trending[0].trendingScore >= trending[1].trendingScore);
  });
});
