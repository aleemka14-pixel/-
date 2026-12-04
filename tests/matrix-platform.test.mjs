import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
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

  it('10. Authenticates valid Supabase Auth JWTs, provisions wallets, and rejects invalid tokens', async () => {
    const prevFetch = globalThis.fetch;
    const prevUrl = process.env.VITE_SUPABASE_URL;
    const prevKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;

    process.env.VITE_SUPABASE_URL = 'https://example-project.supabase.co';
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_key';

    const fakeJwt = 'header.payload.signature';
    const supaUid = `supa_user_${Date.now()}`;

    try {
      globalThis.fetch = async (url, init) => {
        assert.equal(url, 'https://example-project.supabase.co/auth/v1/user');
        assert.equal(init.headers.apikey, 'sb_publishable_test_key');
        if (init.headers.Authorization === `Bearer ${fakeJwt}`) {
          return {
            ok: true,
            json: async () => ({
              id: supaUid,
              email: 'google.trader@example.com',
              email_confirmed_at: new Date().toISOString(),
              user_metadata: { full_name: 'Google Trader' },
            }),
          };
        }
        return {
          ok: false,
          status: 401,
          json: async () => ({ error: 'invalid_token' }),
        };
      };

      const validAuth = await authRbacService.authenticateRequest({
        headers: { authorization: `Bearer ${fakeJwt}` },
      });
      assert.equal(validAuth.authenticated, true);
      assert.equal(validAuth.uid, supaUid);
      assert.equal(validAuth.email, 'google.trader@example.com');
      assert.equal(validAuth.user.displayName, 'Google Trader');
      assert.equal(validAuth.user.emailVerified, true);
      assert.ok(matrixStore.wallets.has(`demo:${supaUid}`));
      assert.ok(matrixStore.wallets.has(`production:${supaUid}`));

      const invalidAuth = await authRbacService.authenticateRequest({
        headers: { authorization: 'Bearer invalid.jwt.token' },
      });
      assert.equal(invalidAuth.authenticated, false);
    } finally {
      globalThis.fetch = prevFetch;
      if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
      else process.env.VITE_SUPABASE_URL = prevUrl;
      if (prevKey === undefined) delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
      else process.env.VITE_SUPABASE_PUBLISHABLE_KEY = prevKey;
    }
  });

  it('11. Sanitizes public market trades and user portfolio trades to never expose buyer/seller IDs or mode publicly', async () => {
    const mkt = marketEngine.listMarkets()[0];
    assert.ok(mkt, 'Expected seeded open market');

    const pubRes = mockRes();
    await matrixRouter(
      { method: 'GET', headers: {}, query: {} },
      pubRes,
      `/api/matrix/markets/${encodeURIComponent(mkt.id)}`
    );
    assert.equal(pubRes.out.statusCode, 200);
    assert.ok(Array.isArray(pubRes.out.body.recentTrades));
    for (const trade of pubRes.out.body.recentTrades) {
      assert.equal('buyerUserId' in trade, false);
      assert.equal('sellerUserId' in trade, false);
      assert.equal('userId' in trade, false);
      assert.equal('buyOrderId' in trade, false);
      assert.equal('sellOrderId' in trade, false);
      assert.equal('orderId' in trade, false);
      assert.equal('mode' in trade, false);
    }

    const portRes = mockRes();
    await matrixRouter(
      { method: 'GET', headers: { authorization: `Bearer ${traderAToken}` }, query: { mode: 'demo' } },
      portRes,
      '/api/matrix/portfolio'
    );
    assert.equal(portRes.out.statusCode, 200);
    assert.ok(Array.isArray(portRes.out.body.trades));
    assert.ok(portRes.out.body.trades.length > 0, 'Expected traderA to have executed trades');
    for (const trade of portRes.out.body.trades) {
      assert.equal('buyerUserId' in trade, false);
      assert.equal('sellerUserId' in trade, false);
      assert.equal('buyOrderId' in trade, false);
      assert.equal('sellOrderId' in trade, false);
      assert.ok(trade.action === 'BUY' || trade.action === 'SELL');
    }
  });

  it('12. Rejects banned accounts across Matrix session tokens and Supabase Auth JWTs', async () => {
    const suffix = Date.now();
    const bannedReg = authRbacService.register({
      email: `banned_${suffix}@matrix.test`,
      password: 'BannedUserPass123!',
      displayName: 'Banned Trader',
    });

    const okCheck = await authRbacService.authenticateRequest({
      headers: { authorization: `Bearer ${bannedReg.token}` },
    });
    assert.equal(okCheck.authenticated, true);

    const rawUser = matrixStore.users.get(bannedReg.user.id);
    rawUser.status = 'banned';

    const bannedCheck = await authRbacService.authenticateRequest({
      headers: { authorization: `Bearer ${bannedReg.token}` },
    });
    assert.equal(bannedCheck.authenticated, false);
    assert.equal(bannedCheck.errorCode, 'ACCOUNT_BANNED');

    const prevFetch = globalThis.fetch;
    const prevUrl = process.env.VITE_SUPABASE_URL;
    const prevKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    process.env.VITE_SUPABASE_URL = 'https://example-project.supabase.co';
    process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_test_key';
    try {
      globalThis.fetch = async () => ({
        ok: true,
        json: async () => ({
          id: bannedReg.user.id,
          email: bannedReg.user.email,
          email_confirmed_at: new Date().toISOString(),
          user_metadata: { full_name: 'Banned Trader' },
        }),
      });
      const supaBannedCheck = await authRbacService.authenticateRequest({
        headers: { authorization: 'Bearer header.payload.signature' },
      });
      assert.equal(supaBannedCheck.authenticated, false);
      assert.equal(supaBannedCheck.errorCode, 'ACCOUNT_BANNED');
    } finally {
      globalThis.fetch = prevFetch;
      if (prevUrl === undefined) delete process.env.VITE_SUPABASE_URL;
      else process.env.VITE_SUPABASE_URL = prevUrl;
      if (prevKey === undefined) delete process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
      else process.env.VITE_SUPABASE_PUBLISHABLE_KEY = prevKey;
    }
  });

  it('13. Verifies WebSocket gateway rejects unauthenticated user identification and strips trade user IDs', async () => {
    const { realtimeWs } = await import('../backend/services/realtime-ws.js');
    const wsSource = fs.readFileSync(path.resolve(process.cwd(), 'backend/services/realtime-ws.js'), 'utf8');
    assert.equal(wsSource.includes("searchParams.get('uid')"), false);
    assert.equal(wsSource.includes("'auth:identify'"), false);
    assert.equal(wsSource.includes("'auth:authenticate'"), true);

    const sentFrames = [];
    const fakeWs = { readyState: 1, send: (raw) => sentFrames.push(JSON.parse(raw)) };
    const prevClients = realtimeWs.clients;
    const prevWss = realtimeWs.wss;
    realtimeWs.wss = {};
    realtimeWs.clients = new Set([
      { ws: fakeWs, userId: null, subscribedMarkets: new Set(), isAlive: true },
    ]);
    try {
      realtimeWs.broadcastEvent('user:order', { userId: traderAId, id: 'secret_order' });
      assert.equal(sentFrames.length, 0, 'Unauthenticated WS socket must never receive private user events');

      realtimeWs.broadcastEvent('market:trade', {
        id: 'trd_1',
        marketId: 'mkt_1',
        outcomeId: 'yes',
        buyerUserId: traderAId,
        sellerUserId: traderBId,
        mode: 'demo',
        shares: 10,
        price: 55,
        notionalUsd: 5.5,
        feeUsd: 0.08,
        timestamp: Date.now(),
      });
      assert.equal(sentFrames.length, 1);
      assert.equal('buyerUserId' in sentFrames[0].data, false);
      assert.equal('sellerUserId' in sentFrames[0].data, false);
      assert.equal('mode' in sentFrames[0].data, false);
    } finally {
      realtimeWs.clients = prevClients;
      realtimeWs.wss = prevWss;
    }
  });

  it('14. Verifies supabase/schema.sql RLS, idempotency, privacy views, composite FKs, immutable ledger, atomic financial RPCs, and SQL test suite', () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), 'supabase/schema.sql'), 'utf8');
    const sqlTestSuite = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/tests/matrix_security_and_integrity_tests.sql'),
      'utf8'
    );

    const requiredTables = [
      'categories',
      'profiles',
      'wallets',
      'ledger_entries',
      'audit_logs',
      'markets',
      'market_outcomes',
      'market_resolutions',
      'watchlists',
      'orders',
      'trades',
      'positions',
      'notifications',
      'public_trade_feed',
    ];
    for (const tbl of requiredTables) {
      assert.match(sql, new RegExp(`alter table public\\.${tbl} enable row level security;`, 'i'));
    }

    // No destructive SQL statements in executable SQL (strip -- comments first)
    const executableSql = sql.replace(/--[^\n]*/g, '');
    assert.equal(/\bdrop\s+table\b/i.test(executableSql), false);
    assert.equal(/\btruncate\b/i.test(executableSql), false);
    assert.equal(/drop view if exists/i.test(executableSql), false);
    assert.equal(/drop function if exists/i.test(executableSql), false);

    // Every create policy must have a matching drop policy if exists for idempotency
    const createPolicies = [...sql.matchAll(/create policy "([^"]+)" on (public\.[a-z_]+)/gi)];
    assert.ok(createPolicies.length >= 15);
    for (const [, policyName, tableName] of createPolicies) {
      const escapedPolicy = policyName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const escapedTable = tableName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      assert.match(
        sql,
        new RegExp(`drop policy if exists "${escapedPolicy}" on ${escapedTable};`, 'i'),
        `Missing idempotent DROP POLICY IF EXISTS for "${policyName}"`
      );
    }

    // Profile sync preserves user-selected display_name and avatar_url and sanitizes URLs
    assert.match(sql, /sanitize_http_url/i);
    assert.match(sql, /avatar_url = coalesce\(nullif\(public\.sanitize_http_url\(public\.profiles\.avatar_url\), ''\), excluded\.avatar_url\)/i);

    // Public trade views/RPCs must use security_invoker + security_barrier and never expose buyer/seller/mode
    assert.match(sql, /create or replace view public\.public_market_trades_v2[\s\S]*with \(security_invoker = true, security_barrier = true\)/i);
    const v2Section = sql.slice(
      sql.indexOf('create or replace view public.public_market_trades_v2'),
      sql.indexOf('-- Dependency-aware non-destructive handling for legacy public.public_market_trades view')
    );
    assert.equal(v2Section.includes('buyer_user_id'), false);
    assert.equal(v2Section.includes('seller_user_id'), false);
    assert.equal(/\bmode\b/.test(v2Section), false);

    const rpcV2Section = sql.slice(
      sql.indexOf('create or replace function public.get_public_market_trades_v2'),
      sql.indexOf('-- Dependency-aware non-destructive handling for legacy get_public_market_trades')
    );
    assert.equal(rpcV2Section.includes('buyer_user_id'), false);
    assert.equal(rpcV2Section.includes('seller_user_id'), false);
    assert.equal(/\bmode\b/.test(rpcV2Section), false);

    // Composite FKs including winning_outcome_id and exact positions unique column verification
    assert.match(sql, /fk_markets_winning_outcome/);
    assert.match(sql, /fk_orders_market_outcome/);
    assert.match(sql, /fk_trades_market_outcome/);
    assert.match(sql, /fk_positions_market_outcome/);
    assert.match(sql, /array\['user_id', 'market_id', 'outcome_id', 'mode'\]/);
    assert.match(sql, /uq_orders_user_idempotency/);

    // Immutable ledger & server-only atomic financial RPCs
    assert.match(sql, /trg_prevent_ledger_mutation/);
    assert.match(sql, /uq_ledger_entries_user_mode_idempotency/);
    assert.match(sql, /revoke all on function public\.apply_wallet_ledger_entry[\s\S]*from public, anon, authenticated;/i);
    assert.match(sql, /grant execute on function public\.apply_wallet_ledger_entry[\s\S]*to service_role;/i);
    assert.match(sql, /revoke all on function public\.settle_market_atomic[\s\S]*from public, anon, authenticated;/i);
    assert.match(sql, /grant execute on function public\.settle_market_atomic[\s\S]*to service_role;/i);

    // Client write protections
    assert.match(sql, /grant select on table public\.notifications to authenticated;/i);
    assert.equal(/grant[^;]*(insert|update|delete)[^;]*on (table )?public\.notifications to (public|anon|authenticated)/i.test(sql), false);
    assert.equal(/grant[^;]*(insert|update|delete)[^;]*on (table )?public\.wallets to (public|anon|authenticated)/i.test(sql), false);
    assert.equal(/grant[^;]*(insert|update|delete)[^;]*on (table )?public\.ledger_entries to (public|anon|authenticated)/i.test(sql), false);
    assert.equal(/create policy "Users insert own profile"/i.test(sql), false);
    assert.equal(/grant[^;]*insert[^;]*on (table )?public\.profiles to (public|anon|authenticated)/i.test(sql), false);
    assert.match(
      sql,
      /grant update \(display_name, avatar_url, country_code\) on table public\.profiles to authenticated;/i
    );

    // Trigger helpers must never be directly executable by clients
    assert.match(sql, /revoke all on function public\.handle_new_user\(\) from public, anon, authenticated;/i);
    assert.match(sql, /revoke all on function public\.protect_profile_privileged_fields\(\) from public, anon, authenticated;/i);
    assert.match(sql, /revoke all on function public\.sync_public_trade_feed\(\) from public, anon, authenticated;/i);
    assert.match(sql, /revoke all on function public\.prevent_ledger_mutation\(\) from public, anon, authenticated;/i);
    assert.match(sql, /revoke all on function public\.ensure_own_profile\(\) from public, anon;/i);
    assert.match(sql, /grant execute on function public\.ensure_own_profile\(\) to authenticated, service_role;/i);

    // Verification SQL test suite must wrap inside BEGIN ... ROLLBACK and cover core checks
    assert.match(sqlTestSuite, /^\s*--[\s\S]*\bbegin;/i);
    assert.match(sqlTestSuite, /\brollback;\s*$/i);
    assert.match(sqlTestSuite, /apply_wallet_ledger_entry/);
    assert.match(sqlTestSuite, /settle_market_atomic/);
    assert.match(sqlTestSuite, /public_market_trades_v2/);
    assert.match(sqlTestSuite, /place_order_atomic/);
    assert.match(sqlTestSuite, /cancel_order_atomic/);
    assert.match(sqlTestSuite, /reconcile_wallet_ledger/);
    assert.match(sqlTestSuite, /ledger_journals/);
    assert.match(sqlTestSuite, /ledger_postings/);
    assert.match(sqlTestSuite, /TEST 15/);
    assert.match(sqlTestSuite, /TEST 21/);

    // Double-entry ledger tables, deferrable balance check, atomic order/cancel/reconcile RPCs & non-deposit backfill
    assert.match(sql, /create table if not exists public\.ledger_journals/i);
    assert.match(sql, /create table if not exists public\.ledger_postings/i);
    assert.match(sql, /verify_journal_balanced/i);
    assert.match(sql, /deferrable initially deferred/i);
    assert.match(sql, /matrix:fee_revenue/i);
    assert.match(sql, /using errcode = '22023'/i);
    assert.match(sql, /demo_allocation/i);
    assert.match(sql, /opening_balance/i);
    assert.match(sql, /revoke all on function public\.place_order_atomic[\s\S]*from public, anon, authenticated;/i);
    assert.match(sql, /grant execute on function public\.place_order_atomic[\s\S]*to service_role;/i);
    assert.match(sql, /revoke all on function public\.cancel_order_atomic[\s\S]*from public, anon, authenticated;/i);
    assert.match(sql, /grant execute on function public\.cancel_order_atomic[\s\S]*to service_role;/i);
    assert.match(sql, /revoke all on function public\.reconcile_wallet_ledger[\s\S]*from public, anon;/i);
    assert.match(sql, /grant execute on function public\.reconcile_wallet_ledger[\s\S]*to authenticated, service_role;/i);

    // Production hardening migration & pre-check files stay non-destructive and in sync
    const migSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/20261202_production_security_hardening.sql'),
      'utf8'
    );
    const migExec = migSql.replace(/--[^\n]*/g, '');
    assert.equal(/\bdrop\s+table\b/i.test(migExec), false);
    assert.equal(/\btruncate\b/i.test(migExec), false);
    assert.equal(/drop view if exists/i.test(migExec), false);
    assert.equal(/drop function if exists/i.test(migExec), false);
    assert.match(migSql, /place_order_atomic/i);
    assert.match(migSql, /cancel_order_atomic/i);
    assert.match(migSql, /reconcile_wallet_ledger/i);
    assert.match(migSql, /ledger_journals/i);
    assert.match(migSql, /ledger_postings/i);

    const preChecksSql = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/0002_pre_migration_checks.sql'),
      'utf8'
    );
    assert.match(preChecksSql, /uq_orders_user_idempotency/i);
    assert.match(preChecksSql, /reserved_amount_usd/i);

    const concHarness = fs.readFileSync(
      path.resolve(process.cwd(), 'supabase/tests/concurrent_execution_test.mjs'),
      'utf8'
    );
    assert.match(concHarness, /place_order_atomic/);
    assert.match(concHarness, /settle_market_atomic/);
    assert.match(concHarness, /reconcile_wallet_ledger/);
    assert.equal(concHarness.includes('eyJhbGci'), false, 'Concurrent test harness must never hardcode service role JWTs');
  });

  it('15. Rejects conflicting idempotency parameter reuse in ledger and trading engine (including HTTP 409 and concurrent races)', async () => {
    const suffix = Date.now();
    const userReg = authRbacService.register({
      email: `idem_conflict_${suffix}@matrix.test`,
      password: 'IdemConflictPass123!',
      displayName: 'Idem Conflict Tester',
    });

    // 1. Ledger idempotency conflict check
    const ledgerKey = `ldg_idem_${suffix}`;
    const firstDep = await doubleEntryLedger.creditDeposit({
      userId: userReg.user.id,
      mode: 'production',
      amount: 100,
      referenceId: 'dep_conflict_1',
      idempotencyKey: ledgerKey,
      description: 'First verified deposit',
    });
    assert.equal(firstDep.duplicate, false);

    // Exact replay returns duplicate: true without incrementing balance
    const replayDep = await doubleEntryLedger.creditDeposit({
      userId: userReg.user.id,
      mode: 'production',
      amount: 100,
      referenceId: 'dep_conflict_1',
      idempotencyKey: ledgerKey,
      description: 'Replay deposit',
    });
    assert.equal(replayDep.duplicate, true);
    assert.equal(replayDep.wallet.availableBalance, 100);

    // Conflicting amount with the same idempotencyKey MUST reject
    await assert.rejects(
      () =>
        doubleEntryLedger.creditDeposit({
          userId: userReg.user.id,
          mode: 'production',
          amount: 250,
          referenceId: 'dep_conflict_1',
          idempotencyKey: ledgerKey,
          description: 'Conflicting amount replay',
        }),
      (err) => err?.code === 'IDEMPOTENCY_CONFLICT' && /Idempotency key conflict/i.test(err.message)
    );

    // 2. Trading order idempotency conflict & concurrent identical replay check
    const mkt = marketEngine.createMarket({
      title: 'Idempotency Conflict & Race Verification Market',
      description: 'Verifies parameter conflict rejection and parallel duplicate request safety.',
      resolutionRules: 'Resolves YES when idempotency validation passes cleanly.',
      category: 'Technology',
      format: 'binary',
      status: 'Open',
      initialYesPrice: 50,
      creatorId: adminId,
    });

    const ordIdemKey = `ord_conc_idem_${suffix}`;
    const parallelSame = await Promise.all([
      tradingEngine.placeOrder({
        userId: userReg.user.id,
        marketId: mkt.id,
        outcomeId: 'yes',
        action: 'BUY',
        orderType: 'LIMIT',
        shares: 10,
        limitPrice: 40,
        mode: 'demo',
        idempotencyKey: ordIdemKey,
      }),
      tradingEngine.placeOrder({
        userId: userReg.user.id,
        marketId: mkt.id,
        outcomeId: 'yes',
        action: 'BUY',
        orderType: 'LIMIT',
        shares: 10,
        limitPrice: 40,
        mode: 'demo',
        idempotencyKey: ordIdemKey,
      }),
      tradingEngine.placeOrder({
        userId: userReg.user.id,
        marketId: mkt.id,
        outcomeId: 'yes',
        action: 'BUY',
        orderType: 'LIMIT',
        shares: 10,
        limitPrice: 40,
        mode: 'demo',
        idempotencyKey: ordIdemKey,
      }),
    ]);

    const orderIds = new Set(parallelSame.map((r) => r.order.id));
    assert.equal(orderIds.size, 1, 'Parallel identical idempotency calls must create only 1 order');
    assert.equal(parallelSame.filter((r) => !r.duplicate).length, 1);

    // Conflicting reuse via API router returns HTTP 409
    const conflictRes = mockRes();
    await matrixRouter(
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${userReg.token}`,
          'idempotency-key': ordIdemKey,
        },
        body: {
          marketId: mkt.id,
          outcomeId: 'yes',
          action: 'BUY',
          orderType: 'LIMIT',
          shares: 25,
          limitPrice: 40,
          mode: 'demo',
        },
        query: {},
      },
      conflictRes,
      '/api/matrix/orders'
    );
    assert.equal(conflictRes.out.statusCode, 409);
    assert.equal(conflictRes.out.body.errorCode, 'IDEMPOTENCY_CONFLICT');
  });

  it('16. Verifies balanced double-entry postings, fee-overflow rejection, non-deposit demo wallet, and cancelled-market margin release reconciliation', async () => {
    const suffix = Date.now();
    const u = authRbacService.register({
      email: `recon_v2_${suffix}@matrix.test`,
      password: 'ReconPass123!',
      displayName: 'Reconcile Tester',
    });

    // Demo wallet starts with virtual credit and MUST NOT report totalDeposited > 0
    const demoWallet = doubleEntryLedger.getWallet(u.user.id, 'demo');
    assert.equal(demoWallet.availableBalance, 2500);
    assert.equal(demoWallet.totalDeposited, 0);

    // Drain demo wallet down to $6.05 (enough for 10 @ 60c principal = $6.00, NOT enough once $0.09 fee is added -> $6.09)
    await doubleEntryLedger.adminAdjustBalance({
      userId: u.user.id,
      mode: 'demo',
      delta: -2493.95,
      adminId,
      reason: 'Fee overflow edge check',
    });

    const m = marketEngine.createMarket({
      title: 'Fee Overflow & Cancel Margin Release Verification Contract',
      description: 'Checks fee-inclusive reserve validation and full open-order margin release upon market cancellation.',
      resolutionRules: 'Cancelled cleanly in verification suite.',
      category: 'Finance',
      format: 'binary',
      status: 'Open',
      initialYesPrice: 60,
      creatorId: adminId,
    });

    await assert.rejects(
      () =>
        tradingEngine.placeOrder({
          userId: u.user.id,
          marketId: m.id,
          outcomeId: 'yes',
          action: 'BUY',
          orderType: 'MARKET',
          shares: 10,
          mode: 'demo',
        }),
      /Insufficient/
    );

    // Place a smaller resting BUY LIMIT order (5 @ 40c -> $2.00 + $0.03 fee = $2.03 locked) and a filled BUY MARKET (5 @ 60c -> $3.00)
    const filledPos = await tradingEngine.placeOrder({
      userId: u.user.id,
      marketId: m.id,
      outcomeId: 'yes',
      action: 'BUY',
      orderType: 'MARKET',
      shares: 5,
      mode: 'demo',
    });
    assert.equal(filledPos.order.status, 'filled');

    // Verify ledger entry contains balanced postings with explicit matrix:fee_revenue credit leg
    const userEntries = doubleEntryLedger.getUserLedger(u.user.id, 'demo', 10);
    const tradeFillEntry = userEntries.find((e) => e.entryType === 'trade_fill');
    assert.ok(tradeFillEntry);
    assert.equal(tradeFillEntry.totalDebits, tradeFillEntry.totalCredits);
    assert.ok(tradeFillEntry.postings.some((p) => p.accountCode === 'matrix:fee_revenue' && p.direction === 'CREDIT'));

    const restingBuy = await tradingEngine.placeOrder({
      userId: u.user.id,
      marketId: m.id,
      outcomeId: 'yes',
      action: 'BUY',
      orderType: 'LIMIT',
      shares: 5,
      limitPrice: 40,
      mode: 'demo',
    });
    assert.equal(restingBuy.order.status, 'open');
    assert.ok(doubleEntryLedger.getWallet(u.user.id, 'demo').lockedBalance > 0);

    // Cancel entire market -> must release BUY limit order's lockedBalance back to 0 and refund position costBasis
    const settleRes = await marketEngine.resolveMarket({
      marketId: m.id,
      cancel: true,
      actorId: adminId,
      actorRole: 'Super Admin',
      resolutionNote: 'Verification cancel check',
    });
    assert.equal(settleRes.market.status, 'Cancelled');
    assert.equal(settleRes.resolution.reconciled, true);
    assert.equal(settleRes.resolution.cancelledOrdersCount, 1);
    assert.ok(settleRes.resolution.releasedMarginUsd > 0);

    const finalRecon = doubleEntryLedger.reconcileWallet(u.user.id, 'demo');
    assert.equal(finalRecon.reconciled, true);
    assert.equal(finalRecon.lockedBalance, 0);
    assert.equal(finalRecon.discrepancy, 0);
    assert.equal(finalRecon.unbalancedJournals, 0);
  });
});

