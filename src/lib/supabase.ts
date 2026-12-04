import { createClient, type AuthChangeEvent, type Session, type SupabaseClient } from '@supabase/supabase-js';

/**
 * Centralized Supabase Client for MATRIX (React + Vite).
 * Reads configuration exclusively from public Vite env variables:
 *   - VITE_SUPABASE_URL
 *   - VITE_SUPABASE_PUBLISHABLE_KEY (falls back to VITE_SUPABASE_ANON_KEY)
 *
 * Secret / service_role keys are NEVER used or exposed in frontend code.
 */

export interface SupabaseSession {
  access_token: string;
  refresh_token?: string;
  expires_at?: number;
  user: {
    id: string;
    email?: string;
    user_metadata?: Record<string, any>;
    app_metadata?: Record<string, any>;
  };
}

export interface SupabaseUserProfile {
  id: string;
  email: string;
  display_name: string;
  avatar_url?: string;
  auth_provider?: string;
  role: string;
  status: string;
  kyc_status: string;
  country_code: string;
  demo_balance: number;
  prod_balance: number;
  realized_pnl: number;
  total_volume: number;
  created_at?: string;
  updated_at?: string;
}

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/$/, '');
const SUPABASE_PUBLISHABLE_KEY = (
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

let memorySupabaseSession: SupabaseSession | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY && /^https?:\/\//i.test(SUPABASE_URL));
}

export const supabase: SupabaseClient | null = isSupabaseConfigured()
  ? createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null;

function mapSession(session: Session | null): SupabaseSession | null {
  if (!session || !session.access_token || !session.user) return null;
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    expires_at: session.expires_at,
    user: {
      id: session.user.id,
      email: session.user.email,
      user_metadata: session.user.user_metadata || {},
      app_metadata: session.user.app_metadata || {},
    },
  };
}

export function getSupabaseSession(): SupabaseSession | null {
  return memorySupabaseSession;
}

export function setSupabaseSession(session: SupabaseSession | null): void {
  memorySupabaseSession = session;
}

export const supabaseClient = {
  client: supabase,
  isConfigured: isSupabaseConfigured,

  async hydrateSession(): Promise<SupabaseSession | null> {
    if (!supabase) return null;
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      return null;
    }
    const mapped = mapSession(data.session);
    setSupabaseSession(mapped);
    return mapped;
  },

  async getFreshAccessToken(): Promise<string | null> {
    if (!supabase) return memorySupabaseSession?.access_token || null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (memorySupabaseSession?.access_token && (!memorySupabaseSession.expires_at || memorySupabaseSession.expires_at - nowSec > 30)) {
      return memorySupabaseSession.access_token;
    }
    const { data, error } = await supabase.auth.getSession();
    if (error) return null;
    const mapped = mapSession(data.session);
    setSupabaseSession(mapped);
    return mapped?.access_token || null;
  },

  onAuthStateChange(
    callback: (event: AuthChangeEvent, session: SupabaseSession | null) => void
  ): () => void {
    if (!supabase) return () => {};
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const mapped = mapSession(session);
      setSupabaseSession(mapped);
      callback(event, mapped);
    });
    return () => subscription.unsubscribe();
  },

  async select<T = any>(table: string, queryParams: Record<string, string> = {}): Promise<T[]> {
    if (!supabase || !isSupabaseConfigured()) {
      throw new Error('Supabase is not configured in environment variables.');
    }
    const selectCols = queryParams.select || '*';
    let q = supabase.from(table).select(selectCols);
    if (queryParams.order) {
      const [col, dir] = queryParams.order.split('.');
      q = q.order(col, { ascending: dir !== 'desc' });
    }
    if (queryParams.limit) {
      const lim = Number(queryParams.limit);
      if (Number.isFinite(lim) && lim > 0) q = q.limit(lim);
    }
    const { data, error } = await q;
    if (error) {
      throw new Error(`Supabase query failed: ${error.message}`);
    }
    return (data || []) as T[];
  },

  async ensureProfile(session: SupabaseSession): Promise<SupabaseUserProfile | null> {
    if (!supabase || !session?.user?.id) return null;
    const user = session.user;

    const { data: existing, error: readErr } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (readErr) {
      // Table may not be migrated yet in Supabase SQL Editor — fail non-fatally
      return null;
    }

    if (existing) {
      return existing as SupabaseUserProfile;
    }

    // Profile creation happens via the auth.users trigger; fall back to the
    // server-authoritative ensure_own_profile() RPC for legacy accounts.
    const { data: ensured, error: rpcErr } = await supabase.rpc('ensure_own_profile');
    if (rpcErr) {
      return null;
    }
    return (ensured as SupabaseUserProfile) || null;
  },

  async signUpWithEmail(
    email: string,
    password: string,
    displayName: string
  ): Promise<{ session: SupabaseSession | null; requiresEmailConfirmation: boolean }> {
    if (!supabase) {
      throw new Error('Supabase environment credentials are not configured.');
    }
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: {
        emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
        data: {
          display_name: displayName.trim(),
          full_name: displayName.trim(),
        },
      },
    });
    if (error) {
      throw new Error(error.message || 'Supabase registration failed.');
    }
    const mapped = mapSession(data.session);
    if (mapped) {
      setSupabaseSession(mapped);
    }
    return {
      session: mapped,
      requiresEmailConfirmation: Boolean(data.user && !data.session),
    };
  },

  async signInWithEmail(email: string, password: string): Promise<SupabaseSession> {
    if (!supabase) {
      throw new Error('Supabase environment credentials are not configured.');
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error || !data.session) {
      throw new Error(error?.message || 'Supabase authentication failed.');
    }
    const mapped = mapSession(data.session)!;
    setSupabaseSession(mapped);
    return mapped;
  },

  async signInWithGoogle(): Promise<{ url?: string }> {
    if (!supabase) {
      throw new Error('Supabase environment credentials are not configured.');
    }
    const redirectTo = typeof window !== 'undefined' ? window.location.origin : undefined;
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo,
        queryParams: {
          access_type: 'offline',
          prompt: 'consent',
        },
      },
    });
    if (error) {
      throw new Error(error.message || 'Google OAuth sign-in could not be started.');
    }
    return { url: data?.url };
  },

  async resetPasswordForEmail(email: string): Promise<void> {
    if (!supabase) {
      throw new Error('Supabase environment credentials are not configured.');
    }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
    });
    if (error) {
      throw new Error(error.message || 'Unable to send password reset email.');
    }
  },

  async signOut(): Promise<void> {
    if (supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    setSupabaseSession(null);
  },
};
