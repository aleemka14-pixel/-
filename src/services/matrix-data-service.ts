import { isSupabaseConfigured, supabaseClient, setSupabaseSession } from '../lib/supabase';
import { matrixApi, setMatrixSessionToken } from '../lib/matrix-api';
import type { MarketCategory, MatrixMarket } from '../types/matrix';

export interface PlatformStats {
  activeUsers: number;
  totalTradingVolume: number;
  volume24h: number;
  totalTrades: number;
  openMarkets: number;
  totalLiquidity: number;
  tradingMode: 'demo' | 'production';
  dataSource: 'supabase' | 'matrix_api';
}

export interface MatrixLeaderboardEntry {
  rank: number;
  id: string;
  displayName: string;
  role: string;
  equity: number;
  realizedPnl: number;
  totalVolume: number;
  tradesCount: number;
  winRate: number;
}

export const matrixDataService = {
  getBackendMode(): 'supabase' | 'matrix_api' {
    return isSupabaseConfigured() ? 'supabase' : 'matrix_api';
  },

  async fetchMarkets(params: { category?: string; filter?: string; search?: string } = {}): Promise<{
    markets: MatrixMarket[];
    categories: MarketCategory[];
    announcementText: string;
    takerFeeBps: number;
    dataSource: 'supabase' | 'matrix_api';
  }> {
    if (isSupabaseConfigured()) {
      try {
        const rows = await supabaseClient.select<any>('markets', {
          select: '*,market_outcomes(*)',
          order: 'trending_score.desc',
        });
        if (Array.isArray(rows) && rows.length > 0) {
          const mapped: MatrixMarket[] = rows.map((r) => ({
            id: r.id,
            title: r.title,
            subtitle: r.subtitle || '',
            description: r.description || '',
            category: r.category,
            format: r.format || 'binary',
            executionModel: 'native',
            providerId: 'matrix_native',
            status: r.status || 'Open',
            featured: Boolean(r.featured),
            trendingScore: Number(r.trending_score || 50),
            yesPrice: Number(r.yes_price || 50),
            noPrice: Number(r.no_price || 50),
            change24h: Number(r.change_24h || 0),
            volumeTotal: Number(r.volume_total || 0),
            volume24h: Number(r.volume_24h || 0),
            liquidity: Number(r.liquidity || 0),
            openInterest: Number(r.open_interest || 0),
            closesAt: new Date(r.closes_at).getTime(),
            resolutionDate: new Date(r.resolution_date).getTime(),
            resolutionRules: r.resolution_rules || '',
            resolutionSource: r.resolution_source || 'Matrix Desk',
            creatorId: 'system_matrix',
            creatorName: 'Matrix Markets Desk',
            winningOutcomeId: r.winning_outcome_id || null,
            outcomes: Array.isArray(r.market_outcomes) && r.market_outcomes.length > 0
              ? r.market_outcomes.map((o: any) => ({
                  id: o.id,
                  label: o.label,
                  price: Number(o.price || 50),
                  liquidity: Number(o.liquidity || 0),
                }))
              : [
                  { id: 'yes', label: 'YES', price: Number(r.yes_price || 50), liquidity: Number(r.liquidity || 0) / 2 },
                  { id: 'no', label: 'NO', price: Number(r.no_price || 50), liquidity: Number(r.liquidity || 0) / 2 },
                ],
            createdAt: new Date(r.created_at).getTime(),
            updatedAt: new Date(r.updated_at).getTime(),
          }));

          const filtered = mapped.filter((m) => {
            if (params.category && params.category !== 'All' && params.category !== 'Trending') {
              const cat = params.category.toLowerCase();
              const mCat = m.category.toLowerCase();
              if (cat === 'finance') {
                if (!['finance', 'economics', 'business'].includes(mCat)) return false;
              } else if (cat === 'world events') {
                if (!['world events', 'world'].includes(mCat)) return false;
              } else if (cat === 'elections') {
                const text = `${m.title} ${m.subtitle}`.toLowerCase();
                if (mCat !== 'elections' && !text.includes('election') && !text.includes('electoral')) {
                  return false;
                }
              } else if (cat === 'culture') {
                if (!['culture', 'entertainment'].includes(mCat)) return false;
              } else if (mCat !== cat) {
                return false;
              }
            }
            if (params.search && params.search.trim()) {
              const q = params.search.toLowerCase();
              return m.title.toLowerCase().includes(q) || m.category.toLowerCase().includes(q) || m.subtitle.toLowerCase().includes(q);
            }
            return true;
          });

          return {
            markets: filtered,
            categories: [],
            announcementText: '',
            takerFeeBps: 150,
            dataSource: 'supabase',
          };
        }
      } catch {
        // Fall through to authoritative Matrix API when Supabase table is unseeded
      }
    }

    const res = await matrixApi.getMarkets(params);
    return {
      markets: res.markets || [],
      categories: res.categories || [],
      announcementText: res.systemSettings?.announcementText || '',
      takerFeeBps: res.systemSettings?.takerFeeBps ?? 150,
      dataSource: 'matrix_api',
    };
  },

  async fetchStats(): Promise<PlatformStats> {
    const res = await matrixApi.getStats();
    return {
      activeUsers: Number(res.stats?.activeUsers || 0),
      totalTradingVolume: Number(res.stats?.totalTradingVolume || 0),
      volume24h: Number(res.stats?.volume24h || 0),
      totalTrades: Number(res.stats?.totalTrades || 0),
      openMarkets: Number(res.stats?.openMarkets || 0),
      totalLiquidity: Number(res.stats?.totalLiquidity || 0),
      tradingMode: res.stats?.tradingMode === 'production' ? 'production' : 'demo',
      dataSource: isSupabaseConfigured() ? 'supabase' : 'matrix_api',
    };
  },

  async fetchLeaderboard(): Promise<MatrixLeaderboardEntry[]> {
    const res = await matrixApi.getLeaderboard();
    return res.leaderboard || [];
  },

  syncSupabaseProfile: (() => {
    const inFlight = new Map<string, Promise<any>>();
    return async function syncSupabaseProfile(session: { user?: { id: string } } | null) {
      if (!isSupabaseConfigured() || !session?.user?.id) return null;
      const uid = session.user.id;
      const existing = inFlight.get(uid);
      if (existing) return existing;
      const task = (async () => {
        try {
          return await supabaseClient.ensureProfile(session as any);
        } catch {
          return null;
        } finally {
          inFlight.delete(uid);
        }
      })();
      inFlight.set(uid, task);
      return task;
    };
  })(),

  async signOutAll(): Promise<void> {
    await matrixApi.logout().catch(() => {});
    setMatrixSessionToken(null);
    await supabaseClient.signOut().catch(() => {});
    setSupabaseSession(null);
  },
};
