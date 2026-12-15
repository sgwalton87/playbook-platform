import type { NextRequest } from "next/server";
import { privateResponse } from "@/lib/pbos/private-response";
import { calculateRewardBalance } from "@/lib/reward-events";
import { requireUser } from "@/lib/supabase/server";

export async function GET(req: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });

    const requestedScholarId = req.nextUrl.searchParams.get("scholarId");
    if (requestedScholarId && requestedScholarId !== user.id) {
      return privateResponse({ error: "Reward balance is private to the authenticated account." }, { status: 403 });
    }

    const { data, error } = await supabase
      .from("coin_ledger")
      .select("id,scholar_id,event_type,source_id,coins,xp,reason,created_at")
      .eq("scholar_id", user.id)
      .order("created_at", { ascending: false });

    if (error || !data) throw new Error("Missing ledger");

    return privateResponse({
      entries: data || [],
      balance: calculateRewardBalance(data || []),
    });
  } catch {
    return privateResponse({ error: "Unable to load your reward balance." }, { status: 400 });
  }
}
