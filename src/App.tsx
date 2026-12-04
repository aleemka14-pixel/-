import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowUpRight, CheckCircle2, Megaphone, Search, Sparkles, X } from 'lucide-react';
import {
  DEFAULT_RATES,
  fetchExchangeRates,
  getCachedRates,
  setCachedRates,
} from './lib/currency';
import { matrixApi, setMatrixSessionToken } from './lib/matrix-api';
import { isSupabaseConfigured, supabaseClient } from './lib/supabase';
import { matrixDataService, type PlatformStats } from './services/matrix-data-service';
import { useMatrixRealtime } from './lib/useMatrixRealtime';
import type { AppState, Player } from './types';
import type {
  ComplianceProfile,
  LedgerEntry,
  MatrixMarket,
  MatrixNotification,
  MatrixOrder,
  MatrixPosition,
  MatrixTrade,
  MatrixUser,
  MatrixWallet,
  TradingMode,
} from './types/matrix';
import { Navbar, type MatrixNavPage } from './components/matrix/Navbar';
import { CategorySliderBar } from './components/matrix/CategorySliderBar';
import { BottomNav } from './components/matrix/BottomNav';
import { HeroSection } from './components/matrix/HeroSection';
import { PlatformStatsAndAdvantages } from './components/matrix/PlatformStatsAndAdvantages';
import {
  TrendingMarketsSection,
  type MarketSortOption,
} from './components/matrix/TrendingMarketsSection';
import { AnalyticsView } from './components/matrix/AnalyticsView';
import { HomepageLowerSections } from './components/matrix/HomepageLowerSections';
import { MarketDetailView } from './components/matrix/MarketDetailView';
import { TradesView } from './components/matrix/TradesView';
import { HistoryView } from './components/matrix/HistoryView';
import { PortfolioView } from './components/matrix/PortfolioView';
import { AuthProfileView } from './components/matrix/AuthProfileView';
import { AdminConsoleView } from './components/matrix/AdminConsoleView';
import { NotificationsDrawer } from './components/matrix/NotificationsDrawer';
import { HelpSupportView } from './components/matrix/HelpSupportView';
import { RedesignedWalletView } from './components/RedesignedWalletView';
import { LeaderboardView } from './components/LeaderboardView';
import { MatrixBackground } from './components/MatrixBackground';

// ============================================================================
// EXPORTED VIP LEVEL HELPER (Preserved for AdminActiveUsersView compatibility)
// ============================================================================
const METALS = ['Bronze', 'Silver', 'Gold', 'Platinum', 'Diamond', 'Conqueror'];

function getRomanNumeral(num: number): string {
  const roman: Record<number, string> = { 1: 'I', 2: 'II', 3: 'III', 4: 'IV' };
  return roman[num] || String(num);
}

export function getVIPLevel(totalWagered: number = 0) {
  const step = 1000;
  const totalLevels = METALS.length * 4;
  let levelIndex = Math.floor(totalWagered / step);
  if (levelIndex >= totalLevels) levelIndex = totalLevels - 1;

  const metalIndex = Math.floor(levelIndex / 4);
  const metal = METALS[metalIndex];
  const levelNum = 4 - (levelIndex % 4);
  const label = `${metal} ${getRomanNumeral(levelNum)}`;

  let color = 'text-amber-500';
  let badgeBg = 'bg-amber-500/10';
  let badgeBorder = 'border-amber-500/20';
  let iconColor = 'text-amber-500';
  let cardBg = 'from-amber-500/5 via-transparent to-transparent';
  let cardBorder = 'hover:border-amber-500/20';

  if (metal === 'Silver') {
    color = 'text-slate-300';
    badgeBg = 'bg-slate-300/10';
    badgeBorder = 'border-slate-300/20';
    iconColor = 'text-slate-300';
    cardBg = 'from-slate-400/5 via-transparent to-transparent';
    cardBorder = 'hover:border-slate-400/20';
  } else if (metal === 'Gold') {
    color = 'text-yellow-400';
    badgeBg = 'bg-yellow-400/10';
    badgeBorder = 'border-yellow-400/20';
    iconColor = 'text-yellow-400';
    cardBg = 'from-yellow-400/5 via-transparent to-transparent';
    cardBorder = 'hover:border-yellow-400/20';
  } else if (metal === 'Platinum') {
    color = 'text-cyan-400';
    badgeBg = 'bg-cyan-400/10';
    badgeBorder = 'border-cyan-400/20';
    iconColor = 'text-cyan-400';
    cardBg = 'from-cyan-400/5 via-transparent to-transparent';
    cardBorder = 'hover:border-cyan-400/20';
  } else if (metal === 'Diamond') {
    color = 'text-blue-400';
    badgeBg = 'bg-blue-400/10';
    badgeBorder = 'border-blue-400/20';
    iconColor = 'text-blue-400';
    cardBg = 'from-blue-400/5 via-transparent to-transparent';
    cardBorder = 'hover:border-blue-400/20';
  } else if (metal === 'Conqueror') {
    color = 'text-rose-500';
    badgeBg = 'bg-rose-500/10';
    badgeBorder = 'border-rose-500/20';
    iconColor = 'text-rose-500';
    cardBg = 'from-rose-500/5 via-transparent to-transparent';
    cardBorder = 'hover:border-rose-500/20';
  }

  const isMaxLevel = levelIndex === totalLevels - 1;
  const currentLevelMin = levelIndex * step;
  const nextLevelMin = (levelIndex + 1) * step;
  const progress = isMaxLevel ? 100 : Math.min(100, Math.max(0, ((totalWagered - currentLevelMin) / step) * 100));

  return {
    metal,
    level: levelNum,
    label,
    color,
    badgeBg,
    badgeBorder,
    iconColor,
    cardBg,
    cardBorder,
    progress,
    totalWagered,
    nextLevelMin,
    isMaxLevel,
  };
}

interface ToastItem {
  id: string;
  message: string;
  type: 'success' | 'error' | 'info';
}

const ADMIN_EMAIL_ALLOWLIST = new Set(['aleemka14@gmail.com', 'futurebillionairehrx@gmail.com']);
const ADMIN_ROLES = new Set(['Super Admin', 'Admin', 'Moderator', 'Support Agent']);

export default function App() {
  // --------------------------------------------------------------------------
  // NAVIGATION & UI STATE
  // --------------------------------------------------------------------------
  const [page, setPage] = useState<MatrixNavPage>('home');
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // --------------------------------------------------------------------------
  // PREDICTION MARKET ENGINE STATE
  // --------------------------------------------------------------------------
  const [tradingMode, setTradingMode] = useState<TradingMode>('demo');
  const [markets, setMarkets] = useState<MatrixMarket[]>([]);
  const [platformStats, setPlatformStats] = useState<PlatformStats | null>(null);
  const [marketsLoading, setMarketsLoading] = useState(true);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<MarketSortOption>('trending');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedMarketId, setSelectedMarketId] = useState<string | null>(null);
  const [announcementText, setAnnouncementText] = useState<string>('');
  const [takerFeeBps, setTakerFeeBps] = useState<number>(150);

  // --------------------------------------------------------------------------
  // AUTH, PORTFOLIO & COMPLIANCE STATE
  // --------------------------------------------------------------------------
  const [matrixUser, setMatrixUser] = useState<MatrixUser | null>(null);
  const [compliance, setCompliance] = useState<ComplianceProfile | null>(null);
  const [wallet, setWallet] = useState<MatrixWallet | null>(null);
  const [portfolioSummary, setPortfolioSummary] = useState<any>(null);
  const [positions, setPositions] = useState<MatrixPosition[]>([]);
  const [orders, setOrders] = useState<MatrixOrder[]>([]);
  const [trades, setTrades] = useState<MatrixTrade[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [reconciliation, setReconciliation] = useState<any>(null);
  const [watchlistIds, setWatchlistIds] = useState<string[]>([]);
  const [notifications, setNotifications] = useState<MatrixNotification[]>([]);

  // --------------------------------------------------------------------------
  // MULTI-CURRENCY & PRESERVED WALLET VIEW BRIDGE
  // --------------------------------------------------------------------------
  const [preferredCurrency, setPreferredCurrency] = useState<string>(() => {
    return (typeof window !== 'undefined' && localStorage.getItem('preferred_currency')) || 'USD';
  });
  const [exchangeRates, setExchangeRates] = useState<Record<string, number>>(
    () => getCachedRates().rates || DEFAULT_RATES
  );
  const [walletBridgeState] = useState<AppState>({
    players: [],
    currentPlayerId: '',
    transactions: [],
    withdrawals: [],
    deposits: [],
    depositNetworks: [],
    withdrawalNetworks: [],
    winRate: 0.5,
    totalEarned: 0,
    manualMode: false,
    maxBet: 500,
    isBetLimitEnabled: true,
    maintenanceMode: false,
    isPaymentLocked: false,
  });

  const notify = useCallback((message: string, type: 'success' | 'error' | 'info' = 'info') => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const noopSound = useCallback(() => {}, []);

  useEffect(() => {
    fetchExchangeRates()
      .then((rates) => {
        setExchangeRates(rates);
        setCachedRates(rates, Date.now());
      })
      .catch(() => {});
  }, []);

  // Cmd/Ctrl + K opens global Search modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchModalOpen(true);
      } else if (e.key === 'Escape') {
        setSearchModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // --------------------------------------------------------------------------
  // LOAD MARKETS, STATS & ACCOUNT
  // --------------------------------------------------------------------------
  const loadMarketsAndStats = useCallback(async () => {
    try {
      const [mktRes, statsRes] = await Promise.all([
        matrixDataService.fetchMarkets({
          category: selectedCategory !== 'All' ? selectedCategory : undefined,
          filter: sortBy,
          search: searchQuery.trim() || undefined,
        }),
        matrixDataService.fetchStats().catch(() => null),
      ]);
      const fetched = mktRes.markets || [];
      setMarkets(fetched);
      setTakerFeeBps(mktRes.takerFeeBps ?? 150);
      setAnnouncementText(mktRes.announcementText || '');
      if (statsRes) setPlatformStats(statsRes);
      setSelectedMarketId((prev) => {
        if (prev && fetched.some((m) => m.id === prev)) return prev;
        return fetched[0]?.id || prev;
      });
    } catch (err: any) {
      notify(err?.message || 'Unable to load markets', 'error');
    } finally {
      setMarketsLoading(false);
    }
  }, [selectedCategory, sortBy, searchQuery, notify]);

  const loadAccountAndPortfolio = useCallback(async () => {
    try {
      const [meRes, portfolioRes, watchRes, notifRes] = await Promise.all([
        matrixApi.getMe(),
        matrixApi.getPortfolio(tradingMode),
        matrixApi.getWatchlist().catch(() => ({ marketIds: [] })),
        matrixApi.getNotifications().catch(() => ({ notifications: [] })),
      ]);
      setMatrixUser(meRes.user || null);
      setCompliance(meRes.compliance || null);
      setWallet(portfolioRes.wallet || null);
      setPortfolioSummary(portfolioRes.summary || null);
      setPositions(portfolioRes.positions || []);
      setOrders(portfolioRes.orders || []);
      setTrades(portfolioRes.trades || []);
      setLedger(portfolioRes.ledger || []);
      setReconciliation(portfolioRes.reconciliation || null);
      setWatchlistIds(watchRes.marketIds || []);
      setNotifications(notifRes.notifications || []);
    } catch {
      setMatrixUser(null);
      setCompliance(null);
      setWallet(null);
      setPortfolioSummary(null);
      setPositions([]);
      setOrders([]);
      setTrades([]);
      setLedger([]);
      setReconciliation(null);
    }
  }, [tradingMode]);

  useEffect(() => {
    loadMarketsAndStats();
  }, [loadMarketsAndStats]);

  useEffect(() => {
    let active = true;

    const initSession = async () => {
      if (typeof window !== 'undefined') {
        const searchParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
        const oauthError =
          searchParams.get('error_description') ||
          searchParams.get('error') ||
          hashParams.get('error_description') ||
          hashParams.get('error');
        if (oauthError) {
          notify(oauthError.replace(/\+/g, ' '), 'error');
        }
      }

      if (isSupabaseConfigured()) {
        const session = await supabaseClient.hydrateSession();
        if (active && session) {
          await matrixDataService.syncSupabaseProfile(session);
        }
        if (typeof window !== 'undefined') {
          const url = new URL(window.location.href);
          if (
            url.searchParams.has('code') ||
            url.searchParams.has('error') ||
            url.searchParams.has('error_description') ||
            url.hash.includes('access_token=') ||
            url.hash.includes('error=')
          ) {
            window.history.replaceState({}, document.title, url.pathname);
          }
        }
      }

      if (active) {
        await loadAccountAndPortfolio();
      }
    };

    initSession();

    const unsubscribe = supabaseClient.onAuthStateChange(async (event, session) => {
      if (!active) return;
      if (session && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED')) {
        if (event === 'SIGNED_IN') {
          setMatrixSessionToken(null);
          setAuthModalOpen(false);
        }
        await matrixDataService.syncSupabaseProfile(session);
        await loadAccountAndPortfolio();
      } else if (event === 'SIGNED_OUT') {
        setMatrixSessionToken(null);
        setMatrixUser(null);
        setCompliance(null);
        setWallet(null);
        setPortfolioSummary(null);
        setPositions([]);
        setOrders([]);
        setTrades([]);
        setLedger([]);
        setReconciliation(null);
        setWatchlistIds([]);
        setNotifications([]);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadAccountAndPortfolio, notify]);

  const isAdmin = useMemo(() => {
    const email = (matrixUser?.email || '').toLowerCase();
    const roleMatch = Boolean(matrixUser?.role && ADMIN_ROLES.has(matrixUser.role));
    return roleMatch || ADMIN_EMAIL_ALLOWLIST.has(email);
  }, [matrixUser]);

  // --------------------------------------------------------------------------
  // REALTIME WEBSOCKET FEED + FALLBACK POLLING
  // --------------------------------------------------------------------------
  const activeUserId = matrixUser?.id || null;
  useMatrixRealtime({
    userId: activeUserId,
    marketId: page === 'market' || page === 'trade' ? selectedMarketId : null,
    onEvent: (evt) => {
      if (evt.type === 'market:price' && evt.data?.marketId) {
        setMarkets((prev) =>
          prev.map((m) =>
            m.id === evt.data.marketId
              ? {
                  ...m,
                  yesPrice: evt.data.yesPrice ?? m.yesPrice,
                  noPrice: evt.data.noPrice ?? m.noPrice,
                  volume24h: evt.data.volume24h ?? m.volume24h,
                  volumeTotal: evt.data.volumeTotal ?? m.volumeTotal,
                  outcomes: evt.data.outcomes || m.outcomes,
                }
              : m
          )
        );
      } else if (evt.type === 'market:status' || evt.type === 'market:trade') {
        loadMarketsAndStats();
      } else if (evt.type === 'user:order' || evt.type === 'user:position') {
        loadAccountAndPortfolio();
      } else if (evt.type === 'user:notification' && evt.data) {
        setNotifications((prev) => [evt.data, ...prev]);
        notify(evt.data.title || evt.data.message, evt.data.type || 'info');
      } else if (evt.type === 'system:announcement' && evt.data) {
        setAnnouncementText(evt.data.enabled ? evt.data.text || '' : '');
      }
    },
    onPollFallback: () => {
      loadMarketsAndStats();
      if (activeUserId) loadAccountAndPortfolio();
    },
  });

  // --------------------------------------------------------------------------
  // ACTIONS & ROUTING
  // --------------------------------------------------------------------------
  const selectedMarket = useMemo(
    () => markets.find((m) => m.id === selectedMarketId) || markets[0] || null,
    [markets, selectedMarketId]
  );

  const handleNavigate = (target: MatrixNavPage) => {
    setSearchModalOpen(false);
    if (target === 'trade' && !selectedMarketId && markets[0]) {
      setSelectedMarketId(markets[0].id);
    }
    setPage(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openMarketDetail = (market: MatrixMarket) => {
    setSearchModalOpen(false);
    setSelectedMarketId(market.id);
    setPage('market');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSwitchMode = (nextMode: TradingMode) => {
    if (nextMode === 'production' && compliance?.kycStatus !== 'verified') {
      notify(
        'Production mode active. Complete KYC verification inside Account & Compliance before placing real-money orders.',
        'info'
      );
    }
    setTradingMode(nextMode);
  };

  const handleToggleWatchlist = async (marketId: string) => {
    if (!activeUserId) {
      setAuthModalOpen(true);
      notify('Connect or sign in to save markets to your watchlist.', 'info');
      return;
    }
    try {
      const res = await matrixApi.toggleWatchlist(marketId);
      setWatchlistIds(res.marketIds || []);
    } catch (err: any) {
      notify(err.message || 'Could not update watchlist.', 'error');
    }
  };

  const activateDemoAccount = async () => {
    if (activeUserId) return;
    const demoEmail = `trader_${Math.floor(1000 + Math.random() * 9000)}@matrix.demo`;
    const res = await matrixApi.register({
      email: demoEmail,
      password: 'MatrixDemo2026!',
      displayName: `Trader ${demoEmail.slice(7, 11)}`,
    });
    if (res.token) {
      setMatrixSessionToken(res.token);
      await loadAccountAndPortfolio();
      await loadMarketsAndStats();
      notify('Sandbox wallet activated with $2,500.00 Demo Margin.', 'success');
    }
  };

  const handleHeroQuickTrade = async ({
    market,
    outcomeId,
    shares,
  }: {
    market: MatrixMarket;
    outcomeId: string;
    shares: number;
  }) => {
    try {
      if (!activeUserId) {
        await activateDemoAccount();
      }
      const idempotencyKey =
        typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `hero_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const res = await matrixApi.placeOrder({
        marketId: market.id,
        outcomeId,
        action: 'BUY',
        orderType: 'MARKET',
        shares,
        mode: tradingMode,
        idempotencyKey,
      });
      const ord = res.order as MatrixOrder;
      notify(
        `Filled ${ord.action} ${ord.filledShares} ${ord.side} shares @ ${ord.avgFillPrice}¢`,
        'success'
      );
      await Promise.all([loadMarketsAndStats(), loadAccountAndPortfolio()]);
    } catch (err: any) {
      notify(err?.message || 'Unable to execute trade.', 'error');
    }
  };

  const handleLogout = async () => {
    await matrixDataService.signOutAll();
    setMatrixUser(null);
    setCompliance(null);
    setWallet(null);
    setPortfolioSummary(null);
    setPositions([]);
    setOrders([]);
    setTrades([]);
    setLedger([]);
    setReconciliation(null);
    setWatchlistIds([]);
    setNotifications([]);
    notify('Signed out securely.', 'info');
  };

  const handleSelectCurrency = (newCurrency: string) => {
    setPreferredCurrency(newCurrency);
    localStorage.setItem('preferred_currency', newCurrency);
  };

  const currentLegacyPlayer: Player = useMemo(
    () => ({
      id: matrixUser?.id || 'guest',
      name: matrixUser?.displayName || 'Matrix Trader',
      email: matrixUser?.email || '',
      balance: wallet?.availableBalance ?? 0,
      walletBalance: wallet?.availableBalance ?? 0,
      override: 'none',
      referralCode: '',
      referralCount: 0,
    }),
    [matrixUser, wallet]
  );

  const handleWithdraw = async (
    amountUsd: number,
    networkId: string,
    walletAddress: string,
    _feeUsd: number,
    prefCurrency?: string,
    exRate?: number,
    prefAmount?: number
  ) => {
    const response = await fetch('/api/create-withdrawal', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        userId: matrixUser?.id || 'guest',
        amount: amountUsd,
        network: networkId,
        withdrawalAddress: walletAddress,
        preferredCurrency: prefCurrency || preferredCurrency,
        exchangeRate: exRate,
        preferredAmount: prefAmount,
        settlementCurrency: 'USDT',
      }),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data?.success) {
      throw new Error(data?.error || 'Live withdrawals require verified production gateway credentials.');
    }
    notify('Withdrawal request submitted securely.', 'success');
  };

  const scrollToMarketsHub = () => {
    if (page !== 'home') {
      setPage('markets');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    document.getElementById('markets-hub')?.scrollIntoView({ behavior: 'smooth' });
  };

  const handleSelectSliderItem = (itemId: string) => {
    if (itemId === 'Trending') {
      setSelectedCategory('All');
      setSortBy('trending');
    } else {
      setSelectedCategory(itemId);
    }

    if (page === 'home') {
      setTimeout(() => {
        document.getElementById('markets-hub')?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else if (page !== 'markets') {
      setPage('markets');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const displayedWatchlistMarkets = useMemo(
    () => markets.filter((m) => watchlistIds.includes(m.id)),
    [markets, watchlistIds]
  );

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  return (
    <div className="relative min-h-screen flex flex-col bg-[#030805] text-white selection:bg-[#39FF79] selection:text-[#030805]">
      <MatrixBackground />

      <div className="relative z-10 min-h-screen flex flex-col">
        <Navbar
          currentPage={page}
          onNavigate={handleNavigate}
          unreadNotifications={unreadNotifications}
          onOpenNotifications={() => setNotificationsOpen(true)}
          currentUser={matrixUser}
          wallet={wallet}
          tradingMode={tradingMode}
          onSwitchMode={handleSwitchMode}
          preferredCurrency={preferredCurrency}
          exchangeRates={exchangeRates}
          onSelectCurrency={handleSelectCurrency}
          isAdmin={isAdmin}
          onOpenConnectModal={() => setAuthModalOpen(true)}
          onLogout={handleLogout}
        />

        <CategorySliderBar
          selectedCategory={selectedCategory}
          sortBy={sortBy}
          onSelectSliderItem={handleSelectSliderItem}
        />

        {/* OPTIONAL ADMIN ANNOUNCEMENT BANNER */}
        {announcementText && (
          <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-3">
            <div className="matrix-glass rounded-xl border border-[rgba(57,255,121,0.3)] px-4 py-2.5 flex items-center gap-2.5 text-xs text-[#8BFFAA]">
              <Megaphone size={14} className="text-[#39FF79] shrink-0" />
              <span>{announcementText}</span>
            </div>
          </div>
        )}

        <main className="flex-1 pb-24">
          <div key={page} className="matrix-page-enter">
        {/* 1. HOMEPAGE */}
        {page === 'home' && (
          <>
            <HeroSection
              markets={markets}
              tradingMode={tradingMode}
              isAuthenticated={Boolean(activeUserId)}
              onExploreMarkets={scrollToMarketsHub}
              onOpenMarketDetail={openMarketDetail}
              onQuickTrade={handleHeroQuickTrade}
              onActivateDemoAccount={activateDemoAccount}
            />

            <PlatformStatsAndAdvantages stats={platformStats} />

            <TrendingMarketsSection
              markets={markets}
              loading={marketsLoading}
              selectedCategory={selectedCategory}
              onSelectCategory={setSelectedCategory}
              sortBy={sortBy}
              onSelectSort={setSortBy}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              watchlistIds={watchlistIds}
              onToggleWatchlist={handleToggleWatchlist}
              onOpenMarket={openMarketDetail}
              onViewAllMarkets={() => handleNavigate('markets')}
              showAllMode={false}
            />

            <HomepageLowerSections
              markets={markets}
              isAuthenticated={Boolean(activeUserId)}
              onSelectCategoryAndScroll={(cat) => {
                setSelectedCategory(cat);
                scrollToMarketsHub();
              }}
              onOpenConnectModal={() => setAuthModalOpen(true)}
              onNavigate={handleNavigate}
              analyticsSlot={
                <AnalyticsView
                  markets={markets}
                  onOpenMarket={openMarketDetail}
                  embedded
                  onOpenFullAnalytics={() => handleNavigate('analytics')}
                />
              }
            />
          </>
        )}

        {/* 2. ALL MARKETS */}
        {page === 'markets' && (
          <TrendingMarketsSection
            markets={markets}
            loading={marketsLoading}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            sortBy={sortBy}
            onSelectSort={setSortBy}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            watchlistIds={watchlistIds}
            onToggleWatchlist={handleToggleWatchlist}
            onOpenMarket={openMarketDetail}
            onViewAllMarkets={() => {}}
            showAllMode
          />
        )}

        {/* 3. WATCHLIST */}
        {page === 'watchlist' && (
          <TrendingMarketsSection
            markets={displayedWatchlistMarkets}
            loading={marketsLoading}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            sortBy={sortBy}
            onSelectSort={setSortBy}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            watchlistIds={watchlistIds}
            onToggleWatchlist={handleToggleWatchlist}
            onOpenMarket={openMarketDetail}
            onViewAllMarkets={() => handleNavigate('markets')}
            showAllMode
          />
        )}

        {/* 4. TRADES HUB (OPEN POSITIONS & ACTIVE TRADES) */}
        {page === 'trade' && (
          <TradesView
            tradingMode={tradingMode}
            wallet={wallet}
            positions={positions}
            orders={orders}
            markets={markets}
            isAuthenticated={Boolean(activeUserId)}
            onSelectMarket={openMarketDetail}
            onOpenPortfolio={() => handleNavigate('portfolio')}
            onExploreMarkets={() => handleNavigate('markets')}
            onRequireAuth={() => setAuthModalOpen(true)}
            onActivateDemoAccount={activateDemoAccount}
            onRefresh={loadAccountAndPortfolio}
            onNotify={notify}
          />
        )}

        {/* 4B. TRADE HISTORY */}
        {page === 'history' && (
          <HistoryView
            tradingMode={tradingMode}
            trades={trades}
            markets={markets}
            isAuthenticated={Boolean(activeUserId)}
            onSelectMarket={openMarketDetail}
            onSelectMarketId={(id) => {
              setSelectedMarketId(id);
              handleNavigate('market');
            }}
            onExploreMarkets={() => handleNavigate('markets')}
            onOpenTrades={() => handleNavigate('trade')}
            onRequireAuth={() => setAuthModalOpen(true)}
            onActivateDemoAccount={activateDemoAccount}
          />
        )}

        {/* 5. MARKET DETAIL TERMINAL */}
        {page === 'market' && (selectedMarketId || selectedMarket) && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <MarketDetailView
              marketId={(selectedMarketId || selectedMarket?.id)!}
              initialMarket={selectedMarket || undefined}
              tradingMode={tradingMode}
              wallet={wallet}
              positions={positions}
              isWatchlisted={watchlistIds.includes((selectedMarketId || selectedMarket?.id)!)}
              isAuthenticated={Boolean(activeUserId)}
              takerFeeBps={takerFeeBps}
              onBack={() => handleNavigate('markets')}
              onToggleWatchlist={handleToggleWatchlist}
              onRequireAuth={() => setAuthModalOpen(true)}
              onOrderSuccess={() => {
                loadMarketsAndStats();
                loadAccountAndPortfolio();
              }}
              onSelectMarket={(id) => {
                setSelectedMarketId(id);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onExploreMarkets={() => handleNavigate('markets')}
              onNotify={notify}
            />
          </div>
        )}

        {/* 5. PORTFOLIO & LEDGER */}
        {page === 'portfolio' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <PortfolioView
              tradingMode={tradingMode}
              wallet={wallet}
              summary={portfolioSummary}
              positions={positions}
              orders={orders}
              trades={trades}
              ledger={ledger}
              reconciliation={reconciliation}
              onSelectMarket={(id) => {
                setSelectedMarketId(id);
                setPage('market');
              }}
              onRefresh={loadAccountAndPortfolio}
              onNotify={notify}
            />
          </div>
        )}

        {/* 6. ANALYTICS WORKSPACE */}
        {page === 'analytics' && (
          <AnalyticsView markets={markets} onOpenMarket={openMarketDetail} />
        )}

        {/* 7. TRADER LEADERBOARD */}
        {page === 'leaderboard' && (
          <LeaderboardView
            preferredCurrency={preferredCurrency}
            onStartTrading={() => handleNavigate('markets')}
          />
        )}

        {/* 8. WALLET & CASH GATEWAYS */}
        {page === 'wallet' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
            <div className="matrix-surface rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#39FF79]">
                  CUSTODY &amp; MARGIN SETTLEMENT
                </div>
                <div className="text-sm text-[#A6B3AA] mt-1">
                  Active Trading Margin ({tradingMode.toUpperCase()}):{' '}
                  <span className="font-mono font-bold text-white tabular-nums">
                    ${(wallet?.availableBalance ?? 0).toFixed(2)}
                  </span>
                </div>
              </div>
              {!activeUserId && (
                <button
                  onClick={() => setAuthModalOpen(true)}
                  className="matrix-btn-primary h-10 px-5 rounded-xl text-xs cursor-pointer"
                >
                  Connect Wallet / Sign In
                </button>
              )}
            </div>

            <RedesignedWalletView
              state={{
                ...walletBridgeState,
                currentPlayerId: currentLegacyPlayer.id,
                players: [currentLegacyPlayer],
              }}
              currentPlayer={currentLegacyPlayer}
              demoMode={tradingMode === 'demo'}
              preferredCurrency={preferredCurrency}
              rates={exchangeRates}
              onSelectCurrency={handleSelectCurrency}
              onDeposit={() => {}}
              onWithdraw={handleWithdraw}
              onBack={() => handleNavigate('home')}
              playSound={noopSound as any}
            />
          </div>
        )}

        {/* 9. ACCOUNT & KYC */}
        {page === 'account' && (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <AuthProfileView
              currentUser={matrixUser}
              compliance={compliance}
              onAuthUpdated={loadAccountAndPortfolio}
              onNotify={notify}
            />
          </div>
        )}

        {/* 10. ADMIN CONSOLE */}
        {page === 'admin' && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <AdminConsoleView
              deposits={walletBridgeState.deposits}
              withdrawals={walletBridgeState.withdrawals}
              depositNetworks={walletBridgeState.depositNetworks || []}
              withdrawalNetworks={walletBridgeState.withdrawalNetworks || []}
              withdrawalSettings={walletBridgeState.withdrawalSettings}
              players={walletBridgeState.players}
              transactions={walletBridgeState.transactions}
              onNotify={notify}
              onMarketsChanged={loadMarketsAndStats}
            />
          </div>
        )}

        {/* 11. HELP & GOVERNANCE */}
        {page === 'help' && (
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            <HelpSupportView />
          </div>
        )}
          </div>
        </main>

        {/* BOTTOM NAVIGATION BAR: HOME -> TRADES -> HISTORY -> PROFILE */}
        <BottomNav currentPage={page} onNavigate={handleNavigate} />

        {/* GLOBAL SEARCH MODAL */}
        {searchModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-start justify-center bg-black/80 backdrop-blur-md p-4 pt-16 sm:pt-24"
            onClick={() => setSearchModalOpen(false)}
          >
            <div
              className="w-full max-w-xl rounded-3xl matrix-surface-elevated p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-2.5 border-b border-[rgba(80,255,130,0.16)] pb-3">
                <Search size={18} className="text-[#39FF79] shrink-0" />
                <input
                  autoFocus
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search prediction markets by event, crypto, rates..."
                  className="flex-1 bg-transparent text-sm text-white placeholder-[#A6B3AA]/70 focus:outline-none"
                />
                <button
                  onClick={() => setSearchModalOpen(false)}
                  className="p-1.5 rounded-lg text-[#A6B3AA] hover:text-white hover:bg-white/[0.06] cursor-pointer transition-colors"
                  aria-label="Close search"
                >
                  <X size={16} />
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {['All', 'Crypto', 'Finance', 'Technology', 'Politics', 'Sports'].map((cat) => (
                  <button
                    key={cat}
                    onClick={() => setSelectedCategory(cat)}
                    className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer transition-colors ${
                      selectedCategory === cat
                        ? 'bg-[#174D2C]/80 text-[#39FF79] border border-[rgba(57,255,121,0.35)]'
                        : 'bg-[#050C08] text-[#A6B3AA] border border-[rgba(80,255,130,0.12)] hover:text-white'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="max-h-72 overflow-y-auto divide-y divide-[rgba(80,255,130,0.08)]">
                {markets.slice(0, 8).map((m) => (
                  <button
                    key={m.id}
                    onClick={() => openMarketDetail(m)}
                    className="w-full py-3 px-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#174D2C]/25 rounded-xl cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">{m.title}</div>
                      <div className="text-[11px] font-mono text-[#A6B3AA] mt-0.5 tabular-nums">
                        {m.category} · {m.yesPrice}% YES
                      </div>
                    </div>
                    <ArrowUpRight size={15} className="text-[#39FF79] shrink-0" />
                  </button>
                ))}
                {markets.length === 0 && (
                  <div className="py-8 text-center text-xs text-[#A6B3AA]">
                    No markets matched your search.
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[rgba(80,255,130,0.12)] flex justify-end">
                <button
                  onClick={() => handleNavigate('markets')}
                  className="matrix-btn-primary h-9 px-4 rounded-xl text-xs cursor-pointer"
                >
                  Browse All Markets
                </button>
              </div>
            </div>
          </div>
        )}

        {/* NOTIFICATIONS DRAWER */}
        <NotificationsDrawer
          open={notificationsOpen}
          notifications={notifications}
          onClose={() => setNotificationsOpen(false)}
          onMarkAllRead={async () => {
            await matrixApi.markNotificationsRead().catch(() => {});
            setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
          }}
        />

        {/* CONNECT WALLET / ACCOUNT MODAL */}
        {authModalOpen && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
            onClick={() => setAuthModalOpen(false)}
          >
            <div
              className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl matrix-surface-elevated p-6"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-4">
                <div className="text-xs font-mono uppercase tracking-wider text-[#39FF79]">
                  CONNECT MATRIX WALLET
                </div>
                <button
                  onClick={() => setAuthModalOpen(false)}
                  className="p-1.5 rounded-xl hover:bg-[#174D2C]/40 text-[#A6B3AA] hover:text-white cursor-pointer transition-colors"
                  aria-label="Close wallet connect modal"
                >
                  <X size={16} />
                </button>
              </div>
              <AuthProfileView
                currentUser={matrixUser}
                compliance={compliance}
                onAuthUpdated={async () => {
                  await loadAccountAndPortfolio();
                  await loadMarketsAndStats();
                  setAuthModalOpen(false);
                }}
                onNotify={notify}
              />
            </div>
          </div>
        )}

        {/* TOAST NOTIFICATIONS */}
        <div className="fixed bottom-20 right-4 z-[60] space-y-2 max-w-sm">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`px-4 py-3 rounded-xl border text-xs shadow-2xl backdrop-blur-xl flex items-center gap-2 ${
                t.type === 'success'
                  ? 'bg-[#08150E]/95 border-[#39FF79]/45 text-[#8BFFAA]'
                  : t.type === 'error'
                  ? 'bg-[#1c0c10]/95 border-rose-500/45 text-rose-200'
                  : 'bg-[#08150E]/95 border-[rgba(80,255,130,0.28)] text-white'
              }`}
            >
              {t.type === 'success' ? (
                <CheckCircle2 size={15} className="text-[#39FF79] shrink-0" />
              ) : t.type === 'error' ? (
                <AlertTriangle size={15} className="text-rose-400 shrink-0" />
              ) : (
                <Sparkles size={15} className="text-[#39FF79] shrink-0" />
              )}
              <span>{t.message}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
