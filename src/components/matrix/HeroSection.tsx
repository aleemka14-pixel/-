import React, { useMemo, useState } from 'react';
import { ResponsiveContainer, AreaChart, Area, Tooltip } from 'recharts';
import { ArrowUpRight, PlayCircle, ChevronLeft, ChevronRight, X, ShieldCheck, Activity, Layers } from 'lucide-react';
import { HERO_PLANET_IMAGE, MatrixLogoMark } from './market-visuals';
import type { MatrixMarket, TradingMode } from '../../types/matrix';

interface HeroSectionProps {
  markets: MatrixMarket[];
  tradingMode: TradingMode;
  isAuthenticated: boolean;
  onExploreMarkets: () => void;
  onOpenMarketDetail: (market: MatrixMarket) => void;
  onQuickTrade: (payload: { market: MatrixMarket; outcomeId: string; shares: number }) => Promise<void>;
  onActivateDemoAccount: () => Promise<void>;
}

const formatCompact = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Number(n || 0).toFixed(0)}`;

const HERO_CIRCUIT_TEXTURE = '/assets/aistudio/images_a89d6995.jpeg';

export function HeroSection({
  markets,
  tradingMode,
  isAuthenticated,
  onExploreMarkets,
  onOpenMarketDetail,
  onQuickTrade,
  onActivateDemoAccount,
}: HeroSectionProps) {
  const heroMarkets = useMemo(() => {
    const featured = markets.filter((m) => m.status === 'Open');
    return featured.slice(0, 4);
  }, [markets]);

  const [marketIdx, setMarketIdx] = useState(0);
  const [selectedSide, setSelectedSide] = useState<'yes' | 'no'>('yes');
  const [shares, setShares] = useState<number>(25);
  const [submitting, setSubmitting] = useState(false);
  const [demoModalOpen, setDemoModalOpen] = useState(false);

  const activeMarket = heroMarkets[marketIdx % Math.max(1, heroMarkets.length)] || null;

  const chartData = useMemo(() => {
    if (activeMarket?.priceHistory && activeMarket.priceHistory.length > 0) {
      return activeMarket.priceHistory;
    }
    const base = activeMarket?.yesPrice ?? 64;
    return [
      { label: '08:00', yes: Math.max(8, base - 6) },
      { label: '10:00', yes: Math.max(8, base - 3) },
      { label: '12:00', yes: Math.max(8, base - 4) },
      { label: '14:00', yes: Math.min(94, base - 1) },
      { label: '16:00', yes: Math.min(95, base + 2) },
      { label: 'Now', yes: base },
    ];
  }, [activeMarket]);

  const selectedPrice =
    selectedSide === 'yes'
      ? activeMarket?.outcomes?.[0]?.price ?? activeMarket?.yesPrice ?? 50
      : activeMarket?.outcomes?.[1]?.price ?? activeMarket?.noPrice ?? 50;

  const estCost = ((shares * selectedPrice) / 100).toFixed(2);
  const estReturn = shares.toFixed(2);

  const handleHeroTrade = async () => {
    if (!activeMarket) return;
    setSubmitting(true);
    try {
      const targetOutcomeId =
        selectedSide === 'yes'
          ? activeMarket.outcomes?.[0]?.id || 'yes'
          : activeMarket.outcomes?.[1]?.id || 'no';
      await onQuickTrade({
        market: activeMarket,
        outcomeId: targetOutcomeId,
        shares,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="relative overflow-hidden pt-8 pb-16 sm:pt-12 sm:pb-24">
      {/* CINEMATIC 3D PLANET & SELECTIVE CIRCUIT TRACE BACKDROP */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <img
          src={HERO_PLANET_IMAGE}
          alt=""
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center opacity-45 scale-[1.02]"
        />
        {/* Selective subtle green circuit-board trace texture blended behind hero focal zone */}
        <div
          className="hidden sm:block absolute inset-0 opacity-[0.14] mix-blend-screen"
          style={{
            backgroundImage: `url(${HERO_CIRCUIT_TEXTURE})`,
            backgroundSize: 'cover',
            backgroundPosition: 'right center',
            maskImage:
              'radial-gradient(ellipse 62% 70% at 74% 46%, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.45) 55%, transparent 90%)',
            WebkitMaskImage:
              'radial-gradient(ellipse 62% 70% at 74% 46%, rgba(0,0,0,0.95) 0%, rgba(0,0,0,0.45) 55%, transparent 90%)',
          }}
        />
        {/* Deep obsidian edge vignette blending seamlessly into #030805 */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 68% 60% at 62% 38%, rgba(57,255,121,0.08) 0%, rgba(3,8,5,0.74) 58%, #030805 95%), linear-gradient(180deg, rgba(3,8,5,0.42) 0%, rgba(3,8,5,0.22) 45%, #030805 100%)',
          }}
        />
        {/* Subtle geometric emerald orbital arc */}
        <div className="hidden md:block absolute -top-28 right-[12%] w-[520px] h-[520px] rounded-full border border-[rgba(57,255,121,0.12)] matrix-orbit-spin" />
        <div className="hidden md:block absolute -top-16 right-[16%] w-[410px] h-[410px] rounded-full border border-dashed border-[rgba(139,255,170,0.08)]" />
      </div>

      <div className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
          {/* LEFT COLUMN: TYPOGRAPHY & PRIMARY CTAS */}
          <div className="lg:col-span-6 space-y-6">
            <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-mono uppercase tracking-[0.18em] text-[#8BFFAA]">
              <MatrixLogoMark height={30} framed />
              <span className="text-[#39FF79]" aria-hidden="true">·</span>
              <span>PREDICTION EXCHANGE</span>
              <span className="text-[#39FF79]" aria-hidden="true">·</span>
              <span className="text-[#A6B3AA]">{tradingMode === 'production' ? 'LIVE ENGINE' : 'DEMO SANDBOX'}</span>
            </div>

            <h1 className="font-display font-extrabold text-4xl sm:text-5xl xl:text-[58px] leading-[1.06] tracking-[-0.025em] text-white">
              Predict the Future.
              <span className="block text-[#39FF79] mt-1">
                Trade with Confidence.
              </span>
            </h1>

            <p className="text-base sm:text-lg text-[#A6B3AA] max-w-xl leading-relaxed">
              Discover markets on the biggest events, trade with ease, and turn your insights into opportunities.
            </p>

            <div className="flex flex-wrap items-center gap-3.5 pt-1">
              <button
                onClick={onExploreMarkets}
                className="matrix-btn-primary h-12 px-6 rounded-xl text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Explore Markets</span>
                <ArrowUpRight size={16} />
              </button>

              <button
                onClick={() => setDemoModalOpen(true)}
                className="matrix-btn-secondary h-12 px-6 rounded-xl text-sm inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <PlayCircle size={16} className="text-[#39FF79]" />
                <span>Watch Demo</span>
              </button>
            </div>

            {/* Clean metadata strip without pill borders */}
            <div className="pt-4 border-t border-[rgba(80,255,130,0.14)] flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#A6B3AA]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck size={14} className="text-[#39FF79]" />
                Double-entry ledger verified
              </span>
              <span aria-hidden="true" className="text-[#174D2C]">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Activity size={14} className="text-[#39FF79]" />
                Real-time order matching
              </span>
              <span aria-hidden="true" className="text-[#174D2C]">·</span>
              <span className="inline-flex items-center gap-1.5">
                <Layers size={14} className="text-[#39FF79]" />
                Transparent 1¢–99¢ contracts
              </span>
            </div>
          </div>

          {/* RIGHT COLUMN: LIVE HERO PREDICTION MARKET TRADING PANEL */}
          <div className="lg:col-span-6">
            {activeMarket ? (
              <div className="relative overflow-hidden matrix-surface-elevated matrix-micro-grid rounded-3xl p-5 sm:p-6 space-y-5 matrix-float-slow">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 inset-x-8 h-px bg-gradient-to-r from-transparent via-[#39FF79]/55 to-transparent"
                />
                {/* Panel Header */}
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-mono uppercase tracking-[0.14em] text-[#39FF79]">
                    LIVE CONTRACT TERMINAL · {activeMarket.category.toUpperCase()}
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => setMarketIdx((i) => (i - 1 + heroMarkets.length) % Math.max(1, heroMarkets.length))}
                      className="h-7 w-7 rounded-lg border border-[rgba(80,255,130,0.2)] bg-[#030805] flex items-center justify-center text-[#A6B3AA] hover:text-white cursor-pointer"
                      aria-label="Previous featured market"
                    >
                      <ChevronLeft size={14} />
                    </button>
                    <button
                      onClick={() => setMarketIdx((i) => (i + 1) % Math.max(1, heroMarkets.length))}
                      className="h-7 w-7 rounded-lg border border-[rgba(80,255,130,0.2)] bg-[#030805] flex items-center justify-center text-[#A6B3AA] hover:text-white cursor-pointer"
                      aria-label="Next featured market"
                    >
                      <ChevronRight size={14} />
                    </button>
                  </div>
                </div>

                {/* Market Title */}
                <div>
                  <button
                    onClick={() => onOpenMarketDetail(activeMarket)}
                    className="text-left group cursor-pointer"
                  >
                    <h2 className="font-display text-lg sm:text-xl font-bold text-white group-hover:text-[#8BFFAA] transition-colors leading-snug">
                      {activeMarket.title}
                    </h2>
                  </button>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#A6B3AA] font-mono tabular-nums">
                    <span>Vol {formatCompact(activeMarket.volumeTotal)}</span>
                    <span aria-hidden="true">·</span>
                    <span>Liq {formatCompact(activeMarket.liquidity)}</span>
                    <span aria-hidden="true">·</span>
                    <span className={activeMarket.change24h >= 0 ? 'text-[#39FF79]' : 'text-rose-400'}>
                      {activeMarket.change24h >= 0 ? '+' : ''}
                      {activeMarket.change24h}% 24h
                    </span>
                  </div>
                </div>

                {/* Mini Probability Curve (Recharts) */}
                <div className="h-28 w-full rounded-2xl border border-[rgba(80,255,130,0.12)] bg-[#030805]/70 px-2 pt-2">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chartData}>
                      <defs>
                        <linearGradient id="heroYesCurve" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#39FF79" stopOpacity={0.34} />
                          <stop offset="95%" stopColor="#39FF79" stopOpacity={0.0} />
                        </linearGradient>
                      </defs>
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#07110B',
                          borderColor: 'rgba(80,255,130,0.3)',
                          borderRadius: '10px',
                          fontSize: '11px',
                          color: '#FFFFFF',
                        }}
                        formatter={(val: any) => [`${val}¢ (${val}%)`, 'YES Probability']}
                      />
                      <Area
                        type="monotone"
                        dataKey="yes"
                        stroke="#39FF79"
                        strokeWidth={2}
                        fillOpacity={1}
                        fill="url(#heroYesCurve)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                {/* YES / NO Selector */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setSelectedSide('yes')}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      selectedSide === 'yes'
                        ? 'border-[#39FF79] bg-[#174D2C]/45 shadow-[0_0_24px_-8px_rgba(57,255,121,0.5)]'
                        : 'border-[rgba(80,255,130,0.15)] bg-[#030805]/70 hover:border-[rgba(80,255,130,0.35)]'
                    }`}
                  >
                    <div className="text-[11px] font-mono text-[#A6B3AA]">
                      BUY {activeMarket.outcomes?.[0]?.label || 'YES'}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="font-mono text-2xl font-bold text-[#39FF79] tabular-nums">
                        {activeMarket.outcomes?.[0]?.price ?? activeMarket.yesPrice}¢
                      </span>
                      <span className="text-[11px] font-mono text-[#8BFFAA] tabular-nums">
                        {activeMarket.outcomes?.[0]?.price ?? activeMarket.yesPrice}%
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedSide('no')}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      selectedSide === 'no'
                        ? 'border-rose-400 bg-rose-500/15'
                        : 'border-[rgba(80,255,130,0.15)] bg-[#030805]/70 hover:border-rose-400/40'
                    }`}
                  >
                    <div className="text-[11px] font-mono text-[#A6B3AA]">
                      BUY {activeMarket.outcomes?.[1]?.label || 'NO'}
                    </div>
                    <div className="mt-1 flex items-baseline justify-between">
                      <span className="font-mono text-2xl font-bold text-rose-300 tabular-nums">
                        {activeMarket.outcomes?.[1]?.price ?? activeMarket.noPrice}¢
                      </span>
                      <span className="text-[11px] font-mono text-rose-200/80 tabular-nums">
                        {activeMarket.outcomes?.[1]?.price ?? activeMarket.noPrice}%
                      </span>
                    </div>
                  </button>
                </div>

                {/* Share Size + Payout Summary + Submit */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-[#A6B3AA]">Position Size</span>
                    <div className="flex items-center gap-1.5">
                      {[10, 25, 50, 100].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setShares(preset)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-mono tabular-nums cursor-pointer ${
                            shares === preset
                              ? 'bg-[#174D2C] text-[#39FF79] border border-[rgba(57,255,121,0.45)]'
                              : 'bg-[#030805] text-[#A6B3AA] border border-[rgba(80,255,130,0.14)] hover:text-white'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs font-mono tabular-nums text-[#A6B3AA] bg-[#030805]/65 rounded-xl px-3.5 py-2.5 border border-[rgba(80,255,130,0.1)]">
                    <span>Est. Cost: <strong className="text-white">${estCost}</strong></span>
                    <span>Max Payout: <strong className="text-[#39FF79]">${estReturn}</strong></span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={handleHeroTrade}
                      className="matrix-btn-primary h-11 rounded-xl text-xs whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      {submitting
                        ? 'Executing...'
                        : isAuthenticated
                        ? `Trade ${selectedSide.toUpperCase()} · ${shares} Shares`
                        : `Trade ${selectedSide.toUpperCase()} in Demo`}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenMarketDetail(activeMarket)}
                      className="matrix-btn-secondary h-11 rounded-xl text-xs whitespace-nowrap cursor-pointer"
                    >
                      Open Order Book
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="matrix-surface-elevated rounded-3xl p-8 text-center text-sm text-[#A6B3AA]">
                Loading live Matrix markets...
              </div>
            )}
          </div>
        </div>
      </div>

      {/* INTERACTIVE DEMO WALKTHROUGH MODAL */}
      {demoModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
          onClick={() => setDemoModalOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-3xl matrix-surface-elevated p-6 sm:p-7 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#39FF79]">
                  INTERACTIVE DEMO WALKTHROUGH
                </div>
                <h3 className="font-display text-2xl font-bold text-white mt-1">
                  How MATRIX Event Contracts Settle
                </h3>
              </div>
              <button
                onClick={() => setDemoModalOpen(false)}
                className="p-2 rounded-xl border border-[rgba(80,255,130,0.15)] text-[#A6B3AA] hover:text-white cursor-pointer"
                aria-label="Close demo modal"
              >
                <X size={16} />
              </button>
            </div>

            <div className="space-y-3 text-sm text-[#A6B3AA]">
              <div className="rounded-2xl border border-[rgba(80,255,130,0.14)] bg-[#0B1510] p-4">
                <div className="font-semibold text-white">1. Binary Probability Pricing (1¢ – 99¢)</div>
                <p className="text-xs mt-1">
                  Every contract reflects crowd-implied probability. If Bitcoin &gt; $150K trades at 64¢ YES, the market estimates a 64% chance.
                </p>
              </div>
              <div className="rounded-2xl border border-[rgba(80,255,130,0.14)] bg-[#0B1510] p-4">
                <div className="font-semibold text-white">2. Atomic Order Book &amp; $1.00 Settlement</div>
                <p className="text-xs mt-1">
                  Place Market or Limit orders on either YES or NO. Winning shares settle at $1.00 each, reconciled against our double-entry ledger.
                </p>
              </div>
              <div className="rounded-2xl border border-[rgba(80,255,130,0.14)] bg-[#0B1510] p-4">
                <div className="font-semibold text-white">3. Risk-Free $2,500 Sandbox Margin</div>
                <p className="text-xs mt-1">
                  Try every market, limit book, and portfolio analytic immediately with instant sandbox funds before configuring production KYC.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setDemoModalOpen(false)}
                className="matrix-btn-secondary h-10 px-4 rounded-xl text-xs cursor-pointer"
              >
                Close
              </button>
              <button
                onClick={async () => {
                  await onActivateDemoAccount();
                  setDemoModalOpen(false);
                  onExploreMarkets();
                }}
                className="matrix-btn-primary h-10 px-5 rounded-xl text-xs cursor-pointer"
              >
                {isAuthenticated ? 'Go to Live Demo Markets' : 'Launch Sandbox Account ($2,500)'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
