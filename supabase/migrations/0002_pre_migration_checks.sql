-- ============================================================================
-- MATRIX — READ-ONLY PRE-MIGRATION INTEGRITY & CONFLICT DIAGNOSTIC CHECKS
-- ============================================================================
-- Run this script BEFORE running schema.sql or hardening migrations on an
-- existing database. It inspects duplicate records, orphaned outcomes, invalid
-- numeric/enum values, duplicate/missing constraints, and balance mismatches
-- without modifying or deleting any production data.

do $$
declare
  v_count bigint;
  v_col text;
  v_exact_uq boolean;
begin
  -- 1. Check duplicate or invalid profile emails & balances
  if to_regclass('public.profiles') is not null then
    select count(*) into v_count
    from (select lower(email) from public.profiles group by lower(email) having count(*) > 1) d;
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.profiles has % duplicate email group(s).', v_count;
    end if;

    select count(*) into v_count
    from public.profiles
    where demo_balance < 0 or prod_balance < 0 or total_volume < 0
       or role not in ('Super Admin', 'Admin', 'Moderator', 'Support Agent', 'Standard User')
       or status not in ('active', 'suspended', 'banned')
       or kyc_status not in ('unverified', 'pending', 'verified', 'rejected');
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.profiles has % row(s) with invalid balance/role/status/kyc_status.', v_count;
    end if;
  end if;

  -- 2. Check invalid markets, winning_outcome_id orphans & outcomes
  if to_regclass('public.markets') is not null then
    select count(*) into v_count
    from public.markets
    where yes_price not between 1 and 99
       or no_price not between 1 and 99
       or volume_total < 0 or volume_24h < 0 or liquidity < 0 or open_interest < 0;
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.markets has % row(s) with out-of-range prices or negative metrics.', v_count;
    end if;

    if to_regclass('public.market_outcomes') is not null then
      select count(*) into v_count
      from public.markets m
      where m.winning_outcome_id is not null
        and not exists (
          select 1 from public.market_outcomes mo
          where mo.market_id = m.id and mo.id = m.winning_outcome_id
        );
      if v_count > 0 then
        raise warning '[PRE-CHECK] public.markets has % row(s) whose winning_outcome_id is missing in public.market_outcomes.', v_count;
      end if;
    end if;
  end if;

  if to_regclass('public.market_outcomes') is not null then
    select count(*) into v_count
    from public.market_outcomes
    where price not between 1 and 99 or liquidity < 0;
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.market_outcomes has % row(s) with invalid price or negative liquidity.', v_count;
    end if;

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
    ) into v_exact_uq;
    if not v_exact_uq then
      select count(*) into v_count
      from (select 1 from public.market_outcomes group by market_id, id having count(*) > 1) dups;
      if v_count > 0 then
        raise warning '[PRE-CHECK] public.market_outcomes has % duplicate (market_id, id) group(s) blocking composite FKs.', v_count;
      else
        raise notice '[PRE-CHECK] public.market_outcomes lacks exact PK/UNIQUE on (market_id, id); migration will add uq_market_outcomes_market_id_id before composite FKs.';
      end if;
    end if;
  end if;

  -- 3. Check orphaned (market_id, outcome_id) references & order idempotency duplicates
  if to_regclass('public.orders') is not null and to_regclass('public.market_outcomes') is not null then
    select count(*) into v_count
    from public.orders o
    where not exists (
      select 1 from public.market_outcomes mo
      where mo.market_id = o.market_id and mo.id = o.outcome_id
    );
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.orders has % orphaned (market_id, outcome_id) row(s) missing in public.market_outcomes.', v_count;
    end if;

    select count(*) into v_count
    from public.orders
    where shares <= 0 or filled_shares < 0 or filled_shares > shares or limit_price not between 1 and 99
       or coalesce(reserved_amount_usd, 0) < 0;
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.orders has % row(s) with invalid share/price/reserved_amount values.', v_count;
    end if;

    select count(*) into v_count
    from (
      select 1 from public.orders
      where idempotency_key is not null
      group by user_id, idempotency_key
      having count(*) > 1
    ) d;
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.orders has % duplicate (user_id, idempotency_key) group(s) blocking uq_orders_user_idempotency.', v_count;
    end if;
  end if;

  if to_regclass('public.trades') is not null and to_regclass('public.market_outcomes') is not null then
    select count(*) into v_count
    from public.trades t
    where not exists (
      select 1 from public.market_outcomes mo
      where mo.market_id = t.market_id and mo.id = t.outcome_id
    );
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.trades has % orphaned (market_id, outcome_id) row(s) missing in public.market_outcomes.', v_count;
    end if;

    select count(*) into v_count
    from public.trades
    where shares <= 0 or price not between 1 and 99 or notional_usd < 0 or fee_usd < 0;
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.trades has % row(s) with invalid share/price/notional/fee values.', v_count;
    end if;
  end if;

  if to_regclass('public.positions') is not null then
    select count(*) into v_count
    from (
      select 1 from public.positions
      group by user_id, market_id, outcome_id, mode
      having count(*) > 1
    ) dups;
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.positions has % duplicate (user_id, market_id, outcome_id, mode) group(s).', v_count;
    end if;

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
    ) into v_exact_uq;
    if not v_exact_uq then
      raise notice '[PRE-CHECK] public.positions does not yet have exact unique constraint on (user_id, market_id, outcome_id, mode); migration will add uq_positions_user_market_outcome_mode if duplicate-free.';
    end if;

    if to_regclass('public.market_outcomes') is not null then
      select count(*) into v_count
      from public.positions p
      where not exists (
        select 1 from public.market_outcomes mo
        where mo.market_id = p.market_id and mo.id = p.outcome_id
      );
      if v_count > 0 then
        raise warning '[PRE-CHECK] public.positions has % orphaned (market_id, outcome_id) row(s) missing in public.market_outcomes.', v_count;
      end if;
    end if;
  end if;

  -- 4. Check wallet/profile discrepancy, locked vs open order reserves, deposits & ledger balance
  if to_regclass('public.wallets') is not null and to_regclass('public.profiles') is not null then
    select count(*) into v_count
    from public.wallets w
    join public.profiles p on p.id = w.user_id
    where (w.mode = 'demo' and w.available_balance <> p.demo_balance)
       or (w.mode = 'production' and w.available_balance <> p.prod_balance);
    if v_count > 0 then
      raise warning '[PRE-CHECK] % wallet(s) differ from profiles demo_balance/prod_balance. Inspect before syncing.', v_count;
    end if;

    if to_regclass('public.ledger_entries') is not null then
      select count(*) into v_count
      from public.wallets w
      where w.total_deposited > 0
        and w.mode = 'demo';
      if v_count > 0 then
        raise notice '[PRE-CHECK] % demo wallet(s) currently record total_deposited > 0 from legacy demo credit; review if separating virtual credits from cash deposits.', v_count;
      end if;
    end if;

    if to_regclass('public.orders') is not null then
      select count(*) into v_count
      from public.wallets w
      where w.locked_balance <> coalesce((
        select sum(o.reserved_amount_usd)
        from public.orders o
        where o.user_id = w.user_id
          and o.mode = w.mode
          and o.action = 'BUY'
          and o.status in ('open', 'partial')
      ), 0.00);
      if v_count > 0 then
        raise notice '[PRE-CHECK] % wallet(s) have locked_balance differing from open BUY order reserved_amount_usd (expected if legacy orders predate reserved_amount_usd or pending withdrawals exist).', v_count;
      end if;
    end if;
  end if;

  if to_regclass('public.ledger_journals') is not null and to_regclass('public.ledger_postings') is not null then
    select count(*) into v_count
    from public.ledger_journals j
    where j.total_debits <> j.total_credits
       or (
         select coalesce(sum(case when lp.direction = 'DEBIT' then lp.amount else -lp.amount end), 0.00)
         from public.ledger_postings lp
         where lp.journal_id = j.id
       ) <> 0.00;
    if v_count > 0 then
      raise warning '[PRE-CHECK] public.ledger_journals has % unbalanced journal(s).', v_count;
    end if;
  end if;

  -- 5. Check existing view/function schema conflicts
  if to_regclass('public.public_market_trades') is not null then
    select string_agg(a.attname, ',' order by a.attnum)
    into v_col
    from pg_attribute a
    where a.attrelid = 'public.public_market_trades'::regclass
      and a.attnum > 0 and not a.attisdropped;
    if v_col <> 'id,market_id,outcome_id,shares,price,notional_usd,fee_usd,created_at' then
      raise notice '[PRE-CHECK] Legacy public.public_market_trades columns (%) differ from v2; migration will handle safely via dependency check and public.public_market_trades_v2.', v_col;
    end if;
  end if;

  raise notice '[PRE-CHECK] Completed read-only MATRIX pre-migration integrity scan.';
end $$;
