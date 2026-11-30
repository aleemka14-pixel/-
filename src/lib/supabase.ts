/**
 * Lightweight, typed Supabase GoTrue + PostgREST client for MATRIX.
 * Reads configuration exclusively from Vite public env variables:
 *   VITE_SUPABASE_URL
 *   VITE_SUPABASE_ANON_KEY
 *
 * When unconfigured, isSupabaseConfigured() returns false and callers
 * operate against the authoritative MATRIX Express API in Demo Mode.
 */

export interface SupabaseSession {
  access_token: string;
  refresh_token?: string;
  expires_at?: number;
  user: {
    id: string;
    email?: string;
    user_metadata?: Record<string, any>;
  };
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

let memorySupabaseSession: SupabaseSession | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY && /^https?:\/\//i.test(SUPABASE_URL));
}

export function getSupabaseSession(): SupabaseSession | null {
  return memorySupabaseSession;
}

export function setSupabaseSession(session: SupabaseSession | null): void {
  memorySupabaseSession = session;
}

function buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
  const headers: Record<string, string> = {
    apikey: SUPABASE_ANON_KEY,
    'Content-Type': 'application/json',
    ...extra,
  };
  if (memorySupabaseSession?.access_token) {
    headers.Authorization = `Bearer ${memorySupabaseSession.access_token}`;
  } else if (SUPABASE_ANON_KEY) {
    headers.Authorization = `Bearer ${SUPABASE_ANON_KEY}`;
  }
  return headers;
}

export const supabaseClient = {
  isConfigured: isSupabaseConfigured,

  async select<T = any>(table: string, queryParams: Record<string, string> = {}): Promise<T[]> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase is not configured in environment variables.');
    }
    const qs = new URLSearchParams(queryParams).toString();
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      headers: buildHeaders(),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Supabase query failed (${res.status}): ${errText}`);
    }
    return (await res.json()) as T[];
  },

  async signUpWithEmail(email: string, password: string, displayName: string): Promise<SupabaseSession> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase environment credentials are not configured.');
    }
    const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify({
        email,
        password,
        data: { display_name: displayName },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.msg || data.error_description || 'Supabase registration failed.');
    }
    if (data.access_token) {
      setSupabaseSession(data);
    }
    return data as SupabaseSession;
  },

  async signInWithEmail(email: string, password: string): Promise<SupabaseSession> {
    if (!isSupabaseConfigured()) {
      throw new Error('Supabase environment credentials are not configured.');
    }
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: buildHeaders(),
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      throw new Error(data.error_description || data.msg || 'Supabase authentication failed.');
    }
    setSupabaseSession(data);
    return data as SupabaseSession;
  },

  async signOut(): Promise<void> {
    if (isSupabaseConfigured() && memorySupabaseSession?.access_token) {
      await fetch(`${SUPABASE_URL}/auth/v1/logout`, {
        method: 'POST',
        headers: buildHeaders(),
      }).catch(() => {});
    }
    setSupabaseSession(null);
  },
};
