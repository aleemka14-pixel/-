-- ============================================================================
-- MATRIX PREDICTION MARKET PLATFORM — PRODUCTION SUPABASE SCHEMA & RLS
-- ============================================================================
-- Non-destructive, dependency-aware, and safe to run multiple times.
-- Preserves existing data, Firebase integrations, and all MATRIX features.
-- Never uses DROP TABLE, TRUNCATE, or CASCADE.

create extension if not exists "pgcrypto";

-- ============================================================================
-- 0. SHARED TRIGGER & SANITIZATION HELPERS
-- ============================================================================
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.sanitize_http_url(p_url text)
returns text
language sql
immutable
security invoker
set search_path = public, pg_temp
as $$
  select case
    when p_url is null then ''
    when left(trim(p_url), 1024) ~* '^https?://[^\s<>"]+$'
      then left(trim(p_url), 1024)
    else ''
  end;
$$;

-- ============================================================================
-- 1. CATEGORIES
-- ============================================================================
create table if not exists public.categories (
  id text primary key,
  name text not null unique,
  slug text not null unique,
  description text default '',
  enabled boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

alter table if exists public.categories add column if not exists description text default '';
alter table if exists public.categories add column if not exists enabled boolean not null default true;
alter table if exists public.categories add column if not exists sort_order integer not null default 0;
alter table if exists public.categories add column if not exists created_at timestamptz not null default now();

-- ============================================================================
-- 2. USER PROFILES (Linked to Supabase auth.users)
-- ============================================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  display_name text not null,
  avatar_url text default '',
  auth_provider text not null default 'email',
  role text not null default 'Standard User' constraint chk_profiles_role check (role in ('Super Admin', 'Admin', 'Moderator', 'Support Agent', 'Standard User')),
  status text not null default 'active' constraint chk_profiles_status check (status in ('active', 'suspended', 'banned')),
  kyc_status text not null default 'unverified' constraint chk_profiles_kyc_status check (kyc_status in ('unverified', 'pending', 'verified', 'rejected')),
  country_code text not null default 'US',
  demo_balance numeric(14,2) not null default 2500.00 constraint chk_profiles_demo_balance check (demo_balance >= 0),
  prod_balance numeric(14,2) not null default 0.00 constraint chk_profiles_prod_balance check (prod_balance >= 0),
  realized_pnl numeric(14,2) not null default 0.00,
  total_volume numeric(14,2) not null default 0.00 constraint chk_profiles_total_volume check (total_volume >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Complete column upgrades for pre-existing categories and profiles tables
alter table if exists public.categories add column if not exists name text;
alter table if exists public.categories add column if not exists slug text;

alter table if exists public.profiles add column if not exists email text;
alter table if exists public.profiles add column if not exists display_name text;
alter table if exists public.profiles add column if not exists avatar_url text default '';
alter table if exists public.profiles add column if not exists auth_provider text not null default 'email';
alter table if exists public.profiles add column if not exists role text not null default 'Standard User';
alter table if exists public.profiles add column if not exists status text not null default 'active';
alter table if exists public.profiles add column if not exists kyc_status text not null default 'unverified';
alter table if exists public.profiles add column if not exists country_code text not null default 'US';
alter table if exists public.profiles add column if not exists demo_balance numeric(14,2) not null default 2500.00;
alter table if exists public.profiles add column if not exists prod_balance numeric(14,2) not null default 0.00;
alter table if exists public.profiles add column if not exists realized_pnl numeric(14,2) not null default 0.00;
alter table if exists public.profiles add column if not exists total_volume numeric(14,2) not null default 0.00;
alter table if exists public.profiles add column if not exists created_at timestamptz not null default now();
alter table if exists public.profiles add column if not exists updated_at timestamptz not null default now();

-- ============================================================================
-- 2B. WALLETS & GENUINE DOUBLE-ENTRY LEDGER TABLES (Additive & Immutable)
-- ============================================================================
create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  mode text not null default 'demo' constraint chk_wallets_mode check (mode in ('demo', 'production')),
  currency text not null default 'USD',
  available_balance numeric(14,2) not null default 0.00 constraint chk_wallets_available check (available_balance >= 0),
  locked_balance numeric(14,2) not null default 0.00 constraint chk_wallets_locked check (locked_balance >= 0),
  pending_balance numeric(14,2) not null default 0.00 constraint chk_wallets_pending check (pending_balance >= 0),
  total_deposited numeric(14,2) not null default 0.00 constraint chk_wallets_deposited check (total_deposited >= 0),
  total_withdrawn numeric(14,2) not null default 0.00 constraint chk_wallets_withdrawn check (total_withdrawn >= 0),
  total_fees_paid numeric(14,2) not null default 0.00 constraint chk_wallets_fees check (total_fees_paid >= 0),
  realized_pnl numeric(14,2) not null default 0.00,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_wallets_user_mode unique (user_id, mode)
);

-- Upgrade pre-existing wallets tables before triggers/backfills reference columns
alter table if exists public.wallets add column if not exists mode text not null default 'demo';
alter table if exists public.wallets add column if not exists currency text not null default 'USD';
alter table if exists public.wallets add column if not exists available_balance numeric(14,2) not null default 0.00;
alter table if exists public.wallets add column if not exists locked_balance numeric(14,2) not null default 0.00;
alter table if exists public.wallets add column if not exists pending_balance numeric(14,2) not null default 0.00;
alter table if exists public.wallets add column if not exists total_deposited numeric(14,2) not null default 0.00;
alter table if exists public.wallets add column if not exists total_withdrawn numeric(14,2) not null default 0.00;
alter table if exists public.wallets add column if not exists total_fees_paid numeric(14,2) not null default 0.00;
alter table if exists public.wallets add column if not exists realized_pnl numeric(14,2) not null default 0.00;
alter table if exists public.wallets add column if not exists created_at timestamptz not null default now();
alter table if exists public.wallets add column if not exists updated_at timestamptz not null default now();

drop trigger if exists trg_wallets_updated_at on public.wallets;
create trigger trg_wallets_updated_at
  before update on public.wallets
  for each row execute function public.set_updated_at();

create table if not exists public.ledger_journals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete restrict,
  wallet_id uuid not null references public.wallets(id) on delete restrict,
  mode text not null constraint chk_ledger_journals_mode check (mode in ('demo', 'production')),
  entry_type text not null constraint chk_ledger_journals_type check (
    entry_type in (
      'opening_balance',
      'demo_allocation',
      'deposit_confirmed',
      'withdrawal_reserved',
      'withdrawal_completed',
      'withdrawal_refunded',
      'trade_reserve',
      'trade_release',
      'trade_fill',
      'trade_sell_proceeds',
      'settlement_payout',
      'adjustment'
    )
  ),
  reference_id text not null default '',
  idempotency_key text not null,
  request_hash text not null default '',
  total_debits numeric(14,2) not null constraint chk_ledger_journals_debits check (total_debits > 0),
  total_credits numeric(14,2) not null constraint chk_ledger_journals_credits check (total_credits > 0 and total_credits = total_debits),
  description text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint uq_ledger_journals_user_mode_idempotency unique (user_id, mode, idempotency_key)
);

create table if not exists public.ledger_postings (
  id uuid primary key default gen_random_uuid(),
  journal_id uuid not null references public.ledger_journals(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  mode text not null constraint chk_ledger_postings_mode check (mode in ('demo', 'production')),
  account_code text not null constraint chk_ledger_postings_account check (length(trim(account_code)) > 0),
  direction text not null constraint chk_ledger_postings_direction check (direction in ('DEBIT', 'CREDIT')),
  amount numeric(14,2) not null constraint chk_ledger_postings_amount check (amount > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.ledger_entries (
  id text primary key default ('LDG-' || upper(replace(gen_random_uuid()::text, '-', ''))),
  journal_id uuid references public.ledger_journals(id) on delete restrict,
  user_id uuid not null references public.profiles(id) on delete restrict,
  wallet_id uuid not null references public.wallets(id) on delete restrict,
  mode text not null constraint chk_ledger_entries_mode check (mode in ('demo', 'production')),
  entry_type text not null constraint chk_ledger_entries_type check (
    entry_type in (
      'opening_balance',
      'demo_allocation',
      'deposit_confirmed',
      'withdrawal_reserved',
      'withdrawal_completed',
      'withdrawal_refunded',
      'trade_reserve',
      'trade_release',
      'trade_fill',
      'trade_sell_proceeds',
      'settlement_payout',
      'adjustment'
    )
  ),
  debit_account text not null,
  credit_account text not null,
  amount numeric(14,2) not null constraint chk_ledger_entries_amount check (amount > 0),
  available_before numeric(14,2) not null constraint chk_ledger_entries_avail_before check (available_before >= 0),
  available_after numeric(14,2) not null constraint chk_ledger_entries_avail_after check (available_after >= 0),
  locked_before numeric(14,2) not null constraint chk_ledger_entries_locked_before check (locked_before >= 0),
  locked_after numeric(14,2) not null constraint chk_ledger_entries_locked_after check (locked_after >= 0),
  pending_before numeric(14,2) not null default 0 constraint chk_ledger_entries_pending_before check (pending_before >= 0),
  pending_after numeric(14,2) not null default 0 constraint chk_ledger_entries_pending_after check (pending_after >= 0),
  reference_id text not null default '',
  idempotency_key text not null,
  request_hash text not null default '',
  description text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint chk_ledger_entries_accounts check (
    length(trim(debit_account)) > 0
    and length(trim(credit_account)) > 0
    and debit_account <> credit_account
  ),
  constraint uq_ledger_entries_user_mode_idempotency unique (user_id, mode, idempotency_key)
);

-- Non-destructive column upgrades for pre-existing ledger tables
alter table if exists public.ledger_entries add column if not exists journal_id uuid references public.ledger_journals(id) on delete restrict;
alter table if exists public.ledger_entries add column if not exists pending_before numeric(14,2) not null default 0;
alter table if exists public.ledger_entries add column if not exists pending_after numeric(14,2) not null default 0;
alter table if exists public.ledger_entries add column if not exists reference_id text not null default '';
alter table if exists public.ledger_entries add column if not exists request_hash text not null default '';
alter table if exists public.ledger_entries add column if not exists description text not null default '';
alter table if exists public.ledger_entries add column if not exists metadata jsonb not null default '{}'::jsonb;
alter table if exists public.ledger_entries add column if not exists created_at timestamptz not null default now();

-- Enforce strict append-only immutability on double-entry ledger tables
create or replace function public.prevent_ledger_mutation()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  raise exception '% is immutable; append a compensating entry instead of %', tg_table_name, tg_op;
end;
$$;

drop trigger if exists trg_prevent_ledger_mutation on public.ledger_entries;
create trigger trg_prevent_ledger_mutation
  before update or delete on public.ledger_entries
  for each row execute function public.prevent_ledger_mutation();

drop trigger if exists trg_prevent_journal_mutation on public.ledger_journals;
create trigger trg_prevent_journal_mutation
  before update or delete on public.ledger_journals
  for each row execute function public.prevent_ledger_mutation();

drop trigger if exists trg_prevent_posting_mutation on public.ledger_postings;
create trigger trg_prevent_posting_mutation
  before update or delete on public.ledger_postings
  for each row execute function public.prevent_ledger_mutation();

-- Deferrable accounting check: every journal must commit with >=2 legs and SUM(DEBIT) = SUM(CREDIT)
create or replace function public.verify_journal_balanced()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_journal_id uuid;
  v_journal public.ledger_journals%rowtype;
  v_debits numeric(14,2);
  v_credits numeric(14,2);
  v_cnt bigint;
begin
  v_journal_id := case when tg_table_name = 'ledger_journals' then new.id else new.journal_id end;
  if v_journal_id is null then
    raise exception 'Ledger posting requires a valid journal_id';
  end if;

  select * into v_journal from public.ledger_journals j where j.id = v_journal_id;
  if not found then
    raise exception 'Referenced ledger journal % does not exist', v_journal_id;
  end if;

  select
    count(*),
    coalesce(sum(case when lp.direction = 'DEBIT' then lp.amount else 0 end), 0),
    coalesce(sum(case when lp.direction = 'CREDIT' then lp.amount else 0 end), 0)
  into v_cnt, v_debits, v_credits
  from public.ledger_postings lp
  where lp.journal_id = v_journal_id;

  if v_cnt < 2 then
    raise exception 'Unbalanced double-entry journal %: requires at least 2 postings (found %)', v_journal_id, v_cnt;
  end if;
  if v_debits <= 0 or v_debits <> v_credits then
    raise exception 'Unbalanced double-entry journal %: debits (%) <> credits (%)', v_journal_id, v_debits, v_credits;
  end if;
  if v_debits <> v_journal.total_debits or v_credits <> v_journal.total_credits then
    raise exception 'Double-entry journal % header totals (%/%) mismatch postings (%/%)',
      v_journal_id, v_journal.total_debits, v_journal.total_credits, v_debits, v_credits;
  end if;

  return null;
end;
$$;

drop trigger if exists trg_verify_journal_balanced_on_journal on public.ledger_journals;
create constraint trigger trg_verify_journal_balanced_on_journal
  after insert on public.ledger_journals
  deferrable initially deferred
  for each row execute function public.verify_journal_balanced();

drop trigger if exists trg_verify_journal_balanced_on_posting on public.ledger_postings;
create constraint trigger trg_verify_journal_balanced_on_posting
  after insert on public.ledger_postings
  deferrable initially deferred
  for each row execute function public.verify_journal_balanced();

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id text not null,
  actor_role text not null default 'System',
  action text not null,
  module text not null,
  target_id text,
  before_state jsonb,
  after_state jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table if exists public.audit_logs add column if not exists actor_role text not null default 'System';
alter table if exists public.audit_logs add column if not exists target_id text;
alter table if exists public.audit_logs add column if not exists before_state jsonb;
alter table if exists public.audit_logs add column if not exists after_state jsonb;
alter table if exists public.audit_logs add column if not exists metadata jsonb not null default '{}'::jsonb;
alter table if exists public.audit_logs add column if not exists created_at timestamptz not null default now();


-- ============================================================================
-- 2C. AUTH PROFILE PROVISIONING & PRIVILEGE PROTECTION TRIGGERS
-- ============================================================================
-- Automatically create/sync profile + wallet rows on Google OAuth sign-in or
-- Email signup. Reads authoritative email and provider exclusively from
-- auth.users and preserves any user-selected display_name or avatar_url.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  resolved_name text;
  resolved_avatar text;
  resolved_provider text;
  resolved_email text;
  v_demo_wallet_id uuid;
  v_journal_id uuid;
  v_idem text;
  v_hash text;
begin
  if tg_table_schema <> 'auth' or tg_table_name <> 'users' then
    raise exception 'handle_new_user may only run as an auth.users trigger';
  end if;

  resolved_email := lower(trim(coalesce(new.email, '')));
  resolved_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(split_part(resolved_email, '@', 1), ''),
    'Matrix Trader'
  );
  resolved_avatar := public.sanitize_http_url(
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'avatar_url'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'picture'), ''),
      ''
    )
  );
  resolved_provider := lower(coalesce(
    nullif(trim(new.raw_app_meta_data ->> 'provider'), ''),
    nullif(trim(new.raw_app_meta_data -> 'providers' ->> 0), ''),
    'email'
  ));

  insert into public.profiles (id, email, display_name, avatar_url, auth_provider)
  values (
    new.id,
    resolved_email,
    left(resolved_name, 80),
    resolved_avatar,
    left(resolved_provider, 32)
  )
  on conflict (id) do update
    set email = case
          when excluded.email <> '' then excluded.email
          else public.profiles.email
        end,
        display_name = coalesce(nullif(trim(public.profiles.display_name), ''), excluded.display_name),
        avatar_url = coalesce(nullif(public.sanitize_http_url(public.profiles.avatar_url), ''), excluded.avatar_url),
        auth_provider = coalesce(nullif(trim(public.profiles.auth_provider), ''), excluded.auth_provider),
        updated_at = now();

  -- Never classify virtual demo balance as real deposits (total_deposited stays 0.00)
  insert into public.wallets (user_id, mode, available_balance, total_deposited)
  values (new.id, 'demo', 2500.00, 0.00)
  on conflict (user_id, mode) do nothing
  returning id into v_demo_wallet_id;

  insert into public.wallets (user_id, mode, available_balance, total_deposited)
  values (new.id, 'production', 0.00, 0.00)
  on conflict (user_id, mode) do nothing;

  if v_demo_wallet_id is not null then
    v_idem := 'demo_initial_allocation_' || new.id::text;
    v_hash := encode(sha256(convert_to(format('%s|demo|demo_allocation|matrix:demo_faucet|user:%s:available|2500.00|2500.00|0.00|0.00|0.00|0.00|signup_demo', new.id, new.id), 'UTF8')), 'hex');
    insert into public.ledger_journals (
      user_id, wallet_id, mode, entry_type, reference_id, idempotency_key, request_hash,
      total_debits, total_credits, description, metadata
    )
    values (
      new.id, v_demo_wallet_id, 'demo', 'demo_allocation', 'signup_demo', v_idem, v_hash,
      2500.00, 2500.00, 'Initial virtual demo trading credit',
      jsonb_build_object('source', 'auth.users', 'virtualCredit', true)
    )
    on conflict (user_id, mode, idempotency_key) do nothing
    returning id into v_journal_id;

    if v_journal_id is not null then
      insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
      values
        (v_journal_id, new.id, 'demo', 'matrix:demo_faucet', 'DEBIT', 2500.00),
        (v_journal_id, new.id, 'demo', format('user:%s:available', new.id), 'CREDIT', 2500.00);

      insert into public.ledger_entries (
        journal_id, user_id, wallet_id, mode, entry_type, debit_account, credit_account, amount,
        available_before, available_after, locked_before, locked_after, pending_before, pending_after,
        reference_id, idempotency_key, request_hash, description, metadata
      )
      values (
        v_journal_id, new.id, v_demo_wallet_id, 'demo', 'demo_allocation',
        'matrix:demo_faucet', format('user:%s:available', new.id), 2500.00,
        0.00, 2500.00, 0.00, 0.00, 0.00, 0.00,
        'signup_demo', v_idem, v_hash, 'Initial virtual demo trading credit',
        jsonb_build_object('source', 'auth.users', 'virtualCredit', true)
      )
      on conflict (user_id, mode, idempotency_key) do nothing;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

drop trigger if exists on_auth_user_updated on auth.users;
create trigger on_auth_user_updated
  after update of email, raw_user_meta_data, raw_app_meta_data on auth.users
  for each row
  when (
    old.email is distinct from new.email
    or old.raw_user_meta_data is distinct from new.raw_user_meta_data
    or old.raw_app_meta_data is distinct from new.raw_app_meta_data
  )
  execute function public.handle_new_user();

-- Protect balances, admin roles, KYC, account status, and identity columns.
-- Blocks direct client INSERT and locks protected columns on client UPDATE,
-- while preserving trusted service_role, postgres, and SECURITY DEFINER writes.
create or replace function public.protect_profile_privileged_fields()
returns trigger
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  claims_raw text;
  jwt_role text;
  is_client_role boolean;
  is_trusted_caller boolean;
begin
  claims_raw := nullif(current_setting('request.jwt.claims', true), '');
  jwt_role := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    case
      when claims_raw is not null then nullif(claims_raw::jsonb ->> 'role', '')
      else null
    end
  );

  is_client_role := (current_user in ('authenticated', 'anon'));
  is_trusted_caller := (
    not is_client_role
    and (
      current_user in ('service_role', 'postgres', 'supabase_admin', 'supabase_auth_admin')
      or coalesce(jwt_role, '') = 'service_role'
      or coalesce(current_setting('matrix.trusted_rpc', true), '') = 'on'
    )
    and coalesce(jwt_role, '') not in ('authenticated', 'anon')
  );

  -- Allow internal SECURITY DEFINER RPCs (when running inside an authenticated JWT context)
  if not is_client_role
     and current_user in ('postgres', 'supabase_admin', 'supabase_auth_admin')
     and coalesce(current_setting('matrix.trusted_rpc', true), '') = 'on' then
    is_trusted_caller := true;
  end if;

  if tg_op = 'INSERT' then
    if is_client_role or (not is_trusted_caller and coalesce(jwt_role, '') in ('authenticated', 'anon')) then
      raise exception 'Direct client profile creation is disabled; profiles are provisioned from auth.users';
    end if;
    new.avatar_url := public.sanitize_http_url(new.avatar_url);
  elsif tg_op = 'UPDATE' then
    if not is_trusted_caller then
      new.id := old.id;
      new.email := old.email;
      new.auth_provider := old.auth_provider;
      new.role := old.role;
      new.status := old.status;
      new.kyc_status := old.kyc_status;
      new.demo_balance := old.demo_balance;
      new.prod_balance := old.prod_balance;
      new.realized_pnl := old.realized_pnl;
      new.total_volume := old.total_volume;
      new.created_at := old.created_at;
      new.display_name := coalesce(nullif(left(trim(coalesce(new.display_name, '')), 80), ''), old.display_name);
      new.avatar_url := case
        when new.avatar_url is null then coalesce(old.avatar_url, '')
        else public.sanitize_http_url(new.avatar_url)
      end;
      new.country_code := upper(left(coalesce(nullif(regexp_replace(trim(coalesce(new.country_code, '')), '[^A-Za-z]', '', 'g'), ''), old.country_code, 'US'), 2));
    else
      new.avatar_url := public.sanitize_http_url(new.avatar_url);
    end if;
  end if;

  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_protect_profile_privileged_fields on public.profiles;
create trigger trg_protect_profile_privileged_fields
  before insert or update on public.profiles
  for each row execute function public.protect_profile_privileged_fields();

-- ============================================================================
-- 3. PREDICTION MARKETS
-- ============================================================================
create table if not exists public.markets (
  id text primary key,
  title text not null,
  subtitle text default '',
  description text not null,
  category text not null,
  format text not null default 'binary' constraint chk_markets_format check (format in ('binary', 'multi')),
  status text not null default 'Open' constraint chk_markets_status check (status in ('Draft', 'Pending Approval', 'Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved', 'Cancelled')),
  featured boolean not null default false,
  trending_score numeric(6,2) not null default 50,
  yes_price integer not null default 50 constraint chk_markets_yes_price check (yes_price between 1 and 99),
  no_price integer not null default 50 constraint chk_markets_no_price check (no_price between 1 and 99),
  change_24h numeric(6,2) not null default 0,
  volume_total numeric(16,2) not null default 0 constraint chk_markets_volume_total check (volume_total >= 0),
  volume_24h numeric(16,2) not null default 0 constraint chk_markets_volume_24h check (volume_24h >= 0),
  liquidity numeric(16,2) not null default 0 constraint chk_markets_liquidity check (liquidity >= 0),
  open_interest numeric(16,2) not null default 0 constraint chk_markets_open_interest check (open_interest >= 0),
  closes_at timestamptz not null,
  resolution_date timestamptz not null,
  resolution_rules text not null,
  resolution_source text default 'Matrix Resolution Desk',
  winning_outcome_id text,
  image_key text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.markets add column if not exists title text;
alter table if exists public.markets add column if not exists subtitle text default '';
alter table if exists public.markets add column if not exists description text default '';
alter table if exists public.markets add column if not exists category text default 'General';
alter table if exists public.markets add column if not exists format text not null default 'binary';
alter table if exists public.markets add column if not exists status text not null default 'Open';
alter table if exists public.markets add column if not exists featured boolean not null default false;
alter table if exists public.markets add column if not exists trending_score numeric(6,2) not null default 50;
alter table if exists public.markets add column if not exists yes_price integer not null default 50;
alter table if exists public.markets add column if not exists no_price integer not null default 50;
alter table if exists public.markets add column if not exists change_24h numeric(6,2) not null default 0;
alter table if exists public.markets add column if not exists volume_total numeric(16,2) not null default 0;
alter table if exists public.markets add column if not exists volume_24h numeric(16,2) not null default 0;
alter table if exists public.markets add column if not exists liquidity numeric(16,2) not null default 0;
alter table if exists public.markets add column if not exists open_interest numeric(16,2) not null default 0;
alter table if exists public.markets add column if not exists closes_at timestamptz not null default (now() + interval '30 days');
alter table if exists public.markets add column if not exists resolution_date timestamptz not null default (now() + interval '31 days');
alter table if exists public.markets add column if not exists resolution_rules text default '';
alter table if exists public.markets add column if not exists resolution_source text default 'Matrix Resolution Desk';
alter table if exists public.markets add column if not exists winning_outcome_id text;
alter table if exists public.markets add column if not exists image_key text;
alter table if exists public.markets add column if not exists created_at timestamptz not null default now();
alter table if exists public.markets add column if not exists updated_at timestamptz not null default now();

drop trigger if exists trg_markets_updated_at on public.markets;
create trigger trg_markets_updated_at
  before update on public.markets
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 4. MARKET OUTCOMES & RESOLUTION LOG
-- ============================================================================
create table if not exists public.market_outcomes (
  id text not null,
  market_id text not null references public.markets(id) on delete cascade,
  label text not null,
  price integer not null constraint chk_market_outcomes_price check (price between 1 and 99),
  liquidity numeric(16,2) not null default 0 constraint chk_market_outcomes_liquidity check (liquidity >= 0),
  primary key (market_id, id)
);

alter table if exists public.market_outcomes add column if not exists label text default '';
alter table if exists public.market_outcomes add column if not exists price integer not null default 50;
alter table if exists public.market_outcomes add column if not exists liquidity numeric(16,2) not null default 0;

create table if not exists public.market_resolutions (
  market_id text primary key references public.markets(id) on delete restrict,
  outcome_id text,
  cancelled boolean not null default false,
  actor_id text not null,
  resolution_note text not null default '',
  settled_positions_count integer not null default 0 constraint chk_market_resolutions_positions check (settled_positions_count >= 0),
  cancelled_orders_count integer not null default 0 constraint chk_market_resolutions_orders check (cancelled_orders_count >= 0),
  released_margin_usd numeric(14,2) not null default 0 constraint chk_market_resolutions_released check (released_margin_usd >= 0),
  expected_payout_usd numeric(14,2) not null default 0 constraint chk_market_resolutions_expected_payout check (expected_payout_usd >= 0),
  total_payout_usd numeric(14,2) not null default 0 constraint chk_market_resolutions_payout check (total_payout_usd >= 0),
  reconciled boolean not null default true,
  created_at timestamptz not null default now()
);

alter table if exists public.market_resolutions add column if not exists outcome_id text;
alter table if exists public.market_resolutions add column if not exists cancelled boolean not null default false;
alter table if exists public.market_resolutions add column if not exists actor_id text not null default 'system';
alter table if exists public.market_resolutions add column if not exists resolution_note text not null default '';
alter table if exists public.market_resolutions add column if not exists settled_positions_count integer not null default 0;
alter table if exists public.market_resolutions add column if not exists cancelled_orders_count integer not null default 0;
alter table if exists public.market_resolutions add column if not exists released_margin_usd numeric(14,2) not null default 0;
alter table if exists public.market_resolutions add column if not exists expected_payout_usd numeric(14,2) not null default 0;
alter table if exists public.market_resolutions add column if not exists total_payout_usd numeric(14,2) not null default 0;
alter table if exists public.market_resolutions add column if not exists reconciled boolean not null default true;
alter table if exists public.market_resolutions add column if not exists created_at timestamptz not null default now();

-- ============================================================================
-- 5. WATCHLISTS
-- ============================================================================
create table if not exists public.watchlists (
  user_id uuid not null references public.profiles(id) on delete cascade,
  market_id text not null references public.markets(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, market_id)
);

alter table if exists public.watchlists add column if not exists created_at timestamptz not null default now();

-- ============================================================================
-- 6. ORDERS
-- ============================================================================
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  market_id text not null references public.markets(id) on delete cascade,
  outcome_id text not null,
  action text not null constraint chk_orders_action check (action in ('BUY', 'SELL')),
  order_type text not null constraint chk_orders_type check (order_type in ('MARKET', 'LIMIT')),
  shares numeric(14,2) not null constraint chk_orders_shares check (shares > 0),
  filled_shares numeric(14,2) not null default 0 constraint chk_orders_filled_shares check (filled_shares >= 0 and filled_shares <= shares),
  limit_price integer not null constraint chk_orders_limit_price check (limit_price between 1 and 99),
  avg_fill_price numeric(6,2) not null default 0 constraint chk_orders_avg_fill_price check (avg_fill_price >= 0),
  total_cost_usd numeric(14,2) not null default 0 constraint chk_orders_total_cost check (total_cost_usd >= 0),
  total_fee_usd numeric(14,2) not null default 0 constraint chk_orders_total_fee check (total_fee_usd >= 0),
  reserved_amount_usd numeric(14,2) not null default 0 constraint chk_orders_reserved_amount check (reserved_amount_usd >= 0),
  mode text not null default 'demo' constraint chk_orders_mode check (mode in ('demo', 'production')),
  status text not null default 'open' constraint chk_orders_status check (status in ('open', 'partial', 'filled', 'cancelled')),
  idempotency_key text,
  request_hash text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table if exists public.orders add column if not exists outcome_id text;
alter table if exists public.orders add column if not exists action text not null default 'BUY';
alter table if exists public.orders add column if not exists order_type text not null default 'MARKET';
alter table if exists public.orders add column if not exists shares numeric(14,2) not null default 1;
alter table if exists public.orders add column if not exists filled_shares numeric(14,2) not null default 0;
alter table if exists public.orders add column if not exists limit_price integer not null default 50;
alter table if exists public.orders add column if not exists avg_fill_price numeric(6,2) not null default 0;
alter table if exists public.orders add column if not exists total_cost_usd numeric(14,2) not null default 0;
alter table if exists public.orders add column if not exists total_fee_usd numeric(14,2) not null default 0;
alter table if exists public.orders add column if not exists reserved_amount_usd numeric(14,2) not null default 0;
alter table if exists public.orders add column if not exists mode text not null default 'demo';
alter table if exists public.orders add column if not exists status text not null default 'open';
alter table if exists public.orders add column if not exists idempotency_key text;
alter table if exists public.orders add column if not exists request_hash text not null default '';
alter table if exists public.orders add column if not exists created_at timestamptz not null default now();
alter table if exists public.orders add column if not exists updated_at timestamptz not null default now();

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at
  before update on public.orders
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 7. TRADES (Participant UUIDs protected by RLS; public reads use public_trade_feed)
-- ============================================================================
create table if not exists public.trades (
  id uuid primary key default gen_random_uuid(),
  market_id text not null references public.markets(id) on delete cascade,
  outcome_id text not null,
  buyer_user_id uuid references public.profiles(id) on delete set null,
  seller_user_id uuid references public.profiles(id) on delete set null,
  buy_order_id uuid references public.orders(id) on delete set null,
  sell_order_id uuid references public.orders(id) on delete set null,
  shares numeric(14,2) not null constraint chk_trades_shares check (shares > 0),
  price integer not null constraint chk_trades_price check (price between 1 and 99),
  notional_usd numeric(14,2) not null constraint chk_trades_notional check (notional_usd >= 0),
  fee_usd numeric(14,2) not null default 0 constraint chk_trades_fee check (fee_usd >= 0),
  mode text not null default 'demo' constraint chk_trades_mode check (mode in ('demo', 'production')),
  liquidity_source text not null default 'orderbook_p2p' constraint chk_trades_liquidity_source check (liquidity_source in ('orderbook_p2p', 'matrix_amm_pool', 'legacy')),
  created_at timestamptz not null default now()
);

alter table if exists public.trades add column if not exists buyer_user_id uuid references public.profiles(id) on delete set null;
alter table if exists public.trades add column if not exists seller_user_id uuid references public.profiles(id) on delete set null;
alter table if exists public.trades add column if not exists buy_order_id uuid references public.orders(id) on delete set null;
alter table if exists public.trades add column if not exists sell_order_id uuid references public.orders(id) on delete set null;
alter table if exists public.trades add column if not exists shares numeric(14,2) not null default 1;
alter table if exists public.trades add column if not exists price integer not null default 50;
alter table if exists public.trades add column if not exists notional_usd numeric(14,2) not null default 0;
alter table if exists public.trades add column if not exists fee_usd numeric(14,2) not null default 0;
alter table if exists public.trades add column if not exists mode text not null default 'demo';
alter table if exists public.trades add column if not exists liquidity_source text not null default 'orderbook_p2p';
alter table if exists public.trades add column if not exists created_at timestamptz not null default now();

-- ============================================================================
-- 8. POSITIONS
-- ============================================================================
create table if not exists public.positions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  market_id text not null references public.markets(id) on delete cascade,
  outcome_id text not null,
  mode text not null default 'demo' constraint chk_positions_mode check (mode in ('demo', 'production')),
  shares numeric(14,2) not null default 0 constraint chk_positions_shares check (shares >= 0),
  avg_entry_price numeric(6,2) not null default 0 constraint chk_positions_avg_entry check (avg_entry_price >= 0),
  cost_basis numeric(14,2) not null default 0 constraint chk_positions_cost_basis check (cost_basis >= 0),
  realized_pnl numeric(14,2) not null default 0,
  status text not null default 'open' constraint chk_positions_status check (status in ('open', 'closed', 'settled')),
  updated_at timestamptz not null default now(),
  constraint uq_positions_user_market_outcome_mode unique (user_id, market_id, outcome_id, mode)
);

alter table if exists public.positions add column if not exists shares numeric(14,2) not null default 0;
alter table if exists public.positions add column if not exists avg_entry_price numeric(6,2) not null default 0;
alter table if exists public.positions add column if not exists mode text not null default 'demo';
alter table if exists public.positions add column if not exists cost_basis numeric(14,2) not null default 0;
alter table if exists public.positions add column if not exists realized_pnl numeric(14,2) not null default 0;
alter table if exists public.positions add column if not exists status text not null default 'open';
alter table if exists public.positions add column if not exists updated_at timestamptz not null default now();

drop trigger if exists trg_positions_updated_at on public.positions;
create trigger trg_positions_updated_at
  before update on public.positions
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 9. NOTIFICATIONS (SELECT-only for owners; mutations strictly server-side/RPC)
-- ============================================================================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  message text not null,
  type text not null default 'info' constraint chk_notifications_type check (type in ('info', 'success', 'warning', 'error')),
  read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table if exists public.notifications add column if not exists title text not null default '';
alter table if exists public.notifications add column if not exists message text not null default '';
alter table if exists public.notifications add column if not exists type text not null default 'info';
alter table if exists public.notifications add column if not exists read boolean not null default false;
alter table if exists public.notifications add column if not exists created_at timestamptz not null default now();

-- ============================================================================
-- 10. PUBLIC ANONYMIZED TRADE FEED PROJECTION (No participant IDs, no mode)
-- ============================================================================
-- Synced automatically from public.trades via trigger so public views and RPCs
-- run with security_invoker = true and never bypass RLS on public.trades.
create table if not exists public.public_trade_feed (
  id uuid primary key references public.trades(id) on delete cascade,
  market_id text not null references public.markets(id) on delete cascade,
  outcome_id text not null,
  shares numeric(14,2) not null constraint chk_public_trade_feed_shares check (shares > 0),
  price integer not null constraint chk_public_trade_feed_price check (price between 1 and 99),
  notional_usd numeric(14,2) not null constraint chk_public_trade_feed_notional check (notional_usd >= 0),
  fee_usd numeric(14,2) not null default 0 constraint chk_public_trade_feed_fee check (fee_usd >= 0),
  created_at timestamptz not null default now()
);

alter table if exists public.public_trade_feed add column if not exists outcome_id text;
alter table if exists public.public_trade_feed add column if not exists shares numeric(14,2) not null default 1;
alter table if exists public.public_trade_feed add column if not exists price integer not null default 50;
alter table if exists public.public_trade_feed add column if not exists notional_usd numeric(14,2) not null default 0;
alter table if exists public.public_trade_feed add column if not exists fee_usd numeric(14,2) not null default 0;
alter table if exists public.public_trade_feed add column if not exists created_at timestamptz not null default now();

create or replace function public.sync_public_trade_feed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_table_schema <> 'public' or tg_table_name <> 'trades' then
    raise exception 'sync_public_trade_feed may only run on public.trades';
  end if;

  if tg_op = 'DELETE' then
    delete from public.public_trade_feed where id = old.id;
    return old;
  end if;

  insert into public.public_trade_feed (
    id, market_id, outcome_id, shares, price, notional_usd, fee_usd, created_at
  )
  values (
    new.id, new.market_id, new.outcome_id, new.shares, new.price, new.notional_usd, new.fee_usd, new.created_at
  )
  on conflict (id) do update
    set market_id = excluded.market_id,
        outcome_id = excluded.outcome_id,
        shares = excluded.shares,
        price = excluded.price,
        notional_usd = excluded.notional_usd,
        fee_usd = excluded.fee_usd,
        created_at = excluded.created_at;

  return new;
end;
$$;

drop trigger if exists trg_sync_public_trade_feed on public.trades;
create trigger trg_sync_public_trade_feed
  after insert or update or delete on public.trades
  for each row execute function public.sync_public_trade_feed();

-- Non-destructive backfill for any existing trades
insert into public.public_trade_feed (
  id, market_id, outcome_id, shares, price, notional_usd, fee_usd, created_at
)
select
  t.id, t.market_id, t.outcome_id, t.shares, t.price, t.notional_usd, t.fee_usd, t.created_at
from public.trades t
where not exists (
  select 1 from public.public_trade_feed f where f.id = t.id
)
on conflict (id) do nothing;

-- ============================================================================
-- 11. SAFE UPGRADE MIGRATIONS: COMPOSITE FKs, EXACT UNIQUE CHECKS, CHECKS & BACKFILLS
-- ============================================================================
do $$
declare
  v_orphans bigint;
  v_fk_name text;
  v_fk_del char;
  v_has_exact_outcome_uq boolean := false;
  v_has_exact_pos_uq boolean := false;
  v_has_exact_wallet_uq boolean := false;
  v_existing_type_def text;
  v_prof record;
  v_w record;
  v_leg record;
  v_verified_dep numeric(14,2);
  v_journal_id uuid;
  v_idem text;
  v_hash text;
  v_debit_acct text;
  v_entry_type text;
  c_rec record;
begin
  -- 11.0 Ensure market_outcomes has an exact PK or UNIQUE constraint on (market_id, id)
  -- BEFORE adding any composite foreign keys referencing market_outcomes(market_id, id).
  select exists (
    select 1
    from pg_constraint con
    where con.conrelid = 'public.market_outcomes'::regclass
      and con.contype in ('p', 'u')
      and (
        select array_agg(att.attname::text order by k.ord)
        from unnest(con.conkey) with ordinality as k(attnum, ord)
        join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum
      ) = array['market_id', 'id']
  ) into v_has_exact_outcome_uq;

  if not v_has_exact_outcome_uq then
    select count(*) into v_orphans
    from (select 1 from public.market_outcomes group by market_id, id having count(*) > 1) dups;
    if v_orphans = 0 then
      alter table public.market_outcomes
        add constraint uq_market_outcomes_market_id_id unique (market_id, id);
    else
      raise exception '[MATRIX] Found % duplicate (market_id, id) group(s) in public.market_outcomes; resolve duplicates before adding composite FKs.', v_orphans;
    end if;
  end if;

  -- Ensure wallets has exact unique constraint on (user_id, mode)
  select exists (
    select 1
    from pg_constraint con
    where con.conrelid = 'public.wallets'::regclass
      and con.contype in ('p', 'u')
      and (
        select array_agg(att.attname::text order by k.ord)
        from unnest(con.conkey) with ordinality as k(attnum, ord)
        join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum
      ) = array['user_id', 'mode']
  ) into v_has_exact_wallet_uq;

  if not v_has_exact_wallet_uq then
    select count(*) into v_orphans
    from (select 1 from public.wallets group by user_id, mode having count(*) > 1) dups;
    if v_orphans = 0 then
      alter table public.wallets
        add constraint uq_wallets_user_mode unique (user_id, mode);
    else
      raise exception '[MATRIX] Found % duplicate (user_id, mode) group(s) in public.wallets; resolve duplicates before proceeding.', v_orphans;
    end if;
  end if;

  -- Safely upgrade chk_ledger_entries_type if an older version lacks opening_balance / demo_allocation
  select pg_get_constraintdef(con.oid)
  into v_existing_type_def
  from pg_constraint con
  where con.conrelid = 'public.ledger_entries'::regclass
    and con.contype = 'c'
    and con.conname = 'chk_ledger_entries_type';

  if v_existing_type_def is not null and v_existing_type_def not ilike '%opening_balance%' then
    alter table public.ledger_entries drop constraint chk_ledger_entries_type;
    alter table public.ledger_entries add constraint chk_ledger_entries_type check (
      entry_type in (
        'opening_balance',
        'demo_allocation',
        'deposit_confirmed',
        'withdrawal_reserved',
        'withdrawal_completed',
        'withdrawal_refunded',
        'trade_reserve',
        'trade_release',
        'trade_fill',
        'trade_sell_proceeds',
        'settlement_payout',
        'adjustment'
      )
    );
  end if;

  -- 11A. Ensure trades participant foreign keys use ON DELETE SET NULL so user deletion never fails
  select con.conname, con.confdeltype
  into v_fk_name, v_fk_del
  from pg_constraint con
  join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
  where con.conrelid = 'public.trades'::regclass
    and con.contype = 'f'
    and con.confrelid = 'public.profiles'::regclass
    and array_length(con.conkey, 1) = 1
    and att.attname = 'buyer_user_id'
  limit 1;

  if v_fk_name is not null and v_fk_del <> 'n' then
    execute format('alter table public.trades drop constraint %I', v_fk_name);
    alter table public.trades
      add constraint trades_buyer_user_id_fkey
      foreign key (buyer_user_id) references public.profiles(id) on delete set null;
  end if;

  v_fk_name := null;
  v_fk_del := null;
  select con.conname, con.confdeltype
  into v_fk_name, v_fk_del
  from pg_constraint con
  join pg_attribute att on att.attrelid = con.conrelid and att.attnum = con.conkey[1]
  where con.conrelid = 'public.trades'::regclass
    and con.contype = 'f'
    and con.confrelid = 'public.profiles'::regclass
    and array_length(con.conkey, 1) = 1
    and att.attname = 'seller_user_id'
  limit 1;

  if v_fk_name is not null and v_fk_del <> 'n' then
    execute format('alter table public.trades drop constraint %I', v_fk_name);
    alter table public.trades
      add constraint trades_seller_user_id_fkey
      foreign key (seller_user_id) references public.profiles(id) on delete set null;
  end if;

  -- 11B. Composite FK: markets(id, winning_outcome_id) -> market_outcomes(market_id, id)
  -- With MATCH SIMPLE (PostgreSQL default), rows with winning_outcome_id IS NULL are skipped cleanly.
  if not exists (
    select 1 from pg_constraint
    where conname = 'fk_markets_winning_outcome'
      and conrelid = 'public.markets'::regclass
  ) then
    select count(*) into v_orphans
    from public.markets m
    where m.winning_outcome_id is not null
      and not exists (
        select 1 from public.market_outcomes mo
        where mo.market_id = m.id and mo.id = m.winning_outcome_id
      );

    if v_orphans = 0 then
      alter table public.markets
        add constraint fk_markets_winning_outcome
        foreign key (id, winning_outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict;
    else
      raise warning '[MATRIX] % row(s) in public.markets have winning_outcome_id missing in public.market_outcomes; adding fk_markets_winning_outcome NOT VALID to protect future resolutions without deleting data.', v_orphans;
      alter table public.markets
        add constraint fk_markets_winning_outcome
        foreign key (id, winning_outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict
        not valid;
    end if;
  end if;

  -- 11C. Composite FK: market_resolutions(market_id, outcome_id) -> market_outcomes(market_id, id)
  if not exists (
    select 1 from pg_constraint
    where conname = 'fk_market_resolutions_outcome'
      and conrelid = 'public.market_resolutions'::regclass
  ) then
    select count(*) into v_orphans
    from public.market_resolutions r
    where r.outcome_id is not null
      and not exists (
        select 1 from public.market_outcomes mo
        where mo.market_id = r.market_id and mo.id = r.outcome_id
      );
    if v_orphans = 0 then
      alter table public.market_resolutions
        add constraint fk_market_resolutions_outcome
        foreign key (market_id, outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict;
    else
      alter table public.market_resolutions
        add constraint fk_market_resolutions_outcome
        foreign key (market_id, outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict
        not valid;
    end if;
  end if;

  -- 11D. Composite FK: orders(market_id, outcome_id) -> market_outcomes(market_id, id)
  if not exists (
    select 1 from pg_constraint
    where conname = 'fk_orders_market_outcome'
      and conrelid = 'public.orders'::regclass
  ) then
    select count(*) into v_orphans
    from public.orders o
    where not exists (
      select 1 from public.market_outcomes mo
      where mo.market_id = o.market_id and mo.id = o.outcome_id
    );
    if v_orphans = 0 then
      alter table public.orders
        add constraint fk_orders_market_outcome
        foreign key (market_id, outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict;
    else
      raise warning '[MATRIX] % row(s) in public.orders lack a matching public.market_outcomes row; adding fk_orders_market_outcome NOT VALID to protect new writes without deleting data.', v_orphans;
      alter table public.orders
        add constraint fk_orders_market_outcome
        foreign key (market_id, outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict
        not valid;
    end if;
  end if;

  -- 11E. Composite FK: trades(market_id, outcome_id) -> market_outcomes(market_id, id)
  if not exists (
    select 1 from pg_constraint
    where conname = 'fk_trades_market_outcome'
      and conrelid = 'public.trades'::regclass
  ) then
    select count(*) into v_orphans
    from public.trades t
    where not exists (
      select 1 from public.market_outcomes mo
      where mo.market_id = t.market_id and mo.id = t.outcome_id
    );
    if v_orphans = 0 then
      alter table public.trades
        add constraint fk_trades_market_outcome
        foreign key (market_id, outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict;
    else
      raise warning '[MATRIX] % row(s) in public.trades lack a matching public.market_outcomes row; adding fk_trades_market_outcome NOT VALID to protect new writes without deleting data.', v_orphans;
      alter table public.trades
        add constraint fk_trades_market_outcome
        foreign key (market_id, outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict
        not valid;
    end if;
  end if;

  -- 11F. Composite FK: positions(market_id, outcome_id) -> market_outcomes(market_id, id)
  if not exists (
    select 1 from pg_constraint
    where conname = 'fk_positions_market_outcome'
      and conrelid = 'public.positions'::regclass
  ) then
    select count(*) into v_orphans
    from public.positions p
    where not exists (
      select 1 from public.market_outcomes mo
      where mo.market_id = p.market_id and mo.id = p.outcome_id
    );
    if v_orphans = 0 then
      alter table public.positions
        add constraint fk_positions_market_outcome
        foreign key (market_id, outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict;
    else
      raise warning '[MATRIX] % row(s) in public.positions lack a matching public.market_outcomes row; adding fk_positions_market_outcome NOT VALID to protect new writes without deleting data.', v_orphans;
      alter table public.positions
        add constraint fk_positions_market_outcome
        foreign key (market_id, outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict
        not valid;
    end if;
  end if;

  -- 11G. Composite FK: public_trade_feed(market_id, outcome_id) -> market_outcomes(market_id, id)
  if not exists (
    select 1 from pg_constraint
    where conname = 'fk_public_trade_feed_market_outcome'
      and conrelid = 'public.public_trade_feed'::regclass
  ) then
    select count(*) into v_orphans
    from public.public_trade_feed f
    where not exists (
      select 1 from public.market_outcomes mo
      where mo.market_id = f.market_id and mo.id = f.outcome_id
    );
    if v_orphans = 0 then
      alter table public.public_trade_feed
        add constraint fk_public_trade_feed_market_outcome
        foreign key (market_id, outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict;
    else
      alter table public.public_trade_feed
        add constraint fk_public_trade_feed_market_outcome
        foreign key (market_id, outcome_id)
        references public.market_outcomes(market_id, id)
        on update cascade
        on delete restrict
        not valid;
    end if;
  end if;

  -- 11H. Exact column-array verification for positions(user_id, market_id, outcome_id, mode)
  select exists (
    select 1
    from pg_constraint con
    where con.conrelid = 'public.positions'::regclass
      and con.contype = 'u'
      and (
        select array_agg(att.attname::text order by k.ord)
        from unnest(con.conkey) with ordinality as k(attnum, ord)
        join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum
      ) = array['user_id', 'market_id', 'outcome_id', 'mode']
  ) into v_has_exact_pos_uq;

  if not v_has_exact_pos_uq then
    select count(*) into v_orphans
    from (
      select 1
      from public.positions
      group by user_id, market_id, outcome_id, mode
      having count(*) > 1
    ) dups;
    if v_orphans = 0 then
      alter table public.positions
        add constraint uq_positions_user_market_outcome_mode
        unique (user_id, market_id, outcome_id, mode);
    else
      raise warning '[MATRIX] Found % duplicate (user_id, market_id, outcome_id, mode) group(s) in public.positions; reconcile duplicates before adding uq_positions_user_market_outcome_mode.', v_orphans;
    end if;
  end if;

  -- 11I. Safe upgrade verification for critical CHECK constraints on pre-existing tables
  for c_rec in
    select * from (values
      ('public.profiles', 'chk_profiles_role', $$role in ('Super Admin', 'Admin', 'Moderator', 'Support Agent', 'Standard User')$$),
      ('public.profiles', 'chk_profiles_status', $$status in ('active', 'suspended', 'banned')$$),
      ('public.profiles', 'chk_profiles_kyc_status', $$kyc_status in ('unverified', 'pending', 'verified', 'rejected')$$),
      ('public.profiles', 'chk_profiles_demo_balance', $$demo_balance >= 0$$),
      ('public.profiles', 'chk_profiles_prod_balance', $$prod_balance >= 0$$),
      ('public.profiles', 'chk_profiles_total_volume', $$total_volume >= 0$$),
      ('public.wallets', 'chk_wallets_mode', $$mode in ('demo', 'production')$$),
      ('public.wallets', 'chk_wallets_available', $$available_balance >= 0$$),
      ('public.wallets', 'chk_wallets_locked', $$locked_balance >= 0$$),
      ('public.wallets', 'chk_wallets_pending', $$pending_balance >= 0$$),
      ('public.wallets', 'chk_wallets_deposited', $$total_deposited >= 0$$),
      ('public.wallets', 'chk_wallets_withdrawn', $$total_withdrawn >= 0$$),
      ('public.wallets', 'chk_wallets_fees', $$total_fees_paid >= 0$$),
      ('public.ledger_entries', 'chk_ledger_entries_mode', $$mode in ('demo', 'production')$$),
      ('public.ledger_entries', 'chk_ledger_entries_amount', $$amount > 0$$),
      ('public.ledger_entries', 'chk_ledger_entries_accounts', $$length(trim(debit_account)) > 0 and length(trim(credit_account)) > 0 and debit_account <> credit_account$$),
      ('public.markets', 'chk_markets_format', $$format in ('binary', 'multi')$$),
      ('public.markets', 'chk_markets_status', $$status in ('Draft', 'Pending Approval', 'Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved', 'Cancelled')$$),
      ('public.markets', 'chk_markets_yes_price', $$yes_price between 1 and 99$$),
      ('public.markets', 'chk_markets_no_price', $$no_price between 1 and 99$$),
      ('public.markets', 'chk_markets_volume_total', $$volume_total >= 0$$),
      ('public.markets', 'chk_markets_volume_24h', $$volume_24h >= 0$$),
      ('public.markets', 'chk_markets_liquidity', $$liquidity >= 0$$),
      ('public.markets', 'chk_markets_open_interest', $$open_interest >= 0$$),
      ('public.market_outcomes', 'chk_market_outcomes_price', $$price between 1 and 99$$),
      ('public.market_outcomes', 'chk_market_outcomes_liquidity', $$liquidity >= 0$$),
      ('public.market_resolutions', 'chk_market_resolutions_positions', $$settled_positions_count >= 0$$),
      ('public.market_resolutions', 'chk_market_resolutions_orders', $$cancelled_orders_count >= 0$$),
      ('public.market_resolutions', 'chk_market_resolutions_released', $$released_margin_usd >= 0$$),
      ('public.market_resolutions', 'chk_market_resolutions_expected_payout', $$expected_payout_usd >= 0$$),
      ('public.market_resolutions', 'chk_market_resolutions_payout', $$total_payout_usd >= 0$$),
      ('public.orders', 'chk_orders_action', $$action in ('BUY', 'SELL')$$),
      ('public.orders', 'chk_orders_type', $$order_type in ('MARKET', 'LIMIT')$$),
      ('public.orders', 'chk_orders_shares', $$shares > 0$$),
      ('public.orders', 'chk_orders_filled_shares', $$filled_shares >= 0 and filled_shares <= shares$$),
      ('public.orders', 'chk_orders_limit_price', $$limit_price between 1 and 99$$),
      ('public.orders', 'chk_orders_avg_fill_price', $$avg_fill_price >= 0$$),
      ('public.orders', 'chk_orders_total_cost', $$total_cost_usd >= 0$$),
      ('public.orders', 'chk_orders_total_fee', $$total_fee_usd >= 0$$),
      ('public.orders', 'chk_orders_reserved_amount', $$reserved_amount_usd >= 0$$),
      ('public.orders', 'chk_orders_mode', $$mode in ('demo', 'production')$$),
      ('public.orders', 'chk_orders_status', $$status in ('open', 'partial', 'filled', 'cancelled')$$),
      ('public.trades', 'chk_trades_shares', $$shares > 0$$),
      ('public.trades', 'chk_trades_price', $$price between 1 and 99$$),
      ('public.trades', 'chk_trades_notional', $$notional_usd >= 0$$),
      ('public.trades', 'chk_trades_fee', $$fee_usd >= 0$$),
      ('public.trades', 'chk_trades_mode', $$mode in ('demo', 'production')$$),
      ('public.trades', 'chk_trades_liquidity_source', $$liquidity_source in ('orderbook_p2p', 'matrix_amm_pool', 'legacy')$$),
      ('public.positions', 'chk_positions_mode', $$mode in ('demo', 'production')$$),
      ('public.positions', 'chk_positions_shares', $$shares >= 0$$),
      ('public.positions', 'chk_positions_avg_entry', $$avg_entry_price >= 0$$),
      ('public.positions', 'chk_positions_cost_basis', $$cost_basis >= 0$$),
      ('public.positions', 'chk_positions_status', $$status in ('open', 'closed', 'settled')$$),
      ('public.notifications', 'chk_notifications_type', $$type in ('info', 'success', 'warning', 'error')$$)
    ) as t(tbl, cname, expr)
  loop
    if not exists (
      select 1 from pg_constraint con
      where con.conrelid = c_rec.tbl::regclass
        and con.contype = 'c'
        and con.conname = c_rec.cname
    ) then
      execute format('select count(*) from %s where not (%s)', c_rec.tbl, c_rec.expr) into v_orphans;
      if v_orphans = 0 then
        execute format('alter table %s add constraint %I check (%s)', c_rec.tbl, c_rec.cname, c_rec.expr);
      else
        raise warning '[MATRIX] % row(s) in % fail check %; adding NOT VALID constraint so new writes are enforced.', v_orphans, c_rec.tbl, c_rec.cname;
        execute format('alter table %s add constraint %I check (%s) not valid', c_rec.tbl, c_rec.cname, c_rec.expr);
      end if;
    end if;
  end loop;

  -- 11J. Non-destructive Wallet & Double-Entry Ledger Backfill
  -- NEVER classify pre-existing balances as deposits unless backed by verified deposit_confirmed records.
  for v_prof in
    select p.id, greatest(0, coalesce(p.demo_balance, 2500.00)) as demo_bal,
           greatest(0, coalesce(p.prod_balance, 0.00)) as prod_bal,
           coalesce(p.realized_pnl, 0.00) as pnl
    from public.profiles p
  loop
    select coalesce(sum(le.amount), 0.00)
    into v_verified_dep
    from public.ledger_entries le
    where le.user_id = v_prof.id
      and le.mode = 'production'
      and le.entry_type = 'deposit_confirmed';

    insert into public.wallets (user_id, mode, available_balance, total_deposited, realized_pnl)
    values (v_prof.id, 'demo', v_prof.demo_bal, 0.00, v_prof.pnl)
    on conflict (user_id, mode) do nothing;

    insert into public.wallets (user_id, mode, available_balance, total_deposited, realized_pnl)
    values (v_prof.id, 'production', v_prof.prod_bal, v_verified_dep, 0.00)
    on conflict (user_id, mode) do nothing;
  end loop;

  -- Mirror any historical ledger_entries rows created before ledger_journals/ledger_postings existed
  for v_leg in
    select le.*
    from public.ledger_entries le
    where not exists (
      select 1 from public.ledger_journals j
      where j.user_id = le.user_id and j.mode = le.mode and j.idempotency_key = le.idempotency_key
    )
    order by le.created_at asc
  loop
    insert into public.ledger_journals (
      user_id, wallet_id, mode, entry_type, reference_id, idempotency_key, request_hash,
      total_debits, total_credits, description, metadata, created_at
    )
    values (
      v_leg.user_id, v_leg.wallet_id, v_leg.mode, v_leg.entry_type, v_leg.reference_id,
      v_leg.idempotency_key, coalesce(v_leg.request_hash, ''),
      v_leg.amount, v_leg.amount, v_leg.description, v_leg.metadata, v_leg.created_at
    )
    on conflict (user_id, mode, idempotency_key) do nothing
    returning id into v_journal_id;

    if v_journal_id is not null then
      insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount, created_at)
      values
        (v_journal_id, v_leg.user_id, v_leg.mode, v_leg.debit_account, 'DEBIT', v_leg.amount, v_leg.created_at),
        (v_journal_id, v_leg.user_id, v_leg.mode, v_leg.credit_account, 'CREDIT', v_leg.amount, v_leg.created_at);
    end if;
  end loop;

  -- Create opening_balance / demo_allocation double-entry journals for wallets with positive balances and zero ledger history
  for v_w in
    select w.*
    from public.wallets w
    where (w.available_balance + w.locked_balance + w.pending_balance) > 0
      and not exists (
        select 1 from public.ledger_entries le where le.user_id = w.user_id and le.mode = w.mode
      )
      and not exists (
        select 1 from public.ledger_journals j where j.user_id = w.user_id and j.mode = w.mode
      )
  loop
    v_entry_type := case when v_w.mode = 'demo' then 'demo_allocation' else 'opening_balance' end;
    v_debit_acct := case when v_w.mode = 'demo' then 'matrix:demo_faucet' else 'matrix:migration_opening_balance' end;
    v_idem := 'migration_opening_balance_' || v_w.mode || '_' || v_w.user_id::text;

    if v_w.available_balance > 0 then
      v_hash := encode(sha256(convert_to(format('%s|%s|%s|%s|user:%s:available|%s', v_w.user_id, v_w.mode, v_entry_type, v_debit_acct, v_w.user_id, v_w.available_balance), 'UTF8')), 'hex');
      insert into public.ledger_journals (
        user_id, wallet_id, mode, entry_type, reference_id, idempotency_key, request_hash,
        total_debits, total_credits, description, metadata
      )
      values (
        v_w.user_id, v_w.id, v_w.mode, v_entry_type, 'migration_backfill', v_idem || '_avail', v_hash,
        v_w.available_balance, v_w.available_balance,
        case when v_w.mode = 'demo' then 'Backfilled virtual demo balance (not a cash deposit)' else 'Migrated unverified opening available balance' end,
        jsonb_build_object('backfill', true, 'classifiedAsDeposit', false)
      )
      on conflict (user_id, mode, idempotency_key) do nothing
      returning id into v_journal_id;

      if v_journal_id is not null then
        insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
        values
          (v_journal_id, v_w.user_id, v_w.mode, v_debit_acct, 'DEBIT', v_w.available_balance),
          (v_journal_id, v_w.user_id, v_w.mode, format('user:%s:available', v_w.user_id), 'CREDIT', v_w.available_balance);

        insert into public.ledger_entries (
          journal_id, user_id, wallet_id, mode, entry_type, debit_account, credit_account, amount,
          available_before, available_after, locked_before, locked_after, pending_before, pending_after,
          reference_id, idempotency_key, request_hash, description, metadata
        )
        values (
          v_journal_id, v_w.user_id, v_w.id, v_w.mode, v_entry_type,
          v_debit_acct, format('user:%s:available', v_w.user_id), v_w.available_balance,
          0.00, v_w.available_balance, 0.00, 0.00, 0.00, 0.00,
          'migration_backfill', v_idem || '_avail', v_hash,
          case when v_w.mode = 'demo' then 'Backfilled virtual demo balance (not a cash deposit)' else 'Migrated unverified opening available balance' end,
          jsonb_build_object('backfill', true, 'classifiedAsDeposit', false)
        )
        on conflict (user_id, mode, idempotency_key) do nothing;
      end if;
    end if;

    if v_w.locked_balance > 0 then
      v_hash := encode(sha256(convert_to(format('%s|%s|opening_balance|%s|user:%s:locked|%s', v_w.user_id, v_w.mode, v_debit_acct, v_w.user_id, v_w.locked_balance), 'UTF8')), 'hex');
      insert into public.ledger_journals (
        user_id, wallet_id, mode, entry_type, reference_id, idempotency_key, request_hash,
        total_debits, total_credits, description, metadata
      )
      values (
        v_w.user_id, v_w.id, v_w.mode, 'opening_balance', 'migration_backfill', v_idem || '_locked', v_hash,
        v_w.locked_balance, v_w.locked_balance,
        'Migrated pre-existing locked balance (not a cash deposit)',
        jsonb_build_object('backfill', true, 'classifiedAsDeposit', false)
      )
      on conflict (user_id, mode, idempotency_key) do nothing
      returning id into v_journal_id;

      if v_journal_id is not null then
        insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
        values
          (v_journal_id, v_w.user_id, v_w.mode, v_debit_acct, 'DEBIT', v_w.locked_balance),
          (v_journal_id, v_w.user_id, v_w.mode, format('user:%s:locked', v_w.user_id), 'CREDIT', v_w.locked_balance);

        insert into public.ledger_entries (
          journal_id, user_id, wallet_id, mode, entry_type, debit_account, credit_account, amount,
          available_before, available_after, locked_before, locked_after, pending_before, pending_after,
          reference_id, idempotency_key, request_hash, description, metadata
        )
        values (
          v_journal_id, v_w.user_id, v_w.id, v_w.mode, 'opening_balance',
          v_debit_acct, format('user:%s:locked', v_w.user_id), v_w.locked_balance,
          v_w.available_balance, v_w.available_balance, 0.00, v_w.locked_balance, 0.00, 0.00,
          'migration_backfill', v_idem || '_locked', v_hash,
          'Migrated pre-existing locked balance (not a cash deposit)',
          jsonb_build_object('backfill', true, 'classifiedAsDeposit', false)
        )
        on conflict (user_id, mode, idempotency_key) do nothing;
      end if;
    end if;

    if v_w.pending_balance > 0 then
      v_hash := encode(sha256(convert_to(format('%s|%s|opening_balance|%s|user:%s:pending|%s', v_w.user_id, v_w.mode, v_debit_acct, v_w.user_id, v_w.pending_balance), 'UTF8')), 'hex');
      insert into public.ledger_journals (
        user_id, wallet_id, mode, entry_type, reference_id, idempotency_key, request_hash,
        total_debits, total_credits, description, metadata
      )
      values (
        v_w.user_id, v_w.id, v_w.mode, 'opening_balance', 'migration_backfill', v_idem || '_pending', v_hash,
        v_w.pending_balance, v_w.pending_balance,
        'Migrated pre-existing pending balance (not a cash deposit)',
        jsonb_build_object('backfill', true, 'classifiedAsDeposit', false)
      )
      on conflict (user_id, mode, idempotency_key) do nothing
      returning id into v_journal_id;

      if v_journal_id is not null then
        insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
        values
          (v_journal_id, v_w.user_id, v_w.mode, v_debit_acct, 'DEBIT', v_w.pending_balance),
          (v_journal_id, v_w.user_id, v_w.mode, format('user:%s:pending', v_w.user_id), 'CREDIT', v_w.pending_balance);

        insert into public.ledger_entries (
          journal_id, user_id, wallet_id, mode, entry_type, debit_account, credit_account, amount,
          available_before, available_after, locked_before, locked_after, pending_before, pending_after,
          reference_id, idempotency_key, request_hash, description, metadata
        )
        values (
          v_journal_id, v_w.user_id, v_w.id, v_w.mode, 'opening_balance',
          v_debit_acct, format('user:%s:pending', v_w.user_id), v_w.pending_balance,
          v_w.available_balance, v_w.available_balance, v_w.locked_balance, v_w.locked_balance, 0.00, v_w.pending_balance,
          'migration_backfill', v_idem || '_pending', v_hash,
          'Migrated pre-existing pending balance (not a cash deposit)',
          jsonb_build_object('backfill', true, 'classifiedAsDeposit', false)
        )
        on conflict (user_id, mode, idempotency_key) do nothing;
      end if;
    end if;
  end loop;
end $$;

-- ============================================================================
-- 12. INDEXES (Idempotent, duplicate-safe)
-- ============================================================================
create index if not exists idx_profiles_email on public.profiles (email);
create index if not exists idx_wallets_user_mode on public.wallets (user_id, mode);
create index if not exists idx_ledger_journals_user_mode_created on public.ledger_journals (user_id, mode, created_at desc);
create index if not exists idx_ledger_postings_journal on public.ledger_postings (journal_id);
create index if not exists idx_ledger_postings_account on public.ledger_postings (account_code, mode, created_at desc);
create index if not exists idx_ledger_postings_user_mode on public.ledger_postings (user_id, mode, created_at desc);
create index if not exists idx_ledger_entries_user_mode_created on public.ledger_entries (user_id, mode, created_at desc);
create index if not exists idx_ledger_entries_wallet_created on public.ledger_entries (wallet_id, created_at desc);
create index if not exists idx_markets_status_trending on public.markets (status, trending_score desc);
create index if not exists idx_markets_category on public.markets (category);
create index if not exists idx_orders_user_created on public.orders (user_id, created_at desc);
create index if not exists idx_orders_market_status on public.orders (market_id, status, limit_price);
create index if not exists idx_orders_market_outcome on public.orders (market_id, outcome_id);
create index if not exists idx_orders_matching_book on public.orders (market_id, outcome_id, mode, action, status, limit_price, created_at) where status in ('open', 'partial');

do $$
declare
  v_dups bigint;
begin
  if to_regclass('public.uq_orders_user_idempotency') is null then
    select count(*) into v_dups
    from (
      select 1 from public.orders
      where idempotency_key is not null
      group by user_id, idempotency_key
      having count(*) > 1
    ) d;
    if v_dups = 0 then
      create unique index if not exists uq_orders_user_idempotency
        on public.orders (user_id, idempotency_key)
        where idempotency_key is not null;
    else
      raise exception '[MATRIX] Cannot create uq_orders_user_idempotency: % duplicate (user_id, idempotency_key) group(s) exist in public.orders.', v_dups;
    end if;
  end if;
end $$;

create index if not exists idx_trades_market_created on public.trades (market_id, created_at desc);
create index if not exists idx_trades_market_outcome on public.trades (market_id, outcome_id);
create index if not exists idx_trades_buyer on public.trades (buyer_user_id);
create index if not exists idx_trades_seller on public.trades (seller_user_id);
create index if not exists idx_trades_buy_order on public.trades (buy_order_id) where buy_order_id is not null;
create index if not exists idx_trades_sell_order on public.trades (sell_order_id) where sell_order_id is not null;
create index if not exists idx_positions_user_mode on public.positions (user_id, mode);
create index if not exists idx_positions_market_status on public.positions (market_id, status);
create index if not exists idx_positions_market_outcome on public.positions (market_id, outcome_id);
create index if not exists idx_notifications_user_read on public.notifications (user_id, read, created_at desc);
create index if not exists idx_public_trade_feed_market_created on public.public_trade_feed (market_id, created_at desc);
create index if not exists idx_public_trade_feed_created on public.public_trade_feed (created_at desc);
create index if not exists idx_audit_logs_module_created on public.audit_logs (module, created_at desc);

-- ============================================================================
-- 13. ROW LEVEL SECURITY (RLS) — ENABLE ON ALL TABLES
-- ============================================================================
alter table public.categories enable row level security;
alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.ledger_journals enable row level security;
alter table public.ledger_postings enable row level security;
alter table public.ledger_entries enable row level security;
alter table public.audit_logs enable row level security;
alter table public.markets enable row level security;
alter table public.market_outcomes enable row level security;
alter table public.market_resolutions enable row level security;
alter table public.watchlists enable row level security;
alter table public.orders enable row level security;
alter table public.trades enable row level security;
alter table public.positions enable row level security;
alter table public.notifications enable row level security;
alter table public.public_trade_feed enable row level security;

-- ============================================================================
-- 14. IDEMPOTENT RLS POLICIES (Drop known Matrix policies, warn on unknowns)
-- ============================================================================

-- Categories (Public read-only)
drop policy if exists "Public read categories" on public.categories;
create policy "Public read categories" on public.categories
  for select
  to anon, authenticated
  using (true);

-- Markets (Public read only for visible market statuses; drafts/cancelled hidden)
drop policy if exists "Public read markets" on public.markets;
create policy "Public read markets" on public.markets
  for select
  to anon, authenticated
  using (status in ('Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved'));

-- Market Outcomes (Public read only when parent market is visible)
drop policy if exists "Public read market_outcomes" on public.market_outcomes;
create policy "Public read market_outcomes" on public.market_outcomes
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.markets m
      where m.id = market_outcomes.market_id
        and m.status in ('Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved')
    )
  );

-- Market Resolutions (Public read only when parent market is visible & resolved)
drop policy if exists "Public read market_resolutions" on public.market_resolutions;
create policy "Public read market_resolutions" on public.market_resolutions
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.markets m
      where m.id = market_resolutions.market_id
        and m.status in ('Resolved', 'Closed', 'Under Resolution')
    )
  );

-- Profiles (Owner-only SELECT and safe UPDATE; client INSERT removed completely)
drop policy if exists "Users insert own profile" on public.profiles;
drop policy if exists "Users view own profile" on public.profiles;
create policy "Users view own profile" on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile" on public.profiles
  for update
  to authenticated
  using (auth.uid() = id and status <> 'banned')
  with check (
    auth.uid() = id
    and status <> 'banned'
    and coalesce(nullif(trim(display_name), ''), '') <> ''
    and length(display_name) <= 80
  );

-- Wallets & Ledger Entries (Owner-only SELECT; ZERO client writes)
drop policy if exists "Users view own wallets" on public.wallets;
create policy "Users view own wallets" on public.wallets
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users view own ledger_journals" on public.ledger_journals;
create policy "Users view own ledger_journals" on public.ledger_journals
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users view own ledger_postings" on public.ledger_postings;
create policy "Users view own ledger_postings" on public.ledger_postings
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users view own ledger_entries" on public.ledger_entries;
create policy "Users view own ledger_entries" on public.ledger_entries
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Watchlists (Owner-only SELECT, INSERT, DELETE)
drop policy if exists "Users manage own watchlists" on public.watchlists;
drop policy if exists "Users view own watchlists" on public.watchlists;
create policy "Users view own watchlists" on public.watchlists
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users insert own watchlists" on public.watchlists;
create policy "Users insert own watchlists" on public.watchlists
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users delete own watchlists" on public.watchlists;
create policy "Users delete own watchlists" on public.watchlists
  for delete
  to authenticated
  using (auth.uid() = user_id);

-- Orders (Owner-only read; mutations performed exclusively by backend service_role)
drop policy if exists "Users view own orders" on public.orders;
create policy "Users view own orders" on public.orders
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Trades (Owner/Participant-only read; buyer_user_id and seller_user_id NEVER exposed publicly)
drop policy if exists "Public read trades" on public.trades;
drop policy if exists "Users view own trades" on public.trades;
create policy "Users view own trades" on public.trades
  for select
  to authenticated
  using (auth.uid() = buyer_user_id or auth.uid() = seller_user_id);

-- Public Trade Feed Projection (Public read-only for visible markets; contains zero PII or mode)
drop policy if exists "Public read public_trade_feed" on public.public_trade_feed;
create policy "Public read public_trade_feed" on public.public_trade_feed
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.markets m
      where m.id = public_trade_feed.market_id
        and m.status in ('Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved')
    )
  );

-- Positions (Owner-only read; mutations performed exclusively by backend service_role)
drop policy if exists "Users view own positions" on public.positions;
create policy "Users view own positions" on public.positions
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Notifications (Strictly SELECT-only for owners; users cannot insert, update, or delete directly)
drop policy if exists "Users manage own notifications" on public.notifications;
drop policy if exists "Users update own notifications" on public.notifications;
drop policy if exists "Users delete own notifications" on public.notifications;
drop policy if exists "Users view own notifications" on public.notifications;
create policy "Users view own notifications" on public.notifications
  for select
  to authenticated
  using (auth.uid() = user_id);

-- Audit Logs: ZERO client policies (service_role only)

-- Non-destructive audit of unknown/custom PERMISSIVE policies (warns without deleting)
do $$
declare
  rec record;
begin
  for rec in
    select tablename, policyname, cmd, roles
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'categories', 'profiles', 'wallets', 'ledger_journals', 'ledger_postings', 'ledger_entries', 'audit_logs',
        'markets', 'market_outcomes', 'market_resolutions', 'watchlists',
        'orders', 'trades', 'positions', 'notifications', 'public_trade_feed'
      )
      and permissive = 'PERMISSIVE'
      and policyname not in (
        'Public read categories',
        'Public read markets',
        'Public read market_outcomes',
        'Public read market_resolutions',
        'Users view own profile',
        'Users update own profile',
        'Users view own wallets',
        'Users view own ledger_journals',
        'Users view own ledger_postings',
        'Users view own ledger_entries',
        'Users view own watchlists',
        'Users insert own watchlists',
        'Users delete own watchlists',
        'Users view own orders',
        'Users view own trades',
        'Public read public_trade_feed',
        'Users view own positions',
        'Users view own notifications'
      )
    order by tablename, policyname
  loop
    raise warning '[MATRIX POLICY AUDIT] Unexpected permissive policy "%" on public.% (cmd=%, roles=%). Review and drop manually if it widens access: DROP POLICY IF EXISTS "%" ON public.%;',
      rec.policyname, rec.tablename, rec.cmd, rec.roles, rec.policyname, rec.tablename;
  end loop;
end $$;

-- ============================================================================
-- 15. SAFE PUBLIC TRADE VIEWS, PROFILE/NOTIFICATION RPCs & ATOMIC FINANCIAL RPCs
-- ============================================================================
-- Versioned public view: runs with caller's privileges (security_invoker = true)
-- and security_barrier = true against public.public_trade_feed (no PII, no mode).
create or replace view public.public_market_trades_v2
with (security_invoker = true, security_barrier = true) as
select
  f.id,
  f.market_id,
  f.outcome_id,
  f.shares,
  f.price,
  f.notional_usd,
  f.fee_usd,
  f.created_at
from public.public_trade_feed f
inner join public.markets m on m.id = f.market_id
where m.status in ('Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved');

-- Dependency-aware non-destructive handling for legacy public.public_market_trades view
do $$
declare
  v_oid oid;
  v_cols text;
  v_ext_deps bigint := 0;
begin
  select c.oid into v_oid
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'public_market_trades' and c.relkind = 'v';

  if v_oid is null then
    execute $v$
      create view public.public_market_trades
      with (security_invoker = true, security_barrier = true) as
      select
        f.id, f.market_id, f.outcome_id, f.shares, f.price, f.notional_usd, f.fee_usd, f.created_at
      from public.public_trade_feed f
      inner join public.markets m on m.id = f.market_id
      where m.status in ('Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved')
    $v$;
  else
    select string_agg(a.attname, ',' order by a.attnum)
    into v_cols
    from pg_attribute a
    where a.attrelid = v_oid and a.attnum > 0 and not a.attisdropped;

    if v_cols = 'id,market_id,outcome_id,shares,price,notional_usd,fee_usd,created_at' then
      execute $v$
        create or replace view public.public_market_trades
        with (security_invoker = true, security_barrier = true) as
        select
          f.id, f.market_id, f.outcome_id, f.shares, f.price, f.notional_usd, f.fee_usd, f.created_at
        from public.public_trade_feed f
        inner join public.markets m on m.id = f.market_id
        where m.status in ('Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved')
      $v$;
    else
      select count(*) into v_ext_deps
      from pg_depend d
      where d.refobjid = v_oid
        and d.deptype in ('n', 'a')
        and not (
          d.classid = 'pg_rewrite'::regclass
          and exists (
            select 1 from pg_rewrite rw where rw.oid = d.objid and rw.ev_class = v_oid
          )
        );

      if v_ext_deps = 0 then
        drop view public.public_market_trades;
        execute $v$
          create view public.public_market_trades
          with (security_invoker = true, security_barrier = true) as
          select
            f.id, f.market_id, f.outcome_id, f.shares, f.price, f.notional_usd, f.fee_usd, f.created_at
          from public.public_trade_feed f
          inner join public.markets m on m.id = f.market_id
          where m.status in ('Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved')
        $v$;
      else
        raise warning '[MATRIX] Legacy view public.public_market_trades has % external dependent object(s); keeping view intact, restricting grants to safe columns only. Migrate consumers to public.public_market_trades_v2.', v_ext_deps;
      end if;
    end if;
  end if;
end $$;

-- Versioned RPC (SECURITY INVOKER — runs under caller RLS against public_trade_feed)
create or replace function public.get_public_market_trades_v2(
  p_market_id text default null,
  p_limit integer default 50
)
returns table (
  id uuid,
  market_id text,
  outcome_id text,
  shares numeric(14,2),
  price integer,
  notional_usd numeric(14,2),
  fee_usd numeric(14,2),
  created_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $$
declare
  v_market_id text;
  v_limit integer;
begin
  v_market_id := nullif(trim(coalesce(p_market_id, '')), '');
  if v_market_id is not null and length(v_market_id) > 128 then
    raise exception 'Invalid market_id parameter length';
  end if;
  v_limit := greatest(1, least(coalesce(p_limit, 50), 100));

  return query
  select
    f.id,
    f.market_id,
    f.outcome_id,
    f.shares,
    f.price,
    f.notional_usd,
    f.fee_usd,
    f.created_at
  from public.public_trade_feed f
  inner join public.markets m on m.id = f.market_id
  where m.status in ('Open', 'Paused', 'Closed', 'Under Resolution', 'Resolved')
    and (v_market_id is null or f.market_id = v_market_id)
  order by f.created_at desc
  limit v_limit;
end;
$$;

-- Dependency-aware non-destructive handling for legacy get_public_market_trades(text, integer)
do $$
declare
  v_foid oid;
  v_ret text;
  v_ext_deps bigint := 0;
begin
  select p.oid, pg_get_function_result(p.oid)
  into v_foid, v_ret
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'get_public_market_trades'
    and oidvectortypes(p.proargtypes) = 'text, integer';

  if v_foid is null
     or v_ret = 'TABLE(id uuid, market_id text, outcome_id text, shares numeric, price integer, notional_usd numeric, fee_usd numeric, created_at timestamp with time zone)' then
    execute $fn$
      create or replace function public.get_public_market_trades(
        p_market_id text default null,
        p_limit integer default 50
      )
      returns table (
        id uuid,
        market_id text,
        outcome_id text,
        shares numeric(14,2),
        price integer,
        notional_usd numeric(14,2),
        fee_usd numeric(14,2),
        created_at timestamptz
      )
      language sql
      stable
      security invoker
      set search_path = public, pg_temp
      as $body$
        select * from public.get_public_market_trades_v2(p_market_id, p_limit);
      $body$
    $fn$;
  else
    select count(*) into v_ext_deps
    from pg_depend d
    where d.refobjid = v_foid and d.deptype in ('n', 'a');

    if v_ext_deps = 0 then
      drop function public.get_public_market_trades(text, integer);
      execute $fn$
        create function public.get_public_market_trades(
          p_market_id text default null,
          p_limit integer default 50
        )
        returns table (
          id uuid,
          market_id text,
          outcome_id text,
          shares numeric(14,2),
          price integer,
          notional_usd numeric(14,2),
          fee_usd numeric(14,2),
          created_at timestamptz
        )
        language sql
        stable
        security invoker
        set search_path = public, pg_temp
        as $body$
          select * from public.get_public_market_trades_v2(p_market_id, p_limit);
        $body$
      $fn$;
    else
      revoke all on function public.get_public_market_trades(text, integer) from public, anon, authenticated;
      raise warning '[MATRIX] Legacy function public.get_public_market_trades(text, integer) has % dependent object(s) and exposes legacy columns; client EXECUTE has been revoked. Migrate callers to public.get_public_market_trades_v2.', v_ext_deps;
    end if;
  end if;
end $$;

-- Trusted server-side RPC for rare backfill when an existing auth.users account
-- signed up before the trigger existed (never accepts client email or provider)
create or replace function public.ensure_own_profile()
returns public.profiles
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid;
  v_profile public.profiles%rowtype;
  v_email text;
  v_meta jsonb;
  v_app_meta jsonb;
  v_name text;
  v_avatar text;
  v_provider text;
  v_demo_wallet_id uuid;
  v_journal_id uuid;
  v_idem text;
  v_hash text;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_profile
  from public.profiles p
  where p.id = v_uid;

  if found then
    insert into public.wallets (user_id, mode, available_balance, total_deposited)
    values (v_uid, 'demo', greatest(0, coalesce(v_profile.demo_balance, 2500.00)), 0.00)
    on conflict (user_id, mode) do nothing
    returning id into v_demo_wallet_id;

    insert into public.wallets (user_id, mode, available_balance, total_deposited)
    values (v_uid, 'production', greatest(0, coalesce(v_profile.prod_balance, 0.00)), 0.00)
    on conflict (user_id, mode) do nothing;

    if v_demo_wallet_id is not null and greatest(0, coalesce(v_profile.demo_balance, 2500.00)) > 0 then
      v_idem := 'demo_initial_allocation_' || v_uid::text;
      v_hash := encode(sha256(convert_to(format('%s|demo|demo_allocation|matrix:demo_faucet|user:%s:available|%s', v_uid, v_uid, greatest(0, coalesce(v_profile.demo_balance, 2500.00))), 'UTF8')), 'hex');
      insert into public.ledger_journals (
        user_id, wallet_id, mode, entry_type, reference_id, idempotency_key, request_hash,
        total_debits, total_credits, description, metadata
      )
      values (
        v_uid, v_demo_wallet_id, 'demo', 'demo_allocation', 'ensure_own_profile', v_idem, v_hash,
        greatest(0, coalesce(v_profile.demo_balance, 2500.00)),
        greatest(0, coalesce(v_profile.demo_balance, 2500.00)),
        'Virtual demo credit initialization',
        jsonb_build_object('source', 'ensure_own_profile', 'virtualCredit', true)
      )
      on conflict (user_id, mode, idempotency_key) do nothing
      returning id into v_journal_id;

      if v_journal_id is not null then
        insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
        values
          (v_journal_id, v_uid, 'demo', 'matrix:demo_faucet', 'DEBIT', greatest(0, coalesce(v_profile.demo_balance, 2500.00))),
          (v_journal_id, v_uid, 'demo', format('user:%s:available', v_uid), 'CREDIT', greatest(0, coalesce(v_profile.demo_balance, 2500.00)));

        insert into public.ledger_entries (
          journal_id, user_id, wallet_id, mode, entry_type, debit_account, credit_account, amount,
          available_before, available_after, locked_before, locked_after, pending_before, pending_after,
          reference_id, idempotency_key, request_hash, description, metadata
        )
        values (
          v_journal_id, v_uid, v_demo_wallet_id, 'demo', 'demo_allocation',
          'matrix:demo_faucet', format('user:%s:available', v_uid),
          greatest(0, coalesce(v_profile.demo_balance, 2500.00)),
          0.00, greatest(0, coalesce(v_profile.demo_balance, 2500.00)), 0.00, 0.00, 0.00, 0.00,
          'ensure_own_profile', v_idem, v_hash, 'Virtual demo credit initialization',
          jsonb_build_object('source', 'ensure_own_profile', 'virtualCredit', true)
        )
        on conflict (user_id, mode, idempotency_key) do nothing;
      end if;
    end if;

    return v_profile;
  end if;

  select u.email, coalesce(u.raw_user_meta_data, '{}'::jsonb), coalesce(u.raw_app_meta_data, '{}'::jsonb)
  into v_email, v_meta, v_app_meta
  from auth.users u
  where u.id = v_uid;

  if not found then
    raise exception 'Authenticated user record not found';
  end if;

  v_email := lower(trim(coalesce(v_email, '')));
  v_name := coalesce(
    nullif(trim(v_meta ->> 'full_name'), ''),
    nullif(trim(v_meta ->> 'name'), ''),
    nullif(trim(v_meta ->> 'display_name'), ''),
    nullif(split_part(v_email, '@', 1), ''),
    'Matrix Trader'
  );
  v_avatar := public.sanitize_http_url(
    coalesce(
      nullif(trim(v_meta ->> 'avatar_url'), ''),
      nullif(trim(v_meta ->> 'picture'), ''),
      ''
    )
  );
  v_provider := lower(coalesce(
    nullif(trim(v_app_meta ->> 'provider'), ''),
    nullif(trim(v_app_meta -> 'providers' ->> 0), ''),
    'email'
  ));

  perform set_config('matrix.trusted_rpc', 'on', true);

  insert into public.profiles (id, email, display_name, avatar_url, auth_provider)
  values (v_uid, v_email, left(v_name, 80), v_avatar, left(v_provider, 32))
  on conflict (id) do nothing;

  insert into public.wallets (user_id, mode, available_balance, total_deposited)
  values (v_uid, 'demo', 2500.00, 0.00)
  on conflict (user_id, mode) do nothing
  returning id into v_demo_wallet_id;

  insert into public.wallets (user_id, mode, available_balance, total_deposited)
  values (v_uid, 'production', 0.00, 0.00)
  on conflict (user_id, mode) do nothing;

  if v_demo_wallet_id is not null then
    v_idem := 'demo_initial_allocation_' || v_uid::text;
    v_hash := encode(sha256(convert_to(format('%s|demo|demo_allocation|matrix:demo_faucet|user:%s:available|2500.00|2500.00|0.00|0.00|0.00|0.00|ensure_own_profile', v_uid, v_uid), 'UTF8')), 'hex');
    insert into public.ledger_journals (
      user_id, wallet_id, mode, entry_type, reference_id, idempotency_key, request_hash,
      total_debits, total_credits, description, metadata
    )
    values (
      v_uid, v_demo_wallet_id, 'demo', 'demo_allocation', 'ensure_own_profile', v_idem, v_hash,
      2500.00, 2500.00, 'Initial virtual demo trading credit',
      jsonb_build_object('source', 'ensure_own_profile', 'virtualCredit', true)
    )
    on conflict (user_id, mode, idempotency_key) do nothing
    returning id into v_journal_id;

    if v_journal_id is not null then
      insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
      values
        (v_journal_id, v_uid, 'demo', 'matrix:demo_faucet', 'DEBIT', 2500.00),
        (v_journal_id, v_uid, 'demo', format('user:%s:available', v_uid), 'CREDIT', 2500.00);

      insert into public.ledger_entries (
        journal_id, user_id, wallet_id, mode, entry_type, debit_account, credit_account, amount,
        available_before, available_after, locked_before, locked_after, pending_before, pending_after,
        reference_id, idempotency_key, request_hash, description, metadata
      )
      values (
        v_journal_id, v_uid, v_demo_wallet_id, 'demo', 'demo_allocation',
        'matrix:demo_faucet', format('user:%s:available', v_uid), 2500.00,
        0.00, 2500.00, 0.00, 0.00, 0.00, 0.00,
        'ensure_own_profile', v_idem, v_hash, 'Initial virtual demo trading credit',
        jsonb_build_object('source', 'ensure_own_profile', 'virtualCredit', true)
      )
      on conflict (user_id, mode, idempotency_key) do nothing;
    end if;
  end if;

  select * into v_profile
  from public.profiles p
  where p.id = v_uid;

  return v_profile;
end;
$$;

-- Safe RPC for authenticated users to mark ONLY their own notifications read
create or replace function public.mark_own_notifications_read(
  p_notification_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid;
  v_updated integer;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  if p_notification_id is not null then
    if not exists (
      select 1
      from public.notifications n
      where n.id = p_notification_id
        and n.user_id = v_uid
    ) then
      raise exception 'Notification not found or access denied';
    end if;
  end if;

  update public.notifications n
  set read = true
  where n.user_id = v_uid
    and n.read = false
    and (p_notification_id is null or n.id = p_notification_id);

  get diagnostics v_updated = row_count;
  return v_updated;
end;
$$;

-- ============================================================================
-- 15B. SERVER-ONLY GENUINE DOUBLE-ENTRY LEDGER, TRADING & SETTLEMENT RPCs
-- (Strictly revoked from public, anon, authenticated; granted to service_role only)
-- ============================================================================
create or replace function public.apply_wallet_ledger_entry(
  p_user_id uuid,
  p_mode text,
  p_entry_type text,
  p_debit_account text,
  p_credit_account text,
  p_amount numeric(14,2),
  p_available_delta numeric(14,2) default 0,
  p_locked_delta numeric(14,2) default 0,
  p_pending_delta numeric(14,2) default 0,
  p_fee_delta numeric(14,2) default 0,
  p_pnl_delta numeric(14,2) default 0,
  p_reference_id text default '',
  p_idempotency_key text default null,
  p_description text default '',
  p_metadata jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_mode text;
  v_idem text;
  v_amount numeric(14,2);
  v_avail_delta numeric(14,2);
  v_locked_delta numeric(14,2);
  v_pending_delta numeric(14,2);
  v_fee_amt numeric(14,2);
  v_pnl_delta numeric(14,2);
  v_principal numeric(14,2);
  v_journal_total numeric(14,2);
  v_request_hash text;
  v_existing public.ledger_entries%rowtype;
  v_wallet public.wallets%rowtype;
  v_avail_after numeric(14,2);
  v_locked_after numeric(14,2);
  v_pending_after numeric(14,2);
  v_acct_avail text;
  v_acct_locked text;
  v_acct_pending text;
  v_post_avail numeric(14,2);
  v_post_locked numeric(14,2);
  v_post_pending numeric(14,2);
  v_journal_id uuid;
  v_entry public.ledger_entries%rowtype;
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'Forbidden: apply_wallet_ledger_entry is restricted to server service_role';
  end if;

  if p_mode not in ('demo', 'production') then
    raise exception 'Invalid wallet mode: %', p_mode;
  end if;
  v_mode := p_mode;

  v_idem := nullif(trim(coalesce(p_idempotency_key, '')), '');
  if v_idem is null then
    raise exception 'idempotency_key is required for all financial ledger writes';
  end if;
  if nullif(trim(coalesce(p_debit_account, '')), '') is null
     or nullif(trim(coalesce(p_credit_account, '')), '') is null then
    raise exception 'Both debit_account and credit_account are required';
  end if;
  if trim(p_debit_account) = trim(p_credit_account) then
    raise exception 'Double-entry accounting error: debit_account and credit_account must be distinct (%)', p_debit_account;
  end if;

  v_amount := round(coalesce(p_amount, 0)::numeric, 2);
  if v_amount <= 0 then
    raise exception 'Ledger entry amount must be strictly positive';
  end if;

  v_avail_delta := round(coalesce(p_available_delta, 0)::numeric, 2);
  v_locked_delta := round(coalesce(p_locked_delta, 0)::numeric, 2);
  v_pending_delta := round(coalesce(p_pending_delta, 0)::numeric, 2);
  v_fee_amt := round(coalesce(p_fee_delta, 0)::numeric, 2);
  v_pnl_delta := round(coalesce(p_pnl_delta, 0)::numeric, 2);

  if v_fee_amt < 0 then
    raise exception 'Fee delta cannot be negative';
  end if;

  v_request_hash := encode(
    sha256(
      convert_to(
        format(
          '%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s',
          p_user_id, v_mode, p_entry_type, trim(p_debit_account), trim(p_credit_account),
          v_amount, v_avail_delta, v_locked_delta, v_pending_delta, v_fee_amt, v_pnl_delta,
          coalesce(p_reference_id, '')
        ),
        'UTF8'
      )
    ),
    'hex'
  );

  -- Ensure wallet row exists (with total_deposited = 0.00; only deposit_confirmed increments it)
  insert into public.wallets (user_id, mode, available_balance, total_deposited)
  values (p_user_id, v_mode, case when v_mode = 'demo' then 2500.00 else 0.00 end, 0.00)
  on conflict (user_id, mode) do nothing;

  select * into v_wallet
  from public.wallets w
  where w.user_id = p_user_id and w.mode = v_mode
  for update;

  if not found then
    raise exception 'Wallet not found for user % in mode %', p_user_id, v_mode;
  end if;

  -- Idempotency deduplication under row lock WITH parameter equality verification
  select * into v_existing
  from public.ledger_entries le
  where le.user_id = p_user_id
    and le.mode = v_mode
    and le.idempotency_key = v_idem;

  if found then
    if (nullif(v_existing.request_hash, '') is not null and v_existing.request_hash <> v_request_hash)
       or v_existing.entry_type <> p_entry_type
       or v_existing.debit_account <> trim(p_debit_account)
       or v_existing.credit_account <> trim(p_credit_account)
       or v_existing.amount <> v_amount
       or v_existing.reference_id <> coalesce(p_reference_id, '')
       or (v_existing.available_after - v_existing.available_before) <> v_avail_delta
       or (v_existing.locked_after - v_existing.locked_before) <> v_locked_delta
       or (v_existing.pending_after - v_existing.pending_before) <> v_pending_delta then
      raise exception 'Idempotency key conflict (%): original parameters do not match replayed request', v_idem
        using errcode = '22023';
    end if;

    return jsonb_build_object(
      'duplicate', true,
      'entry_id', v_existing.id,
      'journal_id', v_existing.journal_id,
      'wallet_id', v_wallet.id,
      'available_balance', v_wallet.available_balance,
      'locked_balance', v_wallet.locked_balance,
      'pending_balance', v_wallet.pending_balance
    );
  end if;

  v_acct_avail := format('user:%s:available', p_user_id);
  v_acct_locked := format('user:%s:locked', p_user_id);
  v_acct_pending := format('user:%s:pending', p_user_id);

  -- Construct balanced multi-leg double-entry postings and compute net wallet bucket deltas
  v_post_avail := 0.00;
  v_post_locked := 0.00;
  v_post_pending := 0.00;

  if p_entry_type = 'trade_fill' and v_fee_amt > 0 then
    v_principal := round((v_amount - v_fee_amt)::numeric, 2);
    if v_principal < 0 then
      raise exception 'Fee (%) cannot exceed trade_fill debit total (%)', v_fee_amt, v_amount;
    end if;
    v_journal_total := v_amount;

    if trim(p_debit_account) = v_acct_avail then v_post_avail := v_post_avail - v_amount;
    elsif trim(p_debit_account) = v_acct_locked then v_post_locked := v_post_locked - v_amount;
    elsif trim(p_debit_account) = v_acct_pending then v_post_pending := v_post_pending - v_amount;
    end if;

    if trim(p_credit_account) = v_acct_avail then v_post_avail := v_post_avail + v_principal;
    elsif trim(p_credit_account) = v_acct_locked then v_post_locked := v_post_locked + v_principal;
    elsif trim(p_credit_account) = v_acct_pending then v_post_pending := v_post_pending + v_principal;
    end if;
  elsif p_entry_type = 'trade_sell_proceeds' and v_fee_amt > 0 then
    v_journal_total := round((v_amount + v_fee_amt)::numeric, 2);

    if trim(p_debit_account) = v_acct_avail then v_post_avail := v_post_avail - v_journal_total;
    elsif trim(p_debit_account) = v_acct_locked then v_post_locked := v_post_locked - v_journal_total;
    elsif trim(p_debit_account) = v_acct_pending then v_post_pending := v_post_pending - v_journal_total;
    end if;

    if trim(p_credit_account) = v_acct_avail then v_post_avail := v_post_avail + v_amount;
    elsif trim(p_credit_account) = v_acct_locked then v_post_locked := v_post_locked + v_amount;
    elsif trim(p_credit_account) = v_acct_pending then v_post_pending := v_post_pending + v_amount;
    end if;
  else
    v_journal_total := v_amount;

    if trim(p_debit_account) = v_acct_avail then v_post_avail := v_post_avail - v_amount;
    elsif trim(p_debit_account) = v_acct_locked then v_post_locked := v_post_locked - v_amount;
    elsif trim(p_debit_account) = v_acct_pending then v_post_pending := v_post_pending - v_amount;
    end if;

    if trim(p_credit_account) = v_acct_avail then v_post_avail := v_post_avail + v_amount;
    elsif trim(p_credit_account) = v_acct_locked then v_post_locked := v_post_locked + v_amount;
    elsif trim(p_credit_account) = v_acct_pending then v_post_pending := v_post_pending + v_amount;
    end if;
  end if;

  if v_post_avail <> v_avail_delta or v_post_locked <> v_locked_delta or v_post_pending <> v_pending_delta then
    raise exception 'Accounting validation failed for %: posting deltas (%, %, %) do not match requested wallet deltas (%, %, %)',
      p_entry_type, v_post_avail, v_post_locked, v_post_pending, v_avail_delta, v_locked_delta, v_pending_delta;
  end if;

  v_avail_after := round((v_wallet.available_balance + v_avail_delta)::numeric, 2);
  v_locked_after := round((v_wallet.locked_balance + v_locked_delta)::numeric, 2);
  v_pending_after := round((v_wallet.pending_balance + v_pending_delta)::numeric, 2);

  if v_avail_after < 0 then
    raise exception 'Insufficient available balance in % wallet (available=%, delta=%)', v_mode, v_wallet.available_balance, v_avail_delta;
  end if;
  if v_locked_after < 0 then
    raise exception 'Insufficient locked balance in % wallet (locked=%, delta=%)', v_mode, v_wallet.locked_balance, v_locked_delta;
  end if;
  if v_pending_after < 0 then
    raise exception 'Insufficient pending balance in % wallet (pending=%, delta=%)', v_mode, v_wallet.pending_balance, v_pending_delta;
  end if;

  insert into public.ledger_journals (
    user_id, wallet_id, mode, entry_type, reference_id, idempotency_key, request_hash,
    total_debits, total_credits, description, metadata
  )
  values (
    p_user_id, v_wallet.id, v_mode, p_entry_type, coalesce(p_reference_id, ''), v_idem, v_request_hash,
    v_journal_total, v_journal_total, coalesce(p_description, ''), coalesce(p_metadata, '{}'::jsonb)
  )
  returning id into v_journal_id;

  if p_entry_type = 'trade_fill' and v_fee_amt > 0 then
    insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
    values (v_journal_id, p_user_id, v_mode, trim(p_debit_account), 'DEBIT', v_amount);

    if round((v_amount - v_fee_amt)::numeric, 2) > 0 then
      insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
      values (v_journal_id, p_user_id, v_mode, trim(p_credit_account), 'CREDIT', round((v_amount - v_fee_amt)::numeric, 2));
    end if;

    insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
    values (v_journal_id, p_user_id, v_mode, 'matrix:fee_revenue', 'CREDIT', v_fee_amt);
  elsif p_entry_type = 'trade_sell_proceeds' and v_fee_amt > 0 then
    insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
    values
      (v_journal_id, p_user_id, v_mode, trim(p_debit_account), 'DEBIT', v_journal_total),
      (v_journal_id, p_user_id, v_mode, trim(p_credit_account), 'CREDIT', v_amount),
      (v_journal_id, p_user_id, v_mode, 'matrix:fee_revenue', 'CREDIT', v_fee_amt);
  else
    insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
    values
      (v_journal_id, p_user_id, v_mode, trim(p_debit_account), 'DEBIT', v_amount),
      (v_journal_id, p_user_id, v_mode, trim(p_credit_account), 'CREDIT', v_amount);
  end if;

  insert into public.ledger_entries (
    journal_id, user_id, wallet_id, mode, entry_type, debit_account, credit_account, amount,
    available_before, available_after,
    locked_before, locked_after,
    pending_before, pending_after,
    reference_id, idempotency_key, request_hash, description, metadata
  )
  values (
    v_journal_id, p_user_id, v_wallet.id, v_mode, p_entry_type, trim(p_debit_account), trim(p_credit_account), v_amount,
    v_wallet.available_balance, v_avail_after,
    v_wallet.locked_balance, v_locked_after,
    v_wallet.pending_balance, v_pending_after,
    coalesce(p_reference_id, ''), v_idem, v_request_hash, coalesce(p_description, ''), coalesce(p_metadata, '{}'::jsonb)
  )
  returning * into v_entry;

  update public.wallets w
  set available_balance = v_avail_after,
      locked_balance = v_locked_after,
      pending_balance = v_pending_after,
      total_fees_paid = round((w.total_fees_paid + v_fee_amt)::numeric, 2),
      realized_pnl = round((w.realized_pnl + v_pnl_delta)::numeric, 2),
      total_deposited = case when p_entry_type = 'deposit_confirmed' then round((w.total_deposited + v_amount)::numeric, 2) else w.total_deposited end,
      total_withdrawn = case when p_entry_type = 'withdrawal_completed' then round((w.total_withdrawn + v_amount)::numeric, 2) else w.total_withdrawn end,
      updated_at = now()
  where w.id = v_wallet.id;

  perform set_config('matrix.trusted_rpc', 'on', true);

  update public.profiles p
  set demo_balance = case when v_mode = 'demo' then v_avail_after else p.demo_balance end,
      prod_balance = case when v_mode = 'production' then v_avail_after else p.prod_balance end,
      realized_pnl = round((p.realized_pnl + v_pnl_delta)::numeric, 2),
      updated_at = now()
  where p.id = p_user_id;

  return jsonb_build_object(
    'duplicate', false,
    'entry_id', v_entry.id,
    'journal_id', v_journal_id,
    'wallet_id', v_wallet.id,
    'available_balance', v_avail_after,
    'locked_balance', v_locked_after,
    'pending_balance', v_pending_after
  );
end;
$$;

create or replace function public.reconcile_wallet_ledger(
  p_user_id uuid,
  p_mode text default 'demo'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_mode text;
  v_wallet public.wallets%rowtype;
  v_expected_avail numeric(14,2);
  v_expected_locked numeric(14,2);
  v_expected_pending numeric(14,2);
  v_open_order_reserved numeric(14,2);
  v_unbalanced_journals bigint;
  v_avail_disc numeric(14,2);
  v_locked_disc numeric(14,2);
  v_pending_disc numeric(14,2);
  v_order_lock_disc numeric(14,2);
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin')
     and auth.uid() is distinct from p_user_id then
    raise exception 'Forbidden: reconcile_wallet_ledger can only inspect own wallet';
  end if;

  if p_mode not in ('demo', 'production') then
    raise exception 'Invalid wallet mode: %', p_mode;
  end if;
  v_mode := p_mode;

  select * into v_wallet
  from public.wallets w
  where w.user_id = p_user_id and w.mode = v_mode;

  if not found then
    return jsonb_build_object(
      'user_id', p_user_id,
      'mode', v_mode,
      'exists', false,
      'reconciled', false,
      'discrepancy', 0.00
    );
  end if;

  select
    coalesce(sum(case when lp.account_code = format('user:%s:available', p_user_id)
      then (case when lp.direction = 'CREDIT' then lp.amount else -lp.amount end) else 0 end), 0.00),
    coalesce(sum(case when lp.account_code = format('user:%s:locked', p_user_id)
      then (case when lp.direction = 'CREDIT' then lp.amount else -lp.amount end) else 0 end), 0.00),
    coalesce(sum(case when lp.account_code = format('user:%s:pending', p_user_id)
      then (case when lp.direction = 'CREDIT' then lp.amount else -lp.amount end) else 0 end), 0.00)
  into v_expected_avail, v_expected_locked, v_expected_pending
  from public.ledger_postings lp
  where lp.user_id = p_user_id and lp.mode = v_mode;

  select coalesce(sum(o.reserved_amount_usd), 0.00)
  into v_open_order_reserved
  from public.orders o
  where o.user_id = p_user_id
    and o.mode = v_mode
    and o.action = 'BUY'
    and o.status in ('open', 'partial');

  select count(*)
  into v_unbalanced_journals
  from public.ledger_journals j
  where j.user_id = p_user_id
    and j.mode = v_mode
    and (
      j.total_debits <> j.total_credits
      or (
        select coalesce(sum(case when lp.direction = 'DEBIT' then lp.amount else -lp.amount end), 0.00)
        from public.ledger_postings lp
        where lp.journal_id = j.id
      ) <> 0.00
    );

  v_avail_disc := round((v_wallet.available_balance - v_expected_avail)::numeric, 2);
  v_locked_disc := round((v_wallet.locked_balance - v_expected_locked)::numeric, 2);
  v_pending_disc := round((v_wallet.pending_balance - v_expected_pending)::numeric, 2);
  v_order_lock_disc := round((v_wallet.locked_balance - v_open_order_reserved)::numeric, 2);

  return jsonb_build_object(
    'user_id', p_user_id,
    'mode', v_mode,
    'exists', true,
    'actual_available', v_wallet.available_balance,
    'expected_available', v_expected_avail,
    'actual_locked', v_wallet.locked_balance,
    'expected_locked', v_expected_locked,
    'actual_pending', v_wallet.pending_balance,
    'expected_pending', v_expected_pending,
    'open_order_reserved_usd', v_open_order_reserved,
    'available_discrepancy', v_avail_disc,
    'locked_discrepancy', v_locked_disc,
    'pending_discrepancy', v_pending_disc,
    'order_lock_discrepancy', v_order_lock_disc,
    'unbalanced_journals', v_unbalanced_journals,
    'discrepancy', round((abs(v_avail_disc) + abs(v_locked_disc) + abs(v_pending_disc))::numeric, 2),
    'reconciled', (v_avail_disc = 0 and v_locked_disc = 0 and v_pending_disc = 0 and v_unbalanced_journals = 0)
  );
end;
$$;

create or replace function public.place_order_atomic(
  p_user_id uuid,
  p_market_id text,
  p_outcome_id text,
  p_action text,
  p_order_type text default 'MARKET',
  p_shares numeric(14,2) default 1,
  p_limit_price integer default null,
  p_mode text default 'demo',
  p_idempotency_key text default null,
  p_taker_fee_bps integer default 150,
  p_maker_fee_bps integer default 0,
  p_allow_pool_fill boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_action text;
  v_order_type text;
  v_mode text;
  v_shares numeric(14,2);
  v_idem text;
  v_request_hash text;
  v_existing_order public.orders%rowtype;
  v_market public.markets%rowtype;
  v_outcome public.market_outcomes%rowtype;
  v_profile public.profiles%rowtype;
  v_wallet public.wallets%rowtype;
  v_pos public.positions%rowtype;
  v_encumbered_shares numeric(14,2);
  v_current_price integer;
  v_effective_price integer;
  v_est_principal numeric(14,2);
  v_max_est_fee numeric(14,2);
  v_reserve_total numeric(14,2);
  v_order public.orders%rowtype;
  v_reserved_rem numeric(14,2) := 0.00;
  v_remaining numeric(14,2);
  v_opposing text;
  v_counter public.orders%rowtype;
  v_counter_avail numeric(14,2);
  v_fill_qty numeric(14,2);
  v_exec_price integer;
  v_notional numeric(14,2);
  v_cum_taker_notional numeric(14,2) := 0.00;
  v_cum_taker_fee numeric(14,2) := 0.00;
  v_target_taker_fee numeric(14,2);
  v_taker_fee numeric(14,2);
  v_maker_fee numeric(14,2);
  v_buyer_fee numeric(14,2);
  v_seller_fee numeric(14,2);
  v_buyer_uid uuid;
  v_seller_uid uuid;
  v_buyer_order_id uuid;
  v_seller_order_id uuid;
  v_buyer_debit numeric(14,2);
  v_seller_net numeric(14,2);
  v_seller_pnl numeric(14,2);
  v_avg_cost numeric(18,6);
  v_sold_cost numeric(14,2);
  v_b_pos public.positions%rowtype;
  v_s_pos public.positions%rowtype;
  v_next_shares numeric(14,2);
  v_next_cost numeric(14,2);
  v_trade public.trades%rowtype;
  v_trades jsonb := '[]'::jsonb;
  v_total_vol numeric(14,2) := 0.00;
  v_last_price integer;
  v_is_marketable_limit boolean;
  v_taker_prev_notional numeric(18,2);
  v_counter_prev_notional numeric(18,2);
  v_counter_next_filled numeric(14,2);
  v_counter_reserved_next numeric(14,2);
  v_liq_factor numeric(16,2);
  v_impact numeric(10,4);
  v_signed_shift integer;
  v_next_yes integer;
  v_next_no integer;
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'Forbidden: place_order_atomic is restricted to server service_role';
  end if;

  v_action := upper(trim(coalesce(p_action, '')));
  v_order_type := upper(trim(coalesce(p_order_type, '')));
  v_mode := trim(coalesce(p_mode, ''));
  v_shares := round(coalesce(p_shares, 0)::numeric, 2);
  v_idem := nullif(trim(coalesce(p_idempotency_key, '')), '');

  if v_action not in ('BUY', 'SELL') then
    raise exception 'Invalid order action: %', p_action;
  end if;
  if v_order_type not in ('MARKET', 'LIMIT') then
    raise exception 'Invalid order type: %', p_order_type;
  end if;
  if v_mode not in ('demo', 'production') then
    raise exception 'Invalid wallet mode: %', p_mode;
  end if;
  if v_shares <= 0 or v_shares > 100000 then
    raise exception 'Shares must be between 0.01 and 100,000';
  end if;
  if p_taker_fee_bps < 0 or p_taker_fee_bps > 1000 or p_maker_fee_bps < 0 or p_maker_fee_bps > 1000 then
    raise exception 'Fee bps out of valid range (0..1000)';
  end if;
  if v_order_type = 'LIMIT' and (p_limit_price is null or p_limit_price < 1 or p_limit_price > 99) then
    raise exception 'Limit price must be between 1 and 99 cents';
  end if;

  v_request_hash := encode(
    sha256(
      convert_to(
        format(
          '%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s',
          p_user_id, p_market_id, p_outcome_id, v_action, v_order_type,
          v_shares, case when v_order_type = 'LIMIT' then p_limit_price::text else 'MARKET' end, v_mode,
          p_taker_fee_bps, p_maker_fee_bps, p_allow_pool_fill
        ),
        'UTF8'
      )
    ),
    'hex'
  );

  -- Acquire transaction-scoped advisory lock on (user_id, idempotency_key) before reading market/orders
  if v_idem is not null then
    perform pg_advisory_xact_lock(hashtext('matrix_order_idem'), hashtext(p_user_id::text || ':' || v_idem));

    select * into v_existing_order
    from public.orders o
    where o.user_id = p_user_id
      and o.idempotency_key = v_idem;

    if found then
      if (nullif(v_existing_order.request_hash, '') is not null and v_existing_order.request_hash <> v_request_hash)
         or v_existing_order.market_id <> p_market_id
         or v_existing_order.outcome_id <> p_outcome_id
         or v_existing_order.action <> v_action
         or v_existing_order.order_type <> v_order_type
         or v_existing_order.shares <> v_shares
         or v_existing_order.mode <> v_mode
         or (v_order_type = 'LIMIT' and v_existing_order.limit_price <> p_limit_price) then
        raise exception 'Idempotency key conflict on order (%): original parameters do not match replayed request', v_idem
          using errcode = '22023';
      end if;

      select * into v_pos
      from public.positions p
      where p.user_id = p_user_id and p.market_id = p_market_id and p.outcome_id = p_outcome_id and p.mode = v_mode;

      select * into v_wallet
      from public.wallets w
      where w.user_id = p_user_id and w.mode = v_mode;

      return jsonb_build_object(
        'duplicate', true,
        'order', to_jsonb(v_existing_order),
        'trades', '[]'::jsonb,
        'position', case when v_pos.id is not null then to_jsonb(v_pos) else null end,
        'wallet', case when v_wallet.id is not null then to_jsonb(v_wallet) else null end
      );
    end if;
  end if;

  -- Lock market & outcome in canonical order
  select * into v_market
  from public.markets m
  where m.id = p_market_id
  for update;

  if not found then
    raise exception 'Market % not found', p_market_id;
  end if;
  if v_market.status <> 'Open' then
    raise exception 'Market % is % and not accepting orders', p_market_id, v_market.status;
  end if;
  if now() >= v_market.closes_at then
    raise exception 'Market % trading window has closed', p_market_id;
  end if;

  select * into v_outcome
  from public.market_outcomes mo
  where mo.market_id = p_market_id and mo.id = p_outcome_id
  for update;

  if not found then
    raise exception 'Outcome % not found for market %', p_outcome_id, p_market_id;
  end if;

  select * into v_profile
  from public.profiles p
  where p.id = p_user_id
  for update;

  if not found then
    raise exception 'User profile % not found', p_user_id;
  end if;
  if v_profile.status in ('banned', 'suspended') then
    raise exception 'Account is % and cannot trade', v_profile.status;
  end if;
  if v_mode = 'production' and v_profile.kyc_status <> 'verified' then
    raise exception 'KYC verification is required for production trading';
  end if;

  v_current_price := v_outcome.price;
  v_effective_price := case when v_order_type = 'LIMIT' then p_limit_price else v_current_price end;

  -- Ensure wallet exists & lock wallet row
  insert into public.wallets (user_id, mode, available_balance, total_deposited)
  values (p_user_id, v_mode, case when v_mode = 'demo' then 2500.00 else 0.00 end, 0.00)
  on conflict (user_id, mode) do nothing;

  select * into v_wallet
  from public.wallets w
  where w.user_id = p_user_id and w.mode = v_mode
  for update;

  if v_action = 'SELL' then
    select * into v_pos
    from public.positions p
    where p.user_id = p_user_id
      and p.market_id = p_market_id
      and p.outcome_id = p_outcome_id
      and p.mode = v_mode
    for update;

    select coalesce(sum(o.shares - o.filled_shares), 0.00)
    into v_encumbered_shares
    from public.orders o
    where o.user_id = p_user_id
      and o.market_id = p_market_id
      and o.outcome_id = p_outcome_id
      and o.mode = v_mode
      and o.action = 'SELL'
      and o.status in ('open', 'partial');

    if (coalesce(v_pos.shares, 0.00) - v_encumbered_shares) < v_shares then
      raise exception 'Insufficient shares to sell (available=%, requested=%)',
        greatest(0.00, coalesce(v_pos.shares, 0.00) - v_encumbered_shares), v_shares;
    end if;
    v_reserve_total := 0.00;
  else
    v_est_principal := round(((v_shares * v_effective_price) / 100.0)::numeric, 2);
    v_max_est_fee := round((v_est_principal * (p_taker_fee_bps / 10000.0))::numeric, 2);
    v_reserve_total := round((v_est_principal + v_max_est_fee)::numeric, 2);
    if v_wallet.available_balance < v_reserve_total then
      raise exception 'Insufficient % balance (available=%, required=%)', v_mode, v_wallet.available_balance, v_reserve_total;
    end if;
  end if;

  insert into public.orders (
    user_id, market_id, outcome_id, action, order_type, shares,
    filled_shares, limit_price, avg_fill_price, total_cost_usd, total_fee_usd,
    reserved_amount_usd, mode, status, idempotency_key, request_hash
  )
  values (
    p_user_id, p_market_id, p_outcome_id, v_action, v_order_type, v_shares,
    0.00, v_effective_price, 0.00, 0.00, 0.00,
    v_reserve_total, v_mode, 'open', v_idem, v_request_hash
  )
  returning * into v_order;

  v_reserved_rem := v_reserve_total;

  if v_action = 'BUY' and v_reserve_total > 0 then
    perform public.apply_wallet_ledger_entry(
      p_user_id,
      v_mode,
      'trade_reserve',
      format('user:%s:available', p_user_id),
      format('user:%s:locked', p_user_id),
      v_reserve_total,
      -v_reserve_total,
      v_reserve_total,
      0.00,
      0.00,
      0.00,
      v_order.id::text,
      format('order_reserve_%s', v_order.id),
      format('Reserve margin for BUY %s %s @ %sc', v_shares, p_outcome_id, v_effective_price),
      jsonb_build_object('marketId', p_market_id, 'outcomeId', p_outcome_id, 'orderId', v_order.id)
    );
  end if;

  -- 1. Match opposing resting limit orders in Price-Time Priority
  v_remaining := v_shares;
  v_opposing := case when v_action = 'BUY' then 'SELL' else 'BUY' end;

  for v_counter in
    select o.*
    from public.orders o
    where o.market_id = p_market_id
      and o.outcome_id = p_outcome_id
      and o.mode = v_mode
      and o.action = v_opposing
      and o.user_id <> p_user_id
      and o.status in ('open', 'partial')
      and (
        v_order_type = 'MARKET'
        or (v_action = 'BUY' and o.limit_price <= v_effective_price)
        or (v_action = 'SELL' and o.limit_price >= v_effective_price)
      )
    order by
      case when v_action = 'BUY' then o.limit_price else -o.limit_price end asc,
      o.created_at asc,
      o.id asc
    for update
  loop
    exit when v_remaining <= 0;

    v_counter_avail := round((v_counter.shares - v_counter.filled_shares)::numeric, 2);
    if v_counter_avail <= 0 then
      continue;
    end if;

    v_fill_qty := least(v_remaining, v_counter_avail);
    v_exec_price := v_counter.limit_price;
    v_notional := round(((v_fill_qty * v_exec_price) / 100.0)::numeric, 2);

    -- Cumulative taker fee rounding prevents partial-fill rounding drift past initial reserve
    v_target_taker_fee := round((((v_cum_taker_notional + v_notional) * p_taker_fee_bps) / 10000.0)::numeric, 2);
    v_taker_fee := greatest(0.00, round((v_target_taker_fee - v_cum_taker_fee)::numeric, 2));
    v_cum_taker_notional := round((v_cum_taker_notional + v_notional)::numeric, 2);
    v_cum_taker_fee := round((v_cum_taker_fee + v_taker_fee)::numeric, 2);

    v_maker_fee := round(((v_notional * p_maker_fee_bps) / 10000.0)::numeric, 2);

    if v_action = 'BUY' then
      v_buyer_uid := p_user_id;
      v_seller_uid := v_counter.user_id;
      v_buyer_order_id := v_order.id;
      v_seller_order_id := v_counter.id;
      v_buyer_fee := v_taker_fee;
      v_seller_fee := v_maker_fee;
    else
      v_buyer_uid := v_counter.user_id;
      v_seller_uid := p_user_id;
      v_buyer_order_id := v_counter.id;
      v_seller_order_id := v_order.id;
      v_buyer_fee := v_maker_fee;
      v_seller_fee := v_taker_fee;
    end if;

    v_buyer_debit := round((v_notional + v_buyer_fee)::numeric, 2);

    perform public.apply_wallet_ledger_entry(
      v_buyer_uid,
      v_mode,
      'trade_fill',
      format('user:%s:locked', v_buyer_uid),
      'matrix:clearing_escrow',
      v_buyer_debit,
      0.00,
      -v_buyer_debit,
      0.00,
      v_buyer_fee,
      0.00,
      v_buyer_order_id::text,
      format('match_buy_%s_%s_%s', v_buyer_order_id, v_seller_order_id, v_fill_qty),
      format('Matched BUY %s %s @ %sc', v_fill_qty, p_outcome_id, v_exec_price),
      jsonb_build_object('marketId', p_market_id, 'outcomeId', p_outcome_id, 'principal', v_notional, 'fee', v_buyer_fee)
    );

    if v_action = 'BUY' then
      v_reserved_rem := greatest(0.00, round((v_reserved_rem - v_buyer_debit)::numeric, 2));
      v_counter_reserved_next := v_counter.reserved_amount_usd;
    else
      v_counter_reserved_next := greatest(0.00, round((v_counter.reserved_amount_usd - v_buyer_debit)::numeric, 2));
    end if;

    -- Update Buyer Position
    insert into public.positions (user_id, market_id, outcome_id, mode, shares, avg_entry_price, cost_basis, realized_pnl, status)
    values (v_buyer_uid, p_market_id, p_outcome_id, v_mode, 0.00, 0.00, 0.00, 0.00, 'open')
    on conflict (user_id, market_id, outcome_id, mode) do nothing;

    select * into v_b_pos
    from public.positions p
    where p.user_id = v_buyer_uid and p.market_id = p_market_id and p.outcome_id = p_outcome_id and p.mode = v_mode
    for update;

    v_next_shares := round((v_b_pos.shares + v_fill_qty)::numeric, 2);
    v_next_cost := round((v_b_pos.cost_basis + v_notional)::numeric, 2);

    update public.positions p
    set shares = v_next_shares,
        cost_basis = v_next_cost,
        avg_entry_price = case when v_next_shares > 0 then round(((v_next_cost / v_next_shares) * 100.0)::numeric, 2) else 0.00 end,
        status = 'open',
        updated_at = now()
    where p.id = v_b_pos.id;

    -- Update Seller Position & Realized P&L
    select * into v_s_pos
    from public.positions p
    where p.user_id = v_seller_uid and p.market_id = p_market_id and p.outcome_id = p_outcome_id and p.mode = v_mode
    for update;

    if not found or v_s_pos.shares < v_fill_qty then
      raise exception 'Seller % lacks sufficient position shares for match fill', v_seller_uid;
    end if;

    v_avg_cost := case when v_s_pos.shares > 0 then (v_s_pos.cost_basis / v_s_pos.shares) else 0 end;
    v_sold_cost := round((v_avg_cost * v_fill_qty)::numeric, 2);
    v_seller_net := greatest(0.00, round((v_notional - v_seller_fee)::numeric, 2));
    v_seller_pnl := round((v_notional - v_sold_cost)::numeric, 2);
    v_next_shares := round((v_s_pos.shares - v_fill_qty)::numeric, 2);
    v_next_cost := greatest(0.00, round((v_s_pos.cost_basis - v_sold_cost)::numeric, 2));

    update public.positions p
    set shares = v_next_shares,
        cost_basis = case when v_next_shares = 0 then 0.00 else v_next_cost end,
        avg_entry_price = case when v_next_shares = 0 then 0.00 else p.avg_entry_price end,
        realized_pnl = round((p.realized_pnl + v_seller_pnl)::numeric, 2),
        status = case when v_next_shares = 0 then 'closed' else 'open' end,
        updated_at = now()
    where p.id = v_s_pos.id;

    if v_seller_net > 0 or v_seller_fee > 0 then
      perform public.apply_wallet_ledger_entry(
        v_seller_uid,
        v_mode,
        'trade_sell_proceeds',
        'matrix:clearing_escrow',
        format('user:%s:available', v_seller_uid),
        v_seller_net,
        v_seller_net,
        0.00,
        0.00,
        v_seller_fee,
        v_seller_pnl,
        v_seller_order_id::text,
        format('match_sell_%s_%s_%s', v_seller_order_id, v_buyer_order_id, v_fill_qty),
        format('Matched SELL %s %s @ %sc', v_fill_qty, p_outcome_id, v_exec_price),
        jsonb_build_object('marketId', p_market_id, 'outcomeId', p_outcome_id, 'grossProceeds', v_notional, 'fee', v_seller_fee, 'realizedPnl', v_seller_pnl)
      );
    end if;

    -- Update Taker Order running stats
    v_taker_prev_notional := v_order.avg_fill_price * v_order.filled_shares;
    v_order.filled_shares := round((v_order.filled_shares + v_fill_qty)::numeric, 2);
    v_order.avg_fill_price := round(((v_taker_prev_notional + (v_exec_price * v_fill_qty)) / v_order.filled_shares)::numeric, 2);
    v_order.total_cost_usd := round((v_order.total_cost_usd + v_notional)::numeric, 2);
    v_order.total_fee_usd := round((v_order.total_fee_usd + v_taker_fee)::numeric, 2);

    -- Update Maker Order
    v_counter_prev_notional := v_counter.avg_fill_price * v_counter.filled_shares;
    v_counter_next_filled := round((v_counter.filled_shares + v_fill_qty)::numeric, 2);

    update public.orders o
    set filled_shares = v_counter_next_filled,
        avg_fill_price = round(((v_counter_prev_notional + (v_exec_price * v_fill_qty)) / v_counter_next_filled)::numeric, 2),
        total_cost_usd = round((o.total_cost_usd + v_notional)::numeric, 2),
        total_fee_usd = round((o.total_fee_usd + v_maker_fee)::numeric, 2),
        reserved_amount_usd = case when o.action = 'BUY' and v_counter_next_filled >= o.shares then 0.00 else v_counter_reserved_next end,
        status = case when v_counter_next_filled >= o.shares then 'filled' else 'partial' end,
        updated_at = now()
    where o.id = v_counter.id;

    -- If maker BUY order completed with excess price-improvement reservation, release it atomically
    if v_counter.action = 'BUY' and v_counter_next_filled >= v_counter.shares and v_counter_reserved_next > 0 then
      perform public.apply_wallet_ledger_entry(
        v_counter.user_id,
        v_mode,
        'trade_release',
        format('user:%s:locked', v_counter.user_id),
        format('user:%s:available', v_counter.user_id),
        v_counter_reserved_next,
        v_counter_reserved_next,
        -v_counter_reserved_next,
        0.00, 0.00, 0.00,
        v_counter.id::text,
        format('release_excess_%s', v_counter.id),
        format('Release unused reservation on filled order %s', v_counter.id),
        jsonb_build_object('marketId', p_market_id, 'orderId', v_counter.id)
      );
    end if;

    insert into public.trades (
      market_id, outcome_id, buyer_user_id, seller_user_id, buy_order_id, sell_order_id,
      shares, price, notional_usd, fee_usd, mode, liquidity_source
    )
    values (
      p_market_id, p_outcome_id, v_buyer_uid, v_seller_uid, v_buyer_order_id, v_seller_order_id,
      v_fill_qty, v_exec_price, v_notional, round((v_buyer_fee + v_seller_fee)::numeric, 2), v_mode, 'orderbook_p2p'
    )
    returning * into v_trade;

    v_trades := v_trades || jsonb_build_array(to_jsonb(v_trade));
    v_total_vol := round((v_total_vol + v_notional)::numeric, 2);
    v_last_price := v_exec_price;
    v_remaining := round((v_remaining - v_fill_qty)::numeric, 2);
  end loop;

  -- 2. Fill remaining MARKET or Marketable LIMIT shares against Matrix Liquidity Pool if enabled
  v_is_marketable_limit := (
    v_order_type = 'LIMIT'
    and (
      (v_action = 'BUY' and v_effective_price >= v_current_price)
      or (v_action = 'SELL' and v_effective_price <= v_current_price)
    )
  );

  if v_remaining > 0 and p_allow_pool_fill and (v_order_type = 'MARKET' or v_is_marketable_limit) then
    v_fill_qty := v_remaining;
    v_exec_price := v_current_price;
    v_notional := round(((v_fill_qty * v_exec_price) / 100.0)::numeric, 2);

    v_target_taker_fee := round((((v_cum_taker_notional + v_notional) * p_taker_fee_bps) / 10000.0)::numeric, 2);
    v_taker_fee := greatest(0.00, round((v_target_taker_fee - v_cum_taker_fee)::numeric, 2));
    v_cum_taker_notional := round((v_cum_taker_notional + v_notional)::numeric, 2);
    v_cum_taker_fee := round((v_cum_taker_fee + v_taker_fee)::numeric, 2);

    if v_action = 'BUY' then
      v_buyer_debit := round((v_notional + v_taker_fee)::numeric, 2);
      perform public.apply_wallet_ledger_entry(
        p_user_id,
        v_mode,
        'trade_fill',
        format('user:%s:locked', p_user_id),
        'matrix:clearing_escrow',
        v_buyer_debit,
        0.00,
        -v_buyer_debit,
        0.00,
        v_taker_fee,
        0.00,
        v_order.id::text,
        format('pool_buy_%s', v_order.id),
        format('Pool execution BUY %s %s @ %sc', v_fill_qty, p_outcome_id, v_exec_price),
        jsonb_build_object('marketId', p_market_id, 'outcomeId', p_outcome_id, 'principal', v_notional, 'fee', v_taker_fee)
      );
      v_reserved_rem := greatest(0.00, round((v_reserved_rem - v_buyer_debit)::numeric, 2));

      insert into public.positions (user_id, market_id, outcome_id, mode, shares, avg_entry_price, cost_basis, realized_pnl, status)
      values (p_user_id, p_market_id, p_outcome_id, v_mode, 0.00, 0.00, 0.00, 0.00, 'open')
      on conflict (user_id, market_id, outcome_id, mode) do nothing;

      select * into v_b_pos
      from public.positions p
      where p.user_id = p_user_id and p.market_id = p_market_id and p.outcome_id = p_outcome_id and p.mode = v_mode
      for update;

      v_next_shares := round((v_b_pos.shares + v_fill_qty)::numeric, 2);
      v_next_cost := round((v_b_pos.cost_basis + v_notional)::numeric, 2);

      update public.positions p
      set shares = v_next_shares,
          cost_basis = v_next_cost,
          avg_entry_price = case when v_next_shares > 0 then round(((v_next_cost / v_next_shares) * 100.0)::numeric, 2) else 0.00 end,
          status = 'open',
          updated_at = now()
      where p.id = v_b_pos.id;

      insert into public.trades (
        market_id, outcome_id, buyer_user_id, seller_user_id, buy_order_id, sell_order_id,
        shares, price, notional_usd, fee_usd, mode, liquidity_source
      )
      values (
        p_market_id, p_outcome_id, p_user_id, null, v_order.id, null,
        v_fill_qty, v_exec_price, v_notional, v_taker_fee, v_mode, 'matrix_amm_pool'
      )
      returning * into v_trade;
    else
      select * into v_s_pos
      from public.positions p
      where p.user_id = p_user_id and p.market_id = p_market_id and p.outcome_id = p_outcome_id and p.mode = v_mode
      for update;

      v_avg_cost := case when v_s_pos.shares > 0 then (v_s_pos.cost_basis / v_s_pos.shares) else 0 end;
      v_sold_cost := round((v_avg_cost * v_fill_qty)::numeric, 2);
      v_seller_net := greatest(0.00, round((v_notional - v_taker_fee)::numeric, 2));
      v_seller_pnl := round((v_notional - v_sold_cost)::numeric, 2);
      v_next_shares := round((v_s_pos.shares - v_fill_qty)::numeric, 2);
      v_next_cost := greatest(0.00, round((v_s_pos.cost_basis - v_sold_cost)::numeric, 2));

      update public.positions p
      set shares = v_next_shares,
          cost_basis = case when v_next_shares = 0 then 0.00 else v_next_cost end,
          avg_entry_price = case when v_next_shares = 0 then 0.00 else p.avg_entry_price end,
          realized_pnl = round((p.realized_pnl + v_seller_pnl)::numeric, 2),
          status = case when v_next_shares = 0 then 'closed' else 'open' end,
          updated_at = now()
      where p.id = v_s_pos.id;

      if v_seller_net > 0 or v_taker_fee > 0 then
        perform public.apply_wallet_ledger_entry(
          p_user_id,
          v_mode,
          'trade_sell_proceeds',
          'matrix:clearing_escrow',
          format('user:%s:available', p_user_id),
          v_seller_net,
          v_seller_net,
          0.00,
          0.00,
          v_taker_fee,
          v_seller_pnl,
          v_order.id::text,
          format('pool_sell_%s', v_order.id),
          format('Pool execution SELL %s %s @ %sc', v_fill_qty, p_outcome_id, v_exec_price),
          jsonb_build_object('marketId', p_market_id, 'outcomeId', p_outcome_id, 'grossProceeds', v_notional, 'fee', v_taker_fee, 'realizedPnl', v_seller_pnl)
        );
      end if;

      insert into public.trades (
        market_id, outcome_id, buyer_user_id, seller_user_id, buy_order_id, sell_order_id,
        shares, price, notional_usd, fee_usd, mode, liquidity_source
      )
      values (
        p_market_id, p_outcome_id, null, p_user_id, null, v_order.id,
        v_fill_qty, v_exec_price, v_notional, v_taker_fee, v_mode, 'matrix_amm_pool'
      )
      returning * into v_trade;
    end if;

    v_taker_prev_notional := v_order.avg_fill_price * v_order.filled_shares;
    v_order.filled_shares := round((v_order.filled_shares + v_fill_qty)::numeric, 2);
    v_order.avg_fill_price := round(((v_taker_prev_notional + (v_exec_price * v_fill_qty)) / v_order.filled_shares)::numeric, 2);
    v_order.total_cost_usd := round((v_order.total_cost_usd + v_notional)::numeric, 2);
    v_order.total_fee_usd := round((v_order.total_fee_usd + v_taker_fee)::numeric, 2);

    v_trades := v_trades || jsonb_build_array(to_jsonb(v_trade));
    v_total_vol := round((v_total_vol + v_notional)::numeric, 2);
    v_last_price := v_exec_price;
    v_remaining := 0.00;
  end if;

  -- 3. Finalize taker order & release any price-improvement unused reservation on full BUY fill
  if v_order.filled_shares >= v_order.shares then
    v_order.status := 'filled';
    if v_action = 'BUY' and v_reserved_rem > 0 then
      perform public.apply_wallet_ledger_entry(
        p_user_id,
        v_mode,
        'trade_release',
        format('user:%s:locked', p_user_id),
        format('user:%s:available', p_user_id),
        v_reserved_rem,
        v_reserved_rem,
        -v_reserved_rem,
        0.00, 0.00, 0.00,
        v_order.id::text,
        format('release_excess_%s', v_order.id),
        format('Release price-improvement excess margin on order %s', v_order.id),
        jsonb_build_object('marketId', p_market_id, 'orderId', v_order.id)
      );
      v_reserved_rem := 0.00;
    end if;
  elsif v_order.filled_shares > 0 then
    v_order.status := 'partial';
  else
    v_order.status := 'open';
  end if;

  update public.orders o
  set filled_shares = v_order.filled_shares,
      avg_fill_price = v_order.avg_fill_price,
      total_cost_usd = v_order.total_cost_usd,
      total_fee_usd = v_order.total_fee_usd,
      reserved_amount_usd = v_reserved_rem,
      status = v_order.status,
      updated_at = now()
  where o.id = v_order.id
  returning * into v_order;

  -- 4. Update market volumes, open interest, price discovery & user volume
  if v_total_vol > 0 then
    v_liq_factor := greatest(25000.00, coalesce(v_market.liquidity, 50000.00));
    v_impact := greatest(0.5, least(4.0, (v_total_vol / v_liq_factor) * 18.0));
    v_signed_shift := case when v_action = 'BUY' then round(v_impact)::integer else -round(v_impact)::integer end;

    if v_market.format = 'binary' then
      if lower(p_outcome_id) = 'yes' then
        v_next_yes := greatest(2, least(98, v_last_price + v_signed_shift));
        v_next_no := 100 - v_next_yes;
      else
        v_next_no := greatest(2, least(98, v_last_price + v_signed_shift));
        v_next_yes := 100 - v_next_no;
      end if;

      update public.market_outcomes mo
      set price = case when lower(mo.id) = 'yes' then v_next_yes else v_next_no end
      where mo.market_id = p_market_id;

      update public.markets m
      set yes_price = v_next_yes,
          no_price = v_next_no,
          volume_total = round((m.volume_total + v_total_vol)::numeric, 2),
          volume_24h = round((m.volume_24h + v_total_vol)::numeric, 2),
          open_interest = round(
            greatest(0.00, m.open_interest + (case when v_action = 'BUY' then v_total_vol else -least(m.open_interest, round((v_total_vol * 0.5)::numeric, 2)) end))::numeric,
            2
          ),
          updated_at = now()
      where m.id = p_market_id;
    else
      v_next_yes := greatest(1, least(97, v_last_price + v_signed_shift));
      update public.market_outcomes mo
      set price = v_next_yes
      where mo.market_id = p_market_id and mo.id = p_outcome_id;

      update public.markets m
      set volume_total = round((m.volume_total + v_total_vol)::numeric, 2),
          volume_24h = round((m.volume_24h + v_total_vol)::numeric, 2),
          open_interest = round(
            greatest(0.00, m.open_interest + (case when v_action = 'BUY' then v_total_vol else -least(m.open_interest, round((v_total_vol * 0.5)::numeric, 2)) end))::numeric,
            2
          ),
          updated_at = now()
      where m.id = p_market_id;
    end if;

    perform set_config('matrix.trusted_rpc', 'on', true);
    update public.profiles p
    set total_volume = round((p.total_volume + v_total_vol)::numeric, 2),
        updated_at = now()
    where p.id = p_user_id;
  end if;

  insert into public.notifications (user_id, title, message, type)
  values (
    p_user_id,
    case
      when v_order.status = 'filled' then format('Order Filled · %s', upper(p_outcome_id))
      when v_order.status = 'partial' then format('Partial Fill · %s', upper(p_outcome_id))
      else format('Limit Order Resting · %s', upper(p_outcome_id))
    end,
    format('%s %s/%s %s shares on "%s"', v_action, v_order.filled_shares, v_order.shares, upper(p_outcome_id), v_market.title),
    'success'
  );

  select * into v_pos
  from public.positions p
  where p.user_id = p_user_id and p.market_id = p_market_id and p.outcome_id = p_outcome_id and p.mode = v_mode;

  select * into v_wallet
  from public.wallets w
  where w.user_id = p_user_id and w.mode = v_mode;

  return jsonb_build_object(
    'duplicate', false,
    'order', to_jsonb(v_order),
    'trades', v_trades,
    'position', case when v_pos.id is not null then to_jsonb(v_pos) else null end,
    'wallet', to_jsonb(v_wallet)
  );
end;
$$;

create or replace function public.cancel_order_atomic(
  p_order_id uuid,
  p_actor_user_id uuid default null,
  p_is_admin boolean default false,
  p_reason text default 'User cancelled order'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_wallet public.wallets%rowtype;
  v_refund numeric(14,2) := 0.00;
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'Forbidden: cancel_order_atomic is restricted to server service_role';
  end if;

  select * into v_order
  from public.orders o
  where o.id = p_order_id
  for update;

  if not found then
    raise exception 'Order % not found', p_order_id;
  end if;

  if not p_is_admin and (p_actor_user_id is null or v_order.user_id <> p_actor_user_id) then
    raise exception 'Forbidden: cannot cancel another user''s order';
  end if;

  if v_order.status not in ('open', 'partial') then
    raise exception 'Order % cannot be cancelled in status %', p_order_id, v_order.status;
  end if;

  if v_order.action = 'BUY' then
    v_refund := case
      when coalesce(v_order.reserved_amount_usd, 0.00) > 0 then round(v_order.reserved_amount_usd::numeric, 2)
      when v_order.shares > v_order.filled_shares then round((((v_order.shares - v_order.filled_shares) * v_order.limit_price) / 100.0)::numeric, 2)
      else 0.00
    end;

    if v_refund > 0 then
      select * into v_wallet
      from public.wallets w
      where w.user_id = v_order.user_id and w.mode = v_order.mode
      for update;

      if v_order.reserved_amount_usd > 0 and coalesce(v_wallet.locked_balance, 0.00) < v_refund then
        raise exception 'Wallet locked balance (%) below order reservation (%) during cancel of %',
          coalesce(v_wallet.locked_balance, 0.00), v_refund, p_order_id;
      end if;

      v_refund := least(v_refund, coalesce(v_wallet.locked_balance, 0.00));
      if v_refund > 0 then
        perform public.apply_wallet_ledger_entry(
          v_order.user_id,
          v_order.mode,
          'trade_release',
          format('user:%s:locked', v_order.user_id),
          format('user:%s:available', v_order.user_id),
          v_refund,
          v_refund,
          -v_refund,
          0.00, 0.00, 0.00,
          v_order.id::text,
          format('cancel_order_%s', v_order.id),
          coalesce(nullif(trim(p_reason), ''), format('Cancelled order %s', v_order.id)),
          jsonb_build_object('orderId', v_order.id, 'marketId', v_order.market_id)
        );
      end if;
    end if;
  end if;

  update public.orders o
  set status = 'cancelled',
      reserved_amount_usd = 0.00,
      updated_at = now()
  where o.id = v_order.id
  returning * into v_order;

  select * into v_wallet
  from public.wallets w
  where w.user_id = v_order.user_id and w.mode = v_order.mode;

  insert into public.notifications (user_id, title, message, type)
  values (
    v_order.user_id,
    'Order Cancelled',
    format('Cancelled %s order (%s/%s shares filled). Released $%s.', v_order.action, v_order.filled_shares, v_order.shares, v_refund),
    'info'
  );

  insert into public.audit_logs (actor_id, actor_role, action, module, target_id, metadata)
  values (
    coalesce(p_actor_user_id::text, 'admin'),
    case when p_is_admin then 'Admin' else 'User' end,
    'order_cancelled',
    'trading',
    v_order.id::text,
    jsonb_build_object('marketId', v_order.market_id, 'releasedUsd', v_refund, 'reason', coalesce(p_reason, ''))
  );

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'released_usd', v_refund,
    'wallet', to_jsonb(v_wallet)
  );
end;
$$;

create or replace function public.settle_market_atomic(
  p_market_id text,
  p_winning_outcome_id text default null,
  p_cancel boolean default false,
  p_actor_id text default 'system',
  p_resolution_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_market public.markets%rowtype;
  v_pos record;
  v_ord record;
  v_wallet public.wallets%rowtype;
  v_settled_count integer := 0;
  v_cancelled_orders integer := 0;
  v_released_margin numeric(14,2) := 0.00;
  v_expected_payout numeric(14,2) := 0.00;
  v_total_payout numeric(14,2) := 0.00;
  v_payout numeric(14,2);
  v_pnl numeric(14,2);
  v_refund numeric(14,2);
  v_remaining_open_orders bigint;
  v_remaining_open_positions bigint;
  v_touched_user record;
  v_recon jsonb;
begin
  if current_user not in ('service_role', 'postgres', 'supabase_admin') then
    raise exception 'Forbidden: settle_market_atomic is restricted to server service_role';
  end if;

  select * into v_market
  from public.markets m
  where m.id = p_market_id
  for update;

  if not found then
    raise exception 'Market % not found', p_market_id;
  end if;
  if v_market.status in ('Resolved', 'Cancelled') then
    raise exception 'Market % is already finalized (status=%)', p_market_id, v_market.status;
  end if;

  if not p_cancel then
    if nullif(trim(coalesce(p_winning_outcome_id, '')), '') is null then
      raise exception 'winning_outcome_id is required unless cancelling market';
    end if;
    if not exists (
      select 1 from public.market_outcomes mo
      where mo.market_id = p_market_id and mo.id = p_winning_outcome_id
    ) then
      raise exception 'Invalid winning_outcome_id % for market %', p_winning_outcome_id, p_market_id;
    end if;
  end if;

  -- Insert resolution record first (PK guarantees single-settlement idempotency)
  insert into public.market_resolutions (
    market_id, outcome_id, cancelled, actor_id, resolution_note
  )
  values (
    p_market_id,
    case when p_cancel then null else p_winning_outcome_id end,
    p_cancel,
    coalesce(nullif(trim(p_actor_id), ''), 'system'),
    coalesce(p_resolution_note, '')
  );

  -- Release locked margin (exact reserved_amount_usd including fee buffer) for open/partial orders
  for v_ord in
    select * from public.orders o
    where o.market_id = p_market_id
      and o.status in ('open', 'partial')
    order by o.user_id asc, o.created_at asc
    for update
  loop
    if v_ord.action = 'BUY' then
      v_refund := case
        when coalesce(v_ord.reserved_amount_usd, 0.00) > 0 then round(v_ord.reserved_amount_usd::numeric, 2)
        when v_ord.shares > v_ord.filled_shares then round((((v_ord.shares - v_ord.filled_shares) * v_ord.limit_price) / 100.0)::numeric, 2)
        else 0.00
      end;

      if v_refund > 0 then
        select * into v_wallet
        from public.wallets w
        where w.user_id = v_ord.user_id and w.mode = v_ord.mode
        for update;

        if v_ord.reserved_amount_usd > 0 and coalesce(v_wallet.locked_balance, 0.00) < v_refund then
          raise exception 'Settlement integrity error: wallet locked_balance (%) < order reserved_amount_usd (%) for order %',
            coalesce(v_wallet.locked_balance, 0.00), v_refund, v_ord.id;
        end if;

        v_refund := least(v_refund, coalesce(v_wallet.locked_balance, 0.00));
        if v_refund > 0 then
          perform public.apply_wallet_ledger_entry(
            v_ord.user_id,
            v_ord.mode,
            'trade_release',
            format('user:%s:locked', v_ord.user_id),
            format('user:%s:available', v_ord.user_id),
            v_refund,
            v_refund,
            -v_refund,
            0.00, 0.00, 0.00,
            v_ord.id::text,
            format('settle_cancel_ord_%s_%s', p_market_id, v_ord.id),
            format('Release unfilled margin on market %s settlement', p_market_id),
            jsonb_build_object('marketId', p_market_id, 'orderId', v_ord.id)
          );
          v_released_margin := round((v_released_margin + v_refund)::numeric, 2);
        end if;
      end if;
    end if;

    update public.orders o
    set status = 'cancelled',
        reserved_amount_usd = 0.00,
        updated_at = now()
    where o.id = v_ord.id;

    v_cancelled_orders := v_cancelled_orders + 1;
  end loop;

  -- Settle open positions atomically
  for v_pos in
    select * from public.positions p
    where p.market_id = p_market_id
      and p.status = 'open'
    order by p.user_id asc, p.id asc
    for update
  loop
    if v_pos.shares <= 0 then
      update public.positions p
      set status = 'settled', updated_at = now()
      where p.id = v_pos.id;
      continue;
    end if;

    if p_cancel then
      v_payout := round(v_pos.cost_basis::numeric, 2);
      v_pnl := 0.00;
    elsif v_pos.outcome_id = p_winning_outcome_id then
      v_payout := round(v_pos.shares::numeric, 2);
      v_pnl := round((v_payout - v_pos.cost_basis)::numeric, 2);
    else
      v_payout := 0.00;
      v_pnl := round((-v_pos.cost_basis)::numeric, 2);
    end if;

    v_expected_payout := round((v_expected_payout + v_payout)::numeric, 2);

    if v_payout > 0 then
      perform public.apply_wallet_ledger_entry(
        v_pos.user_id,
        v_pos.mode,
        'settlement_payout',
        'matrix:clearing_escrow',
        format('user:%s:available', v_pos.user_id),
        v_payout,
        v_payout,
        0.00, 0.00, 0.00,
        v_pnl,
        p_market_id,
        format('settle_pos_%s_%s_%s_%s', p_market_id, v_pos.user_id, v_pos.outcome_id, v_pos.mode),
        case when p_cancel then format('Refund cancelled market %s', p_market_id) else format('Winning payout for market %s (%s)', p_market_id, p_winning_outcome_id) end,
        jsonb_build_object('marketId', p_market_id, 'outcomeId', v_pos.outcome_id, 'shares', v_pos.shares)
      );
      v_total_payout := round((v_total_payout + v_payout)::numeric, 2);
    end if;

    update public.positions p
    set realized_pnl = round((p.realized_pnl + v_pnl)::numeric, 2),
        status = 'settled',
        updated_at = now()
    where p.id = v_pos.id;

    v_settled_count := v_settled_count + 1;
  end loop;

  -- Payout & order-closure reconciliation assertions
  select count(*) into v_remaining_open_orders
  from public.orders o
  where o.market_id = p_market_id and o.status in ('open', 'partial');

  select count(*) into v_remaining_open_positions
  from public.positions p
  where p.market_id = p_market_id and p.status = 'open';

  if v_remaining_open_orders > 0 or v_remaining_open_positions > 0 then
    raise exception 'Settlement reconciliation failed for market %: % open orders, % open positions remain',
      p_market_id, v_remaining_open_orders, v_remaining_open_positions;
  end if;

  if v_total_payout <> v_expected_payout then
    raise exception 'Settlement payout reconciliation mismatch for market %: paid % vs expected %',
      p_market_id, v_total_payout, v_expected_payout;
  end if;

  -- Verify double-entry ledger reconciliation for every participant touched by this market
  for v_touched_user in
    select distinct user_id, mode from public.positions where market_id = p_market_id
    union
    select distinct user_id, mode from public.orders where market_id = p_market_id
  loop
    v_recon := public.reconcile_wallet_ledger(v_touched_user.user_id, v_touched_user.mode);
    if coalesce((v_recon ->> 'reconciled')::boolean, false) <> true then
      raise exception 'Post-settlement wallet reconciliation failed for user % (%): %',
        v_touched_user.user_id, v_touched_user.mode, v_recon;
    end if;
  end loop;

  update public.markets m
  set status = case when p_cancel then 'Cancelled' else 'Resolved' end,
      winning_outcome_id = case when p_cancel then null else p_winning_outcome_id end,
      open_interest = 0.00,
      updated_at = now()
  where m.id = p_market_id;

  update public.market_resolutions r
  set settled_positions_count = v_settled_count,
      cancelled_orders_count = v_cancelled_orders,
      released_margin_usd = v_released_margin,
      expected_payout_usd = v_expected_payout,
      total_payout_usd = v_total_payout,
      reconciled = true
  where r.market_id = p_market_id;

  insert into public.audit_logs (actor_id, actor_role, action, module, target_id, before_state, after_state, metadata)
  values (
    coalesce(nullif(trim(p_actor_id), ''), 'system'),
    'Admin',
    case when p_cancel then 'market_cancelled' else 'market_resolved' end,
    'market_settlement',
    p_market_id,
    jsonb_build_object('status', v_market.status),
    jsonb_build_object('status', case when p_cancel then 'Cancelled' else 'Resolved' end, 'winning_outcome_id', p_winning_outcome_id),
    jsonb_build_object(
      'settled_positions', v_settled_count,
      'cancelled_orders', v_cancelled_orders,
      'released_margin_usd', v_released_margin,
      'expected_payout_usd', v_expected_payout,
      'total_payout_usd', v_total_payout,
      'reconciled', true
    )
  );

  return jsonb_build_object(
    'market_id', p_market_id,
    'status', case when p_cancel then 'Cancelled' else 'Resolved' end,
    'winning_outcome_id', case when p_cancel then null else p_winning_outcome_id end,
    'settled_positions_count', v_settled_count,
    'cancelled_orders_count', v_cancelled_orders,
    'released_margin_usd', v_released_margin,
    'expected_payout_usd', v_expected_payout,
    'total_payout_usd', v_total_payout,
    'reconciled', true
  );
end;
$$;

-- ============================================================================
-- 16. LEAST-PRIVILEGE TABLE, COLUMN, VIEW, SEQUENCE & FUNCTION GRANTS
-- ============================================================================
revoke all on table public.categories from public, anon, authenticated;
revoke all on table public.markets from public, anon, authenticated;
revoke all on table public.market_outcomes from public, anon, authenticated;
revoke all on table public.market_resolutions from public, anon, authenticated;
revoke all on table public.profiles from public, anon, authenticated;
revoke all on table public.wallets from public, anon, authenticated;
revoke all on table public.ledger_journals from public, anon, authenticated;
revoke all on table public.ledger_postings from public, anon, authenticated;
revoke all on table public.ledger_entries from public, anon, authenticated;
revoke all on table public.audit_logs from public, anon, authenticated;
revoke all on table public.watchlists from public, anon, authenticated;
revoke all on table public.orders from public, anon, authenticated;
revoke all on table public.trades from public, anon, authenticated;
revoke all on table public.positions from public, anon, authenticated;
revoke all on table public.notifications from public, anon, authenticated;
revoke all on table public.public_trade_feed from public, anon, authenticated;
revoke all on table public.public_market_trades_v2 from public, anon, authenticated;
revoke all on table public.public_market_trades from public, anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;

-- Public read-only catalog & anonymized market feed
grant select on table public.categories to anon, authenticated;
grant select on table public.markets to anon, authenticated;
grant select on table public.market_outcomes to anon, authenticated;
grant select on table public.market_resolutions to anon, authenticated;
grant select on table public.public_trade_feed to anon, authenticated;
grant select on table public.public_market_trades_v2 to anon, authenticated;

-- Dynamically grant SELECT ONLY on safe allowlisted columns present on legacy public_market_trades
do $$
declare
  v_safe_cols text;
begin
  if to_regclass('public.public_market_trades') is not null then
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum)
    into v_safe_cols
    from pg_attribute a
    where a.attrelid = 'public.public_market_trades'::regclass
      and a.attnum > 0
      and not a.attisdropped
      and a.attname = any (array[
        'id', 'market_id', 'outcome_id', 'shares', 'price', 'notional_usd', 'fee_usd', 'created_at'
      ]);

    if v_safe_cols is not null then
      execute format('grant select (%s) on table public.public_market_trades to anon, authenticated', v_safe_cols);
    else
      raise warning '[MATRIX] Legacy public.public_market_trades contains no safe allowlisted columns; client SELECT access remains revoked.';
    end if;
  end if;
end $$;

-- Profiles: NO client INSERT or DELETE; column-restricted UPDATE only
grant select on table public.profiles to authenticated;
grant update (display_name, avatar_url, country_code) on table public.profiles to authenticated;

-- Watchlists: Owner-only SELECT, INSERT, DELETE
grant select, insert, delete on table public.watchlists to authenticated;

-- Financial, Trading & Notifications: Owner SELECT-only (all writes exclusively server-side/RPC)
grant select on table public.wallets to authenticated;
grant select on table public.ledger_journals to authenticated;
grant select on table public.ledger_postings to authenticated;
grant select on table public.ledger_entries to authenticated;
grant select on table public.orders to authenticated;
grant select on table public.trades to authenticated;
grant select on table public.positions to authenticated;
grant select on table public.notifications to authenticated;

-- Preserve full backend service_role access across all Matrix tables & views
grant all on table public.categories to service_role;
grant all on table public.markets to service_role;
grant all on table public.market_outcomes to service_role;
grant all on table public.market_resolutions to service_role;
grant all on table public.profiles to service_role;
grant all on table public.wallets to service_role;
grant all on table public.ledger_journals to service_role;
grant all on table public.ledger_postings to service_role;
grant all on table public.ledger_entries to service_role;
grant all on table public.audit_logs to service_role;
grant all on table public.watchlists to service_role;
grant all on table public.orders to service_role;
grant all on table public.trades to service_role;
grant all on table public.positions to service_role;
grant all on table public.notifications to service_role;
grant all on table public.public_trade_feed to service_role;
grant select on table public.public_market_trades_v2 to service_role;
grant select on table public.public_market_trades to service_role;

-- Lock down any sequences attached to Matrix tables (if upgraded from serial columns)
do $$
declare
  seq_rec record;
begin
  for seq_rec in
    select distinct pg_get_serial_sequence(format('public.%I', t.tbl), c.column_name) as seq_name
    from (values
      ('categories'), ('markets'), ('market_outcomes'), ('market_resolutions'),
      ('profiles'), ('wallets'), ('ledger_journals'), ('ledger_postings'), ('ledger_entries'), ('audit_logs'),
      ('watchlists'), ('orders'), ('trades'), ('positions'),
      ('notifications'), ('public_trade_feed')
    ) as t(tbl)
    join information_schema.columns c
      on c.table_schema = 'public' and c.table_name = t.tbl
  loop
    if seq_rec.seq_name is not null then
      execute format('revoke all on sequence %s from public, anon, authenticated', seq_rec.seq_name);
      execute format('grant all on sequence %s to service_role', seq_rec.seq_name);
    end if;
  end loop;
end $$;

-- Internal trigger helpers must NEVER be callable by clients
revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.sanitize_http_url(text) from public, anon, authenticated;
revoke all on function public.prevent_ledger_mutation() from public, anon, authenticated;
revoke all on function public.verify_journal_balanced() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.protect_profile_privileged_fields() from public, anon, authenticated;
revoke all on function public.sync_public_trade_feed() from public, anon, authenticated;

-- Atomic server-side financial, trading & settlement RPCs: STRICTLY service_role ONLY
revoke all on function public.apply_wallet_ledger_entry(uuid, text, text, text, text, numeric, numeric, numeric, numeric, numeric, numeric, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.apply_wallet_ledger_entry(uuid, text, text, text, text, numeric, numeric, numeric, numeric, numeric, numeric, text, text, text, jsonb) to service_role;

revoke all on function public.place_order_atomic(uuid, text, text, text, text, numeric, integer, text, text, integer, integer, boolean) from public, anon, authenticated;
grant execute on function public.place_order_atomic(uuid, text, text, text, text, numeric, integer, text, text, integer, integer, boolean) to service_role;

revoke all on function public.cancel_order_atomic(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.cancel_order_atomic(uuid, uuid, boolean, text) to service_role;

revoke all on function public.settle_market_atomic(text, text, boolean, text, text) from public, anon, authenticated;
grant execute on function public.settle_market_atomic(text, text, boolean, text, text) to service_role;

-- Reconciliation helper: owner (via auth.uid() guard inside function) or service_role
revoke all on function public.reconcile_wallet_ledger(uuid, text) from public, anon;
grant execute on function public.reconcile_wallet_ledger(uuid, text) to authenticated, service_role;

-- Least-privilege client RPC EXECUTE permissions
revoke all on function public.get_public_market_trades_v2(text, integer) from public;
grant execute on function public.get_public_market_trades_v2(text, integer) to anon, authenticated, service_role;

do $$
begin
  if exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'get_public_market_trades'
      and oidvectortypes(p.proargtypes) = 'text, integer'
      and pg_get_function_result(p.oid) not ilike '%buyer_user_id%'
      and pg_get_function_result(p.oid) not ilike '%seller_user_id%'
      and pg_get_function_result(p.oid) not ilike '%mode%'
  ) then
    revoke all on function public.get_public_market_trades(text, integer) from public;
    grant execute on function public.get_public_market_trades(text, integer) to anon, authenticated, service_role;
  end if;
end $$;

revoke all on function public.ensure_own_profile() from public, anon;
grant execute on function public.ensure_own_profile() to authenticated, service_role;

revoke all on function public.mark_own_notifications_read(uuid) from public, anon;
grant execute on function public.mark_own_notifications_read(uuid) to authenticated, service_role;

-- ============================================================================
-- 17. POST-MIGRATION AUTOMATED INTEGRITY & SECURITY SELF-CHECK REPORT
-- ============================================================================
do $$
declare
  v_unprotected bigint;
  v_not_valid bigint;
begin
  select count(*) into v_unprotected
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relkind = 'r'
    and c.relname in (
      'categories', 'profiles', 'wallets', 'ledger_journals', 'ledger_postings', 'ledger_entries', 'audit_logs',
      'markets', 'market_outcomes', 'market_resolutions', 'watchlists',
      'orders', 'trades', 'positions', 'notifications', 'public_trade_feed'
    )
    and not c.relrowsecurity;

  if v_unprotected > 0 then
    raise exception '[MATRIX] Security verification failed: % Matrix table(s) still lack RLS!', v_unprotected;
  end if;

  select count(*) into v_not_valid
  from pg_constraint con
  join pg_class c on c.oid = con.conrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and not con.convalidated;

  if v_not_valid > 0 then
    raise warning '[MATRIX] Schema migration succeeded cleanly, with % NOT VALID constraint(s) preserving legacy rows. Inspect 0002_pre_migration_checks.sql before running VALIDATE CONSTRAINT.', v_not_valid;
  else
    raise notice '[MATRIX] Complete production Supabase schema, double-entry ledger, atomic trading RPCs, RLS, and integrity verification passed with zero unvalidated constraints.';
  end if;
end $$;

