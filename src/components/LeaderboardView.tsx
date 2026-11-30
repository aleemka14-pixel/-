import { useState, useEffect, useMemo, memo } from 'react';
import { Trophy, TrendingUp, BarChart3, Award, ArrowUpRight, RefreshCw } from 'lucide-react';
import { matrixDataService, type MatrixLeaderboardEntry } from '../services/matrix-data-service';
import { getCurrencySymbol, formatCurrencyValue, getCachedRates } from '../lib/currency';

type RankCriteria = 'realizedPnl' | 'totalVolume' | 'equity' | 'tradesCount';

interface LeaderboardViewProps {
  preferredCurrency?: string;
  onStartTrading?: () => void;
}

export const LeaderboardView = memo(function LeaderboardView({
  preferredCurrency = 'USD',
  onStartTrading,
}: LeaderboardViewProps) {
  const [criteria, setCriteria] = useState<RankCriteria>('realizedPnl');
  const [entries, setEntries] = useState<MatrixLeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const currentRates = useMemo(() => getCachedRates().rates, [preferredCurrency]);

  const formatUsd = (val: number) => {
    const symbol = getCurrencySymbol(preferredCurrency);
    return `${symbol}${formatCurrencyValue(val, preferredCurrency, currentRates)}`;
  };

  const loadLeaderboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await matrixDataService.fetchLeaderboard();
      setEntries(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load leaderboard standings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadLeaderboard();
  }, []);

  const sortedEntries = useMemo(() => {
    const copy = [...entries];
    copy.sort((a, b) => {
      const diff = (b[criteria] || 0) - (a[criteria] || 0);
      if (diff !== 0) return diff;
      return b.equity - a.equity;
    });
    return copy;
  }, [entries, criteria]);

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[rgba(80,255,130,0.15)] pb-6">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#39FF79]">
            MATRIX PERFORMANCE RANKINGS
          </div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            Trader Leaderboard
          </h1>
          <p className="text-sm text-[#A6B3AA] mt-1">
            Live verified standings derived from settled trades, realized P&amp;L, and open equity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-[rgba(80,255,130,0.15)] bg-[#07110B] p-1">
            {(
              [
                { id: 'realizedPnl', label: 'Realized P&L', icon: TrendingUp },
                { id: 'totalVolume', label: 'Volume', icon: BarChart3 },
                { id: 'equity', label: 'Equity', icon: Trophy },
                { id: 'tradesCount', label: 'Trades', icon: Award },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = criteria === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setCriteria(tab.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    active ? 'bg-[#174D2C] text-[#39FF79]' : 'text-[#A6B3AA] hover:text-white'
                  }`}
                >
                  <Icon size={13} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          <button
            onClick={loadLeaderboard}
            className="h-9 px-3 rounded-xl border border-[rgba(80,255,130,0.15)] bg-[#0B1510] text-xs text-[#A6B3AA] hover:text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <RefreshCw size={13} /> Refresh
          </button>
        </div>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-[rgba(80,255,130,0.15)] bg-[#0B1510] p-12 text-center text-sm text-[#A6B3AA]">
          Loading verified leaderboard standings...
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-500/30 bg-[#0B1510] p-8 text-center text-sm text-rose-300">
          {error}
        </div>
      ) : sortedEntries.length === 0 ? (
        <div className="rounded-2xl border border-[rgba(80,255,130,0.15)] bg-[#0B1510] p-10 text-center space-y-4">
          <Trophy size={28} className="mx-auto text-[#39FF79]" />
          <div>
            <h2 className="font-display text-lg font-semibold text-white">No Active Sandbox Trades Recorded Yet</h2>
            <p className="text-sm text-[#A6B3AA] mt-1 max-w-md mx-auto">
              Connect with an instant sandbox wallet and place your first event contract trade to enter the live leaderboard.
            </p>
          </div>
          {onStartTrading && (
            <button
              onClick={onStartTrading}
              className="matrix-btn-primary px-5 py-2.5 rounded-xl text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              Explore Open Markets <ArrowUpRight size={14} />
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-[rgba(80,255,130,0.15)] bg-[#0B1510] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[rgba(80,255,130,0.12)] text-[11px] font-mono uppercase tracking-wider text-[#A6B3AA]">
                  <th className="py-3.5 px-4 w-16">Rank</th>
                  <th className="py-3.5 px-4">Trader</th>
                  <th className="py-3.5 px-4 text-right">Realized P&amp;L</th>
                  <th className="py-3.5 px-4 text-right">Trading Volume</th>
                  <th className="py-3.5 px-4 text-right">Account Equity</th>
                  <th className="py-3.5 px-4 text-right">Trades</th>
                  <th className="py-3.5 px-4 text-right">Win Est.</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[rgba(80,255,130,0.08)] text-sm">
                {sortedEntries.map((row, idx) => (
                  <tr key={row.id} className="hover:bg-[#174D2C]/20 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-semibold text-[#39FF79] tabular-nums">
                      #{idx + 1}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-medium text-white">{row.displayName}</div>
                      <div className="text-[11px] font-mono text-[#A6B3AA]">{row.role}</div>
                    </td>
                    <td className={`py-3.5 px-4 text-right font-mono tabular-nums ${row.realizedPnl >= 0 ? 'text-[#39FF79]' : 'text-rose-400'}`}>
                      {row.realizedPnl >= 0 ? '+' : ''}
                      {formatUsd(row.realizedPnl)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-white">
                      {formatUsd(row.totalVolume)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#8BFFAA]">
                      {formatUsd(row.equity)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#A6B3AA]">
                      {row.tradesCount}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-white">
                      {row.winRate}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
});
