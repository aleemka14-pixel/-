import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Cpu,
  Coins,
  Film,
  Globe,
  Landmark,
  Trophy,
  TrendingUp,
  X,
} from 'lucide-react';
import type { MatrixMarket } from '../../types/matrix';
import { MatrixLogoMark } from './market-visuals';
import type { MatrixNavPage } from './Navbar';

interface HomepageLowerSectionsProps {
  markets: MatrixMarket[];
  isAuthenticated: boolean;
  onSelectCategoryAndScroll: (category: string) => void;
  onOpenConnectModal: () => void;
  onNavigate: (page: MatrixNavPage) => void;
  analyticsSlot?: React.ReactNode;
}

const CATEGORY_CARDS = [
  { name: 'Politics', desc: 'Elections, policy milestones, and legislative outcomes', icon: Landmark },
  { name: 'Sports', desc: 'Championship futures, leagues, and global tournaments', icon: Trophy },
  { name: 'Crypto', desc: 'Digital asset price targets, protocol upgrades, and cycles', icon: Coins },
  { name: 'Finance', desc: 'Central bank decisions, CPI inflation, and equity benchmarks', icon: TrendingUp },
  { name: 'Technology', desc: 'Frontier AI evaluations, orbital launches, and hardware', icon: Cpu },
  { name: 'World Events', desc: 'Climate records, international summits, and macro shifts', icon: Globe },
  { name: 'Entertainment', desc: 'Box office records, awards, and cultural releases', icon: Film },
];

const HOW_IT_WORKS_STEPS = [
  {
    num: '01',
    title: 'Discover a market',
    desc: 'Browse verified contracts across crypto, macro finance, aerospace, politics, and global events.',
  },
  {
    num: '02',
    title: 'Choose an outcome',
    desc: 'Analyze real-time order depth and historical probability curves before selecting YES or NO.',
  },
  {
    num: '03',
    title: 'Place your trade',
    desc: 'Execute instant Market fills or rest Limit bids on the transparent 1¢–99¢ order book.',
  },
  {
    num: '04',
    title: 'Track your position',
    desc: 'Monitor unrealized P&L, exit early at live market prices, or settle at $1.00 per winning share.',
  },
];

export function HomepageLowerSections({
  markets,
  isAuthenticated,
  onSelectCategoryAndScroll,
  onOpenConnectModal,
  onNavigate,
  analyticsSlot,
}: HomepageLowerSectionsProps) {
  const [legalDoc, setLegalDoc] = useState<'privacy' | 'terms' | 'risk' | null>(null);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const c of CATEGORY_CARDS) {
      const target = c.name.toLowerCase();
      counts[c.name] = markets.filter((m) => {
        const mc = m.category.toLowerCase();
        if (target === 'finance') return ['finance', 'economics', 'business'].includes(mc);
        if (target === 'world events') return ['world events', 'world'].includes(mc);
        return mc === target;
      }).length;
    }
    return counts;
  }, [markets]);

  return (
    <>
      {/* A. EXPLORE CATEGORIES */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#39FF79]">
            CURATED SECTORS
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            Explore Categories
          </h2>
          <p className="text-sm text-[#A6B3AA] mt-1">
            Jump directly into high-conviction event contracts across seven core sectors.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {CATEGORY_CARDS.map((cat) => {
            const Icon = cat.icon;
            const count = categoryCounts[cat.name] || 0;
            return (
              <button
                key={cat.name}
                onClick={() => onSelectCategoryAndScroll(cat.name)}
                className="group rounded-2xl matrix-surface matrix-card-interactive p-5 text-left cursor-pointer flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="w-10 h-10 rounded-xl bg-[#174D2C]/55 border border-[rgba(57,255,121,0.3)] flex items-center justify-center text-[#39FF79]">
                    <Icon size={18} />
                  </div>
                  <span className="text-[11px] font-mono text-[#A6B3AA] tabular-nums">
                    {count} {count === 1 ? 'market' : 'markets'}
                  </span>
                </div>
                <div>
                  <div className="font-display font-semibold text-base text-white group-hover:text-[#39FF79] transition-colors flex items-center justify-between">
                    <span>{cat.name}</span>
                    <ArrowUpRight size={15} className="opacity-60 group-hover:opacity-100" />
                  </div>
                  <p className="text-xs text-[#A6B3AA] mt-1 leading-relaxed">{cat.desc}</p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* B. HOW MATRIX WORKS */}
      <section id="how-matrix-works" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-6">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-[0.16em] text-[#39FF79]">
            FOUR-STEP WORKFLOW
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
            How Matrix Works
          </h2>
          <p className="text-sm text-[#A6B3AA] mt-1">
            From event discovery to verified contract settlement in four transparent steps.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {HOW_IT_WORKS_STEPS.map((step) => (
            <div
              key={step.num}
              className="rounded-2xl matrix-surface p-5 space-y-3"
            >
              <div className="font-mono text-2xl font-bold text-[#39FF79] tabular-nums">
                {step.num}
              </div>
              <h3 className="font-display font-semibold text-base text-white">{step.title}</h3>
              <p className="text-xs text-[#A6B3AA] leading-relaxed">{step.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* C. ADVANCED ANALYTICS SLOT */}
      {analyticsSlot}

      {/* D. COMMUNITY CALL-TO-ACTION */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div
          className="rounded-3xl matrix-surface-elevated p-8 sm:p-12 text-center space-y-5 relative overflow-hidden"
          style={{
            background:
              'radial-gradient(ellipse 75% 75% at 50% 0%, rgba(57,255,121,0.12) 0%, rgba(11,21,16,0.96) 68%, #07110B 100%)',
          }}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-[0.09] mix-blend-screen"
            style={{
              backgroundImage: 'url(/assets/aistudio/images_a89d6995.jpeg)',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              maskImage:
                'radial-gradient(ellipse 80% 70% at 50% 50%, transparent 32%, rgba(0,0,0,0.85) 100%)',
              WebkitMaskImage:
                'radial-gradient(ellipse 80% 70% at 50% 50%, transparent 32%, rgba(0,0,0,0.85) 100%)',
            }}
          />
          <div className="relative z-10 space-y-5">
            <div className="text-[11px] font-mono uppercase tracking-[0.2em] text-[#8BFFAA]">
              JOIN THE MATRIX NETWORK
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-tight">
              Be Part of What&apos;s Next.
            </h2>
            <p className="text-sm sm:text-base text-[#A6B3AA] max-w-xl mx-auto">
              Create your Matrix account to unlock real-time portfolio tracking, limit order books, watchlists, and instant sandbox margin.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {isAuthenticated ? (
                <button
                  onClick={() => onNavigate('markets')}
                  className="matrix-btn-primary h-12 px-7 rounded-xl text-sm inline-flex items-center gap-2 cursor-pointer"
                >
                  <span>Open Trading Markets</span>
                  <ArrowUpRight size={16} />
                </button>
              ) : (
                <button
                  onClick={onOpenConnectModal}
                  className="matrix-btn-primary h-12 px-7 rounded-xl text-sm inline-flex items-center gap-2 cursor-pointer"
                >
                  <span>Create Free Account</span>
                  <ArrowUpRight size={16} />
                </button>
              )}
              <button
                onClick={() => onNavigate('leaderboard')}
                className="matrix-btn-secondary h-12 px-6 rounded-xl text-sm cursor-pointer"
              >
                View Leaderboard
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* E. FOOTER */}
      <footer className="border-t border-[rgba(80,255,130,0.16)] bg-[#050C08]/95 backdrop-blur-lg">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8 text-xs">
          <div className="lg:col-span-2 space-y-3">
            <div className="flex items-center">
              <MatrixLogoMark height={38} framed className="border border-white/[0.06]" />
            </div>
            <p className="text-[#A6B3AA] max-w-sm leading-relaxed">
              Institutional-grade event prediction exchange with real-time contract matching, double-entry ledger reconciliation, and transparent market settlement.
            </p>
            <div className="text-[11px] font-mono text-[#8BFFAA]">
              © {new Date().getFullYear()} MATRIX Exchange. All rights reserved.
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="font-mono text-[11px] uppercase tracking-wider text-white">Markets</div>
            <ul className="space-y-2 text-[#A6B3AA]">
              {['Crypto', 'Finance', 'Technology', 'Politics', 'Sports'].map((cat) => (
                <li key={cat}>
                  <button
                    onClick={() => onSelectCategoryAndScroll(cat)}
                    className="hover:text-[#39FF79] transition-colors cursor-pointer"
                  >
                    {cat}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-2.5">
            <div className="font-mono text-[11px] uppercase tracking-wider text-white">Platform</div>
            <ul className="space-y-2 text-[#A6B3AA]">
              <li>
                <button onClick={() => onNavigate('trade')} className="hover:text-[#39FF79] cursor-pointer">
                  Trade Terminal
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('portfolio')} className="hover:text-[#39FF79] cursor-pointer">
                  Portfolio &amp; Ledger
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('analytics')} className="hover:text-[#39FF79] cursor-pointer">
                  Market Analytics
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('leaderboard')} className="hover:text-[#39FF79] cursor-pointer">
                  Trader Leaderboard
                </button>
              </li>
              <li>
                <button onClick={() => onNavigate('wallet')} className="hover:text-[#39FF79] cursor-pointer">
                  Wallet &amp; Cash
                </button>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5">
            <div className="font-mono text-[11px] uppercase tracking-wider text-white">Resources &amp; Legal</div>
            <ul className="space-y-2 text-[#A6B3AA]">
              <li>
                <button onClick={() => onNavigate('help')} className="hover:text-[#39FF79] cursor-pointer">
                  Support &amp; Governance
                </button>
              </li>
              <li>
                <button onClick={() => setLegalDoc('privacy')} className="hover:text-[#39FF79] cursor-pointer">
                  Privacy Policy
                </button>
              </li>
              <li>
                <button onClick={() => setLegalDoc('terms')} className="hover:text-[#39FF79] cursor-pointer">
                  Terms of Service
                </button>
              </li>
              <li>
                <button onClick={() => setLegalDoc('risk')} className="hover:text-[#39FF79] cursor-pointer">
                  Risk Disclosure
                </button>
              </li>
            </ul>
          </div>
        </div>
      </footer>

      {/* LEGAL DISCLOSURE MODAL */}
      {legalDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setLegalDoc(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl matrix-surface-elevated p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white uppercase">
                {legalDoc === 'privacy'
                  ? 'MATRIX Privacy Policy'
                  : legalDoc === 'terms'
                  ? 'MATRIX Terms of Service'
                  : 'MATRIX Risk Disclosure'}
              </h3>
              <button
                onClick={() => setLegalDoc(null)}
                className="p-1.5 rounded-lg text-[#A6B3AA] hover:text-white cursor-pointer"
                aria-label="Close legal modal"
              >
                <X size={16} />
              </button>
            </div>
            <div className="text-xs text-[#A6B3AA] leading-relaxed space-y-2">
              {legalDoc === 'privacy' && (
                <p>
                  MATRIX processes account credentials, compliance verifications, and double-entry ledger records solely to execute prediction contracts and safeguard platform integrity. Sensitive secrets remain encrypted and session tokens are held securely in memory.
                </p>
              )}
              {legalDoc === 'terms' && (
                <p>
                  All event contracts settle strictly according to the published Resolution Rules and official Resolution Source listed on each market detail view. Sandbox demo accounts carry zero real-money value; real-money production mode requires jurisdiction eligibility and verified KYC approval.
                </p>
              )}
              {legalDoc === 'risk' && (
                <p>
                  Event contracts carry market probability risk and may settle at $0.00 if the opposing outcome occurs. Never allocate capital beyond your responsible trading limits. Use self-exclusion and exposure controls inside Account &amp; Compliance at any time.
                </p>
              )}
            </div>
            <div className="flex justify-end">
              <button
                onClick={() => setLegalDoc(null)}
                className="matrix-btn-primary h-9 px-4 rounded-xl text-xs cursor-pointer"
              >
                Acknowledge
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
