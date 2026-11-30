import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  ArrowLeft,
  ArrowUpRight,
  Bookmark,
  Clock,
  ExternalLink,
  Layers,
  Scale,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react';
import type {
  MatrixMarket,
  MatrixPosition,
  MatrixTrade,
  MatrixWallet,
  OrderBook,
  TradingMode,
} from '../../types/matrix';
import { matrixApi } from '../../lib/matrix-api';

interface MarketDetailViewProps {
  marketId: string;
  initialMarket?: MatrixMarket;
  tradingMode: TradingMode;
  wallet: MatrixWallet | null;
  positions: MatrixPosition[];
  isWatchlisted: boolean;
  isAuthenticated: boolean;
  takerFeeBps: number;
  onBack: () => void;
  onToggleWatchlist: (marketId: string) => void;
  onRequireAuth: () => void;
  onOrderSuccess: () => void;
  onSelectMarket?: (marketId: string) => void;
  onExploreMarkets?: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const formatCompact = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${n.toFixed(0)}`;

export function MarketDetailView({
  marketId,
  initialMarket,
  tradingMode,
  wallet,
  positions,
  isWatchlisted,
  isAuthenticated,
  takerFeeBps,
  onBack,
  onToggleWatchlist,
  onRequireAuth,
  onOrderSuccess,
  onSelectMarket,
  onExploreMarkets,
  onNotify,
}: MarketDetailViewProps) {
  const [market, setMarket] = useState<MatrixMarket | null>(initialMarket || null);
  const [orderBook, setOrderBook] = useState<OrderBook | null>(null);
  const [recentTrades, setRecentTrades] = useState<MatrixTrade[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedOutcomeId, setSelectedOutcomeId] = useState<string>(
    initialMarket?.outcomes[0]?.id || 'yes'
  );
  const [action, setAction] = useState<'BUY' | 'SELL'>('BUY');
  const [orderType, setOrderType] = useState<'MARKET' | 'LIMIT'>('MARKET');
  const [shares, setShares] = useState<number>(25);
  const [limitPrice, setLimitPrice] = useState<number>(50);
  const [timeframe, setTimeframe] = useState<'1H' | '24H' | '7D' | 'ALL'>('24H');
  const [submitting, setSubmitting] = useState(false);

  const loadMarketDetail = async (outcomeOverride?: string) => {
    try {
      const targetOutcome = outcomeOverride || selectedOutcomeId;
      const res = await matrixApi.getMarketDetail(marketId, targetOutcome);
      setMarket(res.market);
      setOrderBook(res.orderBook);
      setRecentTrades(res.recentTrades || []);
      const firstOutcome = res.market?.outcomes?.[0];
      if (firstOutcome && !res.market.outcomes.some((o: any) => o.id === targetOutcome)) {
        setSelectedOutcomeId(firstOutcome.id);
        setLimitPrice(firstOutcome.price);
      }
    } catch (err: any) {
      onNotify(err.message || 'Failed to load market detail', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    loadMarketDetail();
  }, [marketId]);

  const activeOutcome = useMemo(() => {
    if (!market) return null;
    return market.outcomes.find((o) => o.id === selectedOutcomeId) || market.outcomes[0];
  }, [market, selectedOutcomeId]);

  useEffect(() => {
    if (activeOutcome) {
      setLimitPrice(activeOutcome.price);
    }
  }, [activeOutcome?.id]);

  const chartSeries = useMemo(() => {
    const raw = market?.priceHistory || [];
    if (timeframe === '1H') return raw.slice(-6);
    if (timeframe === '24H') return raw.slice(-18);
    if (timeframe === '7D') return raw.slice(-28);
    return raw;
  }, [market?.priceHistory, timeframe]);

  const heldPosition = useMemo(
    () =>
      positions.find(
        (p) => p.marketId === marketId && p.outcomeId === (activeOutcome?.id || 'yes') && p.shares > 0
      ),
    [positions, marketId, activeOutcome]
  );

  const effectivePriceCents =
    orderType === 'LIMIT' ? Math.max(1, Math.min(99, limitPrice || 50)) : activeOutcome?.price || 50;
  const principalUsd = (Math.max(0, shares) * effectivePriceCents) / 100;
  const feeUsd = (principalUsd * takerFeeBps) / 10000;
  const totalEstimatedUsd = action === 'BUY' ? principalUsd + feeUsd : Math.max(0, principalUsd - feeUsd);
  const potentialPayoutUsd = Math.max(0, shares) * 1.0;

  const handleSubmitOrder = async () => {
    if (!market || !activeOutcome) return;
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }

    if (market.executionModel === 'external_redirect') {
      setSubmitting(true);
      try {
        const res = await matrixApi.routeExternalOrder({
          marketId: market.id,
          side: activeOutcome.label,
          shares,
          price: effectivePriceCents,
        });
        if (res.routed && res.redirectUrl) {
          onNotify('Opening external provider execution venue...', 'info');
          window.open(res.redirectUrl, '_blank', 'noopener,noreferrer');
        } else {
          onNotify(res.error || 'External execution venue URL is not configured for this contract.', 'error');
        }
      } catch (err: any) {
        onNotify(err.message || 'External routing failed', 'error');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = `ord_${market.id}_${activeOutcome.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const res = await matrixApi.placeOrder({
        marketId: market.id,
        outcomeId: activeOutcome.id,
        action,
        orderType,
        shares,
        limitPrice: orderType === 'LIMIT' ? limitPrice : undefined,
        mode: tradingMode,
        idempotencyKey,
      });

      const fillCount = res.order?.filledShares || 0;
      onNotify(
        fillCount === shares
          ? `${action} ${shares} ${activeOutcome.label} filled @ ${res.order.avgFillPrice}¢`
          : fillCount > 0
            ? `Partial fill: ${fillCount}/${shares} ${activeOutcome.label} shares filled`
            : `Limit order placed: ${shares} ${activeOutcome.label} @ ${limitPrice}¢`,
        'success'
      );
      await loadMarketDetail(activeOutcome.id);
      onOrderSuccess();
    } catch (err: any) {
      onNotify(err.message || 'Order execution rejected', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading && !market) {
    return (
      <div className="space-y-4 py-8">
        <div className="h-10 w-48 rounded-lg bg-[#111d15] animate-pulse" />
        <div className="h-80 rounded-2xl bg-[#111d15] animate-pulse" />
      </div>
    );
  }

  if (!market) {
    return (
      <div className="matrix-surface rounded-2xl p-10 text-center">
        <p className="text-sm text-[#8ea092] mb-4">Market contract not found.</p>
        <button onClick={onBack} className="matrix-btn-primary px-4 py-2 rounded-lg text-xs">
          Back to Markets
        </button>
      </div>
    );
  }

  const maxBookSize = Math.max(
    1,
    ...(orderBook?.bids || []).map((b) => b.size),
    ...(orderBook?.asks || []).map((a) => a.size)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          onClick={onBack}
          className="inline-flex items-center gap-2 text-xs font-medium text-[#9eb2a2] hover:text-[#c9ff9a] transition-colors cursor-pointer"
        >
          <ArrowLeft size={15} /> Back to Discover
        </button>
        <div className="flex items-center gap-3 text-xs text-[#889b8d]">
          <span>{market.category}</span>
          <span aria-hidden="true">·</span>
          <span className={market.status === 'Open' ? 'text-[#a9ed86]' : 'text-amber-400'}>
            Status: {market.status}
          </span>
          <span aria-hidden="true">·</span>
          <span>{market.executionModel === 'external_redirect' ? 'External Provider (Model B)' : 'Matrix Clearing (Model A)'}</span>
          <button
            onClick={() => onToggleWatchlist(market.id)}
            className="ml-2 p-2 rounded-lg border border-[#233628] bg-[#101a13] text-[#a9ed86] hover:border-[#49704e] transition-colors cursor-pointer"
            title={isWatchlisted ? 'Remove from watchlist' : 'Save to watchlist'}
          >
            <Bookmark size={15} fill={isWatchlisted ? 'currentColor' : 'none'} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Main Analytics & Order Book Column */}
        <div className="lg:col-span-8 space-y-6">
          <div className="matrix-surface rounded-2xl p-6 space-y-6">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs text-[#8ea293]">
                <span className="font-mono text-[#a9ed86]">{market.id}</span>
                <span aria-hidden="true">·</span>
                <span>{market.subtitle}</span>
                <span aria-hidden="true">·</span>
                <span>Closes {new Date(market.closesAt).toLocaleDateString()}</span>
              </div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#f0f8f2] leading-tight text-balance">
                {market.title}
              </h1>
              <p className="text-xs sm:text-sm text-[#95a899] leading-relaxed">{market.description}</p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-[#1c2b21]">
              <div>
                <div className="text-[11px] font-mono text-[#7c9082]">IMPLIED PROBABILITY</div>
                <div className="text-2xl font-display font-bold text-[#c4f596] tabular-nums mt-1">
                  {activeOutcome?.price ?? market.yesPrice}%
                </div>
              </div>
              <div>
                <div className="text-[11px] font-mono text-[#7c9082]">TOTAL VOLUME</div>
                <div className="text-xl font-display font-bold text-[#eaf2ec] tabular-nums mt-1">
                  {formatCompact(market.volumeTotal)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-mono text-[#7c9082]">LIQUIDITY</div>
                <div className="text-xl font-display font-bold text-[#eaf2ec] tabular-nums mt-1">
                  {formatCompact(market.liquidity)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-mono text-[#7c9082]">OPEN INTEREST</div>
                <div className="text-xl font-display font-bold text-[#eaf2ec] tabular-nums mt-1">
                  {formatCompact(market.openInterest)}
                </div>
              </div>
            </div>

            {/* Interactive Price Chart */}
            <div className="pt-2">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2 text-xs font-medium text-[#9eb2a2]">
                  <TrendingUp size={15} className="text-[#a9ed86]" />
                  Probability Price History (¢)
                </div>
                <div className="flex items-center gap-1 p-1 rounded-lg bg-[#0a120d] border border-[#1d2d22]">
                  {(['1H', '24H', '7D', 'ALL'] as const).map((tf) => (
                    <button
                      key={tf}
                      onClick={() => setTimeframe(tf)}
                      className={`px-2.5 py-1 text-[11px] font-mono rounded-md transition-colors cursor-pointer ${
                        timeframe === tf
                          ? 'bg-[#1d3122] text-[#c9ff9a]'
                          : 'text-[#7e9283] hover:text-[#dce9df]'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartSeries}>
                    <defs>
                      <linearGradient id="matrixPriceGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#a9ed86" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#a9ed86" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1b2b20" vertical={false} />
                    <XAxis dataKey="label" stroke="#5f7465" tick={{ fontSize: 10 }} tickLine={false} />
                    <YAxis domain={[0, 100]} stroke="#5f7465" tick={{ fontSize: 10 }} tickLine={false} unit="¢" />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0c1610',
                        borderColor: '#2a4130',
                        borderRadius: '10px',
                        fontSize: '12px',
                        color: '#eaf2ec',
                      }}
                      formatter={(val: any) => [`${val}¢`, 'YES Probability']}
                    />
                    <Area
                      type="monotone"
                      dataKey="yes"
                      stroke="#b8f18e"
                      strokeWidth={2}
                      fillOpacity={1}
                      fill="url(#matrixPriceGrad)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Multi-Outcome Breakdown if applicable */}
          {market.outcomes.length > 2 && (
            <div className="matrix-surface rounded-2xl p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#eaf2ec] flex items-center gap-2">
                  <Layers size={15} className="text-[#a9ed86]" /> Contract Outcomes
                </h3>
                <span className="text-xs text-[#7f9385]">Select an outcome to inspect & trade</span>
              </div>
              <div className="divide-y divide-[#1b2a20]">
                {market.outcomes.map((o) => {
                  const selected = o.id === activeOutcome?.id;
                  return (
                    <button
                      key={o.id}
                      onClick={() => {
                        setSelectedOutcomeId(o.id);
                        loadMarketDetail(o.id);
                      }}
                      className={`w-full py-3 px-3 flex items-center justify-between text-left transition-colors rounded-lg cursor-pointer ${
                        selected ? 'bg-[#17281c]' : 'hover:bg-[#121f16]'
                      }`}
                    >
                      <div>
                        <div className="text-sm font-medium text-[#eaf2ec]">{o.label}</div>
                        <div className="text-[11px] text-[#7c9082] tabular-nums">
                          Pool Liquidity: {formatCompact(o.liquidity)}
                        </div>
                      </div>
                      <div className="flex items-center gap-4">
                        <div className="w-28 h-1.5 rounded-full bg-[#1a291f] overflow-hidden hidden sm:block">
                          <div className="h-full bg-[#b8f18e]" style={{ width: `${o.price}%` }} />
                        </div>
                        <span className="font-mono text-sm font-semibold text-[#c4f596] tabular-nums w-12 text-right">
                          {o.price}¢
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Live Order Book + Recent Trades */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="matrix-surface rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#eaf2ec]">
                  Order Book · {activeOutcome?.label}
                </h3>
                <span className="text-[11px] font-mono text-[#8ea293] tabular-nums">
                  Spread {orderBook?.spread ?? 1}¢
                </span>
              </div>

              <div className="grid grid-cols-3 text-[10px] font-mono text-[#6c8072] pb-1 border-b border-[#1a291f]">
                <span>PRICE (¢)</span>
                <span className="text-right">SHARES</span>
                <span className="text-right">TOTAL</span>
              </div>

              <div className="space-y-1">
                {(orderBook?.asks || []).slice(0, 5).reverse().map((lvl) => (
                  <button
                    key={`ask-${lvl.price}`}
                    onClick={() => {
                      setOrderType('LIMIT');
                      setLimitPrice(lvl.price);
                      setAction('BUY');
                    }}
                    className="relative w-full grid grid-cols-3 text-xs font-mono py-1 px-1.5 rounded hover:bg-rose-500/10 cursor-pointer tabular-nums"
                  >
                    <span
                      className="absolute right-0 top-0 bottom-0 bg-rose-500/10 pointer-events-none"
                      style={{ width: `${Math.min(100, (lvl.size / maxBookSize) * 100)}%` }}
                    />
                    <span className="relative text-rose-400 text-left">{lvl.price}¢</span>
                    <span className="relative text-right text-[#cfe0d3]">{lvl.size.toLocaleString()}</span>
                    <span className="relative text-right text-[#84998a]">${lvl.total.toFixed(0)}</span>
                  </button>
                ))}
              </div>

              <div className="py-1.5 px-2 rounded-lg bg-[#0a120d] border border-[#1d2e23] flex items-center justify-between text-xs font-mono">
                <span className="text-[#7c9082]">Midpoint</span>
                <span className="text-[#c4f596] font-semibold tabular-nums">{orderBook?.midPrice ?? activeOutcome?.price}¢</span>
              </div>

              <div className="space-y-1">
                {(orderBook?.bids || []).slice(0, 5).map((lvl) => (
                  <button
                    key={`bid-${lvl.price}`}
                    onClick={() => {
                      setOrderType('LIMIT');
                      setLimitPrice(lvl.price);
                      setAction('SELL');
                    }}
                    className="relative w-full grid grid-cols-3 text-xs font-mono py-1 px-1.5 rounded hover:bg-[#a9ed86]/10 cursor-pointer tabular-nums"
                  >
                    <span
                      className="absolute right-0 top-0 bottom-0 bg-[#a9ed86]/12 pointer-events-none"
                      style={{ width: `${Math.min(100, (lvl.size / maxBookSize) * 100)}%` }}
                    />
                    <span className="relative text-[#a9ed86] text-left">{lvl.price}¢</span>
                    <span className="relative text-right text-[#cfe0d3]">{lvl.size.toLocaleString()}</span>
                    <span className="relative text-right text-[#84998a]">${lvl.total.toFixed(0)}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="matrix-surface rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-[#eaf2ec]">Recent Market Prints</h3>
                <span className="text-[11px] font-mono text-[#7c9082]">{recentTrades.length} fills</span>
              </div>
              {recentTrades.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#7c9082]">
                  No fills recorded yet in this session. Place the first order to establish market print history.
                </div>
              ) : (
                <div className="divide-y divide-[#1a291f] max-h-72 overflow-y-auto">
                  {recentTrades.map((t) => (
                    <div key={t.id} className="py-2.5 flex items-center justify-between text-xs tabular-nums">
                      <div>
                        <span className={t.side === 'NO' ? 'text-rose-400 font-medium' : 'text-[#a9ed86] font-medium'}>
                          {t.action || 'FILL'} {t.side}
                        </span>
                        <span className="text-[#7c9082] ml-2 font-mono">{t.shares} sh</span>
                      </div>
                      <div className="text-right font-mono">
                        <span className="text-[#eaf2ec]">{t.price}¢</span>
                        <span className="text-[#6f8375] ml-2 text-[10px]">
                          {new Date(t.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Resolution Rules & Audit Lifecycle */}
          <div className="matrix-surface rounded-2xl p-6 space-y-4">
            <h3 className="text-sm font-semibold text-[#eaf2ec] flex items-center gap-2">
              <Scale size={15} className="text-[#a9ed86]" /> Resolution Criteria & Audit Trail
            </h3>
            <p className="text-xs sm:text-sm text-[#9ab09f] leading-relaxed">{market.resolutionRules}</p>
            <div className="flex flex-wrap gap-6 text-xs text-[#84998a] pt-2 border-t border-[#1a291f]">
              <div>
                <span className="text-[#6b7f71]">Source of Truth: </span>
                <span className="text-[#dce9df]">{market.resolutionSource}</span>
              </div>
              <div>
                <span className="text-[#6b7f71]">Creator: </span>
                <span className="text-[#dce9df]">{market.creatorName}</span>
              </div>
              <div>
                <span className="text-[#6b7f71]">Target Settlement: </span>
                <span className="text-[#dce9df]">{new Date(market.resolutionDate).toLocaleDateString()}</span>
              </div>
            </div>
            {market.lifecycleHistory && market.lifecycleHistory.length > 0 && (
              <div className="pt-3 border-t border-[#1a291f] space-y-2">
                <div className="text-[11px] font-mono text-[#7c9082]">LIFECYCLE AUDIT LOG</div>
                {market.lifecycleHistory.map((ev, idx) => (
                  <div key={idx} className="flex items-center justify-between text-xs text-[#91a596]">
                    <span>
                      <b className="text-[#dce9df]">{ev.status}</b> — {ev.note}
                    </span>
                    <span className="font-mono text-[11px] text-[#6d8073]">
                      {new Date(ev.timestamp).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Sticky Order Execution Ticket */}
        <aside className="lg:col-span-4 matrix-surface-elevated rounded-2xl p-5 space-y-5 lg:sticky lg:top-24">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[10px] font-mono tracking-wider text-[#a7e887]">ORDER TICKET</div>
              <h2 className="text-base font-display font-bold text-[#f0f8f2] mt-0.5">
                {market.executionModel === 'external_redirect' ? 'External Provider Route' : 'Execute Contract'}
              </h2>
            </div>
            <span className="text-[11px] font-mono text-[#9ab09f] uppercase">
              {tradingMode === 'production' ? 'Production' : 'Demo'}
            </span>
          </div>

          {/* Outcome / Side Selector */}
          <div className={`grid gap-2 ${market.outcomes.length <= 2 ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {market.outcomes.map((o) => {
              const active = o.id === activeOutcome?.id;
              return (
                <button
                  key={o.id}
                  onClick={() => {
                    setSelectedOutcomeId(o.id);
                    setLimitPrice(o.price);
                  }}
                  className={`py-2.5 px-3 rounded-xl border text-left transition-colors cursor-pointer ${
                    active
                      ? o.id === 'no'
                        ? 'border-rose-400/70 bg-rose-500/15 text-rose-200'
                        : 'border-[#a4e982] bg-[#1f3924] text-[#c9ff9a]'
                      : 'border-[#25382a] bg-[#0c160f] text-[#8ea293] hover:border-[#3b5740]'
                  }`}
                >
                  <div className="text-[11px] font-medium truncate">{o.label}</div>
                  <div className="font-mono text-sm font-bold tabular-nums mt-0.5">{o.price}¢</div>
                </button>
              );
            })}
          </div>

          {/* Buy / Sell Action Switch */}
          {market.executionModel === 'native' && (
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0a120d] border border-[#1d2d22]">
              {(['BUY', 'SELL'] as const).map((a) => (
                <button
                  key={a}
                  onClick={() => setAction(a)}
                  className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                    action === a
                      ? a === 'BUY'
                        ? 'bg-[#213a25] text-[#c9ff9a]'
                        : 'bg-rose-500/20 text-rose-300'
                      : 'text-[#829688] hover:text-[#dce9df]'
                  }`}
                >
                  {a === 'BUY' ? 'Buy Shares' : 'Sell Shares'}
                </button>
              ))}
            </div>
          )}

          {/* Market vs Limit Order */}
          <div className="flex border-b border-[#223427]">
            {(['MARKET', 'LIMIT'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setOrderType(t)}
                className={`flex-1 pb-2.5 text-xs font-medium border-b-2 transition-colors cursor-pointer ${
                  orderType === t
                    ? 'border-[#a9ed86] text-[#c9ff9a]'
                    : 'border-transparent text-[#7d9182] hover:text-[#cfe0d3]'
                }`}
              >
                {t === 'MARKET' ? 'Market Order' : 'Limit Order'}
              </button>
            ))}
          </div>

          {orderType === 'LIMIT' && (
            <label className="block space-y-1.5">
              <span className="text-xs text-[#91a596]">Limit Price (1¢ – 99¢)</span>
              <div className="flex items-center border border-[#2a3e2f] bg-[#0a120d] rounded-xl px-3">
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={limitPrice}
                  onChange={(e) => setLimitPrice(Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                  className="w-full h-10 bg-transparent text-sm font-mono text-[#eaf2ec] outline-none tabular-nums"
                />
                <span className="text-xs font-mono text-[#7c9082]">¢</span>
              </div>
            </label>
          )}

          <label className="block space-y-1.5">
            <div className="flex justify-between text-xs text-[#91a596]">
              <span>Quantity (Shares)</span>
              {action === 'SELL' && (
                <span className="font-mono text-[#a9ed86]">
                  Held: {heldPosition?.shares || 0}
                </span>
              )}
            </div>
            <div className="flex items-center border border-[#2a3e2f] bg-[#0a120d] rounded-xl px-3">
              <input
                type="number"
                min={1}
                max={100000}
                value={shares}
                onChange={(e) => setShares(Math.max(1, Math.floor(Number(e.target.value) || 1)))}
                className="w-full h-10 bg-transparent text-sm font-mono text-[#eaf2ec] outline-none tabular-nums"
              />
              <span className="text-xs font-mono text-[#7c9082]">shares</span>
            </div>
          </label>

          <div className="grid grid-cols-4 gap-2">
            {[10, 25, 50, 100].map((qty) => (
              <button
                key={qty}
                onClick={() => setShares(qty)}
                className={`py-1.5 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                  shares === qty
                    ? 'border-[#a4e982] bg-[#1e3523] text-[#c9ff9a]'
                    : 'border-[#233628] bg-[#0c160f] text-[#8da192] hover:border-[#39553e]'
                }`}
              >
                {qty}
              </button>
            ))}
          </div>

          <div className="space-y-2 pt-3 border-t border-[#223427] text-xs tabular-nums">
            <div className="flex justify-between text-[#8da192]">
              <span>Execution price</span>
              <span className="font-mono text-[#eaf2ec]">{effectivePriceCents}¢</span>
            </div>
            <div className="flex justify-between text-[#8da192]">
              <span>Estimated fee ({(takerFeeBps / 100).toFixed(2)}%)</span>
              <span className="font-mono text-[#eaf2ec]">${feeUsd.toFixed(2)}</span>
            </div>
            <div className="flex justify-between text-[#8da192]">
              <span>{action === 'BUY' ? 'Total debit' : 'Net proceeds'}</span>
              <span className="font-mono font-semibold text-[#eaf2ec]">${totalEstimatedUsd.toFixed(2)}</span>
            </div>
            {action === 'BUY' && (
              <div className="flex justify-between text-[#8da192]">
                <span>Max settlement payout</span>
                <span className="font-mono font-semibold text-[#a9ed86]">${potentialPayoutUsd.toFixed(2)}</span>
              </div>
            )}
            {wallet && (
              <div className="flex justify-between text-[#7c9082] pt-1 border-t border-[#19261d]">
                <span>Available / Reserved</span>
                <span className="font-mono">
                  ${wallet.availableBalance.toFixed(2)} / ${wallet.lockedBalance.toFixed(2)}
                </span>
              </div>
            )}
          </div>

          <button
            disabled={submitting || market.status !== 'Open'}
            onClick={handleSubmitOrder}
            className="matrix-btn-primary w-full py-3 px-4 rounded-xl text-xs flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
          >
            {market.executionModel === 'external_redirect' ? (
              <>
                Route to External Provider <ExternalLink size={14} />
              </>
            ) : submitting ? (
              'Executing on Clearing Engine...'
            ) : market.status !== 'Open' ? (
              `Market ${market.status}`
            ) : (
              <>
                {action === 'BUY' ? 'Place Buy Order' : 'Place Sell Order'} <ArrowUpRight size={15} />
              </>
            )}
          </button>

          <div className="flex items-center justify-center gap-2 text-[11px] text-[#788d7e]">
            <ShieldCheck size={14} className="text-[#a9ed86]" />
            <span>
              {tradingMode === 'demo'
                ? 'Demo mode active · Simulated funds only'
                : 'Production clearing · Authoritative server ledger'}
            </span>
          </div>
        </aside>
      </div>

      {/* OPEN POSITIONS SECTION BELOW TRADE TERMINAL */}
      <section className="rounded-3xl border border-[#233528] bg-[#111c15] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers size={16} className="text-[#a9ed86]" />
            <h2 className="font-display text-base sm:text-lg font-bold text-[#eaf2ec]">
              Open Positions
            </h2>
          </div>
          <span className="text-xs font-mono text-[#8ba090] tabular-nums">
            {positions.filter((p) => p.shares > 0).length} active
          </span>
        </div>

        {positions.filter((p) => p.shares > 0).length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#2b4231] bg-[#0a130d] px-6 py-9 text-center space-y-2.5">
            <div className="font-display text-base sm:text-lg font-bold text-[#eaf2ec]">
              No active positions
            </div>
            <p className="text-xs text-[#889c8d]">
              All active positions will appear here
            </p>
            {onExploreMarkets && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onExploreMarkets}
                  className="matrix-btn-secondary h-9 px-4 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>Browse Markets</span>
                  <ArrowUpRight size={13} className="text-[#39FF79]" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {positions
              .filter((p) => p.shares > 0)
              .map((pos) => {
                const isCurrent = pos.marketId === market.id;
                const markPrice = pos.currentPrice || pos.avgEntryPrice;
                const pnl =
                  pos.unrealizedPnl ?? ((markPrice - pos.avgEntryPrice) * pos.shares) / 100;
                const val = pos.marketValue ?? (pos.shares * markPrice) / 100;
                return (
                  <div
                    key={`${pos.marketId}_${pos.outcomeId}`}
                    className={`rounded-2xl border p-4 space-y-3 transition-colors ${
                      isCurrent
                        ? 'border-[#39FF79]/45 bg-[#0d1d13]'
                        : 'border-[#233528] bg-[#0a130d] hover:border-[#39553e]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                              pos.side.toUpperCase() === 'YES'
                                ? 'bg-[#174D2C]/80 text-[#39FF79]'
                                : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {pos.side}
                          </span>
                          <span className="text-[11px] font-mono text-[#90a595]">
                            {pos.shares} shares
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-[#eaf2ec] mt-1.5 line-clamp-1">
                          {pos.marketTitle || pos.marketId}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-xs font-bold tabular-nums shrink-0 ${
                          pnl >= 0 ? 'text-[#39FF79]' : 'text-rose-400'
                        }`}
                      >
                        {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono text-[#889c8d] tabular-nums pt-2 border-t border-[#1b2b20]">
                      <span>Avg {pos.avgEntryPrice}¢ · Now {markPrice}¢</span>
                      <span className="text-[#eaf2ec] font-semibold">${val.toFixed(2)}</span>
                    </div>

                    {!isCurrent && onSelectMarket && (
                      <button
                        type="button"
                        onClick={() => onSelectMarket(pos.marketId)}
                        className="w-full py-1.5 rounded-lg border border-[#2a4230] bg-[#111f16] hover:border-[#39FF79]/50 text-[11px] font-medium text-[#c9ff9a] cursor-pointer transition-colors"
                      >
                        Switch to Contract
                      </button>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </section>
    </div>
  );
}
