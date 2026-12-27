import { privateResponse } from "@/lib/pbos/private-response";
import { NextRequest } from "next/server";
import { requireUser } from "@/lib/supabase/server";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import { requirePlaybookRole } from "@/lib/roles/registry";

export async function GET(request: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
    const profile = await supabase.from("profiles").select("role,profile_mode,is_active").eq("id", user.id).maybeSingle();
    if (profile.error) throw profile.error;
    if (profile.data?.is_active !== true || isPlatformOperatorRole(profile.data.role)) {
      return privateResponse({ authorized: false, error: "Use an active Scholar Record account." }, { status: 403 });
    }
    let role: string;
    try { role = requirePlaybookRole(profile.data?.profile_mode ?? profile.data?.role); }
    catch { return privateResponse({ authorized: false, error: "Your Playbook account type must be completed before inviting supporters." }, { status: 403 }); }
    if (!["scholar","scholar-athlete","transition-youth"].includes(role)) {
      // A recipient can review a support invitation without reading sender history.
      return privateResponse({
        authorized: false, recipientOnly: true,
        error: "Only Scholar, Scholar-Athlete, and Transition Youth accounts can invite supporters.",
      }, { status: 403 });
    }
    if (request.nextUrl.searchParams.get("view") === "pending") {
      const offset = Number(request.nextUrl.searchParams.get("offset") ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > Number.MAX_SAFE_INTEGER - 20)
        return privateResponse({ error: "Invalid page." }, { status: 400 });
      const { data, error } = await supabase.from("support_invitations")
        .select("id,invitee_name,invitee_email,relationship,created_at")
        .eq("scholar_id", user.id).eq("status", "pending")
        .order("created_at", { ascending: false }).order("id").range(offset, offset + 20);
      if (error || !data) throw new Error("Pending invitations unavailable");
      return privateResponse({ invitations: data.slice(0, 20), more: data.length > 20 });
    }
    const { data, error } = await supabase.from("support_invitations")
      .select("id,invitee_name,invitee_email,relationship,status,invite_code,created_at")
      .eq("scholar_id", user.id).order("created_at", { ascending: false }).limit(100);
    if (error || !data) throw new Error("Invitation history unavailable");
    const invitations = data.map(({ id, invitee_name, invitee_email, relationship, status, invite_code, created_at }) => ({
      id, invitee_name, invitee_email, relationship, status, created_at, invite_code: status === "pending" ? invite_code : null,
    }));
    return privateResponse({ authorized: true, invitations });
  } catch {
    return privateResponse({ error: "Invitations unavailable." }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user) return privateResponse({ error: "Authentication required." }, { status: 401 });
    const body = await request.json();
    if (body.action !== "withdraw" || typeof body.invitationId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(body.invitationId)) {
      return privateResponse({ error: "Invalid withdrawal request." }, { status: 400 });
    }
    const { data, error } = await supabase.rpc("withdraw_own_support_invitation", { p_invitation_id: body.invitationId });
    if (error) throw error;
    if (data !== true) return privateResponse({ error: "Only your pending invitation can be withdrawn." }, { status: 409 });
    return privateResponse({ ok: true, message: "Pending invitation withdrawn. Send a new request to change the proposed relationship." });
  } catch {
    return privateResponse({ error: "Unable to withdraw invitation." }, { status: 400 });
  }
}
