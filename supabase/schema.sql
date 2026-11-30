-- ============================================================================
-- MATRIX PREDICTION MARKET PLATFORM — SUPABASE POSTGRESQL SCHEMA & RLS
-- ============================================================================
-- Run this migration in your Supabase SQL Editor when provisioning a live project.

create extension if not exists "pgcrypto";

-- 1. CATEGORIES
create table if not exists public.categories (
  id text primary key,
  name text not null unique,
  slug text not null unique,
  description text default '',
  enabled boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

-- 2. USER PROFILES (Linked to Supabase auth.users)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null,
  role text not null default 'Standard User' check (role in ('Super Admin', 'Admin', 'Moderator', 'Support Agent', 'Standard User')),
  status text not null default 'active' check (status in ('active', 'suspended', 'banned')),
  kyc_status text not null default 'unverified' check (kyc_status in ('unverified', 'pending', 'verified', 'rejected')),
  country_code text not null default 'US',
  demo_balance numeric(14,2) not null default 2500.00,
  prod_balance numeric(14,2) not null default 0.00,
  realized_pnl numeric(14,2) not null default 0.00,
  total_volume numeric(14,2) not null default 0.00,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 3. PREDICTION MARKETS
create table if not exists public.markets (
  id text primary key,
  title text not null,
  subtitle text default '',
  description text not null,
  category text not null,
  format text not null default 'binary' check (format in ('binary', 'multi')),
  status text not null default 'Open' check (status in ('Draft', 'Pending Approval', 'Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved', 'Cancelled')),
  featured boolean not null default false,
  trending_score numeric(6,2) not null default 50,
  yes_price integer not null default 50 check (yes_price between 1 and 99),
  no_price integer not null default 50 check (no_price between 1 and 99),
  change_24h numeric(6,2) not null default 0,
  volume_total numeric(16,2) not null default 0,
  volume_24h numeric(16,2) not null default 0,
  liquidity numeric(16,2) not null default 0,
  open_interest numeric(16,2) not null default 0,
  closes_at timestamptz not null,
  resolution_date timestamptz not null,
  resolution_rules text not null,
  resolution_source text default 'Matrix Resolution Desk',
  winning_outcome_id text,
  image_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 4. MARKET OUTCOMES
create table if not exists public.market_outcomes (
  id text not null,
  market_id text not null references public.markets(id) on delete cascade,
  label text not null,
  price integer not null check (price between 1 and 99),
  liquidity numeric(16,2) not null default 0,
  primary key (market_id, id)
);

-- 5. WATCHLISTS
create table if not exists public.watchlists (
  user_id uuid not null references public.profiles(id) on delete cascade,
  market_id text not null references public.markets(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, market_id)
);

-- 6. ORDERS
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  market_id text not null references public.markets(id) on delete cascade,
  outcome_id text not null,
  action text not null check (action in ('BUY', 'SELL')),
  order_type text not null check (order_type in ('MARKET', 'LIMIT')),
  shares numeric(14,2) not null check (shares > 0),
  filled_shares numeric(14,2) not null default 0,
  limit_price integer not null check (limit_price between 1 and 99),
  avg_fill_price numeric(6,2) not null default 0,
  total_cost_usd numeric(14,2) not null default 0,
  total_fee_usd numeric(14,2) not null default 0,
  mode text not null default 'demo' check (mode in ('demo', 'production')),
  status text not null default 'open' check (status in ('open', 'partial', 'filled', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 7. TRADES
create table if not exists public.trades (
  id uuid primary key default gen_random_uuid(),
  market_id text not null references public.markets(id) on delete cascade,
  outcome_id text not null,
  buyer_user_id uuid references public.profiles(id),
  seller_user_id uuid references public.profiles(id),
  shares numeric(14,2) not null,
  price integer not null,
  notional_usd numeric(14,2) not null,
  fee_usd numeric(14,2) not null default 0,
  mode text not null default 'demo' check (mode in ('demo', 'production')),
  created_at timestamptz not null default now()
);

-- 8. POSITIONS
create table if not exists public.positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  market_id text not null references public.markets(id) on delete cascade,
  outcome_id text not null,
  mode text not null default 'demo' check (mode in ('demo', 'production')),
  shares numeric(14,2) not null default 0,
  avg_entry_price numeric(6,2) not null default 0,
  cost_basis numeric(14,2) not null default 0,
  realized_pnl numeric(14,2) not null default 0,
  status text not null default 'open' check (status in ('open', 'closed', 'settled')),
  updated_at timestamptz not null default now(),
  unique (user_id, market_id, outcome_id, mode)
);

-- 9. NOTIFICATIONS
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  message text not null,
  type text not null default 'info' check (type in ('info', 'success', 'warning', 'error')),
  read boolean not null default false,
  created_at timestamptz not null default now()
);

-- ============================================================================
-- ROW LEVEL SECURITY (RLS)
-- ============================================================================
alter table public.categories enable row level security;
alter table public.profiles enable row level security;
alter table public.markets enable row level security;
alter table public.market_outcomes enable row level security;
alter table public.watchlists enable row level security;
alter table public.orders enable row level security;
alter table public.trades enable row level security;
alter table public.positions enable row level security;
alter table public.notifications enable row level security;

create policy "Public read categories" on public.categories for select using (true);
create policy "Public read markets" on public.markets for select using (status in ('Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved'));
create policy "Public read market_outcomes" on public.market_outcomes for select using (true);
create policy "Public read trades" on public.trades for select using (true);

create policy "Users view own profile" on public.profiles for select using (auth.uid() = id);
create policy "Users update own display_name" on public.profiles for update using (auth.uid() = id);

create policy "Users manage own watchlists" on public.watchlists for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users view own orders" on public.orders for select using (auth.uid() = user_id);
create policy "Users view own positions" on public.positions for select using (auth.uid() = user_id);
create policy "Users manage own notifications" on public.notifications for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
