import crypto from 'node:crypto';
import { matrixStore, storeMutex } from '../database/matrix-store.js';
import { doubleEntryLedger, getOrCreateWallet } from './double-entry-ledger.js';
import { marketEngine } from './market-engine.js';
import { complianceService } from './compliance-service.js';

/**
 * MATRIX AUTHORITATIVE PREDICTION MARKET TRADING & MATCHING ENGINE
 *
 * Responsibilities:
 * - Server-side price, cost, fee, and P&L calculations (never trusts client values)
 * - Atomic BUY & SELL execution for YES/NO and Multi-Outcome contracts
 * - Limit orders with resting Order Book, Price-Time Priority Matching, Partial Fills, and Cancellation
 * - Market orders matching resting limit liquidity first + Matrix Liquidity Pool backstop
 * - Live Position Tracking (avgEntryPrice, costBasis, realizedPnl, unrealizedPnl)
 */

function round2(n) {
  return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
}

function round4(n) {
  return Math.round((Number(n) + Number.EPSILON) * 10000) / 10000;
}

function positionKey(mode, userId, marketId, outcomeId) {
  return `${mode}:${userId}:${marketId}:${outcomeId}`;
}

export const tradingEngine = {
  getOutcomePriceCents(market, outcomeId, side = 'YES') {
    if (market.format === 'binary') {
      const target = String(outcomeId || side).toLowerCase();
      return target === 'no' ? market.noPrice : market.yesPrice;
    }
    const found = market.outcomes.find((o) => o.id === outcomeId);
    return found ? found.price : market.yesPrice;
  },

  /**
   * Builds live Order Book depth (bids & asks) combining resting Limit Orders
   * plus baseline liquidity pool depth.
   */
  getOrderBook(marketId, outcomeId = 'yes') {
    const market = matrixStore.markets.get(marketId);
    if (!market) return null;

    const midPrice = this.getOutcomePriceCents(market, outcomeId, outcomeId === 'no' ? 'NO' : 'YES');
    const restingOrders = Array.from(matrixStore.orders.values()).filter(
      (o) =>
        o.marketId === marketId &&
        o.outcomeId === outcomeId &&
        (o.status === 'open' || o.status === 'partial')
    );

    const bidMap = new Map();
    const askMap = new Map();

    // Seed baseline liquidity pool depth around midPrice
    const liqScale = Math.max(50, Math.round((market.liquidity || 50000) / 1500));
    for (let i = 1; i <= 5; i++) {
      const bidP = Math.max(1, midPrice - i);
      const askP = Math.min(99, midPrice + i);
      bidMap.set(bidP, (bidMap.get(bidP) || 0) + liqScale * i);
      askMap.set(askP, (askMap.get(askP) || 0) + liqScale * i);
    }

    // Layer real user resting limit orders on top
    for (const o of restingOrders) {
      const rem = o.shares - o.filledShares;
      if (rem <= 0) continue;
      if (o.action === 'BUY') {
        bidMap.set(o.limitPrice, (bidMap.get(o.limitPrice) || 0) + rem);
      } else {
        askMap.set(o.limitPrice, (askMap.get(o.limitPrice) || 0) + rem);
      }
    }

    const bids = Array.from(bidMap.entries())
      .map(([price, size]) => ({ price, size, total: round2((price * size) / 100) }))
      .sort((a, b) => b.price - a.price)
      .slice(0, 8);

    const asks = Array.from(askMap.entries())
      .map(([price, size]) => ({ price, size, total: round2((price * size) / 100) }))
      .sort((a, b) => a.price - b.price)
      .slice(0, 8);

    return {
      marketId,
      outcomeId,
      midPrice,
      spread: asks[0] && bids[0] ? asks[0].price - bids[0].price : 1,
      bids,
      asks,
      updatedAt: Date.now(),
    };
  },

  async placeOrder({
    userId,
    marketId,
    outcomeId = 'yes',
    action = 'BUY', // BUY | SELL
    orderType = 'MARKET', // MARKET | LIMIT
    shares,
    limitPrice = null,
    mode = 'demo',
    idempotencyKey = null,
  }) {
    const normalizedMode = mode === 'production' ? 'production' : 'demo';
    const normalizedAction = String(action || 'BUY').toUpperCase();
    const normalizedType = String(orderType || 'MARKET').toUpperCase();
    const numShares = Number(shares);

    if (!['BUY', 'SELL'].includes(normalizedAction)) {
      throw new Error("Invalid order action. Must be 'BUY' or 'SELL'.");
    }
    if (!['MARKET', 'LIMIT'].includes(normalizedType)) {
      throw new Error("Invalid order type. Must be 'MARKET' or 'LIMIT'.");
    }
    if (!Number.isInteger(numShares) || numShares < 1 || numShares > 100000) {
      throw new Error('Shares must be a positive integer between 1 and 100,000.');
    }

    const normalizedOutcomeKey = String(outcomeId || 'yes').trim().toLowerCase();
    const requestHash = crypto
      .createHash('sha256')
      .update(
        [
          String(userId || ''),
          String(marketId || ''),
          normalizedOutcomeKey,
          normalizedAction,
          normalizedType,
          String(numShares),
          normalizedType === 'LIMIT' ? String(Number(limitPrice)) : 'MARKET',
          normalizedMode,
        ].join('|')
      )
      .digest('hex');

    const runOrder = () =>
      storeMutex.runExclusive(`market:${marketId}`, async () => {
        if (idempotencyKey) {
          const existing = Array.from(matrixStore.orders.values()).find(
            (o) => o.userId === userId && o.idempotencyKey === idempotencyKey
          );
          if (existing) {
            const existingOutcomeKey = String(existing.outcomeId || '').trim().toLowerCase();
            const isConflict =
              (existing.requestHash && existing.requestHash !== requestHash) ||
              existing.marketId !== marketId ||
              existingOutcomeKey !== normalizedOutcomeKey ||
              existing.action !== normalizedAction ||
              existing.orderType !== normalizedType ||
              existing.shares !== numShares ||
              existing.mode !== normalizedMode ||
              (normalizedType === 'LIMIT' && existing.limitPrice !== Number(limitPrice));

            if (isConflict) {
              const err = new Error(
                `Idempotency key conflict (${idempotencyKey}): original order parameters do not match replayed request.`
              );
              err.statusCode = 409;
              err.code = 'IDEMPOTENCY_CONFLICT';
              throw err;
            }
            return {
              duplicate: true,
              order: existing,
              trades: [],
              position: this.getUserPosition(userId, existing.marketId, existing.outcomeId, normalizedMode),
            };
          }
        }
      const market = matrixStore.markets.get(marketId);
      if (!market) throw new Error(`Market '${marketId}' not found.`);
      if (market.status !== 'Open') {
        throw new Error(`Market is '${market.status}' and not currently accepting orders.`);
      }
      if (market.closesAt && Date.now() >= market.closesAt) {
        throw new Error('Market trading window has closed.');
      }
      if (market.executionModel === 'external_redirect') {
        throw new Error('This is an External Provider discovery contract (Model B). Route execution via external provider adapter.');
      }

      const targetOutcome =
        market.outcomes.find((o) => o.id === outcomeId) ||
        market.outcomes.find((o) => o.label.toLowerCase() === String(outcomeId).toLowerCase());
      if (!targetOutcome) {
        throw new Error(`Invalid outcome '${outcomeId}' for market '${marketId}'.`);
      }

      const canonicalOutcomeId = targetOutcome.id;
      const sideLabel = market.format === 'binary' ? canonicalOutcomeId.toUpperCase() : targetOutcome.label;
      const currentPriceCents = targetOutcome.price;

      let effectivePriceCents = currentPriceCents;
      if (normalizedType === 'LIMIT') {
        const lp = Number(limitPrice);
        if (!Number.isInteger(lp) || lp < 1 || lp > 99) {
          throw new Error('Limit price must be an integer between 1¢ and 99¢.');
        }
        effectivePriceCents = lp;
      }

      const estimatedPrincipal = round4((numShares * effectivePriceCents) / 100);
      const takerFeeRate = (matrixStore.systemSettings.takerFeeBps || 150) / 10000;
      const makerFeeRate = (matrixStore.systemSettings.makerFeeBps || 0) / 10000;
      const maxEstimatedFee = round4(estimatedPrincipal * takerFeeRate);

      // Compliance & risk gate
      const eligibility = complianceService.validateTradingEligibility({
        userId,
        mode: normalizedMode,
        orderNotionalUsd: estimatedPrincipal,
        marketId,
      });
      if (!eligibility.allowed) {
        throw new Error(eligibility.reason);
      }

      // If SELL, verify user holds enough unencumbered shares
      const posKey = positionKey(normalizedMode, userId, marketId, canonicalOutcomeId);
      let userPos = matrixStore.positions.get(posKey);
      if (normalizedAction === 'SELL') {
        const openSellShares = Array.from(matrixStore.orders.values())
          .filter(
            (o) =>
              o.userId === userId &&
              o.mode === normalizedMode &&
              o.marketId === marketId &&
              o.outcomeId === canonicalOutcomeId &&
              o.action === 'SELL' &&
              (o.status === 'open' || o.status === 'partial')
          )
          .reduce((sum, o) => sum + (o.shares - o.filledShares), 0);

        const availableShares = (userPos?.shares || 0) - openSellShares;
        if (availableShares < numShares) {
          throw new Error(`Insufficient shares to sell. Available: ${Math.max(0, availableShares)}, requested: ${numShares}.`);
        }
      } else {
        // BUY: Check wallet balance upfront
        const wallet = getOrCreateWallet(userId, normalizedMode);
        const totalNeeded = round4(estimatedPrincipal + maxEstimatedFee);
        if (wallet.availableBalance < totalNeeded) {
          throw new Error(
            `Insufficient ${normalizedMode} balance. Available: $${wallet.availableBalance.toFixed(2)}, required: $${totalNeeded.toFixed(2)}.`
          );
        }
      }

      const orderId = `ord_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
      const now = Date.now();
      const order = {
        id: orderId,
        userId,
        mode: normalizedMode,
        marketId,
        marketTitle: market.title,
        outcomeId: canonicalOutcomeId,
        side: sideLabel,
        action: normalizedAction,
        orderType: normalizedType,
        shares: numShares,
        filledShares: 0,
        limitPrice: effectivePriceCents,
        avgFillPrice: 0,
        totalCostUsd: 0,
        totalFeeUsd: 0,
        reservedAmountRemaining: 0,
        status: 'open', // open | partial | filled | cancelled
        idempotencyKey: idempotencyKey || null,
        requestHash,
        createdAt: now,
        updatedAt: now,
      };

      // Reserve margin for BUY orders upfront
      if (normalizedAction === 'BUY') {
        const reserveTotal = round4(estimatedPrincipal + maxEstimatedFee);
        await doubleEntryLedger.reserveFunds({
          userId,
          mode: normalizedMode,
          amount: reserveTotal,
          referenceId: orderId,
          idempotencyKey: `reserve_${orderId}`,
          description: `Reserve margin for BUY ${numShares} ${sideLabel} @ ${effectivePriceCents}¢`,
        });
        order.reservedAmountRemaining = reserveTotal;
      }

      const executedTrades = [];
      let remainingShares = numShares;

      // 1. Match against opposing resting Limit Orders in Price-Time Priority
      const opposingAction = normalizedAction === 'BUY' ? 'SELL' : 'BUY';
      const matchingCandidates = Array.from(matrixStore.orders.values())
        .filter(
          (o) =>
            o.marketId === marketId &&
            o.outcomeId === canonicalOutcomeId &&
            o.mode === normalizedMode &&
            o.action === opposingAction &&
            o.userId !== userId &&
            (o.status === 'open' || o.status === 'partial')
        )
        .filter((o) => {
          if (normalizedType === 'MARKET') return true;
          return normalizedAction === 'BUY' ? o.limitPrice <= effectivePriceCents : o.limitPrice >= effectivePriceCents;
        })
        .sort((a, b) => {
          if (a.limitPrice !== b.limitPrice) {
            return normalizedAction === 'BUY' ? a.limitPrice - b.limitPrice : b.limitPrice - a.limitPrice;
          }
          return a.createdAt - b.createdAt;
        });

      let cumTakerNotional = 0;
      let cumTakerFee = 0;

      for (const counterOrder of matchingCandidates) {
        if (remainingShares <= 0) break;
        const counterAvail = counterOrder.shares - counterOrder.filledShares;
        if (counterAvail <= 0) continue;

        const fillQty = Math.min(remainingShares, counterAvail);
        const execPrice = counterOrder.limitPrice;
        const principal = round4((fillQty * execPrice) / 100);
        const targetTakerFee = round4((cumTakerNotional + principal) * takerFeeRate);
        const takerFee = Math.max(0, round4(targetTakerFee - cumTakerFee));
        cumTakerNotional = round4(cumTakerNotional + principal);
        cumTakerFee = round4(cumTakerFee + takerFee);
        const makerFee = round4(principal * makerFeeRate);

        const trade = await this.settleMatch({
          market,
          outcomeId: canonicalOutcomeId,
          sideLabel,
          mode: normalizedMode,
          buyerOrder: normalizedAction === 'BUY' ? order : counterOrder,
          sellerOrder: normalizedAction === 'SELL' ? order : counterOrder,
          takerOrderId: order.id,
          fillQty,
          execPrice,
          buyerFee: normalizedAction === 'BUY' ? takerFee : makerFee,
          sellerFee: normalizedAction === 'SELL' ? takerFee : makerFee,
        });

        executedTrades.push(trade);
        remainingShares -= fillQty;
      }

      // 2. If MARKET order still has remaining shares, fill via Matrix Liquidity Pool
      // Or if LIMIT order is immediately marketable at or better than pool price
      const isMarketableLimit =
        normalizedType === 'LIMIT' &&
        ((normalizedAction === 'BUY' && effectivePriceCents >= currentPriceCents) ||
          (normalizedAction === 'SELL' && effectivePriceCents <= currentPriceCents));

      if (remainingShares > 0 && (normalizedType === 'MARKET' || isMarketableLimit)) {
        const poolExecPrice = currentPriceCents;
        const principal = round4((remainingShares * poolExecPrice) / 100);
        const targetTakerFee = round4((cumTakerNotional + principal) * takerFeeRate);
        const fee = Math.max(0, round4(targetTakerFee - cumTakerFee));
        cumTakerNotional = round4(cumTakerNotional + principal);
        cumTakerFee = round4(cumTakerFee + fee);

        const poolTrade = await this.settleAgainstLiquidityPool({
          market,
          outcomeId: canonicalOutcomeId,
          sideLabel,
          mode: normalizedMode,
          order,
          fillQty: remainingShares,
          execPrice: poolExecPrice,
          fee,
        });
        executedTrades.push(poolTrade);
        remainingShares = 0;
      }

      // 3. Finalize order state & release any unused reserved margin if filled below limit
      if (order.filledShares >= order.shares) {
        order.status = 'filled';
        if (order.action === 'BUY' && order.reservedAmountRemaining > 0) {
          await doubleEntryLedger.releaseFunds({
            userId,
            mode: normalizedMode,
            amount: order.reservedAmountRemaining,
            referenceId: order.id,
            idempotencyKey: `release_excess_${order.id}`,
            description: `Release price-improvement excess margin on order ${order.id}`,
          });
          order.reservedAmountRemaining = 0;
        }
      } else if (order.filledShares > 0) {
        order.status = 'partial';
      } else {
        order.status = 'open';
      }

      order.updatedAt = Date.now();
      matrixStore.orders.set(order.id, order);
      matrixStore.persistDoc('orders', order.id, order);

      // Update market price impact & volume
      if (executedTrades.length > 0) {
        const lastTrade = executedTrades[executedTrades.length - 1];
        const totalVolDelta = executedTrades.reduce((s, t) => s + t.notionalUsd, 0);
        const totalSharesTraded = executedTrades.reduce((s, t) => s + t.shares, 0);

        // Subtle bounded CPM-style price discovery shift
        const liqFactor = Math.max(25000, market.liquidity || 50000);
        const rawImpact = (totalVolDelta / liqFactor) * 18;
        const clampedImpact = Math.max(0.5, Math.min(4, rawImpact));
        const signedShift = normalizedAction === 'BUY' ? clampedImpact : -clampedImpact;

        if (market.format === 'binary') {
          if (canonicalOutcomeId === 'yes') {
            market.yesPrice = Math.max(2, Math.min(98, Math.round(lastTrade.price + signedShift)));
            market.noPrice = 100 - market.yesPrice;
          } else {
            market.noPrice = Math.max(2, Math.min(98, Math.round(lastTrade.price + signedShift)));
            market.yesPrice = 100 - market.noPrice;
          }
          market.outcomes[0].price = market.yesPrice;
          market.outcomes[1].price = market.noPrice;
        } else {
          targetOutcome.price = Math.max(1, Math.min(97, Math.round(lastTrade.price + signedShift)));
          market.yesPrice = market.outcomes[0].price;
          market.noPrice = 100 - market.yesPrice;
        }

        market.volumeTotal = round2(market.volumeTotal + totalVolDelta);
        market.volume24h = round2(market.volume24h + totalVolDelta);
        market.openInterest = round2(market.openInterest + (normalizedAction === 'BUY' ? totalVolDelta : -Math.min(market.openInterest, totalVolDelta * 0.5)));
        market.updatedAt = Date.now();
        marketEngine.recordPricePoint(market);
        matrixStore.persistDoc('markets', market.id, market);

        matrixStore.emit('market:price', {
          marketId: market.id,
          yesPrice: market.yesPrice,
          noPrice: market.noPrice,
          outcomes: market.outcomes,
          volumeTotal: market.volumeTotal,
          volume24h: market.volume24h,
          openInterest: market.openInterest,
        });
        matrixStore.emit('market:orderbook', this.getOrderBook(market.id, canonicalOutcomeId));
      } else {
        matrixStore.emit('market:orderbook', this.getOrderBook(market.id, canonicalOutcomeId));
      }

      matrixStore.emit('user:order', order);
      const finalPosition = this.getUserPosition(userId, marketId, canonicalOutcomeId, normalizedMode);
      if (finalPosition) matrixStore.emit('user:position', finalPosition);

      matrixStore.addNotification(userId, {
        title: order.status === 'filled' ? `Order Filled · ${sideLabel}` : order.status === 'partial' ? `Partial Fill · ${sideLabel}` : `Limit Order Resting · ${sideLabel}`,
        message: `${normalizedAction} ${order.filledShares}/${order.shares} ${sideLabel} shares on "${market.title}"`,
        type: 'success',
        metadata: { orderId: order.id, marketId },
      });

      return {
        duplicate: false,
        order,
        trades: executedTrades,
        position: finalPosition,
        wallet: getOrCreateWallet(userId, normalizedMode),
      };
    });

    if (idempotencyKey) {
      return storeMutex.runExclusive(`idem:${userId}:${idempotencyKey}`, runOrder);
    }
    return runOrder();
  },

  async settleMatch({ market, outcomeId, sideLabel, mode, buyerOrder, sellerOrder, takerOrderId, fillQty, execPrice, buyerFee, sellerFee }) {
    const notionalUsd = round4((fillQty * execPrice) / 100);
    const totalBuyerDebit = round4(notionalUsd + buyerFee);

    // Debit buyer from locked margin
    await doubleEntryLedger.debitImmediateTrade({
      userId: buyerOrder.userId,
      mode,
      principal: notionalUsd,
      fee: buyerFee,
      fromLocked: true,
      referenceId: buyerOrder.id,
      idempotencyKey: `match_buy_${buyerOrder.id}_${sellerOrder.id}_${fillQty}`,
      description: `Matched BUY ${fillQty} ${sideLabel} @ ${execPrice}¢`,
    });
    buyerOrder.reservedAmountRemaining = Math.max(0, round4(buyerOrder.reservedAmountRemaining - totalBuyerDebit));

    // Update buyer position
    this.applyPositionFill({
      userId: buyerOrder.userId,
      mode,
      marketId: market.id,
      marketTitle: market.title,
      outcomeId,
      side: sideLabel,
      action: 'BUY',
      shares: fillQty,
      priceCents: execPrice,
    });

    // Update seller position & credit proceeds
    const sellerRealizedPnl = this.applyPositionFill({
      userId: sellerOrder.userId,
      mode,
      marketId: market.id,
      marketTitle: market.title,
      outcomeId,
      side: sideLabel,
      action: 'SELL',
      shares: fillQty,
      priceCents: execPrice,
    });

    await doubleEntryLedger.creditTradeProceeds({
      userId: sellerOrder.userId,
      mode,
      grossProceeds: notionalUsd,
      fee: sellerFee,
      realizedPnl: sellerRealizedPnl,
      referenceId: sellerOrder.id,
      idempotencyKey: `match_sell_${sellerOrder.id}_${buyerOrder.id}_${fillQty}`,
      description: `Matched SELL ${fillQty} ${sideLabel} @ ${execPrice}¢`,
    });

    // Update both order fill stats
    for (const [ord, feeAmt] of [[buyerOrder, buyerFee], [sellerOrder, sellerFee]]) {
      const prevNotional = ord.avgFillPrice * ord.filledShares;
      ord.filledShares += fillQty;
      ord.avgFillPrice = round2((prevNotional + execPrice * fillQty) / ord.filledShares);
      ord.totalCostUsd = round4(ord.totalCostUsd + notionalUsd);
      ord.totalFeeUsd = round4(ord.totalFeeUsd + feeAmt);
      if (ord.id !== takerOrderId) {
        ord.status = ord.filledShares >= ord.shares ? 'filled' : 'partial';
        ord.updatedAt = Date.now();
        matrixStore.persistDoc('orders', ord.id, ord);
        matrixStore.emit('user:order', ord);
      }
    }

    const trade = {
      id: `trd_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      marketId: market.id,
      marketTitle: market.title,
      outcomeId,
      side: sideLabel,
      mode,
      buyerUserId: buyerOrder.userId,
      sellerUserId: sellerOrder.userId,
      buyOrderId: buyerOrder.id,
      sellOrderId: sellerOrder.id,
      shares: fillQty,
      price: execPrice,
      notionalUsd,
      feeUsd: round4(buyerFee + sellerFee),
      liquiditySource: 'orderbook_p2p',
      timestamp: Date.now(),
    };
    matrixStore.trades.unshift(trade);
    if (matrixStore.trades.length > 3000) matrixStore.trades.length = 3000;
    matrixStore.persistDoc('trades', trade.id, trade);
    matrixStore.emit('market:trade', trade);
    return trade;
  },

  async settleAgainstLiquidityPool({ market, outcomeId, sideLabel, mode, order, fillQty, execPrice, fee }) {
    const notionalUsd = round4((fillQty * execPrice) / 100);
    if (order.action === 'BUY') {
      const debitTotal = round4(notionalUsd + fee);
      await doubleEntryLedger.debitImmediateTrade({
        userId: order.userId,
        mode,
        principal: notionalUsd,
        fee,
        fromLocked: true,
        referenceId: order.id,
        idempotencyKey: `pool_buy_${order.id}`,
        description: `Pool execution BUY ${fillQty} ${sideLabel} @ ${execPrice}¢`,
      });
      order.reservedAmountRemaining = Math.max(0, round4(order.reservedAmountRemaining - debitTotal));
    }

    const realizedPnl = this.applyPositionFill({
      userId: order.userId,
      mode,
      marketId: market.id,
      marketTitle: market.title,
      outcomeId,
      side: sideLabel,
      action: order.action,
      shares: fillQty,
      priceCents: execPrice,
    });

    if (order.action === 'SELL') {
      await doubleEntryLedger.creditTradeProceeds({
        userId: order.userId,
        mode,
        grossProceeds: notionalUsd,
        fee,
        realizedPnl,
        referenceId: order.id,
        idempotencyKey: `pool_sell_${order.id}`,
        description: `Pool execution SELL ${fillQty} ${sideLabel} @ ${execPrice}¢`,
      });
    }

    const prevNotional = order.avgFillPrice * order.filledShares;
    order.filledShares += fillQty;
    order.avgFillPrice = round2((prevNotional + execPrice * fillQty) / order.filledShares);
    order.totalCostUsd = round4(order.totalCostUsd + notionalUsd);
    order.totalFeeUsd = round4(order.totalFeeUsd + fee);

    const trade = {
      id: `trd_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      marketId: market.id,
      marketTitle: market.title,
      outcomeId,
      side: sideLabel,
      mode,
      action: order.action,
      userId: order.userId,
      orderId: order.id,
      shares: fillQty,
      price: execPrice,
      notionalUsd,
      feeUsd: fee,
      liquiditySource: 'matrix_amm_pool',
      timestamp: Date.now(),
    };
    matrixStore.trades.unshift(trade);
    if (matrixStore.trades.length > 3000) matrixStore.trades.length = 3000;
    matrixStore.persistDoc('trades', trade.id, trade);
    matrixStore.emit('market:trade', trade);
    return trade;
  },

  applyPositionFill({ userId, mode, marketId, marketTitle, outcomeId, side, action, shares, priceCents }) {
    const key = positionKey(mode, userId, marketId, outcomeId);
    let pos = matrixStore.positions.get(key);
    const now = Date.now();
    let realizedDelta = 0;

    if (!pos) {
      pos = {
        id: key,
        userId,
        mode,
        marketId,
        marketTitle,
        outcomeId,
        side,
        shares: 0,
        avgEntryPrice: 0,
        costBasis: 0,
        realizedPnl: 0,
        status: 'open',
        createdAt: now,
        updatedAt: now,
      };
    }

    if (action === 'BUY') {
      const addedCost = round4((shares * priceCents) / 100);
      const nextShares = pos.shares + shares;
      const nextCost = round4(pos.costBasis + addedCost);
      pos.shares = nextShares;
      pos.costBasis = nextCost;
      pos.avgEntryPrice = nextShares > 0 ? round2((nextCost / nextShares) * 100) : 0;
      pos.status = 'open';
    } else {
      const sellQty = Math.min(pos.shares, shares);
      const avgCostPerShare = pos.shares > 0 ? pos.costBasis / pos.shares : 0;
      const soldCostBasis = round4(avgCostPerShare * sellQty);
      const proceeds = round4((sellQty * priceCents) / 100);
      realizedDelta = round2(proceeds - soldCostBasis);
      pos.shares = pos.shares - sellQty;
      pos.costBasis = Math.max(0, round4(pos.costBasis - soldCostBasis));
      pos.realizedPnl = round2((pos.realizedPnl || 0) + realizedDelta);
      if (pos.shares === 0) {
        pos.avgEntryPrice = 0;
        pos.status = 'closed';
      }
    }

    pos.updatedAt = now;
    matrixStore.positions.set(key, pos);
    matrixStore.persistDoc('positions', key, pos);
    return realizedDelta;
  },

  async cancelOrder({ userId, orderId, isAdmin = false }) {
    const order = matrixStore.orders.get(orderId);
    if (!order) throw new Error(`Order '${orderId}' not found.`);
    if (!isAdmin && order.userId !== userId) {
      throw new Error('Forbidden: You can only cancel your own orders.');
    }
    if (order.status !== 'open' && order.status !== 'partial') {
      throw new Error(`Order cannot be cancelled in status '${order.status}'.`);
    }

    return storeMutex.runExclusive(`market:${order.marketId}`, async () => {
      if (order.action === 'BUY' && order.reservedAmountRemaining > 0) {
        await doubleEntryLedger.releaseFunds({
          userId: order.userId,
          mode: order.mode,
          amount: order.reservedAmountRemaining,
          referenceId: order.id,
          idempotencyKey: `cancel_${order.id}`,
          description: `Cancelled ${order.side} limit order (${order.shares - order.filledShares} unfilled shares)`,
        });
        order.reservedAmountRemaining = 0;
      }
      order.status = 'cancelled';
      order.updatedAt = Date.now();
      matrixStore.persistDoc('orders', order.id, order);
      matrixStore.emit('user:order', order);
      matrixStore.emit('market:orderbook', this.getOrderBook(order.marketId, order.outcomeId));
      return { order, wallet: getOrCreateWallet(order.userId, order.mode) };
    });
  },

  getUserPosition(userId, marketId, outcomeId, mode = 'demo') {
    const pos = matrixStore.positions.get(positionKey(mode, userId, marketId, outcomeId));
    return pos ? this.enrichPositionWithLivePnl(pos) : null;
  },

  enrichPositionWithLivePnl(pos) {
    const market = matrixStore.markets.get(pos.marketId);
    const currentPrice = market ? this.getOutcomePriceCents(market, pos.outcomeId, pos.side) : pos.avgEntryPrice;
    const marketValue = round2((pos.shares * currentPrice) / 100);
    const unrealizedPnl = pos.shares > 0 ? round2(marketValue - pos.costBasis) : 0;
    return {
      ...pos,
      currentPrice,
      marketValue,
      unrealizedPnl,
      marketStatus: market?.status || 'Open',
    };
  },

  getUserPortfolio(userId, mode = 'demo') {
    const wallet = getOrCreateWallet(userId, mode);
    const positions = Array.from(matrixStore.positions.values())
      .filter((p) => p.userId === userId && p.mode === mode && (p.shares > 0 || p.realizedPnl !== 0))
      .map((p) => this.enrichPositionWithLivePnl(p));

    const openPositionsValue = round2(positions.reduce((s, p) => s + p.marketValue, 0));
    const totalUnrealizedPnl = round2(positions.reduce((s, p) => s + p.unrealizedPnl, 0));
    const totalRealizedPnl = round2(positions.reduce((s, p) => s + (p.realizedPnl || 0), 0));

    return {
      wallet,
      positions,
      summary: {
        availableBalance: wallet.availableBalance,
        lockedBalance: wallet.lockedBalance,
        pendingBalance: wallet.pendingBalance,
        openPositionsValue,
        totalEquity: round2(wallet.availableBalance + wallet.lockedBalance + openPositionsValue),
        totalUnrealizedPnl,
        totalRealizedPnl,
      },
    };
  },
};
