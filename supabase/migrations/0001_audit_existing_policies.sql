-- ============================================================================
-- MATRIX — READ-ONLY SUPABASE SECURITY, POLICY & DEPENDENCY AUDIT QUERY
-- ============================================================================
-- Run this read-only script in Supabase SQL Editor BEFORE applying migrations
-- to inspect existing tables, permissive policies, views, dependencies,
-- functions, constraints, and role grants without altering any data.

-- 1. Check RLS enablement on all public tables
select
  c.relname as table_name,
  c.relrowsecurity as rls_enabled,
  c.relforcerowsecurity as rls_forced
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'r'
order by c.relname;

-- 2. Inspect ALL existing RLS policies and flag unexpected permissive policies
select
  p.tablename,
  p.policyname,
  p.permissive,
  p.roles,
  p.cmd,
  p.qual as using_expression,
  p.with_check as check_expression,
  case
    when p.permissive = 'PERMISSIVE' and (p.tablename, p.policyname) not in (
      ('categories', 'Public read categories'),
      ('markets', 'Public read markets'),
      ('market_outcomes', 'Public read market_outcomes'),
      ('market_resolutions', 'Public read market_resolutions'),
      ('profiles', 'Users view own profile'),
      ('profiles', 'Users update own profile'),
      ('wallets', 'Users view own wallets'),
      ('ledger_journals', 'Users view own ledger_journals'),
      ('ledger_postings', 'Users view own ledger_postings'),
      ('ledger_entries', 'Users view own ledger_entries'),
      ('watchlists', 'Users view own watchlists'),
      ('watchlists', 'Users insert own watchlists'),
      ('watchlists', 'Users delete own watchlists'),
      ('orders', 'Users view own orders'),
      ('trades', 'Users view own trades'),
      ('public_trade_feed', 'Public read public_trade_feed'),
      ('positions', 'Users view own positions'),
      ('notifications', 'Users view own notifications')
    )
    then 'AUDIT_FLAG: UNKNOWN_OR_LEGACY_POLICY'
    else 'OK'
  end as audit_status
from pg_policies p
where p.schemaname = 'public'
order by audit_status desc, p.tablename, p.policyname;

-- 3. Inspect table & column grants for public / anon / authenticated roles
select
  table_name,
  grantee,
  privilege_type
from information_schema.role_table_grants
where table_schema = 'public'
  and grantee in ('public', 'anon', 'authenticated')
order by table_name, grantee, privilege_type;

-- 4. Inspect column-level grants on profiles and views
select
  table_name,
  column_name,
  grantee,
  privilege_type
from information_schema.column_privileges
where table_schema = 'public'
  and grantee in ('public', 'anon', 'authenticated')
order by table_name, grantee, column_name, privilege_type;

-- 5. Inspect views, view options (security_invoker / security_barrier), and external dependents
select
  c.relname as view_name,
  pg_get_userbyid(c.relowner) as owner,
  c.reloptions as view_options,
  (
    select count(*)
    from pg_depend d
    where d.refobjid = c.oid
      and d.deptype in ('n', 'a')
      and not (
        d.classid = 'pg_rewrite'::regclass
        and exists (select 1 from pg_rewrite rw where rw.oid = d.objid and rw.ev_class = c.oid)
      )
  ) as external_dependent_count
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relkind = 'v'
order by c.relname;

-- 6. Inspect functions in public schema (SECURITY DEFINER / INVOKER, search_path, return signature)
select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as args,
  pg_get_function_result(p.oid) as return_type,
  case when p.prosecdef then 'SECURITY DEFINER' else 'SECURITY INVOKER' end as security_mode,
  p.proconfig as config_settings
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by p.proname;

-- 7. Inspect foreign keys, unique constraints, and any NOT VALID constraints
select
  c.relname as table_name,
  con.conname as constraint_name,
  con.contype as constraint_type,
  con.convalidated as is_validated,
  pg_get_constraintdef(con.oid) as definition
from pg_constraint con
join pg_class c on c.oid = con.conrelid
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
order by con.convalidated asc, c.relname, con.contype, con.conname;
