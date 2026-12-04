import React, { useState, useRef, useEffect } from 'react';
import {
  Bell,
  ChevronDown,
  Wallet,
  User,
  Shield,
  Bookmark,
  HelpCircle,
  UserCheck,
  LogOut,
  BarChart3,
  Trophy,
  Compass,
  CandlestickChart,
  History,
} from 'lucide-react';
import { MatrixLogoMark } from './market-visuals';
import { formatCurrencyValue, getCurrencySymbol, SUPPORTED_CURRENCIES } from '../../lib/currency';
import type { MatrixUser, MatrixWallet, TradingMode } from '../../types/matrix';

export type MatrixNavPage =
  | 'home'
  | 'markets'
  | 'market'
  | 'trade'
  | 'history'
  | 'portfolio'
  | 'analytics'
  | 'leaderboard'
  | 'watchlist'
  | 'wallet'
  | 'account'
  | 'admin'
  | 'help';

interface NavbarProps {
  currentPage: MatrixNavPage;
  onNavigate: (page: MatrixNavPage) => void;
  unreadNotifications: number;
  onOpenNotifications: () => void;
  currentUser: MatrixUser | null;
  wallet: MatrixWallet | null;
  tradingMode: TradingMode;
  onSwitchMode: (mode: TradingMode) => void;
  preferredCurrency: string;
  exchangeRates: Record<string, number>;
  onSelectCurrency: (currency: string) => void;
  isAdmin: boolean;
  onOpenConnectModal: () => void;
  onLogout: () => void;
}

const TOP_BAR_CURRENCIES = ['USD', 'INR', 'EUR', 'VND', 'JPY', 'PHP'];

export function Navbar({
  currentPage,
  onNavigate,
  unreadNotifications,
  onOpenNotifications,
  currentUser,
  wallet,
  tradingMode,
  onSwitchMode,
  preferredCurrency,
  exchangeRates,
  onSelectCurrency,
  isAdmin,
  onOpenConnectModal,
  onLogout,
}: NavbarProps) {
  const [balanceMenuOpen, setBalanceMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const balanceRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (balanceRef.current && !balanceRef.current.contains(e.target as Node)) {
        setBalanceMenuOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const rawBalance = wallet?.availableBalance ?? 0;
  const currencySymbol = getCurrencySymbol(preferredCurrency);
  const formattedBalance = formatCurrencyValue(rawBalance, preferredCurrency, exchangeRates);

  return (
    <header className="sticky top-0 z-40 w-full bg-[#0A151C]/95 backdrop-blur-xl border-b border-white/[0.06] transform-gpu will-change-transform [contain:layout_style]">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
        {/* LEFT: MATRIX SCRIPT LOGO */}
        <button
          type="button"
          onClick={() => onNavigate('home')}
          className="flex items-center cursor-pointer shrink-0 focus:outline-none transition-transform duration-150 active:scale-[0.98] transform-gpu"
          aria-label="MATRIX Home"
        >
          <MatrixLogoMark height={36} />
        </button>

        {/* CENTER: CURRENCY / BALANCE CAPSULE + WALLET ACTION */}
        <div className="relative flex items-center justify-center" ref={balanceRef}>
          <div className="inline-flex items-center rounded-full bg-[#060C10]/95 border border-white/[0.12] hover:border-white/25 p-1 pl-2.5 sm:pl-3 gap-2 shadow-inner transition-colors duration-150 transform-gpu">
            <button
              type="button"
              onClick={() => {
                setBalanceMenuOpen((v) => !v);
                setProfileMenuOpen(false);
              }}
              aria-expanded={balanceMenuOpen}
              className="inline-flex items-center gap-2 text-left cursor-pointer focus:outline-none"
            >
              {/* Circular orange coin emblem */}
              <span
                className="w-5 h-5 rounded-full bg-[#F79621] text-white flex items-center justify-center text-[11px] font-bold shrink-0 shadow-sm"
                aria-hidden="true"
              >
                {currencySymbol.slice(0, 1)}
              </span>

              <span className="text-sm font-semibold text-white tabular-nums whitespace-nowrap">
                {currencySymbol}
                {formattedBalance}
              </span>

              <ChevronDown
                size={15}
                className={`text-[#D0D8DD] transition-transform duration-150 transform-gpu shrink-0 ${
                  balanceMenuOpen ? 'rotate-180 text-white' : ''
                }`}
              />
            </button>

            {/* Circular Blue Wallet Action Button */}
            <button
              type="button"
              onClick={() => {
                setBalanceMenuOpen(false);
                onNavigate('wallet');
              }}
              aria-label="Open Wallet"
              title="Open Wallet & Cash Gateways"
              className="w-8 h-8 rounded-full bg-[#1475E1] hover:bg-[#1982F5] active:scale-95 text-white flex items-center justify-center shrink-0 transition-[background-color,transform] duration-150 transform-gpu cursor-pointer shadow-sm"
            >
              <Wallet size={15} />
            </button>
          </div>

          {/* Currency & Margin Mode Dropdown */}
          {balanceMenuOpen && (
            <div className="absolute top-full mt-2 w-64 rounded-2xl bg-[#0F212E]/98 backdrop-blur-xl border border-white/10 p-3.5 shadow-2xl z-50 space-y-3 transform-gpu origin-top matrix-dropdown-enter">
              <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>MARGIN MODE</span>
                <div className="inline-flex rounded-lg border border-white/10 bg-[#07131B] p-0.5">
                  <button
                    type="button"
                    onClick={() => onSwitchMode('demo')}
                    className={`px-2 py-0.5 rounded text-[10px] cursor-pointer transition-colors duration-150 ${
                      tradingMode === 'demo' ? 'bg-emerald-500/20 text-emerald-300' : 'text-slate-400'
                    }`}
                  >
                    Demo
                  </button>
                  <button
                    type="button"
                    onClick={() => onSwitchMode('production')}
                    className={`px-2 py-0.5 rounded text-[10px] cursor-pointer transition-colors duration-150 ${
                      tradingMode === 'production' ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400'
                    }`}
                  >
                    Prod
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400">
                  Display Currency
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {TOP_BAR_CURRENCIES.map((code) => {
                    const info = SUPPORTED_CURRENCIES[code];
                    const active = preferredCurrency === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => {
                          onSelectCurrency(code);
                          setBalanceMenuOpen(false);
                        }}
                        className={`px-2 py-1.5 rounded-lg text-[11px] font-mono border cursor-pointer transition-colors duration-150 ${
                          active
                            ? 'bg-[#1475E1]/20 border-[#1475E1] text-white'
                            : 'bg-[#07131B] border-white/10 text-slate-300 hover:text-white hover:border-white/25'
                        }`}
                      >
                        {info?.symbol || ''} {code}
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setBalanceMenuOpen(false);
                  onNavigate('wallet');
                }}
                className="w-full bg-[#1475E1] hover:bg-[#1982F5] active:scale-[0.98] text-white font-semibold h-9 rounded-xl text-xs cursor-pointer transition-[background-color,transform] duration-150 transform-gpu"
              >
                Deposit / Withdraw
              </button>
            </div>
          )}
        </div>

        {/* RIGHT: NOTIFICATION BELL + PROFILE ICON */}
        <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0" ref={profileRef}>
          <button
            type="button"
            onClick={() => {
              setProfileMenuOpen(false);
              onOpenNotifications();
            }}
            className="relative h-9 w-9 rounded-xl hover:bg-white/[0.06] active:scale-95 flex items-center justify-center text-[#D0D8DD] hover:text-white cursor-pointer transition-[background-color,color,transform] duration-150 transform-gpu"
            aria-label="Notifications"
          >
            <Bell size={19} fill="currentColor" />
            {unreadNotifications > 0 && (
              <span className="absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-[#1475E1] text-white text-[9px] font-mono font-bold flex items-center justify-center tabular-nums">
                {unreadNotifications}
              </span>
            )}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setProfileMenuOpen((v) => !v);
                setBalanceMenuOpen(false);
              }}
              aria-expanded={profileMenuOpen}
              aria-label="Account & Menu"
              className={`relative h-9 w-9 rounded-xl hover:bg-white/[0.06] active:scale-95 flex items-center justify-center cursor-pointer transition-[background-color,color,transform] duration-150 transform-gpu ${
                currentPage === 'account' ? 'text-white' : 'text-[#D0D8DD] hover:text-white'
              }`}
            >
              <User size={19} fill="currentColor" />
              {currentUser && (
                <span
                  className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-[#0A151C]"
                  aria-hidden="true"
                />
              )}
            </button>

            {profileMenuOpen && (
              <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-[#0F212E]/98 backdrop-blur-xl border border-white/10 p-1.5 shadow-2xl z-50 transform-gpu origin-top-right matrix-dropdown-enter">
                <div className="px-3 py-2 border-b border-white/10 mb-1">
                  {currentUser ? (
                    <>
                      <div className="text-xs font-semibold text-white truncate">
                        {currentUser.displayName}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400 truncate">
                        {currentUser.email}
                      </div>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onOpenConnectModal();
                      }}
                      className="w-full bg-[#1475E1] hover:bg-[#1982F5] active:scale-[0.98] text-white font-semibold h-8 rounded-lg text-xs cursor-pointer transition-[background-color,transform] duration-150 transform-gpu"
                    >
                      Sign In / Connect Wallet
                    </button>
                  )}
                </div>

                {[
                  { id: 'markets' as MatrixNavPage, label: 'All Markets', icon: Compass },
                  { id: 'trade' as MatrixNavPage, label: 'Trade Terminal', icon: CandlestickChart },
                  { id: 'history' as MatrixNavPage, label: 'Trade History', icon: History },
                  { id: 'portfolio' as MatrixNavPage, label: 'Portfolio & Ledger', icon: BarChart3 },
                  { id: 'analytics' as MatrixNavPage, label: 'Analytics', icon: BarChart3 },
                  { id: 'leaderboard' as MatrixNavPage, label: 'Leaderboard', icon: Trophy },
                  { id: 'watchlist' as MatrixNavPage, label: 'Watchlist', icon: Bookmark },
                  { id: 'wallet' as MatrixNavPage, label: 'Wallet & Cash', icon: Wallet },
                  { id: 'account' as MatrixNavPage, label: 'Profile & KYC', icon: UserCheck },
                  ...(isAdmin
                    ? [{ id: 'admin' as MatrixNavPage, label: 'Admin Console', icon: Shield }]
                    : []),
                  { id: 'help' as MatrixNavPage, label: 'Help & Support', icon: HelpCircle },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        onNavigate(item.id);
                        setProfileMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs cursor-pointer text-left transition-colors duration-150 ${
                        currentPage === item.id
                          ? 'bg-white/10 text-white'
                          : 'text-slate-300 hover:text-white hover:bg-white/[0.06]'
                      }`}
                    >
                      <Icon size={14} className="text-[#1475E1] shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}

                {currentUser && (
                  <>
                    <div className="my-1 border-t border-white/10" />
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs text-rose-300 hover:bg-rose-500/10 cursor-pointer text-left transition-colors duration-150"
                    >
                      <LogOut size={14} />
                      <span>Sign Out</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
