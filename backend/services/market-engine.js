import crypto from 'node:crypto';
import { matrixStore, storeMutex } from '../database/matrix-store.js';
import { doubleEntryLedger } from './double-entry-ledger.js';

export const MARKET_STATUSES = [
  'Draft',
  'Pending Approval',
  'Open',
  'Paused',
  'Closed',
  'Under Resolution',
  'Resolved',
  'Cancelled',
];

const VALID_TRANSITIONS = {
  Draft: ['Pending Approval', 'Open', 'Cancelled'],
  'Pending Approval': ['Open', 'Draft', 'Cancelled'],
  Open: ['Paused', 'Closed', 'Under Resolution', 'Cancelled'],
  Paused: ['Open', 'Closed', 'Under Resolution', 'Cancelled'],
  Closed: ['Under Resolution', 'Open', 'Cancelled'],
  'Under Resolution': ['Resolved', 'Open', 'Cancelled'],
  Resolved: [],
  Cancelled: [],
};

function generatePriceSeries(baseYes, points = 32, volatility = 2.4) {
  const now = Date.now();
  const series = [];
  let current = Math.max(5, Math.min(95, baseYes - (Math.random() - 0.5) * 14));
  for (let i = points - 1; i >= 0; i--) {
    const t = now - i * 3600 * 1000;
    if (i === 0) {
      current = baseYes;
    } else {
      const drift = (baseYes - current) * 0.16;
      const shock = (Math.random() - 0.5) * volatility;
      current = Math.max(2, Math.min(98, Math.round((current + drift + shock) * 10) / 10));
    }
    series.push({
      t,
      label: new Date(t).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
      yes: Math.round(current),
      no: Math.round(100 - current),
      volume: Math.round(18000 + Math.random() * 64000),
    });
  }
  return series;
}

const SEED_MARKETS = [
  {
    id: 'mkt_btc_150k_2026',
    title: 'Will Bitcoin trade above $150,000 before December 31, 2026?',
    subtitle: 'Spot BTC / USD benchmark index',
    description:
      'Resolves YES if the daily settlement index across major spot exchanges records a print at or above $150,000.00 USD before 23:59:59 UTC on December 31, 2026.',
    category: 'Crypto',
    format: 'binary',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: true,
    trendingScore: 98,
    yesPrice: 64,
    noPrice: 36,
    change24h: 4.8,
    volumeTotal: 2840000,
    volume24h: 412500,
    liquidity: 420000,
    openInterest: 915000,
    closesAt: new Date('2026-12-31T23:59:59Z').getTime(),
    resolutionDate: new Date('2027-01-01T12:00:00Z').getTime(),
    resolutionRules:
      'Resolution uses the composite hourly VWAP across three Tier-1 regulated spot venues. Intra-minute wicks that fail to hold a 5-minute TWAP do not trigger settlement.',
    resolutionSource: 'Composite Institutional Spot Index',
    creatorId: 'system_matrix',
    creatorName: 'Matrix Markets Desk',
    outcomes: [
      { id: 'yes', label: 'YES', price: 64, liquidity: 210000 },
      { id: 'no', label: 'NO', price: 36, liquidity: 210000 },
    ],
  },
  {
    id: 'mkt_fed_rate_dec',
    title: 'Will the Federal Reserve cut its target rate by at least 25 bps in December?',
    subtitle: 'FOMC Policy Decision · December Meeting',
    description:
      'Resolves YES if the Federal Open Market Committee announces a reduction of 25 basis points or more to the federal funds target range following its December meeting.',
    category: 'Economics',
    format: 'binary',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: true,
    trendingScore: 95,
    yesPrice: 72,
    noPrice: 28,
    change24h: 2.1,
    volumeTotal: 1920000,
    volume24h: 298000,
    liquidity: 310000,
    openInterest: 680000,
    closesAt: new Date('2026-12-18T19:00:00Z').getTime(),
    resolutionDate: new Date('2026-12-18T20:00:00Z').getTime(),
    resolutionRules:
      'Settled strictly on the official FOMC press release published by the Board of Governors of the Federal Reserve System.',
    resolutionSource: 'Federal Reserve Official Release',
    creatorId: 'system_matrix',
    creatorName: 'Matrix Macro Desk',
    outcomes: [
      { id: 'yes', label: 'YES', price: 72, liquidity: 155000 },
      { id: 'no', label: 'NO', price: 28, liquidity: 155000 },
    ],
  },
  {
    id: 'mkt_next_us_election_party',
    title: 'Which party will win the 2028 US Presidential Election?',
    subtitle: 'Multi-outcome · Electoral College',
    description:
      'Multi-option market covering the winning party ticket certified by the US Congress following the 2028 general election.',
    category: 'Politics',
    format: 'multi',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: true,
    trendingScore: 93,
    yesPrice: 49,
    noPrice: 51,
    change24h: -1.4,
    volumeTotal: 8750000,
    volume24h: 540000,
    liquidity: 980000,
    openInterest: 2450000,
    closesAt: new Date('2028-11-07T23:59:00Z').getTime(),
    resolutionDate: new Date('2028-11-15T12:00:00Z').getTime(),
    resolutionRules:
      'Settles to the party whose presidential nominee secures 270+ certified Electoral College votes.',
    resolutionSource: 'Associated Press & US National Archives Certification',
    creatorId: 'system_matrix',
    creatorName: 'Matrix Policy Desk',
    outcomes: [
      { id: 'opt_dem', label: 'Democratic Ticket', price: 49, liquidity: 340000 },
      { id: 'opt_rep', label: 'Republican Ticket', price: 47, liquidity: 340000 },
      { id: 'opt_ind', label: 'Independent / Other', price: 4, liquidity: 300000 },
    ],
  },
  {
    id: 'mkt_ai_reasoning_frontier',
    title: 'Will a frontier AI model score above 90% on ARC-AGI-2 public benchmark this quarter?',
    subtitle: 'Artificial Intelligence · Frontier Eval',
    description:
      'Resolves YES if an officially verified model submission exceeds 90.0% accuracy on the standardized ARC-AGI-2 public evaluation suite.',
    category: 'Technology',
    format: 'binary',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: false,
    trendingScore: 91,
    yesPrice: 67,
    noPrice: 33,
    change24h: 5.4,
    volumeTotal: 760000,
    volume24h: 164000,
    liquidity: 118000,
    openInterest: 310000,
    closesAt: new Date('2026-12-20T23:59:59Z').getTime(),
    resolutionDate: new Date('2026-12-22T12:00:00Z').getTime(),
    resolutionRules:
      'Verified against the official ARC Prize leaderboard publication before market close.',
    resolutionSource: 'ARC Prize Foundation Leaderboard',
    creatorId: 'system_matrix',
    creatorName: 'Matrix Tech Desk',
    outcomes: [
      { id: 'yes', label: 'YES', price: 67, liquidity: 59000 },
      { id: 'no', label: 'NO', price: 33, liquidity: 59000 },
    ],
  },
  {
    id: 'mkt_eth_outperform_btc',
    title: 'Will Ethereum (ETH) outperform Bitcoin (BTC) in Q4 2026 percentage return?',
    subtitle: 'Relative Crypto Performance · Q4 2026',
    description:
      'Resolves YES if ETH/USD percentage return from Oct 1 00:00 UTC to Dec 31 23:59 UTC strictly exceeds BTC/USD percentage return.',
    category: 'Crypto',
    format: 'binary',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: false,
    trendingScore: 84,
    yesPrice: 44,
    noPrice: 56,
    change24h: 1.7,
    volumeTotal: 935000,
    volume24h: 112000,
    liquidity: 144000,
    openInterest: 280000,
    closesAt: new Date('2026-12-31T23:59:59Z').getTime(),
    resolutionDate: new Date('2027-01-01T06:00:00Z').getTime(),
    resolutionRules:
      'Calculated using daily close index prices for ETH/USD and BTC/USD at 00:00 UTC.',
    resolutionSource: 'Matrix Crypto Benchmark Index',
    creatorId: 'system_matrix',
    creatorName: 'Matrix Markets Desk',
    outcomes: [
      { id: 'yes', label: 'YES', price: 44, liquidity: 72000 },
      { id: 'no', label: 'NO', price: 56, liquidity: 72000 },
    ],
  },
  {
    id: 'mkt_sp500_7000',
    title: 'Will the S&P 500 close above 6,800 before year-end 2026?',
    subtitle: 'Equities Benchmark · NYSE Close',
    description:
      'Resolves YES if the official closing print of the S&P 500 Index exceeds 6,800.00 on any regular trading session in 2026.',
    category: 'Business',
    format: 'binary',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: false,
    trendingScore: 86,
    yesPrice: 58,
    noPrice: 42,
    change24h: 1.9,
    volumeTotal: 1540000,
    volume24h: 195000,
    liquidity: 260000,
    openInterest: 490000,
    closesAt: new Date('2026-12-31T21:00:00Z').getTime(),
    resolutionDate: new Date('2027-01-02T12:00:00Z').getTime(),
    resolutionRules: 'Official S&P Dow Jones Indices closing value.',
    resolutionSource: 'S&P Dow Jones Indices',
    creatorId: 'system_matrix',
    creatorName: 'Matrix Markets Desk',
    outcomes: [
      { id: 'yes', label: 'YES', price: 58, liquidity: 130000 },
      { id: 'no', label: 'NO', price: 42, liquidity: 130000 },
    ],
  },
  {
    id: 'mkt_champions_league_winner',
    title: 'Which club will win the 2026–27 European Champions Cup?',
    subtitle: 'Multi-outcome · Continental Football',
    description:
      'Resolves to the club lifting the trophy at the conclusion of the 2026–27 final match.',
    category: 'Sports',
    format: 'multi',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: false,
    trendingScore: 82,
    yesPrice: 28,
    noPrice: 72,
    change24h: 0.8,
    volumeTotal: 1120000,
    volume24h: 88000,
    liquidity: 190000,
    openInterest: 410000,
    closesAt: new Date('2027-05-30T21:00:00Z').getTime(),
    resolutionDate: new Date('2027-05-31T12:00:00Z').getTime(),
    resolutionRules: 'Official tournament final result including extra time and penalties.',
    resolutionSource: 'Official Tournament Governing Body',
    creatorId: 'system_matrix',
    creatorName: 'Matrix Sports Desk',
    outcomes: [
      { id: 'opt_rma', label: 'Madrid FC', price: 28, liquidity: 60000 },
      { id: 'opt_mci', label: 'Manchester Blue', price: 24, liquidity: 55000 },
      { id: 'opt_ars', label: 'North London FC', price: 18, liquidity: 40000 },
      { id: 'opt_other', label: 'Field / Other Club', price: 30, liquidity: 35000 },
    ],
  },
  {
    id: 'mkt_box_office_record',
    title: 'Will any 2026 theatrical release cross $1.5B global box office?',
    subtitle: 'Global Cinema · Box Office',
    description:
      'Resolves YES if any motion picture released in calendar year 2026 reports over $1,500,000,000 in worldwide gross ticket revenue.',
    category: 'Entertainment',
    format: 'binary',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: false,
    trendingScore: 71,
    yesPrice: 53,
    noPrice: 47,
    change24h: -0.4,
    volumeTotal: 420000,
    volume24h: 41000,
    liquidity: 68000,
    openInterest: 145000,
    closesAt: new Date('2026-12-31T23:59:59Z').getTime(),
    resolutionDate: new Date('2027-01-10T12:00:00Z').getTime(),
    resolutionRules: 'Verified against audited studio global box office reporting.',
    resolutionSource: 'Comscore / Box Office Mojo Verified Totals',
    creatorId: 'system_matrix',
    creatorName: 'Matrix Culture Desk',
    outcomes: [
      { id: 'yes', label: 'YES', price: 53, liquidity: 34000 },
      { id: 'no', label: 'NO', price: 47, liquidity: 34000 },
    ],
  },
  {
    id: 'mkt_global_temp_record',
    title: 'Will 2026 rank among the top two warmest years in NOAA global surface records?',
    subtitle: 'Global Climate · Annual Anomaly',
    description:
      'Resolves YES if the official NOAA Global Climate Report places full-year 2026 as #1 or #2 warmest since 1850.',
    category: 'World',
    format: 'binary',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: false,
    trendingScore: 79,
    yesPrice: 81,
    noPrice: 19,
    change24h: 3.2,
    volumeTotal: 1210000,
    volume24h: 79000,
    liquidity: 175000,
    openInterest: 380000,
    closesAt: new Date('2027-01-15T23:59:59Z').getTime(),
    resolutionDate: new Date('2027-01-20T12:00:00Z').getTime(),
    resolutionRules: 'Official NOAA National Centers for Environmental Information annual report.',
    resolutionSource: 'NOAA Global Climate Report',
    creatorId: 'system_matrix',
    creatorName: 'Matrix World Desk',
    outcomes: [
      { id: 'yes', label: 'YES', price: 81, liquidity: 87500 },
      { id: 'no', label: 'NO', price: 19, liquidity: 87500 },
    ],
  },
  {
    id: 'mkt_closing_soon_cpi',
    title: 'Will US Core CPI YoY print below 2.7% in the upcoming monthly release?',
    subtitle: 'Closing Soon · BLS Inflation Report',
    description:
      'Resolves YES if the Bureau of Labor Statistics reports Core CPI (All Items Less Food & Energy) YoY strictly below 2.7%.',
    category: 'Economics',
    format: 'binary',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: false,
    trendingScore: 89,
    yesPrice: 61,
    noPrice: 39,
    change24h: 4.1,
    volumeTotal: 645000,
    volume24h: 185000,
    liquidity: 132000,
    openInterest: 240000,
    closesAt: Date.now() + 36 * 3600 * 1000, // Closing in 36h for "Closing Soon" filter
    resolutionDate: Date.now() + 48 * 3600 * 1000,
    resolutionRules: 'Settled on the headline 12-month Core CPI percentage published by BLS at 08:30 ET.',
    resolutionSource: 'US Bureau of Labor Statistics',
    creatorId: 'system_matrix',
    creatorName: 'Matrix Macro Desk',
    outcomes: [
      { id: 'yes', label: 'YES', price: 61, liquidity: 66000 },
      { id: 'no', label: 'NO', price: 39, liquidity: 66000 },
    ],
  },
  {
    id: 'mkt_ext_alpha_ecb',
    title: 'External Provider Contract: ECB Deposit Facility Rate Cut Before Q2 2027',
    subtitle: 'External Exchange Provider Alpha · Discovery Feed',
    description:
      'Model B external provider contract discovered via Matrix Exchange Adapter. Execution is routed to the configured third-party venue.',
    category: 'Economics',
    format: 'binary',
    executionModel: 'external_redirect',
    providerId: 'provider_alpha',
    externalMarketId: 'EXT-ALPHA-ECB-2027',
    externalUrl: '',
    status: 'Open',
    featured: false,
    trendingScore: 68,
    yesPrice: 55,
    noPrice: 45,
    change24h: 0.5,
    volumeTotal: 390000,
    volume24h: 28000,
    liquidity: 95000,
    openInterest: 160000,
    closesAt: new Date('2027-03-31T18:00:00Z').getTime(),
    resolutionDate: new Date('2027-04-01T12:00:00Z').getTime(),
    resolutionRules: 'Governed by External Exchange Provider Alpha clearing specifications.',
    resolutionSource: 'External Exchange Provider Alpha',
    creatorId: 'provider_alpha',
    creatorName: 'External Exchange Provider Alpha',
    outcomes: [
      { id: 'yes', label: 'YES', price: 55, liquidity: 47500 },
      { id: 'no', label: 'NO', price: 45, liquidity: 47500 },
    ],
  },
  {
    id: 'mkt_orbital_space_2027',
    title: 'Will a heavy orbital launch vehicle reach Mars transfer orbit before Q3 2027?',
    subtitle: 'Aerospace & Frontier · Orbital Telemetry',
    description:
      'Resolves YES if an uncrewed commercial heavy-lift spacecraft completes a verified trans-Mars injection burn before July 1, 2027.',
    category: 'Technology',
    format: 'binary',
    executionModel: 'native',
    providerId: 'matrix_native',
    status: 'Open',
    featured: true,
    trendingScore: 92,
    yesPrice: 42,
    noPrice: 58,
    change24h: 3.6,
    volumeTotal: 1680000,
    volume24h: 214000,
    liquidity: 285000,
    openInterest: 590000,
    closesAt: new Date('2027-06-30T23:59:59Z').getTime(),
    resolutionDate: new Date('2027-07-02T12:00:00Z').getTime(),
    resolutionRules:
      'Verified by official mission telemetry logs and deep-space tracking network confirmation.',
    resolutionSource: 'Deep Space Network & Official Launch Telemetry',
    creatorId: 'system_matrix',
    creatorName: 'Matrix Aerospace Desk',
    outcomes: [
      { id: 'yes', label: 'YES', price: 42, liquidity: 142500 },
      { id: 'no', label: 'NO', price: 58, liquidity: 142500 },
    ],
  },
];

export class MarketEngine {
  constructor() {
    this.seeded = false;
    this.ensureSeeded();
  }

  ensureSeeded() {
    if (this.seeded && matrixStore.markets.size > 0) return;
    const now = Date.now();
    for (const raw of SEED_MARKETS) {
      if (!matrixStore.markets.has(raw.id)) {
        const market = {
          ...raw,
          createdAt: now - Math.floor(Math.random() * 14) * 86400000,
          updatedAt: now,
          lifecycleHistory: [
            {
              status: 'Open',
              actorId: 'system_matrix',
              note: 'Initial market listing approved and opened',
              timestamp: now - 86400000,
            },
          ],
        };
        matrixStore.markets.set(market.id, market);
        matrixStore.marketPriceHistory.set(market.id, generatePriceSeries(market.yesPrice));
      }
    }
    this.seeded = true;
  }

  listMarkets({ category = 'All', filter = 'all', search = '', includeNonOpen = false } = {}) {
    this.ensureSeeded();
    let list = Array.from(matrixStore.markets.values());
    if (!includeNonOpen) {
      list = list.filter((m) => ['Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved'].includes(m.status));
    }
    if (category && category !== 'All' && category !== 'All markets' && category !== 'Trending') {
      const cat = category.toLowerCase();
      if (cat === 'finance') {
        list = list.filter((m) => ['finance', 'economics', 'business'].includes(m.category.toLowerCase()));
      } else if (cat === 'world events') {
        list = list.filter((m) => ['world events', 'world'].includes(m.category.toLowerCase()));
      } else if (cat === 'elections') {
        list = list.filter(
          (m) =>
            m.category.toLowerCase() === 'elections' ||
            m.title.toLowerCase().includes('election') ||
            m.subtitle.toLowerCase().includes('election') ||
            m.subtitle.toLowerCase().includes('electoral')
        );
      } else if (cat === 'culture') {
        list = list.filter(
          (m) =>
            ['culture', 'entertainment'].includes(m.category.toLowerCase()) ||
            (m.creatorName || '').toLowerCase().includes('culture')
        );
      } else {
        list = list.filter((m) => m.category.toLowerCase() === cat);
      }
    }
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.title.toLowerCase().includes(q) ||
          m.subtitle.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q)
      );
    }

    const now = Date.now();
    if (filter === 'trending') {
      list.sort((a, b) => (b.trendingScore || 0) - (a.trendingScore || 0));
    } else if (filter === 'popular' || filter === 'high-volume' || filter === 'high_volume' || filter === 'volume') {
      list.sort((a, b) => (b.volumeTotal || 0) - (a.volumeTotal || 0));
    } else if (filter === 'new' || filter === 'newest') {
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    } else if (filter === 'closing-soon' || filter === 'closing_soon') {
      list = list
        .filter((m) => m.status === 'Open' && m.closesAt > now)
        .sort((a, b) => a.closesAt - b.closesAt);
    } else if (filter === 'external') {
      list = list.filter((m) => m.executionModel === 'external_redirect');
    } else {
      list.sort((a, b) => Number(Boolean(b.featured)) - Number(Boolean(a.featured)) || b.volume24h - a.volume24h);
    }
    return list.map((m) => ({
      ...m,
      priceHistory: (matrixStore.marketPriceHistory.get(m.id) || []).slice(-16),
    }));
  }

  getMarket(marketId) {
    this.ensureSeeded();
    const market = matrixStore.markets.get(marketId);
    if (!market) return null;
    const priceHistory = matrixStore.marketPriceHistory.get(marketId) || [];
    return { ...market, priceHistory };
  }

  createMarket({
    title,
    subtitle = '',
    description,
    category,
    format = 'binary',
    outcomes = null,
    initialYesPrice = 50,
    liquidity = 50000,
    closesAt,
    resolutionDate = null,
    resolutionRules,
    resolutionSource,
    status = 'Pending Approval',
    executionModel = 'native',
    providerId = 'matrix_native',
    externalMarketId = '',
    externalUrl = '',
    creatorId,
    creatorName = 'Matrix Admin',
  }) {
    if (!title || String(title).trim().length < 8) {
      throw new Error('Market title must be at least 8 characters.');
    }
    if (!description || String(description).trim().length < 15) {
      throw new Error('Market description must be at least 15 characters.');
    }
    if (!resolutionRules || String(resolutionRules).trim().length < 10) {
      throw new Error('Explicit resolution rules are required.');
    }
    if (!MARKET_STATUSES.includes(status)) {
      throw new Error(`Invalid initial status '${status}'.`);
    }

    const yesP = Math.max(2, Math.min(98, Math.round(Number(initialYesPrice) || 50)));
    const noP = 100 - yesP;
    const marketId = `mkt_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const parsedOutcomes =
      Array.isArray(outcomes) && outcomes.length >= 2
        ? outcomes.map((o, idx) => ({
            id: o.id || `opt_${idx + 1}`,
            label: String(o.label || `Option ${idx + 1}`).trim(),
            price: Math.max(1, Math.min(99, Math.round(Number(o.price) || Math.floor(100 / outcomes.length)))),
            liquidity: Number(o.liquidity || Math.floor(liquidity / outcomes.length)),
          }))
        : [
            { id: 'yes', label: 'YES', price: yesP, liquidity: Math.floor(liquidity / 2) },
            { id: 'no', label: 'NO', price: noP, liquidity: Math.floor(liquidity / 2) },
          ];

    const now = Date.now();
    const market = {
      id: marketId,
      title: String(title).trim(),
      subtitle: String(subtitle || `${category} · Matrix Contract`).trim(),
      description: String(description).trim(),
      category: String(category || 'World').trim(),
      format: parsedOutcomes.length > 2 ? 'multi' : format,
      executionModel: executionModel === 'external_redirect' ? 'external_redirect' : 'native',
      providerId,
      externalMarketId,
      externalUrl,
      status,
      featured: false,
      trendingScore: 60,
      yesPrice: parsedOutcomes[0]?.price ?? yesP,
      noPrice: parsedOutcomes.length === 2 ? parsedOutcomes[1]?.price ?? noP : 100 - (parsedOutcomes[0]?.price ?? yesP),
      change24h: 0,
      volumeTotal: 0,
      volume24h: 0,
      liquidity: Number(liquidity) || 50000,
      openInterest: 0,
      closesAt: Number(closesAt) || now + 30 * 86400000,
      resolutionDate: Number(resolutionDate) || Number(closesAt) + 86400000 || now + 31 * 86400000,
      resolutionRules: String(resolutionRules).trim(),
      resolutionSource: String(resolutionSource || 'Matrix Official Resolution Committee').trim(),
      creatorId: creatorId || 'admin',
      creatorName,
      outcomes: parsedOutcomes,
      createdAt: now,
      updatedAt: now,
      lifecycleHistory: [
        {
          status,
          actorId: creatorId || 'admin',
          note: 'Market created',
          timestamp: now,
        },
      ],
    };

    matrixStore.markets.set(marketId, market);
    matrixStore.marketPriceHistory.set(marketId, generatePriceSeries(market.yesPrice, 16, 1.2));
    matrixStore.persistDoc('markets', marketId, market);

    matrixStore.addAuditLog({
      actorId: creatorId,
      actorRole: 'Admin',
      action: 'market_created',
      module: 'markets',
      targetId: marketId,
      after: { title: market.title, status: market.status, category: market.category },
    });
    matrixStore.emit('market:status', market);
    return market;
  }

  updateMarket(marketId, updates, actorId = 'admin') {
    const market = matrixStore.markets.get(marketId);
    if (!market) throw new Error(`Market '${marketId}' not found.`);

    const before = { status: market.status, title: market.title };
    if (updates.status && updates.status !== market.status) {
      if (!MARKET_STATUSES.includes(updates.status)) {
        throw new Error(`Invalid market status '${updates.status}'.`);
      }
      const allowed = VALID_TRANSITIONS[market.status] || [];
      if (!allowed.includes(updates.status)) {
        throw new Error(`Invalid lifecycle transition from '${market.status}' to '${updates.status}'.`);
      }
      market.status = updates.status;
      market.lifecycleHistory = market.lifecycleHistory || [];
      market.lifecycleHistory.push({
        status: updates.status,
        actorId,
        note: updates.note || `Transitioned to ${updates.status}`,
        timestamp: Date.now(),
      });
    }

    const editableFields = ['title', 'subtitle', 'description', 'category', 'resolutionRules', 'resolutionSource', 'closesAt', 'featured', 'externalUrl'];
    for (const f of editableFields) {
      if (updates[f] !== undefined) {
        market[f] = updates[f];
      }
    }
    market.updatedAt = Date.now();
    matrixStore.persistDoc('markets', marketId, market);
    matrixStore.addAuditLog({
      actorId,
      actorRole: 'Admin',
      action: 'market_updated',
      module: 'markets',
      targetId: marketId,
      before,
      after: { status: market.status, title: market.title },
    });
    matrixStore.emit('market:status', market);
    return market;
  }

  /**
   * Authoritative Market Settlement & Resolution Engine
   * Transitions market to Resolved (with winningOutcomeId) or Cancelled (refunding open positions/orders).
   */
  async resolveMarket({ marketId, winningOutcomeId = null, cancel = false, actorId, actorRole = 'Admin', resolutionNote = '' }) {
    return storeMutex.runExclusive(`market:${marketId}`, async () => {
      const market = matrixStore.markets.get(marketId);
      if (!market) throw new Error(`Market '${marketId}' not found.`);
      if (market.status === 'Resolved' || market.status === 'Cancelled') {
        throw new Error(`Market '${marketId}' is already finalized (${market.status}).`);
      }

      if (!cancel) {
        const validOutcome = market.outcomes.find((o) => o.id === winningOutcomeId || o.label.toUpperCase() === String(winningOutcomeId).toUpperCase());
        if (!validOutcome) {
          throw new Error(`Invalid winning outcome '${winningOutcomeId}' for market '${marketId}'.`);
        }
        winningOutcomeId = validOutcome.id;
      }

      const now = Date.now();
      const targetStatus = cancel ? 'Cancelled' : 'Resolved';

      // 1. Cancel all open/partial limit orders for this market and release locked margin
      let cancelledOrdersCount = 0;
      let releasedMarginUsd = 0;
      const touchedWallets = new Set();

      for (const order of matrixStore.orders.values()) {
        if (order.marketId === marketId && (order.status === 'open' || order.status === 'partial')) {
          touchedWallets.add(`${order.mode}:${order.userId}`);
          if (order.action === 'BUY' && order.reservedAmountRemaining > 0) {
            const releaseAmt = order.reservedAmountRemaining;
            await doubleEntryLedger.releaseFunds({
              userId: order.userId,
              mode: order.mode,
              amount: releaseAmt,
              referenceId: order.id,
              idempotencyKey: `settle_cancel_${order.id}`,
              description: `Auto-cancel order on market ${targetStatus.toLowerCase()}`,
            });
            releasedMarginUsd = Math.round((releasedMarginUsd + releaseAmt + Number.EPSILON) * 100) / 100;
            order.reservedAmountRemaining = 0;
          }
          order.status = 'cancelled';
          order.updatedAt = now;
          matrixStore.persistDoc('orders', order.id, order);
          matrixStore.emit('user:order', order);
          cancelledOrdersCount += 1;
        }
      }

      // 2. Settle all open positions
      let settledPositionsCount = 0;
      let expectedPayoutUsd = 0;
      let totalPayoutUsd = 0;

      for (const [posKey, pos] of matrixStore.positions.entries()) {
        if (pos.marketId === marketId && pos.shares > 0) {
          touchedWallets.add(`${pos.mode}:${pos.userId}`);
          let payout = 0;
          if (cancel) {
            // Refund cost basis on market cancellation
            payout = Math.round((pos.costBasis + Number.EPSILON) * 100) / 100;
          } else {
            // Binary/Multi settlement: winning side shares pay $1.00 per share
            const isWinning =
              pos.outcomeId === winningOutcomeId ||
              (market.format === 'binary' && pos.side.toLowerCase() === winningOutcomeId.toLowerCase());
            payout = isWinning ? pos.shares * 1.0 : 0;
          }

          expectedPayoutUsd = Math.round((expectedPayoutUsd + payout + Number.EPSILON) * 100) / 100;
          const realizedPnl = Math.round((payout - pos.costBasis + Number.EPSILON) * 100) / 100;
          if (payout > 0) {
            await doubleEntryLedger.creditSettlement({
              userId: pos.userId,
              mode: pos.mode,
              amount: payout,
              realizedPnl,
              referenceId: marketId,
              idempotencyKey: `settle_${marketId}_${posKey}`,
              description: cancel
                ? `Refund for cancelled market: ${market.title}`
                : `Winning settlement payout (${pos.shares} shares @ $1.00): ${market.title}`,
            });
            totalPayoutUsd = Math.round((totalPayoutUsd + payout + Number.EPSILON) * 100) / 100;
          }

          pos.realizedPnl = Math.round(((pos.realizedPnl || 0) + realizedPnl + Number.EPSILON) * 100) / 100;
          pos.settledPayout = payout;
          pos.shares = 0;
          pos.costBasis = 0;
          pos.status = 'settled';
          pos.updatedAt = now;
          matrixStore.persistDoc('positions', posKey, pos);
          matrixStore.emit('user:position', pos);

          matrixStore.addNotification(pos.userId, {
            title: cancel ? 'Market Cancelled — Funds Refunded' : payout > 0 ? 'Market Settled — Payout Credited' : 'Market Settled',
            message: cancel
              ? `"${market.title}" was cancelled. $${payout.toFixed(2)} refunded to your ${pos.mode} wallet.`
              : payout > 0
                ? `"${market.title}" resolved! $${payout.toFixed(2)} credited to your ${pos.mode} wallet.`
                : `"${market.title}" resolved to ${winningOutcomeId.toUpperCase()}.`,
            type: payout > 0 ? 'success' : 'info',
            metadata: { marketId, payout, mode: pos.mode },
          });
          settledPositionsCount += 1;
        }
      }

      if (Math.abs(totalPayoutUsd - expectedPayoutUsd) > 0.01) {
        throw new Error(`Settlement payout reconciliation mismatch: paid $${totalPayoutUsd}, expected $${expectedPayoutUsd}`);
      }

      for (const wm of touchedWallets) {
        const [modePart, ...uidParts] = wm.split(':');
        const uid = uidParts.join(':');
        const recon = doubleEntryLedger.reconcileWallet(uid, modePart);
        if (!recon.reconciled) {
          throw new Error(`Post-settlement wallet reconciliation failed for ${uid} (${modePart}): discrepancy=${recon.discrepancy}`);
        }
      }

      // 3. Finalize market status and record resolution
      const prevStatus = market.status;
      market.status = targetStatus;
      market.winningOutcomeId = cancel ? null : winningOutcomeId;
      market.openInterest = 0;
      market.resolvedAt = now;
      market.updatedAt = now;
      if (!cancel && market.format === 'binary') {
        market.yesPrice = winningOutcomeId === 'yes' ? 100 : 0;
        market.noPrice = winningOutcomeId === 'no' ? 100 : 0;
      }
      market.lifecycleHistory = market.lifecycleHistory || [];
      market.lifecycleHistory.push({
        status: targetStatus,
        actorId,
        note: resolutionNote || (cancel ? 'Market cancelled by admin' : `Resolved in favor of ${winningOutcomeId}`),
        timestamp: now,
      });

      const resolutionRecord = {
        id: `res_${marketId}`,
        marketId,
        status: targetStatus,
        winningOutcomeId: cancel ? null : winningOutcomeId,
        resolvedBy: actorId,
        actorRole,
        resolutionNote,
        settledPositionsCount,
        cancelledOrdersCount,
        releasedMarginUsd,
        expectedPayoutUsd,
        totalPayoutUsd,
        reconciled: true,
        timestamp: now,
      };

      matrixStore.marketResolutions.set(marketId, resolutionRecord);
      matrixStore.persistDoc('markets', marketId, market);
      matrixStore.persistDoc('market_resolutions', resolutionRecord.id, resolutionRecord);

      matrixStore.addAuditLog({
        actorId,
        actorRole,
        action: cancel ? 'market_cancelled' : 'market_resolved',
        module: 'markets',
        targetId: marketId,
        before: { status: prevStatus },
        after: { status: targetStatus, winningOutcomeId, settledPositionsCount, cancelledOrdersCount, releasedMarginUsd, totalPayoutUsd, reconciled: true },
      });

      matrixStore.emit('market:status', market);
      return { market, resolution: resolutionRecord };
    });
  }

  recordPricePoint(market) {
    const history = matrixStore.marketPriceHistory.get(market.id) || [];
    const point = {
      t: Date.now(),
      label: new Date().toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
      yes: market.yesPrice,
      no: market.noPrice,
      volume: market.volume24h,
    };
    history.push(point);
    if (history.length > 200) history.shift();
    matrixStore.marketPriceHistory.set(market.id, history);
  }
}

export const marketEngine = new MarketEngine();
