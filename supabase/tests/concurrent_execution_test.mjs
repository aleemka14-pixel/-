/**
 * MATRIX — LIVE SUPABASE CONCURRENT RPC EXECUTION & RECONCILIATION HARNESS
 *
 * Tests real PostgreSQL concurrency guarantees (advisory locks, FOR UPDATE row locks,
 * double-entry ledger balance invariants, idempotency conflict SQLSTATE 22023,
 * and market settlement reconciliation) against a provisioned Supabase project.
 *
 * Usage:
 *   SUPABASE_URL=https://<project>.supabase.co \
 *   SUPABASE_SERVICE_ROLE_KEY=<service-role-secret> \
 *   node supabase/tests/concurrent_execution_test.mjs
 *
 * When credentials are not provided in the environment, exits 0 cleanly without
 * hitting any remote database.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

async function main() {
  if (!supabaseUrl || !serviceRoleKey) {
    console.log(
      '[concurrent_execution_test] Skipping live Supabase concurrency harness: set SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY to run against PostgreSQL.'
    );
    return;
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const runId = `${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
  const marketId = `mtx_conc_mkt_${runId}`;
  const settleMarketId = `mtx_conc_settle_${runId}`;

  const createVerifiedUser = async (tag) => {
    const email = `mtx_${tag}_${runId}@matrix-test.invalid`;
    const password = `Mtx!${crypto.randomBytes(12).toString('hex')}`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { display_name: `Conc ${tag}` },
    });
    if (error || !data?.user?.id) {
      throw new Error(`Failed creating test user ${tag}: ${error?.message || 'unknown'}`);
    }
    const uid = data.user.id;
    const { error: profErr } = await admin
      .from('profiles')
      .update({ kyc_status: 'verified' })
      .eq('id', uid);
    if (profErr) {
      throw new Error(`Failed updating KYC status for ${uid}: ${profErr.message}`);
    }
    return uid;
  };

  const createdUsers = [];
  const createdMarkets = [];

  try {
    console.log(`[concurrent_execution_test] Provisioning test users and markets (${runId})...`);
    const tightUserId = await createVerifiedUser('tight');
    const idempUserId = await createVerifiedUser('idem');
    createdUsers.push(tightUserId, idempUserId);

    const closesAt = new Date(Date.now() + 7 * 86400 * 1000).toISOString();
    const resAt = new Date(Date.now() + 8 * 86400 * 1000).toISOString();

    for (const mId of [marketId, settleMarketId]) {
      const { error: mErr } = await admin.from('markets').insert({
        id: mId,
        title: `Concurrency Verification Contract ${mId}`,
        description: 'Automated concurrency & settlement reconciliation verification contract.',
        category: 'Technology',
        status: 'Open',
        yes_price: 60,
        no_price: 40,
        closes_at: closesAt,
        resolution_date: resAt,
        resolution_rules: 'Resolves YES upon test completion.',
      });
      if (mErr) throw new Error(`Failed inserting market ${mId}: ${mErr.message}`);
      createdMarkets.push(mId);

      const { error: oErr } = await admin.from('market_outcomes').insert([
        { id: 'yes', market_id: mId, label: 'Yes', price: 60 },
        { id: 'no', market_id: mId, label: 'No', price: 40 },
      ]);
      if (oErr) throw new Error(`Failed inserting outcomes for ${mId}: ${oErr.message}`);
    }

    // Seed Tight User with $15.00 production balance and Idem User with $100.00
    for (const [uid, amt, ref] of [
      [tightUserId, 15.0, `dep_tight_${runId}`],
      [idempUserId, 100.0, `dep_idem_${runId}`],
    ]) {
      const { error } = await admin.rpc('apply_wallet_ledger_entry', {
        p_user_id: uid,
        p_mode: 'production',
        p_entry_type: 'deposit_confirmed',
        p_debit_account: 'matrix:payment_settlement',
        p_credit_account: `user:${uid}:available`,
        p_amount: amt,
        p_available_delta: amt,
        p_locked_delta: 0,
        p_pending_delta: 0,
        p_fee_delta: 0,
        p_pnl_delta: 0,
        p_reference_id: ref,
        p_idempotency_key: ref,
        p_description: 'Concurrency harness verified deposit',
      });
      if (error) throw new Error(`Deposit RPC failed for ${uid}: ${error.message}`);
    }

    // -------------------------------------------------------------------------
    // TEST A: Parallel Tight-Budget Contention (5 concurrent $9.14 orders vs $15.00)
    // -------------------------------------------------------------------------
    console.log('[concurrent_execution_test] Running TEST A: Parallel tight-budget contention...');
    const budgetAttempts = Array.from({ length: 5 }, (_, idx) =>
      admin.rpc('place_order_atomic', {
        p_user_id: tightUserId,
        p_market_id: marketId,
        p_outcome_id: 'yes',
        p_action: 'BUY',
        p_order_type: 'MARKET',
        p_shares: 15,
        p_limit_price: null,
        p_mode: 'production',
        p_idempotency_key: `conc_budget_${runId}_${idx}`,
        p_taker_fee_bps: 150,
        p_maker_fee_bps: 0,
        p_allow_pool_fill: true,
      })
    );

    const budgetResults = await Promise.all(budgetAttempts);
    const budgetSucceeded = budgetResults.filter((r) => !r.error);
    const budgetFailed = budgetResults.filter((r) => Boolean(r.error));
    assert.equal(
      budgetSucceeded.length,
      1,
      `Expected strictly 1 order to succeed within $15.00 budget, got ${budgetSucceeded.length}`
    );
    assert.equal(budgetFailed.length, 4);

    const { data: tightRecon, error: tightReconErr } = await admin.rpc('reconcile_wallet_ledger', {
      p_user_id: tightUserId,
      p_mode: 'production',
    });
    assert.equal(tightReconErr, null);
    assert.equal(tightRecon.reconciled, true);
    assert.equal(Number(tightRecon.discrepancy), 0);
    assert.ok(Number(tightRecon.actual_available) >= 0);

    // -------------------------------------------------------------------------
    // TEST B: Parallel Duplicate & Conflicting Idempotency Key Races
    // -------------------------------------------------------------------------
    console.log('[concurrent_execution_test] Running TEST B: Parallel idempotency & parameter conflict race...');
    const sharedOrderKey = `conc_same_idem_${runId}`;
    const sameParamsAttempts = Array.from({ length: 4 }, () =>
      admin.rpc('place_order_atomic', {
        p_user_id: idempUserId,
        p_market_id: marketId,
        p_outcome_id: 'yes',
        p_action: 'BUY',
        p_order_type: 'LIMIT',
        p_shares: 10,
        p_limit_price: 45,
        p_mode: 'production',
        p_idempotency_key: sharedOrderKey,
        p_taker_fee_bps: 150,
        p_maker_fee_bps: 0,
        p_allow_pool_fill: false,
      })
    );

    const sameResults = await Promise.all(sameParamsAttempts);
    for (const r of sameResults) {
      assert.equal(r.error, null, `Identical concurrent idempotency replay failed: ${r.error?.message}`);
    }
    const uniqueOrderIds = new Set(sameResults.map((r) => r.data.order.id));
    assert.equal(uniqueOrderIds.size, 1, 'Identical concurrent idempotency keys must map to exactly 1 order');
    assert.equal(sameResults.filter((r) => r.data.duplicate === false).length, 1);

    // Conflicting parameter reuse with the same idempotency_key must fail with 22023
    const { error: conflictErr } = await admin.rpc('place_order_atomic', {
      p_user_id: idempUserId,
      p_market_id: marketId,
      p_outcome_id: 'yes',
      p_action: 'BUY',
      p_order_type: 'LIMIT',
      p_shares: 25,
      p_limit_price: 45,
      p_mode: 'production',
      p_idempotency_key: sharedOrderKey,
      p_taker_fee_bps: 150,
      p_maker_fee_bps: 0,
      p_allow_pool_fill: false,
    });
    assert.ok(conflictErr, 'Conflicting idempotency reuse must return an error');
    assert.match(conflictErr.message, /Idempotency key conflict/i);

    // -------------------------------------------------------------------------
    // TEST C: Market Settlement Reconciliation (incl. Resting Margin Release)
    // -------------------------------------------------------------------------
    console.log('[concurrent_execution_test] Running TEST C: Market settlement & payout reconciliation...');
    const { data: posOrder, error: posOrdErr } = await admin.rpc('place_order_atomic', {
      p_user_id: idempUserId,
      p_market_id: settleMarketId,
      p_outcome_id: 'yes',
      p_action: 'BUY',
      p_order_type: 'MARKET',
      p_shares: 10,
      p_limit_price: null,
      p_mode: 'production',
      p_idempotency_key: `settle_pos_${runId}`,
      p_taker_fee_bps: 150,
      p_maker_fee_bps: 0,
      p_allow_pool_fill: true,
    });
    assert.equal(posOrdErr, null);
    assert.equal(posOrder.order.status, 'filled');

    const { data: restOrder, error: restOrdErr } = await admin.rpc('place_order_atomic', {
      p_user_id: idempUserId,
      p_market_id: settleMarketId,
      p_outcome_id: 'yes',
      p_action: 'BUY',
      p_order_type: 'LIMIT',
      p_shares: 5,
      p_limit_price: 30,
      p_mode: 'production',
      p_idempotency_key: `settle_rest_${runId}`,
      p_taker_fee_bps: 150,
      p_maker_fee_bps: 0,
      p_allow_pool_fill: false,
    });
    assert.equal(restOrdErr, null);
    assert.equal(restOrder.order.status, 'open');

    const settleCalls = await Promise.all([
      admin.rpc('settle_market_atomic', {
        p_market_id: settleMarketId,
        p_winning_outcome_id: 'yes',
        p_cancel: false,
        p_actor_id: 'concurrent_harness',
        p_resolution_note: 'Parallel settlement verification',
      }),
      admin.rpc('settle_market_atomic', {
        p_market_id: settleMarketId,
        p_winning_outcome_id: 'no',
        p_cancel: false,
        p_actor_id: 'concurrent_harness_race',
        p_resolution_note: 'Competing double settlement attempt',
      }),
    ]);

    const settleWinners = settleCalls.filter((r) => !r.error);
    assert.equal(settleWinners.length, 1, 'Only one parallel settle_market_atomic call can succeed');
    assert.equal(settleWinners[0].data.reconciled, true);
    assert.equal(Number(settleWinners[0].data.total_payout_usd), 10.0);
    assert.equal(Number(settleWinners[0].data.released_margin_usd), 1.52);

    // Final reconciliation for idempUserId after resolving open resting order on marketId
    const { data: m1Settle, error: m1SettleErr } = await admin.rpc('settle_market_atomic', {
      p_market_id: marketId,
      p_winning_outcome_id: 'yes',
      p_cancel: false,
      p_actor_id: 'concurrent_harness',
      p_resolution_note: 'Final cleanup settlement',
    });
    assert.equal(m1SettleErr, null);
    assert.equal(m1Settle.reconciled, true);

    const { data: idemRecon, error: idemReconErr } = await admin.rpc('reconcile_wallet_ledger', {
      p_user_id: idempUserId,
      p_mode: 'production',
    });
    assert.equal(idemReconErr, null);
    assert.equal(idemRecon.reconciled, true);
    assert.equal(Number(idemRecon.actual_locked), 0);
    assert.equal(Number(idemRecon.discrepancy), 0);

    console.log('[concurrent_execution_test] ALL LIVE CONCURRENCY & RECONCILIATION CHECKS PASSED.');
  } finally {
    console.log(
      `[concurrent_execution_test] Completed run ${runId}. Ephemeral markets=${createdMarkets.join(',')} users=${createdUsers.length}.`
    );
  }
}

main().catch((err) => {
  console.error('[concurrent_execution_test] FAILED:', err);
  process.exit(1);
});
