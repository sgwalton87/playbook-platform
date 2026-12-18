// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { POST } from "@/app/api/rewards/store/route";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { requireUser } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({ requireUser: vi.fn() }));

const db = new PGlite();
const actor = crypto.randomUUID();
const product = crypto.randomUUID();
const price = 7; // Synthetic product, priced only in coins.
// The canonical transaction awards experience separately from the debit.
const redemptionXP = 25;
const sql = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema private; create schema auth;
    grant usage on schema auth, private to authenticated;
    create function auth.uid() returns uuid language sql as $$ select '${actor}'::uuid $$;
    create table profiles(id uuid primary key, profile_mode text, role text, onboarding_completed boolean);
    insert into profiles values(auth.uid(),'scholar',null,true);
  `);
  await db.exec(sql("20260704_coin_ledger_reward_events"));
  await db.exec(sql("20260704_store_brand_guided_economy").split("create table if not exists public.brand_partners")[0]);
  await db.exec(sql("202608160022_application_workspace_authority_hardening").split("-- Parent workspace")[0]);
  await db.exec(sql("202608160027_store_redemption_authority"));
  await db.exec(sql("20261118184544_restore_authenticated_learner_policy_helper_execute"));
  await db.exec(sql("20261215194500_store_redemption_invoker"));
}, 30000);
afterAll(async () => { vi.restoreAllMocks(); await db.close(); });

async function redeem(id: string, request: string) {
  await db.exec("set role authenticated");
  try {
    return (await db.query<{redemption_id: string}>(
      "select * from public.redeem_store_product($1,'{}',$2)", [id, request])).rows;
  } finally {
    await db.exec("reset role");
  }
}

beforeEach(async () => {
  await db.exec("truncate store_redemptions, store_products, coin_ledger; update profiles set profile_mode='scholar', onboarding_completed=true");
  await db.query("insert into store_products(id,product_key,name,category,coin_price,inventory) values($1,'example','Reward','test',$2,1)", [product, price]);
  await db.query("insert into coin_ledger(scholar_id,event_type,coins,xp) values(auth.uid(),'fixture',$1,0)", [price]);
  // Replace the transport only. Make the database decide every request.
  const rpc = async (name: string, args: {product_id_input: string; request_id_input: string}) => {
    if (name !== "redeem_store_product") throw Error("Unexpected RPC");
    try {
      return { data: await redeem(args.product_id_input, args.request_id_input), error: null };
    } catch (error) { return { data: null, error }; }
  };
  vi.mocked(requireUser).mockResolvedValue({ user: { id: actor }, supabase: { rpc } } as unknown as Awaited<ReturnType<typeof requireUser>>);
});

const submit = () => POST(new NextRequest("https://example.invalid/api/rewards/store", {
  method: "POST", body: JSON.stringify({ productId: product, requestId: "same" }),
}));

async function balances() {
  return (await db.query(`select
    (select sum(coins)::int from coin_ledger where scholar_id=auth.uid()) as coins,
    (select sum(xp)::int from coin_ledger where scholar_id=auth.uid()) as xp,
    (select inventory from store_products) as stock,
    (select count(*)::int from store_redemptions) as receipts`)).rows[0];
}

it.each(Object.keys(PLAYBOOK_ROLES))("checks the API and direct RPC for %s", async role => {
  await db.query("update profiles set profile_mode=$1", [role]);
  const before = await balances();
  const allowed = ["scholar", "scholar-athlete", "transition-youth"].includes(role);
  // Exercise the direct path with a fresh request, then restore the same
  // starting state for the route so a replay cannot hide a failed write.
  await db.exec("begin");
  try {
    if (allowed) {
      expect(await redeem(product, "direct")).toMatchObject([{ coins_spent: price, remaining_balance: 0 }]);
    } else {
      await db.exec("set local role authenticated");
      await expect(db.query("select * from public.redeem_store_product($1,'{}','direct')", [product]))
        .rejects.toMatchObject({ code: "42501", message: "Store redemption is restricted to onboarded learner accounts." });
    }
  } finally {
    await db.exec("rollback");
  }
  expect(await balances()).toEqual(before);
  const response = await submit();
  if (!allowed) {
    expect(response.status).toBe(400);
    await expect(redeem(product,"same")).rejects.toMatchObject({code:"42501"});
    expect(await balances()).toEqual(before);
    return;
  }
  expect(response.status).toBe(201);
  const receipt = (await response.json()).redemption.redemption_id;
  expect(receipt).toBeTruthy();
  const after = await balances();
  expect(after).toEqual({coins:0, xp:redemptionXP, stock:0, receipts:1});
  await db.exec("update profiles set onboarding_completed=false");
  expect((await submit()).status).toBe(400);
  await expect(redeem(product,"same")).rejects.toMatchObject({code:"42501"});
  await db.exec("update profiles set onboarding_completed=true");
  expect((await redeem(product,"same"))[0].redemption_id).toBe(receipt);
  expect((await (await submit()).json()).redemption.redemption_id).toBe(receipt);
  expect(await balances()).toEqual(after);
});

it("keeps XP out of the spendable balance and charges only the exact price", async () => {
  await db.exec("update coin_ledger set coins=coins-1");
  for (const xp of [0, price]) {
    await db.query("update coin_ledger set xp=$1", [xp]);
    expect((await submit()).status).toBe(400);
    await expect(redeem(product,"same")).rejects.toMatchObject({message:"Insufficient coin balance."});
    expect(await balances()).toEqual({coins:price-1, xp, stock:1, receipts:0});
  }
  await db.exec("update coin_ledger set coins=coins+1");
  expect((await submit()).status).toBe(201);
  expect(await balances()).toEqual({coins:0, xp:price+redemptionXP, stock:0, receipts:1});
});

it("keeps both functions unavailable to anonymous callers", async () => {
  for (const schema of ["public","private"]) {
    const access = await db.query("select has_function_privilege('anon',$1,'execute') as allowed",
      [schema + ".redeem_store_product(uuid,jsonb,text)"]);
    expect(access.rows).toEqual([{allowed:false}]);
  }
});
