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
          <div className="text-[10px] font-mono tracking-wider text-[#a7e887]">PORTFOLIO & LEDGER</div>
          <h1 className="font-display text-2xl font-bold text-[#f0f8f2] mt-1">
            Positions, Orders & Double-Entry Accounting
          </h1>
          <p className="text-xs text-[#839689] mt-1">
            Active clearing mode: <span className="text-[#c4f596] font-mono uppercase">{tradingMode}</span>
            {reconciliation && (
              <>
                <span className="mx-2">·</span>
                <span>
                  Ledger audit:{' '}
                  <b className={reconciliation.reconciled ? 'text-[#a9ed86]' : 'text-amber-400'}>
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
            <div className="text-[10px] font-mono text-[#788d7e]">{kpi.label}</div>
            <div
              className={`font-display text-xl font-bold tabular-nums mt-1.5 ${
                kpi.pnl !== undefined
                  ? kpi.pnl >= 0
                    ? 'text-[#a9ed86]'
                    : 'text-rose-400'
                  : kpi.accent
                    ? 'text-[#c4f596]'
                    : 'text-[#eaf2ec]'
              }`}
            >
              {kpi.value}
            </div>
          </div>
        ))}
      </div>

      {/* Segmented Navigation */}
      <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#0b140e] border border-[#1d2d22] w-fit">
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
                ? 'bg-[#1b2e20] text-[#c9ff9a]'
                : 'text-[#839689] hover:text-[#dce9df]'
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
            <div className="p-12 text-center text-xs text-[#829588]">
              No open positions in your {tradingMode} portfolio. Explore active markets to place your first trade.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1d2d22] text-[10px] font-mono text-[#768b7c] bg-[#0b140e]">
                  <tr>
                    <th className="py-3 px-4">CONTRACT</th>
                    <th className="py-3 px-4">OUTCOME</th>
                    <th className="py-3 px-4 text-right">SHARES</th>
                    <th className="py-3 px-4 text-right">AVG ENTRY</th>
                    <th className="py-3 px-4 text-right">MARK</th>
                    <th className="py-3 px-4 text-right">VALUE</th>
                    <th className="py-3 px-4 text-right">UNREALIZED P&L</th>
                    <th className="py-3 px-4 text-right">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18261d] tabular-nums">
                  {openPositions.map((p) => (
                    <tr key={p.id} className="hover:bg-[#121f16] transition-colors">
                      <td className="py-3.5 px-4 font-medium text-[#eaf2ec] max-w-xs truncate">
                        {p.marketTitle}
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[#a9ed86]">{p.side}</td>
                      <td className="py-3.5 px-4 text-right font-mono">{p.shares}</td>
                      <td className="py-3.5 px-4 text-right font-mono">{p.avgEntryPrice}¢</td>
                      <td className="py-3.5 px-4 text-right font-mono">{p.currentPrice}¢</td>
                      <td className="py-3.5 px-4 text-right font-mono">${p.marketValue.toFixed(2)}</td>
                      <td
                        className={`py-3.5 px-4 text-right font-mono font-semibold ${
                          p.unrealizedPnl >= 0 ? 'text-[#a9ed86]' : 'text-rose-400'
                        }`}
                      >
                        {p.unrealizedPnl >= 0 ? '+' : ''}${p.unrealizedPnl.toFixed(2)}
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <button
                          onClick={() => onSelectMarket(p.marketId)}
                          className="text-xs font-medium text-[#c4f596] hover:underline cursor-pointer"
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
            <div className="p-12 text-center text-xs text-[#829588]">No orders placed yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1d2d22] text-[10px] font-mono text-[#768b7c] bg-[#0b140e]">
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
                <tbody className="divide-y divide-[#18261d] tabular-nums">
                  {orders.map((o) => (
                    <tr key={o.id} className="hover:bg-[#121f16]">
                      <td className="py-3 px-4 text-[#eaf2ec] max-w-xs truncate">{o.marketTitle}</td>
                      <td className="py-3 px-4 font-mono text-[#9ab09f]">{o.action} {o.orderType}</td>
                      <td className="py-3 px-4 font-mono text-[#a9ed86]">{o.side}</td>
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
                          <span className="text-[#637668]">—</span>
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
            <div className="p-12 text-center text-xs text-[#829588]">No executed trade fills yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1d2d22] text-[10px] font-mono text-[#768b7c] bg-[#0b140e]">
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
                <tbody className="divide-y divide-[#18261d] tabular-nums">
                  {trades.map((t) => (
                    <tr key={t.id} className="hover:bg-[#121f16]">
                      <td className="py-3 px-4 font-mono text-[#7c9082]">{new Date(t.timestamp).toLocaleString()}</td>
                      <td className="py-3 px-4 text-[#eaf2ec] max-w-xs truncate">{t.marketTitle}</td>
                      <td className="py-3 px-4 font-mono text-[#a9ed86]">{t.side}</td>
                      <td className="py-3 px-4 text-right font-mono">{t.shares}</td>
                      <td className="py-3 px-4 text-right font-mono">{t.price}¢</td>
                      <td className="py-3 px-4 text-right font-mono">${t.notionalUsd.toFixed(2)}</td>
                      <td className="py-3 px-4 text-right font-mono text-[#8da192]">${t.feeUsd.toFixed(2)}</td>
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
            <div className="p-12 text-center text-xs text-[#829588]">No ledger entries recorded yet.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#1d2d22] text-[10px] font-mono text-[#768b7c] bg-[#0b140e]">
                  <tr>
                    <th className="py-3 px-4">TX ID</th>
                    <th className="py-3 px-4">TYPE</th>
                    <th className="py-3 px-4">DEBIT → CREDIT</th>
                    <th className="py-3 px-4">DESCRIPTION</th>
                    <th className="py-3 px-4 text-right">AMOUNT</th>
                    <th className="py-3 px-4 text-right">AVAIL AFTER</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#18261d] tabular-nums">
                  {ledger.map((e) => (
                    <tr key={e.id} className="hover:bg-[#121f16]">
                      <td className="py-3 px-4 font-mono text-[11px] text-[#9eb2a2]">{e.transactionId}</td>
                      <td className="py-3 px-4 font-mono text-[#a9ed86]">{e.entryType}</td>
                      <td className="py-3 px-4 font-mono text-[11px] text-[#839689]">
                        {e.debitAccount} → {e.creditAccount}
                      </td>
                      <td className="py-3 px-4 text-[#dce9df] max-w-xs truncate">{e.description}</td>
                      <td className="py-3 px-4 text-right font-mono">${e.amount.toFixed(2)}</td>
                      <td className="py-3 px-4 text-right font-mono text-[#eaf2ec]">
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
