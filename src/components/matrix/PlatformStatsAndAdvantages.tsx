import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Activity,
  Globe2,
  LineChart,
  SlidersHorizontal,
} from 'lucide-react';
import type { PlatformStats } from '../../services/matrix-data-service';

interface PlatformStatsAndAdvantagesProps {
  stats: PlatformStats | null;
}

function useAnimatedNumber(target: number, durationMs = 650): number {
  const [val, setVal] = useState(target);

  useEffect(() => {
    const start = val;
    const diff = target - start;
    if (Math.abs(diff) < 0.01) {
      setVal(target);
      return;
    }
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const p = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - p, 3);
      setVal(start + diff * eased);
      if (p < 1) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  return val;
}

export function PlatformStatsAndAdvantages({ stats }: PlatformStatsAndAdvantagesProps) {
  const animUsers = useAnimatedNumber(stats?.activeUsers ?? 0);
  const animVolume = useAnimatedNumber(stats?.totalTradingVolume ?? 0);
  const animTrades = useAnimatedNumber(stats?.totalTrades ?? 0);

  const formatVolume = (n: number) => {
    if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
    return `$${Math.round(n).toLocaleString()}`;
  };

  const advantages = [
    {
      title: 'Secure & Transparent',
      subtitle: 'Built for Trust',
      icon: ShieldCheck,
    },
    {
      title: 'Real-Time Markets',
      subtitle: 'Live Updates',
      icon: Activity,
    },
    {
      title: 'Global Access',
      subtitle: 'Trade Anywhere',
      icon: Globe2,
    },
    {
      title: 'Advanced Analytics',
      subtitle: 'Smarter Decisions',
      icon: LineChart,
    },
    {
      title: 'Your Control',
      subtitle: 'Portfolio Management',
      icon: SlidersHorizontal,
    },
  ];

  return (
    <section className="relative z-10 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 pb-14">
      {/* PLATFORM STATISTICS BAR */}
      <div className="relative overflow-hidden rounded-3xl matrix-surface-elevated matrix-micro-grid p-5 sm:p-6">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 inset-x-10 h-px bg-gradient-to-r from-transparent via-[#39FF79]/45 to-transparent"
        />
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4 pb-3 border-b border-[rgba(80,255,130,0.12)]">
          <div className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#39FF79]">
            LIVE EXCHANGE TELEMETRY
          </div>
          <div className="text-[11px] font-mono text-[#A6B3AA]">
            {stats?.tradingMode === 'production'
              ? 'Production Ledger Verified'
              : 'Sandbox / Demo Engine Metrics · Real Session Counts'}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
          <div>
            <div className="text-xs text-[#A6B3AA]">Active Users</div>
            <div className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums mt-1">
              {Math.round(animUsers).toLocaleString()}
            </div>
            <div className="text-[11px] font-mono text-[#8BFFAA] mt-0.5">
              Registered traders in active engine
            </div>
          </div>

          <div className="sm:border-l sm:border-[rgba(80,255,130,0.12)] sm:pl-6">
            <div className="text-xs text-[#A6B3AA]">Total Trading Volume</div>
            <div className="font-display text-2xl sm:text-3xl font-bold text-[#39FF79] tabular-nums mt-1">
              {formatVolume(animVolume)}
            </div>
            <div className="text-[11px] font-mono text-[#A6B3AA] mt-0.5">
              Across {stats?.openMarkets ?? 0} open event contracts
            </div>
          </div>

          <div className="sm:border-l sm:border-[rgba(80,255,130,0.12)] sm:pl-6">
            <div className="text-xs text-[#A6B3AA]">Total Trades</div>
            <div className="font-display text-2xl sm:text-3xl font-bold text-white tabular-nums mt-1">
              {Math.round(animTrades).toLocaleString()}
            </div>
            <div className="text-[11px] font-mono text-[#A6B3AA] mt-0.5">
              Executed fills in current session store
            </div>
          </div>
        </div>
      </div>

      {/* 5 PLATFORM ADVANTAGES HORIZONTAL STRIP */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        {advantages.map((adv) => {
          const Icon = adv.icon;
          return (
            <div
              key={adv.title}
              className="group rounded-2xl matrix-surface matrix-card-interactive p-4"
            >
              <div className="w-9 h-9 rounded-xl bg-[#174D2C]/55 border border-[rgba(57,255,121,0.3)] flex items-center justify-center text-[#39FF79] mb-3 group-hover:shadow-[0_0_20px_-4px_rgba(57,255,121,0.5)] transition-shadow">
                <Icon size={17} />
              </div>
              <div className="font-display font-semibold text-sm text-white">{adv.title}</div>
              <div className="text-xs text-[#A6B3AA] mt-0.5">{adv.subtitle}</div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
