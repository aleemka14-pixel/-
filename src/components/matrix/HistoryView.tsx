import React, { useMemo } from 'react';
import { ArrowUpRight, BarChart3, History, Sparkles } from 'lucide-react';
import type { MatrixMarket, MatrixTrade, TradingMode } from '../../types/matrix';

interface HistoryViewProps {
  tradingMode: TradingMode;
  trades: MatrixTrade[];
  markets: MatrixMarket[];
  isAuthenticated: boolean;
  onSelectMarket: (market: MatrixMarket) => void;
  onSelectMarketId: (marketId: string) => void;
  onExploreMarkets: () => void;
  onOpenTrades: () => void;
  onRequireAuth: () => void;
  onActivateDemoAccount: () => Promise<void>;
}

export function HistoryView({
  tradingMode,
  trades,
  markets,
  isAuthenticated,
  onSelectMarket,
  onSelectMarketId,
  onExploreMarkets,
  onOpenTrades,
  onRequireAuth,
  onActivateDemoAccount,
}: HistoryViewProps) {
  const sortedTrades = useMemo(
    () => [...trades].sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)),
    [trades]
  );

  const totalVolume = useMemo(
    () => sortedTrades.reduce((sum, t) => sum + (t.notionalUsd || 0), 0),
    [sortedTrades]
  );
  const totalFees = useMemo(
    () => sortedTrades.reduce((sum, t) => sum + (t.feeUsd || 0), 0),
    [sortedTrades]
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.16em] text-[#39FF79]">
            <History size={14} />
            <span>TRADE HISTORY · {tradingMode === 'demo' ? 'DEMO SANDBOX' : 'PRODUCTION CLEARING'}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            Executed Trade History
          </h1>
          <p className="text-xs sm:text-sm text-[#A6B3AA] mt-1">
            Complete log of all executed buy and sell trades in {tradingMode === 'demo' ? 'Demo' : 'Production'} mode.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenTrades}
            className="matrix-btn-secondary h-10 px-4 rounded-xl text-xs inline-flex items-center gap-2 cursor-pointer"
          >
            <BarChart3 size={14} className="text-[#39FF79]" />
            <span>Open Positions</span>
          </button>
          <button
            type="button"
            onClick={onExploreMarkets}
            className="matrix-btn-primary h-10 px-4 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span>Explore Markets</span>
            <ArrowUpRight size={14} />
          </button>
        </div>
      </div>

      {/* Metrics Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="matrix-surface rounded-2xl p-4">
          <div className="text-[11px] text-[#A6B3AA]">Trades Taken</div>
          <div className="font-mono text-xl font-bold text-white tabular-nums mt-1">
            {sortedTrades.length}
          </div>
        </div>
        <div className="matrix-surface rounded-2xl p-4">
          <div className="text-[11px] text-[#A6B3AA]">Total Executed Volume</div>
          <div className="font-mono text-xl font-bold text-white tabular-nums mt-1">
            ${totalVolume.toFixed(2)}
          </div>
        </div>
        <div className="matrix-surface rounded-2xl p-4">
          <div className="text-[11px] text-[#A6B3AA]">Total Clearing Fees</div>
          <div className="font-mono text-xl font-bold text-[#8BFFAA] tabular-nums mt-1">
            ${totalFees.toFixed(2)}
          </div>
        </div>
      </div>

      {/* History List or NO HISTORY */}
      <section className="rounded-3xl border border-[rgba(80,255,130,0.16)] bg-[#0B1510] p-5 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-white">All Trades Taken</h2>
          <span className="text-xs font-mono text-[#A6B3AA] tabular-nums">
            {sortedTrades.length} {sortedTrades.length === 1 ? 'trade' : 'trades'}
          </span>
        </div>

        {sortedTrades.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[rgba(80,255,130,0.22)] bg-[#07110B] px-6 py-14 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-[#174D2C]/45 border border-[rgba(57,255,121,0.28)] flex items-center justify-center mx-auto text-[#39FF79]">
              <History size={20} />
            </div>
            <div className="font-display text-lg sm:text-xl font-extrabold tracking-wide text-white uppercase">
              NO HISTORY
            </div>
            <p className="text-xs sm:text-sm text-[#A6B3AA] max-w-md mx-auto">
              Executed contract trades will appear here automatically once you place an order.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={onExploreMarkets}
                className="matrix-btn-primary h-10 px-5 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Browse Open Markets</span>
                <ArrowUpRight size={14} />
              </button>
              {!isAuthenticated && (
                <>
                  <button
                    type="button"
                    onClick={onActivateDemoAccount}
                    className="matrix-btn-secondary h-10 px-4 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles size={14} className="text-[#39FF79]" />
                    <span>Activate $2,500 Sandbox</span>
                  </button>
                  <button
                    type="button"
                    onClick={onRequireAuth}
                    className="h-10 px-4 rounded-xl border border-white/15 bg-[#030805] text-xs text-[#A6B3AA] hover:text-white cursor-pointer transition-colors"
                  >
                    Sign In
                  </button>
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] font-mono uppercase text-[#A6B3AA] border-b border-[rgba(80,255,130,0.12)]">
                <tr>
                  <th className="pb-3 pr-3">Time</th>
                  <th className="pb-3 pr-3">Contract</th>
                  <th className="pb-3 pr-3">Action / Side</th>
                  <th className="pb-3 pr-3">Shares</th>
                  <th className="pb-3 pr-3">Price</th>
                  <th className="pb-3 pr-3">Notional</th>
                  <th className="pb-3 pr-3">Fee</th>
                  <th className="pb-3 text-right">Source</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(80,255,130,0.08)] tabular-nums">
                {sortedTrades.map((t) => {
                  const linkedMarket = markets.find((m) => m.id === t.marketId);
                  const isBuy = (t.action || 'BUY').toUpperCase() === 'BUY';
                  const isYes = (t.side || '').toUpperCase() === 'YES';
                  return (
                    <tr key={t.id} className="hover:bg-[#07110B]/70 transition-colors">
                      <td className="py-3 pr-3 font-mono text-[11px] text-[#A6B3AA] whitespace-nowrap">
                        {new Date(t.timestamp).toLocaleString()}
                      </td>
                      <td className="py-3 pr-3 max-w-xs">
                        <button
                          type="button"
                          onClick={() =>
                            linkedMarket ? onSelectMarket(linkedMarket) : onSelectMarketId(t.marketId)
                          }
                          className="text-left font-medium text-white hover:text-[#39FF79] transition-colors cursor-pointer line-clamp-1"
                        >
                          {linkedMarket?.title || t.marketTitle || t.marketId}
                        </button>
                      </td>
                      <td className="py-3 pr-3 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 font-mono">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              isBuy
                                ? 'bg-[#174D2C]/80 text-[#39FF79]'
                                : 'bg-rose-500/15 text-rose-300'
                            }`}
                          >
                            {t.action || 'BUY'}
                          </span>
                          <span
                            className={`text-[11px] font-semibold ${
                              isYes ? 'text-[#8BFFAA]' : 'text-rose-200'
                            }`}
                          >
                            {t.side}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 pr-3 font-mono text-white">{t.shares}</td>
                      <td className="py-3 pr-3 font-mono text-[#8BFFAA]">{t.price}¢</td>
                      <td className="py-3 pr-3 font-mono font-semibold text-white">
                        ${(t.notionalUsd || 0).toFixed(2)}
                      </td>
                      <td className="py-3 pr-3 font-mono text-[#A6B3AA]">
                        ${(t.feeUsd || 0).toFixed(2)}
                      </td>
                      <td className="py-3 text-right font-mono text-[11px] text-[#A6B3AA] whitespace-nowrap">
                        {t.liquiditySource || 'Matrix CLOB'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
