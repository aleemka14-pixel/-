import React from 'react';
import { Home, CandlestickChart, History, UserCircle2 } from 'lucide-react';
import type { MatrixNavPage } from './Navbar';

interface BottomNavProps {
  currentPage: MatrixNavPage;
  onNavigate: (page: MatrixNavPage) => void;
}

export function BottomNav({ currentPage, onNavigate }: BottomNavProps) {
  const items = [
    {
      id: 'home' as const,
      label: 'HOME',
      icon: Home,
      active: currentPage === 'home' || currentPage === 'markets',
      onClick: () => onNavigate('home'),
    },
    {
      id: 'trades' as const,
      label: 'TRADES',
      icon: CandlestickChart,
      active: ['trade', 'market', 'portfolio'].includes(currentPage),
      onClick: () => onNavigate('trade'),
    },
    {
      id: 'history' as const,
      label: 'HISTORY',
      icon: History,
      active: currentPage === 'history',
      onClick: () => onNavigate('history'),
    },
    {
      id: 'profile' as const,
      label: 'PROFILE',
      icon: UserCircle2,
      active: ['account', 'wallet', 'watchlist', 'admin', 'help'].includes(currentPage),
      onClick: () => onNavigate('account'),
    },
  ];

  return (
    <nav
      aria-label="Bottom navigation"
      className="fixed bottom-0 inset-x-0 z-40 bg-[#050C08]/92 backdrop-blur-xl border-t border-[rgba(80,255,130,0.16)] pb-[env(safe-area-inset-bottom)] shadow-[0_-10px_30px_-18px_rgba(0,0,0,0.9)]"
    >
      <div className="max-w-3xl mx-auto grid grid-cols-4 h-15 sm:h-16 px-2">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className={`relative flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                item.active ? 'text-[#39FF79]' : 'text-[#95A69B] hover:text-white'
              }`}
            >
              {item.active && (
                <span
                  className="absolute top-0 left-1/2 -translate-x-1/2 w-10 h-[2.5px] rounded-b-full bg-[#39FF79] shadow-[0_0_12px_rgba(57,255,121,0.85)]"
                  aria-hidden="true"
                />
              )}
              <Icon
                size={20}
                strokeWidth={item.active ? 2.4 : 1.9}
                className={
                  item.active ? 'drop-shadow-[0_0_8px_rgba(57,255,121,0.5)]' : ''
                }
              />
              <span className="text-[10px] font-display font-bold tracking-[0.12em]">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
