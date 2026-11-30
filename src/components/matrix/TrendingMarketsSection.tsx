import React, { useState } from 'react';
import { ResponsiveContainer, AreaChart, Area } from 'recharts';
import { ArrowUpRight, Bookmark, Clock, Search, SlidersHorizontal } from 'lucide-react';
import type { MatrixMarket } from '../../types/matrix';
import { getMarketVisual } from './market-visuals';

export type MarketSortOption = 'trending' | 'volume' | 'new' | 'closing-soon';

interface TrendingMarketsSectionProps {
  markets: MatrixMarket[];
  loading: boolean;
  selectedCategory: string;
  onSelectCategory: (cat: string) => void;
  sortBy: MarketSortOption;
  onSelectSort: (sort: MarketSortOption) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  watchlistIds: string[];
  onToggleWatchlist: (marketId: string) => void;
  onOpenMarket: (market: MatrixMarket) => void;
  onViewAllMarkets: () => void;
  showAllMode?: boolean;
}

const HOMEPAGE_CATEGORIES = [
  'All',
  'Elections',
  'Politics',
  'Sports',
  'Culture',
  'Crypto',
  'Finance',
  'Technology',
  'World Events',
  'Entertainment',
];

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${Number(n || 0).toFixed(0)}`;
}

function formatTimeRemaining(ts: number): string {
  const diff = ts - Date.now();
  if (diff <= 0) return 'Closed';
  const days = Math.floor(diff / 86400000);
  const hours = Math.floor((diff % 86400000) / 3600000);
  if (days > 45) return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  if (days > 0) return `${days}d ${hours}h left`;
  const mins = Math.max(1, Math.floor((diff % 3600000) / 60000));
  return `${hours}h ${mins}m left`;
}

function MarketThumbnail({ market }: { market: MatrixMarket }) {
  const [imgError, setImgError] = useState(false);
  const visual = getMarketVisual(market);

  return (
    <div className={`relative h-36 w-full overflow-hidden bg-gradient-to-br ${visual.fallbackGradient}`}>
      {!imgError && (
        <img
          src={visual.src}
          alt={visual.alt}
          referrerPolicy="no-referrer"
          onError={() => setImgError(true)}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
      )}
      <div
        className="absolute inset-0"
        style={{
          background: 'linear-gradient(180deg, rgba(3,8,5,0.12) 0%, rgba(11,21,16,0.94) 100%)',
        }}
      />
    </div>
  );
}

export function TrendingMarketsSection({
  markets,
  loading,
  selectedCategory,
  onSelectCategory,
  sortBy,
  onSelectSort,
  searchQuery,
  onSearchChange,
  watchlistIds,
  onToggleWatchlist,
  onOpenMarket,
  onViewAllMarkets,
  showAllMode = false,
}: TrendingMarketsSectionProps) {
  const visibleMarkets = showAllMode ? markets : markets.slice(0, 6);

  return (
    <section id="markets-hub" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-7">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#39FF79]">
            LIVE PREDICTION CONTRACTS
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            {showAllMode ? 'All Prediction Markets' : "What's Happening Now?"}
          </h2>
          <p className="text-sm text-[#A6B3AA] mt-1">
            Real-time event probabilities across crypto, finance, technology, politics, and global events.
          </p>
        </div>

        {!showAllMode && (
          <button
            onClick={onViewAllMarkets}
            className="matrix-btn-secondary h-10 px-4 rounded-xl text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <span>View All Markets</span>
            <ArrowUpRight size={14} className="text-[#39FF79]" />
          </button>
        )}
      </div>

      {/* Filter Bar: Search + Categories + Sort */}
      <div className="space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#39FF79]" />
            <input
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Filter markets by title, asset, central bank, or event..."
              className="w-full h-10 pl-10 pr-4 rounded-xl border border-[rgba(80,255,130,0.16)] bg-[#07110B] text-xs text-white placeholder-[#A6B3AA]/70 focus:outline-none focus:border-[#39FF79]"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <SlidersHorizontal size={14} className="text-[#39FF79]" />
            <select
              value={sortBy}
              onChange={(e) => onSelectSort(e.target.value as MarketSortOption)}
              aria-label="Sort markets"
              className="h-10 px-3 rounded-xl border border-[rgba(80,255,130,0.18)] bg-[#07110B] text-xs text-white focus:outline-none focus:border-[#39FF79] cursor-pointer"
            >
              <option value="trending">Sort: Trending</option>
              <option value="volume">Sort: Highest Volume</option>
              <option value="new">Sort: Newest</option>
              <option value="closing-soon">Sort: Closing Soon</option>
            </select>
          </div>
        </div>

        {/* Category Buttons */}
        <div className="flex flex-wrap items-center gap-1.5">
          {HOMEPAGE_CATEGORIES.map((cat) => {
            const active = selectedCategory.toLowerCase() === cat.toLowerCase();
            return (
              <button
                key={cat}
                onClick={() => onSelectCategory(cat)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#174D2C]/70 text-[#39FF79] border border-[rgba(57,255,121,0.45)]'
                    : 'bg-[#07110B] text-[#A6B3AA] border border-[rgba(80,255,130,0.12)] hover:text-white hover:border-[rgba(80,255,130,0.3)]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      {/* Markets Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-80 rounded-2xl border border-[rgba(80,255,130,0.12)] bg-[#0B1510] animate-pulse"
            />
          ))}
        </div>
      ) : visibleMarkets.length === 0 ? (
        <div className="rounded-2xl border border-[rgba(80,255,130,0.15)] bg-[#0B1510] p-10 text-center space-y-3">
          <p className="text-sm text-[#A6B3AA]">No open contracts match your current filter.</p>
          <button
            onClick={() => {
              onSelectCategory('All');
              onSearchChange('');
              onSelectSort('trending');
            }}
            className="matrix-btn-secondary h-9 px-4 rounded-xl text-xs cursor-pointer"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {visibleMarkets.map((market) => {
            const isSaved = watchlistIds.includes(market.id);
            const yesProb = market.outcomes?.[0]?.price ?? market.yesPrice ?? 50;
            const noProb = market.outcomes?.[1]?.price ?? market.noPrice ?? 100 - yesProb;
            const sparkData =
              market.priceHistory && market.priceHistory.length > 0
                ? market.priceHistory
                : [
                    { yes: Math.max(5, yesProb - 4) },
                    { yes: Math.max(5, yesProb - 2) },
                    { yes: yesProb },
                  ];

            return (
              <article
                key={market.id}
                className="group rounded-2xl border border-[rgba(80,255,130,0.15)] bg-[#0B1510] hover:border-[rgba(57,255,121,0.45)] overflow-hidden flex flex-col transition-all hover:shadow-[0_18px_40px_-20px_rgba(57,255,121,0.3)]"
              >
                <div className="relative cursor-pointer" onClick={() => onOpenMarket(market)}>
                  <MarketThumbnail market={market} />
                  <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-[0.14em] text-[#8BFFAA] bg-[#030805]/80 backdrop-blur-sm px-2.5 py-1 rounded-lg border border-[rgba(80,255,130,0.2)]">
                      {market.category} · {market.status}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleWatchlist(market.id);
                      }}
                      aria-label={isSaved ? 'Remove from watchlist' : 'Save to watchlist'}
                      className={`h-8 w-8 rounded-lg flex items-center justify-center backdrop-blur-sm border cursor-pointer transition-colors ${
                        isSaved
                          ? 'bg-[#174D2C]/80 border-[#39FF79] text-[#39FF79]'
                          : 'bg-[#030805]/75 border-[rgba(80,255,130,0.2)] text-[#A6B3AA] hover:text-white'
                      }`}
                    >
                      <Bookmark size={14} fill={isSaved ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                </div>

                <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                  <div>
                    <button
                      onClick={() => onOpenMarket(market)}
                      className="text-left cursor-pointer"
                    >
                      <h3 className="font-display font-semibold text-[15px] text-white group-hover:text-[#8BFFAA] transition-colors line-clamp-2 leading-snug">
                        {market.title}
                      </h3>
                    </button>
                    <p className="text-xs text-[#A6B3AA] mt-1 truncate">{market.subtitle}</p>
                  </div>

                  {/* Probability Split & Mini Sparkline */}
                  <div className="space-y-2.5">
                    <div className="flex items-end justify-between gap-3">
                      <div className="flex items-baseline gap-3 font-mono tabular-nums">
                        <div>
                          <span className="text-[10px] text-[#A6B3AA] block">
                            {market.outcomes?.[0]?.label || 'YES'}
                          </span>
                          <span className="text-lg font-bold text-[#39FF79]">{yesProb}%</span>
                        </div>
                        <span className="text-[#174D2C]">/</span>
                        <div>
                          <span className="text-[10px] text-[#A6B3AA] block">
                            {market.outcomes?.[1]?.label || 'NO'}
                          </span>
                          <span className="text-sm font-semibold text-rose-300">{noProb}%</span>
                        </div>
                      </div>

                      <div className="w-24 h-10 shrink-0">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={sparkData}>
                            <Area
                              type="monotone"
                              dataKey="yes"
                              stroke="#39FF79"
                              strokeWidth={1.6}
                              fill="rgba(57,255,121,0.16)"
                              isAnimationActive={false}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    </div>

                    <div className="h-1.5 w-full rounded-full bg-[#030805] overflow-hidden border border-[rgba(80,255,130,0.1)]">
                      <div
                        className="h-full bg-gradient-to-r from-[#174D2C] to-[#39FF79]"
                        style={{ width: `${Math.min(98, Math.max(2, yesProb))}%` }}
                      />
                    </div>
                  </div>

                  {/* Card Footer */}
                  <div className="pt-3 border-t border-[rgba(80,255,130,0.1)] flex items-center justify-between gap-2">
                    <div className="text-[11px] font-mono text-[#A6B3AA] tabular-nums flex items-center gap-2 min-w-0">
                      <span>{formatCompact(market.volumeTotal)} Vol</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 truncate">
                        <Clock size={11} className="text-[#39FF79] shrink-0" />
                        {formatTimeRemaining(market.closesAt)}
                      </span>
                    </div>

                    <button
                      onClick={() => onOpenMarket(market)}
                      className="h-8 px-3 rounded-lg bg-[#174D2C]/55 hover:bg-[#39FF79] text-[#8BFFAA] hover:text-[#030805] border border-[rgba(57,255,121,0.3)] text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                    >
                      Trade Now
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
