import React from 'react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  CandlestickChart,
  Layers,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  MatrixMarket,
  MatrixOrder,
  MatrixPosition,
  MatrixWallet,
  TradingMode,
} from '../../types/matrix';
import { matrixApi } from '../../lib/matrix-api';

interface TradesViewProps {
  tradingMode: TradingMode;
  wallet: MatrixWallet | null;
  positions: MatrixPosition[];
  orders: MatrixOrder[];
  markets: MatrixMarket[];
  isAuthenticated: boolean;
  onSelectMarket: (market: MatrixMarket) => void;
  onOpenPortfolio: () => void;
  onExploreMarkets: () => void;
  onRequireAuth: () => void;
  onActivateDemoAccount: () => Promise<void>;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function TradesView({
  tradingMode,
  wallet,
  positions,
  orders,
  markets,
  isAuthenticated,
  onSelectMarket,
  onOpenPortfolio,
  onExploreMarkets,
  onRequireAuth,
  onActivateDemoAccount,
  onRefresh,
  onNotify,
}: TradesViewProps) {
  const openPositions = positions.filter((p) => p.shares > 0);
  const openOrders = orders.filter((o) => o.status === 'open' || o.status === 'partial');

  const totalPositionValue = openPositions.reduce(
    (sum, p) => sum + (p.marketValue ?? (p.shares * (p.currentPrice || p.avgEntryPrice)) / 100),
    0
  );
  const totalUnrealizedPnl = openPositions.reduce((sum, p) => sum + (p.unrealizedPnl || 0), 0);

  const handleCancelOrder = async (orderId: string) => {
    try {
      await matrixApi.cancelOrder(orderId);
      onNotify('Limit order cancelled and reserved margin unlocked.', 'info');
      onRefresh();
    } catch (err: any) {
      onNotify(err?.message || 'Unable to cancel order.', 'error');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-[0.16em] text-[#39FF79]">
            <CandlestickChart size={14} />
            <span>TRADE TERMINAL · {tradingMode === 'demo' ? 'DEMO SANDBOX' : 'PRODUCTION CLEARING'}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            Open Positions &amp; Active Trades
          </h1>
          <p className="text-xs sm:text-sm text-[#A6B3AA] mt-1">
            Monitor live contract exposure, manage resting limit orders, and launch active markets.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenPortfolio}
            className="matrix-btn-secondary h-10 px-4 rounded-xl text-xs inline-flex items-center gap-2 cursor-pointer"
          >
            <BarChart3 size={14} className="text-[#39FF79]" />
            <span>Full Portfolio &amp; Ledger</span>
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
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="matrix-surface rounded-2xl p-4">
          <div className="text-[11px] text-[#A6B3AA]">Open Positions</div>
          <div className="font-mono text-xl font-bold text-white tabular-nums mt-1">
            {openPositions.length}
          </div>
        </div>
        <div className="matrix-surface rounded-2xl p-4">
          <div className="text-[11px] text-[#A6B3AA]">Open Limit Orders</div>
          <div className="font-mono text-xl font-bold text-white tabular-nums mt-1">
            {openOrders.length}
          </div>
        </div>
        <div className="matrix-surface rounded-2xl p-4">
          <div className="text-[11px] text-[#A6B3AA]">Position Market Value</div>
          <div className="font-mono text-xl font-bold text-white tabular-nums mt-1">
            ${totalPositionValue.toFixed(2)}
          </div>
        </div>
        <div className="matrix-surface rounded-2xl p-4">
          <div className="text-[11px] text-[#A6B3AA]">Unrealized P&amp;L</div>
          <div
            className={`font-mono text-xl font-bold tabular-nums mt-1 ${
              totalUnrealizedPnl >= 0 ? 'text-[#39FF79]' : 'text-rose-400'
            }`}
          >
            {totalUnrealizedPnl >= 0 ? '+' : ''}${totalUnrealizedPnl.toFixed(2)}
          </div>
        </div>
      </div>

      {/* OPEN POSITIONS PANEL */}
      <section className="rounded-3xl border border-[rgba(80,255,130,0.16)] bg-[#0B1510] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Layers size={16} className="text-[#39FF79]" />
            <h2 className="font-display text-lg font-bold text-white">Open Positions</h2>
          </div>
          {wallet && (
            <div className="text-xs font-mono text-[#A6B3AA] tabular-nums">
              Available Margin:{' '}
              <span className="text-[#39FF79] font-semibold">
                ${wallet.availableBalance.toFixed(2)}
              </span>
            </div>
          )}
        </div>

        {openPositions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[rgba(80,255,130,0.22)] bg-[#07110B] px-6 py-12 text-center space-y-3">
            <div className="w-11 h-11 rounded-2xl bg-[#174D2C]/45 border border-[rgba(57,255,121,0.28)] flex items-center justify-center mx-auto text-[#39FF79]">
              <Activity size={20} />
            </div>
            <div className="font-display text-lg sm:text-xl font-bold text-white">
              No active positions
            </div>
            <p className="text-xs sm:text-sm text-[#A6B3AA] max-w-md mx-auto">
              All active positions will appear here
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
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {openPositions.map((pos) => {
              const linkedMarket = markets.find((m) => m.id === pos.marketId);
              const markPrice = pos.currentPrice || pos.avgEntryPrice;
              const marketVal = pos.marketValue ?? (pos.shares * markPrice) / 100;
              const pnl = pos.unrealizedPnl ?? ((markPrice - pos.avgEntryPrice) * pos.shares) / 100;
              const isYes = pos.side.toUpperCase() === 'YES';

              return (
                <div
                  key={`${pos.marketId}_${pos.outcomeId}`}
                  className="rounded-2xl border border-[rgba(80,255,130,0.16)] bg-[#07110B] p-4 flex flex-col justify-between gap-4 hover:border-[rgba(57,255,121,0.4)] transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                            isYes
                              ? 'bg-[#174D2C]/80 text-[#39FF79]'
                              : 'bg-rose-500/15 text-rose-300'
                          }`}
                        >
                          {pos.side}
                        </span>
                        <span className="text-[11px] font-mono text-[#A6B3AA]">
                          {pos.shares} shares
                        </span>
                      </div>
                      <h3 className="text-sm font-semibold text-white leading-snug line-clamp-2">
                        {linkedMarket?.title || pos.marketTitle || pos.marketId}
                      </h3>
                    </div>

                    <div className="text-right shrink-0 tabular-nums">
                      <div
                        className={`font-mono text-sm font-bold ${
                          pnl >= 0 ? 'text-[#39FF79]' : 'text-rose-400'
                        }`}
                      >
                        {pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}
                      </div>
                      <div className="text-[10px] font-mono text-[#A6B3AA]">Unrealized</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[rgba(80,255,130,0.1)] text-xs tabular-nums">
                    <div>
                      <div className="text-[10px] text-[#A6B3AA]">Avg Entry</div>
                      <div className="font-mono font-semibold text-white">{pos.avgEntryPrice}¢</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#A6B3AA]">Current Mark</div>
                      <div className="font-mono font-semibold text-[#8BFFAA]">{markPrice}¢</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[#A6B3AA]">Value</div>
                      <div className="font-mono font-semibold text-white">${marketVal.toFixed(2)}</div>
                    </div>
                  </div>

                  {linkedMarket && (
                    <button
                      type="button"
                      onClick={() => onSelectMarket(linkedMarket)}
                      className="matrix-btn-secondary w-full h-9 rounded-xl text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <span>Trade / Manage Position</span>
                      <ArrowUpRight size={13} className="text-[#39FF79]" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* RESTING OPEN LIMIT ORDERS */}
      {openOrders.length > 0 && (
        <section className="rounded-3xl border border-[rgba(80,255,130,0.15)] bg-[#0B1510] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-white">Resting Open Limit Orders</h2>
            <span className="text-xs font-mono text-[#A6B3AA]">{openOrders.length} active</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="text-[10px] font-mono uppercase text-[#A6B3AA] border-b border-[rgba(80,255,130,0.12)]">
                <tr>
                  <th className="pb-2.5">Contract</th>
                  <th className="pb-2.5">Action / Side</th>
                  <th className="pb-2.5">Remaining</th>
                  <th className="pb-2.5">Limit Price</th>
                  <th className="pb-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(80,255,130,0.08)]">
                {openOrders.map((ord) => {
                  const linkedMarket = markets.find((m) => m.id === ord.marketId);
                  return (
                    <tr key={ord.id}>
                      <td className="py-3 pr-3 font-medium text-white">
                        {linkedMarket ? (
                          <button
                            type="button"
                            onClick={() => onSelectMarket(linkedMarket)}
                            className="hover:text-[#39FF79] text-left cursor-pointer"
                          >
                            {linkedMarket.title}
                          </button>
                        ) : (
                          ord.marketId
                        )}
                      </td>
                      <td className="py-3 font-mono text-[#8BFFAA]">
                        {ord.action} {ord.side}
                      </td>
                      <td className="py-3 font-mono tabular-nums text-white">
                        {Math.max(0, ord.shares - ord.filledShares)} / {ord.shares}
                      </td>
                      <td className="py-3 font-mono tabular-nums text-white">{ord.limitPrice}¢</td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleCancelOrder(ord.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 hover:bg-rose-500/25 cursor-pointer"
                        >
                          <Trash2 size={12} /> Cancel
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* QUICK MARKETS LAUNCHER */}
      {markets.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-white">Open Markets Ready to Trade</h2>
            <button
              type="button"
              onClick={onExploreMarkets}
              className="text-xs font-mono text-[#39FF79] hover:text-[#8BFFAA] inline-flex items-center gap-1 cursor-pointer"
            >
              View All <ArrowUpRight size={13} />
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {markets.slice(0, 3).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMarket(m)}
                className="text-left rounded-2xl border border-[rgba(80,255,130,0.14)] bg-[#0B1510] hover:border-[rgba(57,255,121,0.4)] p-4 space-y-3 transition-colors cursor-pointer"
              >
                <div className="flex items-center justify-between text-[10px] font-mono text-[#39FF79] uppercase">
                  <span>{m.category}</span>
                  <span>{m.yesPrice}% YES</span>
                </div>
                <div className="text-sm font-semibold text-white line-clamp-2 leading-snug">
                  {m.title}
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#A6B3AA] pt-1 border-t border-white/[0.06]">
                  <span>Open Trade Ticket</span>
                  <ArrowUpRight size={13} className="text-[#39FF79]" />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
