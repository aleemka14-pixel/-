export type MarketStatus =
  | 'Draft'
  | 'Pending Approval'
  | 'Open'
  | 'Paused'
  | 'Closed'
  | 'Under Resolution'
  | 'Resolved'
  | 'Cancelled';

export type TradingMode = 'demo' | 'production';

export type UserRole = 'Super Admin' | 'Admin' | 'Moderator' | 'Support Agent' | 'Standard User';

export interface MarketOutcome {
  id: string;
  label: string;
  price: number; // cents 1..99
  liquidity: number;
}

export interface PriceHistoryPoint {
  t: number;
  label: string;
  yes: number;
  no: number;
  volume: number;
}

export interface MarketLifecycleEvent {
  status: MarketStatus;
  actorId: string;
  note: string;
  timestamp: number;
}

export interface MatrixMarket {
  id: string;
  title: string;
  subtitle: string;
  description: string;
  category: string;
  format: 'binary' | 'multi';
  executionModel: 'native' | 'external_redirect';
  providerId: string;
  externalMarketId?: string;
  externalUrl?: string;
  status: MarketStatus;
  featured?: boolean;
  trendingScore?: number;
  yesPrice: number;
  noPrice: number;
  change24h: number;
  volumeTotal: number;
  volume24h: number;
  liquidity: number;
  openInterest: number;
  closesAt: number;
  resolutionDate: number;
  resolutionRules: string;
  resolutionSource: string;
  creatorId: string;
  creatorName: string;
  winningOutcomeId?: string | null;
  outcomes: MarketOutcome[];
  priceHistory?: PriceHistoryPoint[];
  lifecycleHistory?: MarketLifecycleEvent[];
  createdAt: number;
  updatedAt: number;
}

export interface OrderBookLevel {
  price: number;
  size: number;
  total: number;
}

export interface OrderBook {
  marketId: string;
  outcomeId: string;
  midPrice: number;
  spread: number;
  bids: OrderBookLevel[];
  asks: OrderBookLevel[];
  updatedAt: number;
}

export interface MatrixOrder {
  id: string;
  userId: string;
  mode: TradingMode;
  marketId: string;
  marketTitle: string;
  outcomeId: string;
  side: string;
  action: 'BUY' | 'SELL';
  orderType: 'MARKET' | 'LIMIT';
  shares: number;
  filledShares: number;
  limitPrice: number;
  avgFillPrice: number;
  totalCostUsd: number;
  totalFeeUsd: number;
  status: 'open' | 'partial' | 'filled' | 'cancelled';
  createdAt: number;
  updatedAt: number;
}

export interface MatrixTrade {
  id: string;
  marketId: string;
  marketTitle: string;
  outcomeId: string;
  side: string;
  mode: TradingMode;
  action?: 'BUY' | 'SELL';
  shares: number;
  price: number;
  notionalUsd: number;
  feeUsd: number;
  liquiditySource: string;
  timestamp: number;
}

export interface MatrixPosition {
  id: string;
  userId: string;
  mode: TradingMode;
  marketId: string;
  marketTitle: string;
  outcomeId: string;
  side: string;
  shares: number;
  avgEntryPrice: number;
  costBasis: number;
  realizedPnl: number;
  unrealizedPnl: number;
  currentPrice: number;
  marketValue: number;
  marketStatus: MarketStatus;
  status: 'open' | 'closed' | 'settled';
  updatedAt: number;
}

export interface MatrixWallet {
  id: string;
  userId: string;
  mode: TradingMode;
  currency: string;
  availableBalance: number;
  lockedBalance: number;
  pendingBalance: number;
  totalDeposited: number;
  totalWithdrawn: number;
  totalFeesPaid: number;
  realizedPnl: number;
  updatedAt: number;
}

export interface LedgerEntry {
  id: string;
  transactionId: string;
  userId: string;
  mode: TradingMode;
  entryType: string;
  debitAccount: string;
  creditAccount: string;
  amount: number;
  balanceBefore: { available: number; locked: number; pending: number };
  balanceAfter: { available: number; locked: number; pending: number };
  referenceId: string;
  description: string;
  timestamp: number;
  createdAt: string;
}

export interface MatrixUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: 'active' | 'suspended' | 'banned';
  tradingRestricted: boolean;
  emailVerified: boolean;
  mfaEnabled: boolean;
  createdAt: number;
  lastLoginAt: number;
}

export interface ComplianceProfile {
  userId: string;
  countryCode: string;
  ageVerified: boolean;
  kycStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  kycLevel: number;
  riskTier: 'low' | 'medium' | 'high' | 'restricted';
  selfExcluded: boolean;
  coolingOffUntil: number | null;
  dailyDepositLimitUsd: number;
  dailyLossLimitUsd: number;
  maxOrderExposureUsd: number;
}

export interface ExchangeProvider {
  id: string;
  name: string;
  type: 'native' | 'external';
  executionModel: 'native' | 'external_redirect';
  enabled: boolean;
  configured: boolean;
  healthStatus: string;
  description: string;
  lastSyncAt: number | null;
}

export interface MatrixNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning' | 'error';
  read: boolean;
  timestamp: number;
  createdAt: string;
}

export interface MarketCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  enabled: boolean;
}
