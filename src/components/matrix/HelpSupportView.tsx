import React from 'react';
import { BookOpen, Scale, ShieldCheck, Zap } from 'lucide-react';

export function HelpSupportView() {
  const sections = [
    {
      icon: Zap,
      title: 'How Prediction Contracts Work',
      body: 'Each binary YES/NO share trades between 1¢ and 99¢, reflecting the market’s implied probability. When an event resolves, winning shares settle at exactly $1.00 each and non-winning shares settle at $0.00.',
    },
    {
      icon: BookOpen,
      title: 'Market Orders vs. Limit Orders',
      body: 'Market orders execute immediately against resting order book depth and the Matrix liquidity pool. Limit orders reserve margin in your Locked Balance and rest on the book until matched—supporting partial fills and instant cancellation.',
    },
    {
      icon: Scale,
      title: 'Resolution Sources & Governance',
      body: 'Every Matrix market lists its authoritative source of truth and settlement criteria before opening. Markets follow a strict lifecycle: Draft → Pending Approval → Open → Closed → Under Resolution → Resolved or Cancelled.',
    },
    {
      icon: ShieldCheck,
      title: 'Demo Mode vs. Production Mode',
      body: 'Demo mode uses isolated simulated USD funds ($2,500 starter) for strategy testing. Production real-money mode remains gated until jurisdictional compliance, KYC verification, and payment settlement approvals are satisfied.',
    },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <div className="text-[10px] font-mono tracking-wider text-[#39FF79]">HELP &amp; DOCUMENTATION</div>
        <h1 className="font-display text-2xl font-bold text-white mt-1">Matrix Trading &amp; Governance Guide</h1>
        <p className="text-xs text-[#A6B3AA] mt-1">
          Clear rules, transparent clearing mechanics, and responsible trading standards.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sections.map((s) => {
          const Icon = s.icon;
          return (
            <div key={s.title} className="matrix-surface matrix-card-interactive rounded-2xl p-5 space-y-2.5">
              <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
                <Icon size={16} className="text-[#39FF79]" />
                {s.title}
              </div>
              <p className="text-xs text-[#A6B3AA] leading-relaxed">{s.body}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
