import { calculateRewardBalance } from "@/lib/reward-events";
import type { NextRequest } from "next/server";
import { privateResponse } from "@/lib/pbos/private-response";
import { requireUser } from "@/lib/supabase/server";

export async function GET() {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });

    const [items, ledger, redemptions] = await Promise.all([
      supabase.from("store_products").select("id,product_key,name,category,coin_price,inventory,requires_approval,active").eq("active", true).order("coin_price"),
      supabase.from("coin_ledger").select("coins,xp,created_at").eq("scholar_id", user.id),
      supabase.from("store_redemptions").select("id,product_id,coins_spent,fulfillment_status,created_at").eq("scholar_id", user.id).order("created_at", { ascending: false }).limit(25),
    ]);
    const error = items.error || ledger.error || redemptions.error;
    if (error) throw new Error(error.message);

    if (!ledger.data) throw new Error("Missing ledger");
    const { coins: balance, xp } = calculateRewardBalance(ledger.data);
    return privateResponse({ ok: true, items: (items.data || []).map((row: { inventory: number; coin_price: number }) => ({
      ...row,
      hasAvailability: Number.isSafeInteger(row.inventory) && row.inventory >= 0 &&
          Number.isSafeInteger(row.coin_price) && row.coin_price >= 0 &&
          (row.inventory > 0 && row.coin_price <= balance),
    })), redemptions: redemptions.data || [], balance, xp });
  } catch {
    return privateResponse({ error: "The reward store is unavailable. Please try again later." }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
    const body = await request.json() as { productId?: unknown; shippingPayload?: unknown; requestId?: unknown };
    const productId = String(body.productId ?? "").trim();
    const requestId = String(body.requestId ?? "").trim();
    if (!productId || !requestId) return privateResponse({ error: "Select a reward and try again." }, { status: 400 });

    const result = await supabase.rpc("redeem_store_product", {
      product_id_input: productId,
      shipping_payload_input: body.shippingPayload && typeof body.shippingPayload === "object" ? body.shippingPayload : {},
      request_id_input: requestId,
    });
    if (result.error) throw new Error(result.error.message);
    return privateResponse({ ok: true, redemption: result.data?.[0] || null }, { status: 201 });
  } catch {
    return privateResponse({ error: "We couldn’t confirm this redemption. Check your history before trying again." }, { status: 400 });
  }
}
