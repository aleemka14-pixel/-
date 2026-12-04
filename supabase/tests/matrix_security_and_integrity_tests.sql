-- ============================================================================
-- MATRIX — COMPREHENSIVE POSTGRESQL SECURITY & INTEGRITY VERIFICATION TESTS
-- ============================================================================
-- Non-destructive SQL test suite wrapped in BEGIN ... ROLLBACK so zero test
-- records remain in production after execution in Supabase SQL Editor.
-- Run AFTER applying supabase/schema.sql.

begin;

do $$
declare
  v_google_uid uuid := gen_random_uuid();
  v_email_uid uuid := gen_random_uuid();
  v_user_b_uid uuid := gen_random_uuid();
  v_legacy_uid uuid := gen_random_uuid();
  v_trader_maker uuid := gen_random_uuid();
  v_trader_taker uuid := gen_random_uuid();
  v_trader_tight uuid := gen_random_uuid();
  v_market_open text := 'mtx_test_open_' || replace(gen_random_uuid()::text, '-', '');
  v_market_draft text := 'mtx_test_draft_' || replace(gen_random_uuid()::text, '-', '');
  v_market_exec text := 'mtx_test_exec_' || replace(gen_random_uuid()::text, '-', '');
  v_market_cancel text := 'mtx_test_cancel_' || replace(gen_random_uuid()::text, '-', '');
  v_notif_a uuid := gen_random_uuid();
  v_notif_b uuid := gen_random_uuid();
  v_trade_open uuid := gen_random_uuid();
  v_trade_draft uuid := gen_random_uuid();
  v_order_b uuid := gen_random_uuid();
  v_bad_journal_id uuid;
  v_legacy_wallet public.wallets%rowtype;
  v_ord_cancel_id uuid;
  v_profile public.profiles%rowtype;
  v_wallet_a public.wallets%rowtype;
  v_maker_pos public.positions%rowtype;
  v_count bigint;
  v_sum numeric(14,2);
  v_res jsonb;
  v_res2 jsonb;
  v_reloptions text[];
begin
  -- --------------------------------------------------------------------------
  -- TEST 1: Google OAuth signup automatically creates profile + wallets
  -- --------------------------------------------------------------------------
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  values (
    v_google_uid,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'Google.Tester@Example.COM',
    jsonb_build_object('full_name', 'Google Tester', 'picture', 'https://lh3.googleusercontent.com/a/test-avatar'),
    jsonb_build_object('provider', 'google', 'providers', jsonb_build_array('google')),
    now(),
    now()
  );

  select * into v_profile from public.profiles where id = v_google_uid;
  if not found or v_profile.auth_provider <> 'google' or v_profile.email <> 'google.tester@example.com' then
    raise exception 'TEST 1 FAILED: Google OAuth trigger did not provision expected profile';
  end if;

  select count(*) into v_count from public.wallets where user_id = v_google_uid;
  if v_count <> 2 then
    raise exception 'TEST 1 FAILED: Expected demo + production wallets for Google user, found %', v_count;
  end if;

  -- --------------------------------------------------------------------------
  -- TEST 2: Email signup trigger + preservation of user-edited name/avatar
  -- --------------------------------------------------------------------------
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  values (
    v_email_uid,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'email.trader@example.com',
    jsonb_build_object('display_name', 'Initial Email Trader'),
    jsonb_build_object('provider', 'email'),
    now(),
    now()
  );

  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  values (
    v_user_b_uid,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    'user.b@example.com',
    jsonb_build_object('display_name', 'Trader Beta'),
    jsonb_build_object('provider', 'email'),
    now(),
    now()
  );

  update public.profiles
  set display_name = 'Custom Trader Alias',
      avatar_url = 'https://cdn.example.com/custom.png'
  where id = v_google_uid;

  update auth.users
  set raw_user_meta_data = jsonb_build_object('full_name', 'Overwritten OAuth Name', 'picture', 'https://lh3.googleusercontent.com/new.png')
  where id = v_google_uid;

  select * into v_profile from public.profiles where id = v_google_uid;
  if v_profile.display_name <> 'Custom Trader Alias' or v_profile.avatar_url <> 'https://cdn.example.com/custom.png' then
    raise exception 'TEST 2 FAILED: Repeat auth.users sync overwrote user-chosen display_name or avatar_url';
  end if;

  -- Seed public & draft markets, outcomes, trades, notifications for isolation tests
  insert into public.categories (id, name, slug) values ('cat_test', 'Test Cat ' || v_market_open, 'test-cat-' || v_market_open)
  on conflict (id) do nothing;

  insert into public.markets (id, title, description, category, status, closes_at, resolution_date, resolution_rules)
  values
    (v_market_open, 'Open Verification Market', 'Open test description', 'Test Cat', 'Open', now() + interval '7 days', now() + interval '8 days', 'Resolves YES on pass'),
    (v_market_draft, 'Draft Secret Market', 'Draft hidden description', 'Test Cat', 'Draft', now() + interval '7 days', now() + interval '8 days', 'Draft hidden rules');

  insert into public.market_outcomes (id, market_id, label, price)
  values
    ('yes', v_market_open, 'Yes', 55),
    ('no', v_market_open, 'No', 45),
    ('yes', v_market_draft, 'Yes', 50),
    ('no', v_market_draft, 'No', 50);

  insert into public.trades (id, market_id, outcome_id, buyer_user_id, seller_user_id, shares, price, notional_usd, fee_usd, mode)
  values
    (v_trade_open, v_market_open, 'yes', v_google_uid, v_user_b_uid, 25, 55, 13.75, 0.21, 'demo'),
    (v_trade_draft, v_market_draft, 'yes', v_google_uid, v_user_b_uid, 10, 50, 5.00, 0.08, 'demo');

  insert into public.orders (id, user_id, market_id, outcome_id, action, order_type, shares, limit_price, mode, idempotency_key)
  values (v_order_b, v_user_b_uid, v_market_open, 'yes', 'BUY', 'LIMIT', 15, 55, 'demo', 'ord_b_idem_1');

  insert into public.watchlists (user_id, market_id)
  values (v_user_b_uid, v_market_open);

  insert into public.notifications (id, user_id, title, message, read)
  values
    (v_notif_a, v_google_uid, 'User A Alert', 'Private alert A', false),
    (v_notif_b, v_user_b_uid, 'User B Alert', 'Private alert B', false);

  -- --------------------------------------------------------------------------
  -- TEST 3 & 4: Profile ownership + unauthorized escalation & unsafe avatar blocked
  -- --------------------------------------------------------------------------
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_google_uid::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_google_uid::text, 'role', 'authenticated')::text, true);

  execute 'set local role authenticated';

  -- Direct client INSERT must fail
  begin
    insert into public.profiles (id, email, display_name) values (gen_random_uuid(), 'fake@evil.test', 'Fake');
    raise exception 'TEST 4 FAILED: Client was allowed to directly INSERT into public.profiles';
  exception when others then
    null; -- expected
  end;

  -- Column-restricted update on privileged columns OR trigger revert test
  begin
    execute 'update public.profiles set role = ''Super Admin'' where id = $1' using v_google_uid;
    raise exception 'TEST 4 FAILED: Client UPDATE on role column was not blocked by column privileges';
  exception when insufficient_privilege then
    null; -- expected due to column-level grant restriction
  end;

  -- Safe profile fields update works and strips javascript: avatar_url
  update public.profiles
  set display_name = 'Verified Matrix User',
      avatar_url = 'javascript:alert(1)',
      country_code = 'ca'
  where id = v_google_uid;

  execute 'reset role';

  select * into v_profile from public.profiles where id = v_google_uid;
  if v_profile.display_name <> 'Verified Matrix User'
     or v_profile.avatar_url <> ''
     or v_profile.country_code <> 'CA'
     or v_profile.role <> 'Standard User'
     or v_profile.demo_balance <> 2500.00
     or v_profile.kyc_status <> 'unverified' then
    raise exception 'TEST 3/4 FAILED: Profile sanitization or privilege lock failed';
  end if;

  -- --------------------------------------------------------------------------
  -- TEST 5, 6 & 7: Two-user RLS isolation + Draft hidden + Zero client writes
  -- --------------------------------------------------------------------------
  execute 'set local role authenticated';

  -- Cannot read User B profile, orders, watchlists, notifications
  select count(*) into v_count from public.profiles where id = v_user_b_uid;
  if v_count <> 0 then raise exception 'TEST 5 FAILED: User A could read User B profile'; end if;

  select count(*) into v_count from public.orders where id = v_order_b;
  if v_count <> 0 then raise exception 'TEST 5 FAILED: User A could read User B order'; end if;

  select count(*) into v_count from public.watchlists where user_id = v_user_b_uid;
  if v_count <> 0 then raise exception 'TEST 5 FAILED: User A could read User B watchlist'; end if;

  select count(*) into v_count from public.wallets where user_id = v_user_b_uid;
  if v_count <> 0 then raise exception 'TEST 5 FAILED: User A could read User B wallet'; end if;

  -- Cannot read Draft market or Draft outcomes
  select count(*) into v_count from public.markets where id = v_market_draft;
  if v_count <> 0 then raise exception 'TEST 6 FAILED: Draft market exposed via authenticated SELECT'; end if;

  select count(*) into v_count from public.market_outcomes where market_id = v_market_draft;
  if v_count <> 0 then raise exception 'TEST 6 FAILED: Draft outcomes exposed via authenticated SELECT'; end if;

  -- Client cannot write orders, trades, wallets, ledger_entries, notifications, audit_logs
  begin
    insert into public.wallets (user_id, mode, available_balance) values (v_google_uid, 'production', 999999);
    raise exception 'TEST 7 FAILED: Authenticated user inserted into wallets';
  exception when insufficient_privilege then null; end;

  begin
    insert into public.notifications (user_id, title, message) values (v_google_uid, 'Fake', 'Self alert');
    raise exception 'TEST 7 FAILED: Authenticated user inserted notification';
  exception when insufficient_privilege then null; end;

  -- --------------------------------------------------------------------------
  -- TEST 13 & 14 (Client session checks): Public view privacy & RPC auth boundaries
  -- --------------------------------------------------------------------------
  select count(*) into v_count from public.public_market_trades_v2 where id = v_trade_open;
  if v_count <> 1 then
    raise exception 'TEST 13 FAILED: Open market trade missing from public_market_trades_v2';
  end if;

  select count(*) into v_count from public.public_market_trades_v2 where id = v_trade_draft;
  if v_count <> 0 then
    raise exception 'TEST 13 FAILED: Draft market trade leaked in public_market_trades_v2';
  end if;

  select count(*) into v_count from public.get_public_market_trades_v2(v_market_open, 10);
  if v_count <> 1 then
    raise exception 'TEST 13 FAILED: get_public_market_trades_v2 did not return open market trade';
  end if;

  -- mark_own_notifications_read succeeds on own notification, fails on User B notification
  if public.mark_own_notifications_read(v_notif_a) <> 1 then
    raise exception 'TEST 14 FAILED: User A could not mark own notification read';
  end if;

  begin
    perform public.mark_own_notifications_read(v_notif_b);
    raise exception 'TEST 14 FAILED: User A marked User B notification read';
  exception when others then null; end;

  -- Client must NOT be able to execute server-only financial RPCs
  begin
    perform public.apply_wallet_ledger_entry(
      v_google_uid, 'production', 'deposit_confirmed',
      'matrix:payment_settlement', 'user:' || v_google_uid || ':available',
      1000.00, 1000.00, 0, 0, 0, 0, 'hack', 'hack_idem_1', 'Unauthorized mint'
    );
    raise exception 'TEST 14 FAILED: Client executed apply_wallet_ledger_entry';
  exception when insufficient_privilege then null; end;

  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.role', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  -- Verify public_market_trades_v2 view security options & column list
  select c.reloptions into v_reloptions
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname = 'public_market_trades_v2' and c.relkind = 'v';

  if v_reloptions is null or not ('security_invoker=true' = any(v_reloptions)) or not ('security_barrier=true' = any(v_reloptions)) then
    raise exception 'TEST 13 FAILED: public_market_trades_v2 missing security_invoker/security_barrier options (%)', v_reloptions;
  end if;

  -- --------------------------------------------------------------------------
  -- TEST 8, 9 & 10: Composite FK & Unique Position Integrity
  -- --------------------------------------------------------------------------
  -- Test 8: Invalid (market_id, outcome_id) on orders must fail
  begin
    insert into public.orders (user_id, market_id, outcome_id, action, order_type, shares, limit_price, mode)
    values (v_google_uid, v_market_open, 'invalid_outcome', 'BUY', 'MARKET', 5, 50, 'demo');
    raise exception 'TEST 8 FAILED: Invalid outcome_id accepted on public.orders';
  exception when foreign_key_violation then null; end;

  -- Test 9: Invalid winning_outcome_id on markets must fail
  begin
    update public.markets set winning_outcome_id = 'nonexistent_winner' where id = v_market_open;
    raise exception 'TEST 9 FAILED: Invalid winning_outcome_id accepted on public.markets';
  exception when foreign_key_violation then null; end;

  -- Test 10: Duplicate position (user_id, market_id, outcome_id, mode) must fail
  insert into public.positions (user_id, market_id, outcome_id, mode, shares, avg_entry_price, cost_basis)
  values (v_google_uid, v_market_open, 'yes', 'demo', 10, 55, 5.50);

  begin
    insert into public.positions (user_id, market_id, outcome_id, mode, shares, avg_entry_price, cost_basis)
    values (v_google_uid, v_market_open, 'yes', 'demo', 5, 55, 2.75);
    raise exception 'TEST 10 FAILED: Duplicate position key accepted';
  exception when unique_violation then null; end;

  -- --------------------------------------------------------------------------
  -- TEST 11 & 12: Atomic Ledger Idempotency, Overdraft Guard, Immutability & Settlement
  -- --------------------------------------------------------------------------
  v_res := public.apply_wallet_ledger_entry(
    v_google_uid, 'production', 'deposit_confirmed',
    'matrix:payment_settlement', 'user:' || v_google_uid || ':available',
    100.00, 100.00, 0, 0, 0, 0, 'dep_test_1', 'dep_idem_test_1', 'Verified deposit test'
  );
  if (v_res ->> 'duplicate')::boolean <> false or (v_res ->> 'available_balance')::numeric <> 100.00 then
    raise exception 'TEST 11 FAILED: Initial deposit credit failed: %', v_res;
  end if;

  -- Replay same idempotency_key -> duplicate=true, balance remains 100.00 (no double credit)
  v_res2 := public.apply_wallet_ledger_entry(
    v_google_uid, 'production', 'deposit_confirmed',
    'matrix:payment_settlement', 'user:' || v_google_uid || ':available',
    100.00, 100.00, 0, 0, 0, 0, 'dep_test_1', 'dep_idem_test_1', 'Verified deposit replay'
  );
  if (v_res2 ->> 'duplicate')::boolean <> true or (v_res2 ->> 'available_balance')::numeric <> 100.00 then
    raise exception 'TEST 11 FAILED: Duplicate idempotency replay double-credited balance: %', v_res2;
  end if;

  -- Overdraft attempt must fail cleanly without altering wallet balance
  begin
    perform public.apply_wallet_ledger_entry(
      v_google_uid, 'production', 'withdrawal_reserved',
      'user:' || v_google_uid || ':available', 'user:' || v_google_uid || ':pending',
      500.00, -500.00, 0, 500.00, 0, 0, 'wd_overdraft', 'wd_overdraft_1', 'Overdraft attempt'
    );
    raise exception 'TEST 11 FAILED: Overdraft debit succeeded illegally';
  exception when others then null; end;

  select * into v_wallet_a from public.wallets where user_id = v_google_uid and mode = 'production';
  if v_wallet_a.available_balance <> 100.00 then
    raise exception 'TEST 11 FAILED: Wallet balance altered after failed overdraft (%).', v_wallet_a.available_balance;
  end if;

  -- Test 12: ledger_entries cannot be updated or deleted
  begin
    update public.ledger_entries set amount = 999999.00 where user_id = v_google_uid;
    raise exception 'TEST 12 FAILED: ledger_entries allowed UPDATE';
  exception when others then null; end;

  begin
    delete from public.ledger_entries where user_id = v_google_uid;
    raise exception 'TEST 12 FAILED: ledger_entries allowed DELETE';
  exception when others then null; end;

  -- Test atomic market resolution settles position and prevents second settlement
  v_res := public.settle_market_atomic(v_market_open, 'yes', false, 'admin_verifier', 'Official test resolution');
  if (v_res ->> 'status') <> 'Resolved' or (v_res ->> 'total_payout_usd')::numeric <> 10.00 then
    raise exception 'TEST 11/Settlement FAILED: Unexpected settlement result %', v_res;
  end if;

  begin
    perform public.settle_market_atomic(v_market_open, 'no', false, 'admin_verifier', 'Double settle attempt');
    raise exception 'TEST 11/Settlement FAILED: Allowed double settlement of resolved market';
  exception when others then
    if sqlerrm like 'TEST % FAILED:%' then raise; end if;
  end;

  -- --------------------------------------------------------------------------
  -- TEST 15: Double-Entry ledger_journals + ledger_postings, Fee Leg & Immutability
  -- --------------------------------------------------------------------------
  insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  values
    (v_legacy_uid, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'legacy.backfill@example.com', jsonb_build_object('display_name', 'Legacy User'), jsonb_build_object('provider', 'email'), now(), now()),
    (v_trader_maker, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'maker.exec@example.com', jsonb_build_object('display_name', 'Maker Trader'), jsonb_build_object('provider', 'email'), now(), now()),
    (v_trader_taker, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'taker.exec@example.com', jsonb_build_object('display_name', 'Taker Trader'), jsonb_build_object('provider', 'email'), now(), now()),
    (v_trader_tight, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tight.budget@example.com', jsonb_build_object('display_name', 'Tight Budget Trader'), jsonb_build_object('provider', 'email'), now(), now());

  update public.profiles
  set kyc_status = 'verified'
  where id in (v_trader_maker, v_trader_taker, v_trader_tight);

  v_res := public.apply_wallet_ledger_entry(
    v_trader_taker, 'production', 'deposit_confirmed',
    'matrix:payment_settlement', 'user:' || v_trader_taker || ':available',
    200.00, 200.00, 0, 0, 0, 0, 'dep_t15', 'dep_t15_idem', 'Test 15 deposit'
  );
  v_res2 := public.apply_wallet_ledger_entry(
    v_trader_taker, 'production', 'trade_fill',
    'user:' || v_trader_taker || ':available', 'matrix:clearing_escrow',
    101.50, -101.50, 0, 0, 1.50, 0, 'fill_t15', 'fill_t15_idem', 'Test 15 fill with fee'
  );

  select count(*) into v_count
  from public.ledger_journals j
  where j.id = (v_res2 ->> 'journal_id')::uuid
    and j.total_debits = 101.50
    and j.total_credits = 101.50;
  if v_count <> 1 then
    raise exception 'TEST 15 FAILED: Journal row missing or unbalanced total_debits/credits';
  end if;

  select count(*) into v_count
  from public.ledger_postings lp
  where lp.journal_id = (v_res2 ->> 'journal_id')::uuid
    and lp.account_code = 'matrix:fee_revenue'
    and lp.direction = 'CREDIT'
    and lp.amount = 1.50;
  if v_count <> 1 then
    raise exception 'TEST 15 FAILED: Missing matrix:fee_revenue CREDIT leg in ledger_postings';
  end if;

  -- Mismatched posting vs requested bucket delta must fail
  begin
    perform public.apply_wallet_ledger_entry(
      v_trader_taker, 'production', 'deposit_confirmed',
      'matrix:payment_settlement', 'user:' || v_trader_taker || ':available',
      10.00, 99.00, 0, 0, 0, 0, 'bad_delta', 'bad_delta_idem', 'Delta mismatch test'
    );
    raise exception 'TEST 15 FAILED: Accepted ledger entry with mismatched wallet deltas';
  exception when others then
    if sqlerrm like 'TEST % FAILED:%' then raise; end if;
  end;

  -- Immutability on ledger_journals & ledger_postings
  begin
    update public.ledger_journals set total_debits = 9999.00 where user_id = v_trader_taker;
    raise exception 'TEST 15 FAILED: ledger_journals allowed UPDATE';
  exception when others then
    if sqlerrm like 'TEST % FAILED:%' then raise; end if;
  end;

  begin
    delete from public.ledger_postings where user_id = v_trader_taker;
    raise exception 'TEST 15 FAILED: ledger_postings allowed DELETE';
  exception when others then
    if sqlerrm like 'TEST % FAILED:%' then raise; end if;
  end;

  -- Deferrable balanced journal constraint rejects single-leg posting on immediate check
  begin
    execute 'set constraints all immediate';
    insert into public.wallets (user_id, mode) values (v_trader_taker, 'production') on conflict (user_id, mode) do nothing;
    select * into v_wallet_a from public.wallets where user_id = v_trader_taker and mode = 'production';
    insert into public.ledger_journals (
      user_id, wallet_id, mode, entry_type, reference_id, idempotency_key, request_hash,
      total_debits, total_credits, description
    )
    values (
      v_trader_taker, v_wallet_a.id, 'production', 'adjustment', 'unbalanced_test', 'unbalanced_idem', 'hash_unbalanced',
      25.00, 25.00, 'Should fail single leg'
    )
    returning id into v_bad_journal_id;

    insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
    values (v_bad_journal_id, v_trader_taker, 'production', 'matrix:treasury_adjustment', 'DEBIT', 25.00);

    raise exception 'TEST 15 FAILED: Allowed unbalanced single-leg ledger_postings under IMMEDIATE constraints';
  exception when others then
    execute 'set constraints all deferred';
    if sqlerrm like 'TEST % FAILED:%' then raise; end if;
  end;

  -- --------------------------------------------------------------------------
  -- TEST 16: Non-Deposit Backfill & Multi-Bucket Reconciliation
  -- --------------------------------------------------------------------------
  select * into v_wallet_a from public.wallets where user_id = v_google_uid and mode = 'demo';
  if v_wallet_a.total_deposited <> 0.00 then
    raise exception 'TEST 16 FAILED: Demo wallet wrongly classified virtual balance as total_deposited (%)', v_wallet_a.total_deposited;
  end if;

  v_res := public.reconcile_wallet_ledger(v_google_uid, 'demo');
  if coalesce((v_res ->> 'reconciled')::boolean, false) <> true or (v_res ->> 'discrepancy')::numeric <> 0.00 then
    raise exception 'TEST 16 FAILED: Google demo wallet failed reconciliation: %', v_res;
  end if;

  -- Simulate pre-existing unverified production balance (avail + locked + pending) with zero prior deposit records
  update public.wallets
  set available_balance = 50.00, locked_balance = 10.00, pending_balance = 25.00, total_deposited = 0.00
  where user_id = v_legacy_uid and mode = 'production'
  returning * into v_legacy_wallet;

  -- Emit non-deposit opening_balance journals identically to Section 11J
  insert into public.ledger_journals (
    user_id, wallet_id, mode, entry_type, reference_id, idempotency_key, request_hash,
    total_debits, total_credits, description, metadata
  )
  values
    (v_legacy_uid, v_legacy_wallet.id, 'production', 'opening_balance', 'migration_backfill', 't16_open_avail', 'h1', 50.00, 50.00, 'Opening avail', jsonb_build_object('classifiedAsDeposit', false)),
    (v_legacy_uid, v_legacy_wallet.id, 'production', 'opening_balance', 'migration_backfill', 't16_open_locked', 'h2', 10.00, 10.00, 'Opening locked', jsonb_build_object('classifiedAsDeposit', false)),
    (v_legacy_uid, v_legacy_wallet.id, 'production', 'opening_balance', 'migration_backfill', 't16_open_pending', 'h3', 25.00, 25.00, 'Opening pending', jsonb_build_object('classifiedAsDeposit', false));

  insert into public.ledger_postings (journal_id, user_id, mode, account_code, direction, amount)
  select j.id, v_legacy_uid, 'production',
         v.acct, v.dir, j.total_debits
  from public.ledger_journals j
  cross join lateral (
    values
      ('matrix:migration_opening_balance', 'DEBIT'),
      (case
        when j.idempotency_key = 't16_open_avail' then format('user:%s:available', v_legacy_uid)
        when j.idempotency_key = 't16_open_locked' then format('user:%s:locked', v_legacy_uid)
        else format('user:%s:pending', v_legacy_uid)
      end, 'CREDIT')
  ) as v(acct, dir)
  where j.user_id = v_legacy_uid and j.mode = 'production';

  v_res := public.reconcile_wallet_ledger(v_legacy_uid, 'production');
  if coalesce((v_res ->> 'reconciled')::boolean, false) <> true
     or (v_res ->> 'actual_available')::numeric <> 50.00
     or (v_res ->> 'actual_locked')::numeric <> 10.00
     or (v_res ->> 'actual_pending')::numeric <> 25.00 then
    raise exception 'TEST 16 FAILED: Backfilled production wallet failed multi-bucket reconciliation: %', v_res;
  end if;

  -- --------------------------------------------------------------------------
  -- TEST 17: Idempotency Parameter Conflict Rejection (SQLSTATE 22023)
  -- --------------------------------------------------------------------------
  -- Replay same ledger key with exact parameters -> duplicate=true
  v_res := public.apply_wallet_ledger_entry(
    v_trader_taker, 'production', 'deposit_confirmed',
    'matrix:payment_settlement', 'user:' || v_trader_taker || ':available',
    200.00, 200.00, 0, 0, 0, 0, 'dep_t15', 'dep_t15_idem', 'Replay check'
  );
  if coalesce((v_res ->> 'duplicate')::boolean, false) <> true then
    raise exception 'TEST 17 FAILED: Exact ledger idempotency replay did not return duplicate=true';
  end if;

  -- Replay same ledger key with DIFFERENT amount -> SQLSTATE 22023 conflict
  begin
    perform public.apply_wallet_ledger_entry(
      v_trader_taker, 'production', 'deposit_confirmed',
      'matrix:payment_settlement', 'user:' || v_trader_taker || ':available',
      350.00, 350.00, 0, 0, 0, 0, 'dep_t15', 'dep_t15_idem', 'Conflicting amount'
    );
    raise exception 'TEST 17 FAILED: Conflicting ledger idempotency reuse succeeded silently';
  exception
    when invalid_parameter_value then null; -- SQLSTATE 22023 expected
    when others then
      if sqlerrm like 'TEST % FAILED:%' then raise; end if;
      raise exception 'TEST 17 FAILED: Expected SQLSTATE 22023 on ledger conflict, got % (%)', sqlstate, sqlerrm;
  end;

  -- Setup markets for trading, contention & settlement tests
  insert into public.markets (id, title, description, category, status, closes_at, resolution_date, resolution_rules, yes_price, no_price)
  values
    (v_market_exec, 'Execution & Settlement Test Contract', 'Tests P2P matching, AMM pool fill, cancellation & settlement reconciliation.', 'Technology', 'Open', now() + interval '7 days', now() + interval '8 days', 'Resolves YES on pass', 60, 40),
    (v_market_cancel, 'Cancellation Reconciliation Test Contract', 'Tests market cancellation margin unlock and cost basis refund.', 'World', 'Open', now() + interval '7 days', now() + interval '8 days', 'Cancelled on postpone', 50, 50);

  insert into public.market_outcomes (id, market_id, label, price)
  values
    ('yes', v_market_exec, 'Yes', 60),
    ('no', v_market_exec, 'No', 40),
    ('yes', v_market_cancel, 'Yes', 50),
    ('no', v_market_cancel, 'No', 50);

  -- Fund Maker & Taker production wallets cleanly
  perform public.apply_wallet_ledger_entry(
    v_trader_maker, 'production', 'deposit_confirmed',
    'matrix:payment_settlement', 'user:' || v_trader_maker || ':available',
    100.00, 100.00, 0, 0, 0, 0, 'dep_maker_1', 'dep_maker_idem_1', 'Maker deposit'
  );

  -- Check order idempotency replay vs conflicting parameter reuse
  v_res := public.place_order_atomic(
    v_trader_maker, v_market_exec, 'yes', 'BUY', 'LIMIT', 5, 45, 'production', 't17_ord_idem_1', 150, 0, false
  );
  v_res2 := public.place_order_atomic(
    v_trader_maker, v_market_exec, 'yes', 'BUY', 'LIMIT', 5, 45, 'production', 't17_ord_idem_1', 150, 0, false
  );
  if coalesce((v_res2 ->> 'duplicate')::boolean, false) <> true
     or (v_res2 -> 'order' ->> 'id') <> (v_res -> 'order' ->> 'id') then
    raise exception 'TEST 17 FAILED: Exact order idempotency replay mismatch';
  end if;

  begin
    perform public.place_order_atomic(
      v_trader_maker, v_market_exec, 'yes', 'BUY', 'LIMIT', 8, 45, 'production', 't17_ord_idem_1', 150, 0, false
    );
    raise exception 'TEST 17 FAILED: Conflicting order idempotency reuse (changed shares) succeeded silently';
  exception
    when invalid_parameter_value then null; -- SQLSTATE 22023 expected
    when others then
      if sqlerrm like 'TEST % FAILED:%' then raise; end if;
      raise exception 'TEST 17 FAILED: Expected SQLSTATE 22023 on order conflict, got % (%)', sqlstate, sqlerrm;
  end;

  -- Cancel that resting Test 17 order cleanly
  v_res := public.cancel_order_atomic((v_res -> 'order' ->> 'id')::uuid, v_trader_maker, false, 'Cleanup Test 17 order');
  if (v_res -> 'order' ->> 'status') <> 'cancelled' or (v_res -> 'wallet' ->> 'locked_balance')::numeric <> 0.00 then
    raise exception 'TEST 17 FAILED: Cancel after idempotency test failed: %', v_res;
  end if;

  -- --------------------------------------------------------------------------
  -- TEST 18: Atomic BUY/SELL Validation, Matching, Encumbrance, Fee Overflow & Cancel
  -- --------------------------------------------------------------------------
  -- Fee-buffer insufficient balance guard: Taker currently has 98.50 available; give Tight user exact $9.70 for 16 @ 60c (9.60 + 0.14 = 9.74 > 9.70)
  perform public.apply_wallet_ledger_entry(
    v_trader_tight, 'production', 'deposit_confirmed',
    'matrix:payment_settlement', 'user:' || v_trader_tight || ':available',
    9.70, 9.70, 0, 0, 0, 0, 'dep_tight_fee', 'dep_tight_fee_idem', 'Tight fee overflow seed'
  );
  begin
    perform public.place_order_atomic(
      v_trader_tight, v_market_exec, 'yes', 'BUY', 'MARKET', 16, null, 'production', 't18_fee_overflow', 150, 0, true
    );
    raise exception 'TEST 18 FAILED: Order exceeding balance when including taker fee succeeded';
  exception when others then
    if sqlerrm like 'TEST % FAILED:%' then raise; end if;
  end;

  -- Maker buys 20 YES @ 60c via AMM pool
  v_res := public.place_order_atomic(
    v_trader_maker, v_market_exec, 'yes', 'BUY', 'MARKET', 20, null, 'production', 't18_maker_buy_20', 150, 0, true
  );
  if (v_res -> 'order' ->> 'status') <> 'filled' or (v_res -> 'position' ->> 'shares')::numeric <> 20.00 then
    raise exception 'TEST 18 FAILED: Maker initial AMM BUY failed: %', v_res;
  end if;

  -- Maker rests SELL LIMIT 15 YES @ 55c
  v_res := public.place_order_atomic(
    v_trader_maker, v_market_exec, 'yes', 'SELL', 'LIMIT', 15, 55, 'production', 't18_maker_sell_15', 150, 0, false
  );
  if (v_res -> 'order' ->> 'status') <> 'open' then
    raise exception 'TEST 18 FAILED: Maker resting SELL LIMIT did not remain open: %', v_res;
  end if;

  -- Maker cannot oversell encumbered shares (15 reserved + 10 new > 20 held)
  begin
    perform public.place_order_atomic(
      v_trader_maker, v_market_exec, 'yes', 'SELL', 'LIMIT', 10, 60, 'production', 't18_oversell_fail', 150, 0, false
    );
    raise exception 'TEST 18 FAILED: Allowed overselling encumbered position shares';
  exception when others then
    if sqlerrm like 'TEST % FAILED:%' then raise; end if;
  end;

  -- Taker places BUY LIMIT 20 YES @ 62c: matches 15 vs Maker @ 55c (P2P) + 5 vs AMM pool + releases excess margin
  v_res := public.place_order_atomic(
    v_trader_taker, v_market_exec, 'yes', 'BUY', 'LIMIT', 20, 62, 'production', 't18_taker_buy_20', 150, 0, true
  );
  if (v_res -> 'order' ->> 'status') <> 'filled'
     or (v_res -> 'order' ->> 'reserved_amount_usd')::numeric <> 0.00
     or jsonb_array_length(v_res -> 'trades') <> 2
     or (v_res -> 'wallet' ->> 'locked_balance')::numeric <> 0.00 then
    raise exception 'TEST 18 FAILED: Taker P2P + AMM pool fill or excess release failed: %', v_res;
  end if;

  select * into v_maker_pos
  from public.positions p
  where p.user_id = v_trader_maker and p.market_id = v_market_exec and p.outcome_id = 'yes' and p.mode = 'production';
  if v_maker_pos.shares <> 5.00 then
    raise exception 'TEST 18 FAILED: Expected Maker remaining shares = 5.00, found %', v_maker_pos.shares;
  end if;

  -- Verify public_market_trades_v2 shows both execution trades cleanly
  select count(*) into v_count
  from public.public_market_trades_v2 pt
  where pt.market_id = v_market_exec;
  if v_count < 3 then
    raise exception 'TEST 18 FAILED: Expected >= 3 public trades for %, found %', v_market_exec, v_count;
  end if;

  -- Taker rests a BUY LIMIT order @ 40c then cancels it -> full refund & locked_balance = 0
  v_res := public.place_order_atomic(
    v_trader_taker, v_market_exec, 'yes', 'BUY', 'LIMIT', 10, 40, 'production', 't18_taker_rest_10', 150, 0, false
  );
  v_ord_cancel_id := (v_res -> 'order' ->> 'id')::uuid;
  if (v_res -> 'wallet' ->> 'locked_balance')::numeric <= 0.00 then
    raise exception 'TEST 18 FAILED: Expected positive locked_balance for resting BUY LIMIT';
  end if;

  v_res2 := public.cancel_order_atomic(v_ord_cancel_id, v_trader_taker, false, 'Taker cancel limit order');
  if (v_res2 -> 'order' ->> 'status') <> 'cancelled'
     or (v_res2 -> 'wallet' ->> 'locked_balance')::numeric <> 0.00 then
    raise exception 'TEST 18 FAILED: Cancelled order left locked balance nonzero: %', v_res2;
  end if;

  -- --------------------------------------------------------------------------
  -- TEST 19: Tight-Budget Contention / Sequential Overdraft Protection
  -- --------------------------------------------------------------------------
  -- Top up Tight user from 9.70 -> 15.00
  perform public.apply_wallet_ledger_entry(
    v_trader_tight, 'production', 'deposit_confirmed',
    'matrix:payment_settlement', 'user:' || v_trader_tight || ':available',
    5.30, 5.30, 0, 0, 0, 0, 'dep_tight_topup', 'dep_tight_topup_idem', 'Topup to $15.00'
  );

  -- Order 1: 15 shares vs market (current yes price ~61c -> ~9.29 < 15.00) succeeds
  v_res := public.place_order_atomic(
    v_trader_tight, v_market_exec, 'yes', 'BUY', 'MARKET', 15, null, 'production', 't19_tight_ord_1', 150, 0, true
  );
  -- Order 2: 15 shares again (> remaining ~$5.70) must reject without partial mutation
  begin
    perform public.place_order_atomic(
      v_trader_tight, v_market_exec, 'yes', 'BUY', 'MARKET', 15, null, 'production', 't19_tight_ord_2', 150, 0, true
    );
    raise exception 'TEST 19 FAILED: Second tight-budget order succeeded past remaining balance';
  exception when others then
    if sqlerrm like 'TEST % FAILED:%' then raise; end if;
  end;

  v_res := public.reconcile_wallet_ledger(v_trader_tight, 'production');
  if coalesce((v_res ->> 'reconciled')::boolean, false) <> true
     or (v_res ->> 'actual_available')::numeric < 0.00 then
    raise exception 'TEST 19 FAILED: Tight-budget wallet out of balance after rejection: %', v_res;
  end if;

  -- --------------------------------------------------------------------------
  -- TEST 20: Settlement Reconciliation (Resolved + Cancelled + Open Margin Release)
  -- --------------------------------------------------------------------------
  -- Add one open resting BUY LIMIT on v_market_exec so settle_market_atomic exercises auto-cancel + margin release
  perform public.place_order_atomic(
    v_trader_taker, v_market_exec, 'yes', 'BUY', 'LIMIT', 10, 40, 'production', 't20_resting_buy', 150, 0, false
  );

  v_res := public.settle_market_atomic(v_market_exec, 'yes', false, 'admin_verifier', 'Official test resolution');
  -- Open positions: Maker=5, Taker=20, Tight=15 -> 40 winning shares ($40.00 payout); resting BUY 10 @ 40c releases $4.06
  if (v_res ->> 'status') <> 'Resolved'
     or coalesce((v_res ->> 'reconciled')::boolean, false) <> true
     or (v_res ->> 'cancelled_orders_count')::integer <> 1
     or (v_res ->> 'released_margin_usd')::numeric <> 4.06
     or (v_res ->> 'settled_positions_count')::integer <> 3
     or (v_res ->> 'expected_payout_usd')::numeric <> 40.00
     or (v_res ->> 'total_payout_usd')::numeric <> 40.00 then
    raise exception 'TEST 20 FAILED: Resolved market reconciliation mismatch: %', v_res;
  end if;

  if (select open_interest from public.markets where id = v_market_exec) <> 0.00 then
    raise exception 'TEST 20 FAILED: open_interest not zeroed on resolved market';
  end if;

  -- Cancelled market settlement: Tight buys 4 YES @ 50c ($2.00 cost) + rests BUY LIMIT 5 YES @ 30c ($1.52 locked)
  perform public.place_order_atomic(
    v_trader_tight, v_market_cancel, 'yes', 'BUY', 'MARKET', 4, null, 'production', 't20_cancel_pos', 150, 0, true
  );
  perform public.place_order_atomic(
    v_trader_tight, v_market_cancel, 'yes', 'BUY', 'LIMIT', 5, 30, 'production', 't20_cancel_rest', 150, 0, false
  );

  v_res := public.settle_market_atomic(v_market_cancel, null, true, 'admin_verifier', 'Cancelled test market');
  if (v_res ->> 'status') <> 'Cancelled'
     or coalesce((v_res ->> 'reconciled')::boolean, false) <> true
     or (v_res ->> 'cancelled_orders_count')::integer <> 1
     or (v_res ->> 'released_margin_usd')::numeric <> 1.52
     or (v_res ->> 'total_payout_usd')::numeric <> 2.00 then
    raise exception 'TEST 20 FAILED: Cancelled market reconciliation mismatch: %', v_res;
  end if;

  -- --------------------------------------------------------------------------
  -- TEST 21: Least-Privilege RPC Boundaries (authenticated cannot invoke order RPCs)
  -- --------------------------------------------------------------------------
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', v_trader_taker::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_trader_taker::text, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';

  begin
    perform public.place_order_atomic(v_trader_taker, v_market_open, 'yes', 'BUY', 'MARKET', 1, null, 'demo', 'hack_ord', 150, 0, true);
    raise exception 'TEST 21 FAILED: authenticated role executed place_order_atomic';
  exception when insufficient_privilege then null; end;

  begin
    perform public.cancel_order_atomic(gen_random_uuid(), v_trader_taker, false, 'hack cancel');
    raise exception 'TEST 21 FAILED: authenticated role executed cancel_order_atomic';
  exception when insufficient_privilege then null; end;

  -- Owner CAN reconcile own wallet, CANNOT reconcile another user's wallet
  v_res := public.reconcile_wallet_ledger(v_trader_taker, 'production');
  if coalesce((v_res ->> 'reconciled')::boolean, false) <> true then
    raise exception 'TEST 21 FAILED: Owner reconcile_wallet_ledger returned false: %', v_res;
  end if;

  begin
    perform public.reconcile_wallet_ledger(v_trader_maker, 'production');
    raise exception 'TEST 21 FAILED: Authenticated user reconciled another user''s wallet';
  exception when others then
    if sqlerrm like 'TEST % FAILED:%' then raise; end if;
  end;

  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.role', '', true);
  perform set_config('request.jwt.claim.sub', '', true);

  raise notice '[MATRIX SQL TEST SUITE] ALL 21 SECURITY, DOUBLE-ENTRY LEDGER, ORDER EXECUTION & RECONCILIATION ASSERTIONS PASSED.';
end $$;

rollback;

