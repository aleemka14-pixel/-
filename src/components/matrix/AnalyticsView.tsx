import React, { useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { ArrowUpRight, BarChart3, TrendingUp } from 'lucide-react';
import type { MatrixMarket } from '../../types/matrix';

interface AnalyticsViewProps {
  markets: MatrixMarket[];
  onOpenMarket: (market: MatrixMarket) => void;
  embedded?: boolean;
  onOpenFullAnalytics?: () => void;
}

const formatCompact = (n: number) =>
  n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(1)}K` : `$${Number(n || 0).toFixed(0)}`;

export function AnalyticsView({
  markets,
  onOpenMarket,
  embedded = false,
  onOpenFullAnalytics,
}: AnalyticsViewProps) {
  const categoryVolumeData = useMemo(() => {
    const map = new Map<string, { category: string; volume: number; liquidity: number; count: number }>();
    for (const m of markets) {
      const cat = m.category === 'Economics' || m.category === 'Business' ? 'Finance' : m.category === 'World' ? 'World Events' : m.category;
      const cur = map.get(cat) || { category: cat, volume: 0, liquidity: 0, count: 0 };
      cur.volume += Number(m.volumeTotal || 0);
      cur.liquidity += Number(m.liquidity || 0);
      cur.count += 1;
      map.set(cat, cur);
    }
    return Array.from(map.values())
      .sort((a, b) => b.volume - a.volume)
      .map((item) => ({
        ...item,
        volumeM: Math.round((item.volume / 1_000_000) * 100) / 100,
      }));
  }, [markets]);

  const movementSeries = useMemo(() => {
    const lead = markets[0];
    if (lead?.priceHistory && lead.priceHistory.length > 0) {
      return lead.priceHistory.map((pt, i) => ({
        time: pt.label || `T-${lead.priceHistory!.length - i}`,
        yes: pt.yes,
        volumeK: Math.round((pt.volume || 0) / 1000),
      }));
    }
    return [
      { time: '09:00', yes: 58, volumeK: 34 },
      { time: '12:00', yes: 61, volumeK: 49 },
      { time: '15:00', yes: 60, volumeK: 42 },
      { time: '18:00', yes: 64, volumeK: 68 },
    ];
  }, [markets]);

  const topPredictions = useMemo(
    () =>
      [...markets]
        .sort((a, b) => (b.volume24h || 0) - (a.volume24h || 0))
        .slice(0, embedded ? 4 : 8),
    [markets, embedded]
  );

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#39FF79]">
            MARKET INTELLIGENCE
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            Advanced Analytics
          </h2>
          <p className="text-sm text-[#A6B3AA] mt-1">
            Live contract price discovery, depth distribution, and volume telemetry across Matrix markets.
          </p>
        </div>

        {embedded && onOpenFullAnalytics && (
          <button
            onClick={onOpenFullAnalytics}
            className="matrix-btn-secondary h-10 px-4 rounded-xl text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <span>Open Analytics Workspace</span>
            <ArrowUpRight size={14} className="text-[#39FF79]" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Market Movement Curve */}
        <div className="lg:col-span-7 rounded-2xl border border-[rgba(80,255,130,0.16)] bg-[#0B1510] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-white flex items-center gap-2">
                <TrendingUp size={15} className="text-[#39FF79]" />
                <span>Lead Contract Price &amp; Activity Curve</span>
              </div>
              <div className="text-[11px] text-[#A6B3AA] mt-0.5 truncate max-w-md">
                {markets[0]?.title || 'Active flagship benchmark contract'}
              </div>
            </div>
            <span className="text-xs font-mono text-[#39FF79] tabular-nums">
              {markets[0]?.yesPrice ?? 64}¢ YES
            </span>
          </div>

          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={movementSeries}>
                <defs>
                  <linearGradient id="analyticsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#39FF79" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#39FF79" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(80,255,130,0.08)" />
                <XAxis dataKey="time" tick={{ fill: '#A6B3AA', fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 100]} tick={{ fill: '#A6B3AA', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#07110B',
                    borderColor: 'rgba(80,255,130,0.28)',
                    borderRadius: '12px',
                    fontSize: '12px',
                    color: '#FFFFFF',
                  }}
                />
                <Area type="monotone" dataKey="yes" name="YES Probability (¢)" stroke="#39FF79" strokeWidth={2.2} fill="url(#analyticsAreaGrad)" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Category Volume Trends */}
        <div className="lg:col-span-5 rounded-2xl border border-[rgba(80,255,130,0.16)] bg-[#0B1510] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-medium text-white flex items-center gap-2">
              <BarChart3 size={15} className="text-[#39FF79]" />
              <span>Volume by Sector ($M)</span>
            </div>
            <span className="text-[11px] font-mono text-[#A6B3AA]">Live Store</span>
          </div>

          <div className="h-60 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryVolumeData}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(80,255,130,0.08)" />
                <XAxis dataKey="category" tick={{ fill: '#A6B3AA', fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: '#A6B3AA', fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#07110B',
                    borderColor: 'rgba(80,255,130,0.28)',
                    borderRadius: '12px',
                    fontSize: '12px',
                    color: '#FFFFFF',
                  }}
                  formatter={(value: any) => [`$${value}M`, 'Volume']}
                />
                <Bar dataKey="volumeM" fill="#39FF79" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Popular Predictions Table */}
      <div className="rounded-2xl border border-[rgba(80,255,130,0.15)] bg-[#0B1510] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[rgba(80,255,130,0.12)] flex items-center justify-between">
          <span className="text-xs font-mono uppercase tracking-wider text-[#8BFFAA]">
            HIGH-ACTIVITY CONTRACTS
          </span>
          <span className="text-[11px] font-mono text-[#A6B3AA] tabular-nums">
            {markets.length} Total Listed
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[rgba(80,255,130,0.1)] font-mono uppercase text-[#A6B3AA]">
                <th className="py-3 px-4">Contract</th>
                <th className="py-3 px-4">Sector</th>
                <th className="py-3 px-4 text-right">YES Price</th>
                <th className="py-3 px-4 text-right">24h Move</th>
                <th className="py-3 px-4 text-right">24h Volume</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgba(80,255,130,0.08)]">
              {topPredictions.map((m) => (
                <tr key={m.id} className="hover:bg-[#174D2C]/20 transition-colors">
                  <td className="py-3 px-4 font-medium text-white max-w-sm truncate">{m.title}</td>
                  <td className="py-3 px-4 text-[#A6B3AA]">{m.category}</td>
                  <td className="py-3 px-4 text-right font-mono text-[#39FF79] tabular-nums">{m.yesPrice}¢</td>
                  <td className={`py-3 px-4 text-right font-mono tabular-nums ${m.change24h >= 0 ? 'text-[#39FF79]' : 'text-rose-400'}`}>
                    {m.change24h >= 0 ? '+' : ''}
                    {m.change24h}%
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-white tabular-nums">{formatCompact(m.volume24h)}</td>
                  <td className="py-3 px-4 text-right">
                    <button
                      onClick={() => onOpenMarket(m)}
                      className="text-[#39FF79] hover:text-[#8BFFAA] font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Trade →
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
