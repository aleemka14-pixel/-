import React, { useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Layers,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  LedgerEntry,
  MatrixOrder,
  MatrixPosition,
  MatrixTrade,
  MatrixWallet,
  TradingMode,
} from '../../types/matrix';
import { matrixApi } from '../../lib/matrix-api';

interface PortfolioViewProps {
  tradingMode: TradingMode;
  wallet: MatrixWallet | null;
  summary: {
    availableBalance: number;
    lockedBalance: number;
    pendingBalance: number;
    openPositionsValue: number;
    totalEquity: number;
    totalUnrealizedPnl: number;
    totalRealizedPnl: number;
  } | null;
  positions: MatrixPosition[];
  orders: MatrixOrder[];
  trades: MatrixTrade[];
  ledger: LedgerEntry[];
  reconciliation: {
    reconciled: boolean;
    discrepancy: number;
    entryCount: number;
  } | null;
  onSelectMarket: (marketId: string) => void;
  onRefresh: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

export function PortfolioView({
  tradingMode,
  wallet,
  summary,
  positions,
  orders,
  trades,
  ledger,
  reconciliation,
  onSelectMarket,
  onRefresh,
  onNotify,
}: PortfolioViewProps) {
  const [activeTab, setActiveTab] = useState<'positions' | 'orders' | 'trades' | 'ledger'>('positions');
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const handleCancelOrder = async (orderId: string) => {
    setCancellingId(orderId);
    try {
      await matrixApi.cancelOrder(orderId);
      onNotify('Limit order cancelled and reserved margin released.', 'success');
      onRefresh();
    } catch (err: any) {
      onNotify(err.message || 'Failed to cancel order', 'error');
    } finally {
      setCancellingId(null);
    }
  };

  const openPositions = positions.filter((p) => p.shares > 0);
  const openOrders = orders.filter((o) => o.status === 'open' || o.status === 'partial');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-[10px] font-mono tracking-wider text-[#39FF79]">PORTFOLIO &amp; LEDGER</div>
          <h1 className="font-display text-2xl font-bold text-white mt-1">
            Positions, Orders &amp; Double-Entry Accounting
          </h1>
          <p className="text-xs text-[#A6B3AA] mt-1">
            Active clearing mode: <span className="text-[#8BFFAA] font-mono uppercase">{tradingMode}</span>
            {reconciliation && (
              <>
                <span className="mx-2">·</span>
                <span>
                  Ledger audit:{' '}
                  <b className={reconciliation.reconciled ? 'text-[#39FF79]' : 'text-amber-400'}>
                    {reconciliation.reconciled ? 'Balanced ($0.00 variance)' : `Variance $${reconciliation.discrepancy}`}
                  </b>
                </span>
              </>
            )}
          </p>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        {[
          { label: 'TOTAL EQUITY', value: `$${(summary?.totalEquity ?? 0).toFixed(2)}`, accent: true },
          { label: 'AVAILABLE CASH', value: `$${(wallet?.availableBalance ?? 0).toFixed(2)}` },
          { label: 'RESERVED MARGIN', value: `$${(wallet?.lockedBalance ?? 0).toFixed(2)}` },
          { label: 'POSITIONS VALUE', value: `$${(summary?.openPositionsValue ?? 0).toFixed(2)}` },
          {
            label: 'UNREALIZED P&L',
            value: `${(summary?.totalUnrealizedPnl ?? 0) >= 0 ? '+' : ''}$${(summary?.totalUnrealizedPnl ?? 0).toFixed(2)}`,
            pnl: summary?.totalUnrealizedPnl ?? 0,
          },
          {
            label: 'REALIZED P&L',
            value: `${(summary?.totalRealizedPnl ?? 0) >= 0 ? '+' : ''}$${(summary?.totalRealizedPnl ?? 0).toFixed(2)}`,
            pnl: summary?.totalRealizedPnl ?? 0,
          },
        ].map((kpi) => (
          <div key={kpi.label} className="matrix-surface rounded-xl p-4">
            <div className="text-[10px] font-mono text-[#8EA697]">{kpi.label}</div>
            <div
              className={`font-display text-xl font-bold tabular-nums mt-1.5 ${
                kpi.pnl !== undefined
                  ? kpi.pnl >= 0
                    ? 'text-[#39FF79]'
                    : 'text-rose-400'
                  : kpi.accent
                    ? 'text-[#8BFFAA]'
                    : 'text-white'
              }`}
            >
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Segmented Navigation */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#050C08] border border-[rgba(80,255,130,0.16)] w-fit">
        {[
          { id: 'positions', label: `Open Positions (${openPositions.length})` },
          { id: 'orders', label: `Orders (${orders.length})` },
          { id: 'trades', label: `Trade Fills (${trades.length})` },
          { id: 'ledger', label: `Double-Entry Ledger (${ledger.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id as any)}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              activeTab === t.id
                ? 'bg-[#174D2C] text-[#39FF79]'
                : 'text-[#A6B3AA] hover:text-white'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Positions Table */}
      {activeTab === 'positions' && (
        <div className="matrix-surface rounded-2xl overflow-hidden">
          {openPositions.length === 0 ? (
            <div className="p-12 text-center text-xs text-[#A6B3AA]">
              No open positions in your {tradingMode} portfolio. Explore active markets to place your first trade.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[rgba(80,255,130,0.14)] text-[10px] font-mono text-[#8EA697] bg-[#050C08]/80">
                  <tr>
                    <th className="py-3 px-4">CONTRACT</th>
                    <th className="py-3 px-4">OUTCOME</th>
                    <th className="py-3 px-4 text-right">SHARES</th>
                    <th className="py-3 px-4 text-right">AVG ENTRY</th>
                    <th className="py-3 px-4 text-right">MARK</th>
                    <th className="py-3 px-4 text-right">VALUE</th>
                    <th className="py-3 px-4 text-right">UNREALIZED P&amp;L</th>
                    <th className="py-3 px-4 text-right">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(80,255,130,0.08)] tabular-nums">
                  {openPositions.map((p) => (
                    <tr key={p.id} className="hover:bg-[#0E1B14]/70 transition-colors">
                      <td className="py-3.5 px-4 font-medium text-white max-w-xs truncate">
                        {p.marketTitle}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[#39FF79]">{p.side}</td>
                      <td className="py-3.5 px-4 text-right font-mono">{p.shares}</td>
                      <td className="py-3.5 px-4 text-right font-mono">{p.avgEntryPrice}¢</td>
                      <td className="py-3.5 px-4 text-right font-mono">{p.currentPrice}¢</td>
                      <td className="py-3.5 px-4 text-right font-mono">${p.marketValue.toFixed(2)}</td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono font-semibold ${
                          p.unrealizedPnl >= 0 ? 'text-[#39FF79]' : 'text-rose-400'
                        }`}
                      >
                        {p.unrealizedPnl >= 0 ? '+' : ''}${p.unrealizedPnl.toFixed(2)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={() => onSelectMarket(p.marketId)}
                          className="text-xs font-medium text-[#8BFFAA] hover:text-[#39FF79] hover:underline cursor-pointer"
                        >
                          Trade / Exit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Orders Table */}
      {activeTab === 'orders' && (
        <div className="matrix-surface rounded-2xl overflow-hidden">
          {orders.length === 0 ? (
            <div className="p-12 text-center text-xs text-[#A6B3AA]">No orders placed yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[rgba(80,255,130,0.14)] text-[10px] font-mono text-[#8EA697] bg-[#050C08]/80">
                  <tr>
                    <th className="py-3 px-4">CONTRACT</th>
                    <th className="py-3 px-4">TYPE</th>
                    <th className="py-3 px-4">SIDE</th>
                    <th className="py-3 px-4 text-right">FILLED / QTY</th>
                    <th className="py-3 px-4 text-right">PRICE</th>
                    <th className="py-3 px-4">STATUS</th>
                    <th className="py-3 px-4 text-right">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(80,255,130,0.08)] tabular-nums">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#0E1B14]/70 transition-colors">
                      <td className="py-3 px-4 text-white max-w-xs truncate">{o.marketTitle}</td>
                      <td className="py-3 px-4 font-mono text-[#A6B3AA]">{o.action} {o.orderType}</td>
                      <td className="py-3 px-4 font-mono text-[#39FF79]">{o.side}</td>
                      <td className="py-3 px-4 text-right font-mono">{o.filledShares} / {o.shares}</td>
                      <td className="py-3 px-4 text-right font-mono">{o.avgFillPrice || o.limitPrice}¢</td>
                      <td className="py-3 px-4 font-mono capitalize">{o.status}</td>
                      <td className="py-3 px-4 text-right">
                        {(o.status === 'open' || o.status === 'partial') ? (
                          <button
                            disabled={cancellingId === o.id}
                            onClick={() => handleCancelOrder(o.id)}
                            className="text-rose-400 hover:underline font-medium cursor-pointer disabled:opacity-50"
                          >
                            {cancellingId === o.id ? 'Cancelling...' : 'Cancel'}
                          </button>
                        ) : (
                          <span className="text-[#7A9483]">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Trades History */}
      {activeTab === 'trades' && (
        <div className="matrix-surface rounded-2xl overflow-hidden">
          {trades.length === 0 ? (
            <div className="p-12 text-center text-xs text-[#A6B3AA]">No executed trade fills yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[rgba(80,255,130,0.14)] text-[10px] font-mono text-[#8EA697] bg-[#050C08]/80">
                  <tr>
                    <th className="py-3 px-4">TIME</th>
                    <th className="py-3 px-4">MARKET</th>
                    <th className="py-3 px-4">SIDE</th>
                    <th className="py-3 px-4 text-right">SHARES</th>
                    <th className="py-3 px-4 text-right">FILL PRICE</th>
                    <th className="py-3 px-4 text-right">NOTIONAL</th>
                    <th className="py-3 px-4 text-right">FEE</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(80,255,130,0.08)] tabular-nums">
                  {trades.map((t) => (
                    <tr key={t.id} className="hover:bg-[#0E1B14]/70 transition-colors">
                      <td className="py-3 px-4 font-mono text-[#8EA697]">{new Date(t.timestamp).toLocaleString()}</td>
                      <td className="py-3 px-4 text-white max-w-xs truncate">{t.marketTitle}</td>
                      <td className="py-3 px-4 font-mono text-[#39FF79]">{t.side}</td>
                      <td className="py-3 px-4 text-right font-mono">{t.shares}</td>
                      <td className="py-3 px-4 text-right font-mono">{t.price}¢</td>
                      <td className="py-3 px-4 text-right font-mono">${t.notionalUsd.toFixed(2)}</td>
                      <td className="py-3 px-4 text-right font-mono text-[#A6B3AA]">${t.feeUsd.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Double-Entry Immutable Ledger */}
      {activeTab === 'ledger' && (
        <div className="matrix-surface rounded-2xl overflow-hidden">
          {ledger.length === 0 ? (
            <div className="p-12 text-center text-xs text-[#A6B3AA]">No ledger entries recorded yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[rgba(80,255,130,0.14)] text-[10px] font-mono text-[#8EA697] bg-[#050C08]/80">
                  <tr>
                    <th className="py-3 px-4">TX ID</th>
                    <th className="py-3 px-4">TYPE</th>
                    <th className="py-3 px-4">DEBIT → CREDIT</th>
                    <th className="py-3 px-4">DESCRIPTION</th>
                    <th className="py-3 px-4 text-right">AMOUNT</th>
                    <th className="py-3 px-4 text-right">AVAIL AFTER</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[rgba(80,255,130,0.08)] tabular-nums">
                  {ledger.map((e) => (
                    <tr key={e.id} className="hover:bg-[#0E1B14]/70 transition-colors">
                      <td className="py-3 px-4 font-mono text-[11px] text-[#A6B3AA]">{e.transactionId}</td>
                      <td className="py-3 px-4 font-mono text-[#39FF79]">{e.entryType}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#8EA697]">
                        {e.debitAccount} → {e.creditAccount}
                      </td>
                      <td className="py-3 px-4 text-[#E2EDE6] max-w-xs truncate">{e.description}</td>
                      <td className="py-3 px-4 text-right font-mono">${e.amount.toFixed(2)}</td>
                      <td className="py-3 px-4 text-right font-mono text-white">
                        ${e.balanceAfter.available.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
