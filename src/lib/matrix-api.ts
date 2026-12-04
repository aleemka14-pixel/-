import { getSupabaseSession, supabaseClient } from './supabase';

// In-memory session token (never persisted to localStorage/sessionStorage for XSS safety)
let memoryMatrixToken: string | null = null;

export function setMatrixSessionToken(token: string | null) {
  memoryMatrixToken = token;
}

export function getMatrixSessionToken(): string | null {
  return memoryMatrixToken;
}

async function resolveBearerToken(): Promise<string | null> {
  if (memoryMatrixToken) return memoryMatrixToken;
  const freshToken = await supabaseClient.getFreshAccessToken().catch(() => null);
  if (freshToken) return freshToken;
  const supaSession = getSupabaseSession();
  if (supaSession?.access_token) return supaSession.access_token;
  return null;
}

async function apiRequest<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await resolveBearerToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`/api/matrix${path}`, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({
    success: false,
    error: `Server returned invalid JSON (HTTP ${res.status})`,
  }));

  if (!res.ok || data.success === false) {
    throw new Error(data.error || `Request failed with HTTP ${res.status}`);
  }
  return data as T;
}

export const matrixApi = {
  getStats: () => apiRequest('/stats'),

  getLeaderboard: () => apiRequest('/leaderboard'),

  getMarkets: (params: { category?: string; filter?: string; search?: string; includeAll?: boolean } = {}) => {
    const qs = new URLSearchParams();
    if (params.category) qs.set('category', params.category);
    if (params.filter) qs.set('filter', params.filter);
    if (params.search) qs.set('search', params.search);
    if (params.includeAll) qs.set('includeAll', 'true');
    const q = qs.toString();
    return apiRequest(`/markets${q ? `?${q}` : ''}`);
  },

  getMarketDetail: (marketId: string, outcomeId?: string) => {
    const q = outcomeId ? `?outcomeId=${encodeURIComponent(outcomeId)}` : '';
    return apiRequest(`/markets/${encodeURIComponent(marketId)}${q}`);
  },

  getOrderBook: (marketId: string, outcomeId = 'yes') =>
    apiRequest(`/orderbook/${encodeURIComponent(marketId)}?outcomeId=${encodeURIComponent(outcomeId)}`),

  getProviders: () => apiRequest('/providers'),

  // Auth
  register: (payload: { email: string; password: string; displayName: string }) =>
    apiRequest('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),

  login: (payload: { email: string; password: string; mfaCode?: string }) =>
    apiRequest('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),

  logout: () => apiRequest('/auth/logout', { method: 'POST' }),

  getMe: () => apiRequest('/auth/me'),

  verifyEmail: (code: string) =>
    apiRequest('/auth/verify-email', { method: 'POST', body: JSON.stringify({ code }) }),

  requestPasswordReset: (email: string) =>
    apiRequest('/auth/reset-password', { method: 'POST', body: JSON.stringify({ email }) }),

  confirmPasswordReset: (payload: { email: string; token: string; newPassword: string }) =>
    apiRequest('/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) }),

  toggleMfa: (enabled: boolean, pin?: string) =>
    apiRequest('/auth/mfa', { method: 'POST', body: JSON.stringify({ enabled, pin }) }),

  getSessions: () => apiRequest('/auth/sessions'),

  // Trading & Portfolio
  placeOrder: (payload: {
    marketId: string;
    outcomeId: string;
    action: 'BUY' | 'SELL';
    orderType: 'MARKET' | 'LIMIT';
    shares: number;
    limitPrice?: number;
    mode: 'demo' | 'production';
    idempotencyKey?: string;
  }) => apiRequest('/orders', { method: 'POST', body: JSON.stringify(payload) }),

  cancelOrder: (orderId: string) =>
    apiRequest(`/orders/${encodeURIComponent(orderId)}`, { method: 'DELETE' }),

  getPortfolio: (mode: 'demo' | 'production') =>
    apiRequest(`/portfolio?mode=${mode}`),

  getWatchlist: () => apiRequest('/watchlist'),

  toggleWatchlist: (marketId: string) =>
    apiRequest('/watchlist', { method: 'POST', body: JSON.stringify({ marketId }) }),

  // Compliance & Notifications
  getCompliance: () => apiRequest('/compliance'),

  submitKyc: (payload: { fullName: string; countryCode: string; dateOfBirth: string; documentType: string; documentLast4: string }) =>
    apiRequest('/compliance/kyc', { method: 'POST', body: JSON.stringify(payload) }),

  updateLimits: (payload: any) =>
    apiRequest('/compliance/limits', { method: 'POST', body: JSON.stringify(payload) }),

  getNotifications: () => apiRequest('/notifications'),

  markNotificationsRead: (notificationId?: string) =>
    apiRequest('/notifications/read', { method: 'POST', body: JSON.stringify({ notificationId }) }),

  routeExternalOrder: (payload: { marketId: string; side: string; shares: number; price: number }) =>
    apiRequest('/providers/route', { method: 'POST', body: JSON.stringify(payload) }),

  // Admin
  getAdminOverview: () => apiRequest('/admin/overview'),

  createMarket: (payload: any) =>
    apiRequest('/markets', { method: 'POST', body: JSON.stringify(payload) }),

  updateMarket: (marketId: string, payload: any) =>
    apiRequest(`/markets/${encodeURIComponent(marketId)}`, { method: 'PATCH', body: JSON.stringify(payload) }),

  resolveMarket: (marketId: string, payload: { winningOutcomeId?: string; cancel?: boolean; resolutionNote?: string }) =>
    apiRequest(`/markets/${encodeURIComponent(marketId)}/resolve`, { method: 'POST', body: JSON.stringify(payload) }),

  toggleProvider: (providerId: string, enabled: boolean) =>
    apiRequest('/admin/providers/toggle', { method: 'POST', body: JSON.stringify({ providerId, enabled }) }),

  syncProvider: (providerId: string) =>
    apiRequest('/admin/providers/sync', { method: 'POST', body: JSON.stringify({ providerId }) }),

  saveAdminSettings: (payload: any) =>
    apiRequest('/admin/settings', { method: 'POST', body: JSON.stringify(payload) }),

  saveCategory: (payload: { name: string; description?: string; enabled?: boolean }) =>
    apiRequest('/admin/categories', { method: 'POST', body: JSON.stringify(payload) }),

  manageUser: (payload: any) =>
    apiRequest('/admin/users/manage', { method: 'POST', body: JSON.stringify(payload) }),

  adjustWallet: (payload: { userId: string; mode: 'demo' | 'production'; delta: number; reason: string }) =>
    apiRequest('/admin/wallet-adjust', { method: 'POST', body: JSON.stringify(payload) }),

  updateAnnouncement: (payload: { text: string; enabled: boolean }) =>
    apiRequest('/admin/announcements', { method: 'POST', body: JSON.stringify(payload) }),
};
