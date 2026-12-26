import { NextRequest, NextResponse } from "next/server";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import {
  PORTFOLIO_SHARE_TARGET_USES,
  type PortfolioShareTargetUse,
} from "@/lib/portfolio-sharing";
import { requireUser } from "@/lib/supabase/server";

function isPortfolioShareTargetUse(value: string): value is PortfolioShareTargetUse {
  return (PORTFOLIO_SHARE_TARGET_USES as readonly string[]).includes(value);
}

const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number, error: string) => NextResponse.json({ error }, { status, headers });
const denied = () => fail(403, "Check your active learner account and reopen your portfolio.");
const uncertain = () => fail(503, "We couldn't confirm the link. Check saved links before creating another.");
const unavailable = () => fail(503, "We couldn't load saved links. Try again later.");
const sections = new Set([
  "include_bio", "include_profile_media", "include_social_links", "include_brand_interests",
  "include_athlete_profile", "include_highlight_film", "include_media_summary",
]);

function isPacket(value: unknown): value is Record<string, boolean> {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.entries(value).every(([key, selected]) => sections.has(key) && typeof selected === "boolean") &&
    Object.values(value).includes(true);
}

function checkOwner(client: Parameters<typeof requireLearnerAuthority>[0], owner: string) {
  return requireLearnerAuthority(client, owner, {
    requireOnboarding: true, requireActiveOwner: true,
  }).catch(() => null);
}

export async function POST(req: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return fail(401, "Authentication required.");
    if (req.nextUrl.search) return fail(400, "Use the portfolio sharing form.");
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return fail(400, "Check your share settings.");
    if (body.scholarId !== user.id) return denied();

    const targetUse: unknown = body.targetUse;
    if (typeof targetUse !== "string" || !isPortfolioShareTargetUse(targetUse)) {
      return fail(400, "Portfolio share target use is invalid.");
    }
    if (targetUse !== "nil") return fail(409, "This sharing option is unavailable. Nothing was shared.");
    const packet: unknown = body.packet;
    if (!isPacket(packet)) return fail(400, "Choose at least one available media kit section.");
    const expiresAt: unknown = body.expiresAt ?? null;
    if (expiresAt !== null && (typeof expiresAt !== "string" || !(Date.parse(expiresAt) > Date.now()))) {
      return fail(400, "Choose a future expiration date.");
    }
    const pathway = await checkOwner(supabase, user.id);
    if (!pathway) return denied();
    const { data, error } = await supabase.rpc("create_nil_media_kit_share", {
      requested_packet: packet,
      requested_expires_at: expiresAt,
    });
    if (error?.code === "42501") return denied();
    if (error?.code === "22023") return fail(400, "Review the selected sections and expiration date.");
    if (error || !Array.isArray(data) || data.length !== 1) return uncertain();

    // A write may have committed even when the response is lost. Never retry it here.
    if (await checkOwner(supabase, user.id) !== pathway) return denied();
    const created = data[0];
    if (typeof created?.share_id !== "string" || !/^[0-9a-f]{64}$/.test(created.share_id) ||
        created.status !== "active" || typeof created.created_at !== "string" ||
        !Number.isFinite(Date.parse(created.created_at)) ||
        (created.expires_at !== null && (typeof created.expires_at !== "string" ||
          !(Date.parse(created.expires_at) > Date.now())))) return uncertain();
    if (expiresAt !== null && (created.expires_at === null ||
        Date.parse(created.expires_at) !== Date.parse(expiresAt))) return uncertain();
    const { share_id, status, expires_at, created_at } = created;
    return NextResponse.json({
      ok: true, share: { share_id, status, expires_at, created_at }, shareUrl: `/portfolio/${share_id}`,
    }, { status: 201, headers });
  } catch {
    return uncertain();
  }
}

export async function GET(req: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return fail(401, "Authentication required.");
    const owners = req.nextUrl.searchParams.getAll("scholarId");
    if (owners.length > 1 || (owners.length === 1 && owners[0] !== user.id)) return denied();
    const pathway = await checkOwner(supabase, user.id);
    if (!pathway) return denied();
    const { data, error } = await supabase
      .from("portfolio_shares")
      .select("id,share_id,scholar_id,scholar_name,target_use,status,expires_at,view_count,created_at")
      .eq("scholar_id", user.id)
      .order("created_at", { ascending: false });
    if (error?.code === "42501") return denied();
    if (error || !Array.isArray(data) || data.some(row => row?.scholar_id !== user.id)) return unavailable();
    if (await checkOwner(supabase, user.id) !== pathway) return denied();
    const shares = data.map(({ id, share_id, scholar_id, scholar_name, target_use, status, expires_at, view_count, created_at }) =>
      ({ id, share_id, scholar_id, scholar_name, target_use, status, expires_at, view_count, created_at }));
    return NextResponse.json({ shares }, { headers });
  } catch {
    return unavailable();
  }
}
