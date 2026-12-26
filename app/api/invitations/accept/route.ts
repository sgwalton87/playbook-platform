import { NextRequest } from "next/server";
import { privateReply } from "@/lib/invitations/server/recipient";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import { confirmsDecision, invitedRole } from "@/lib/invitations/decision";
import { requireUser } from "@/lib/supabase/server";
import { requirePlaybookRole, PLAYBOOK_ROLES } from "@/lib/roles/registry";

function statusForClaimError(message: string) {
  if (message.includes("Authentication required")) return 401;
  if (message.includes("different email address")) return 403;
  if (message.includes("governed verification contract")) return 403;
  if (message.includes("Invitation not found")) return 404;
  if (message.includes("already")) return 409;
  return 400;
}

export async function POST(req: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user?.email?.trim()) {
      return privateReply({ error: "Sign in required." }, { status: 401 });
    }

    const body = await req.json();
    const token = body?.token;
    const status = body?.status;

    if (typeof token !== "string" || !token.trim()) {
      return privateReply({ error: "Missing invitation token." }, { status: 400 });
    }

    if (status !== "accepted" && status !== "declined") {
      return privateReply({ error: "Invalid invitation status." }, { status: 400 });
    }

    // Catch stale links before the mutation. The RPC still checks ownership and locks the row.
    const { data: invite, error: inviteError } = await supabase.from("support_invitations")
      .select("relationship,invitee_user_id,invitee_email,status,destination").eq("token", token).maybeSingle();
    if (inviteError) return privateReply({error:"Invitation validation unavailable."},{status:503});
    if (!invite || invite.status!=="pending" ||
        (invite.invitee_user_id != null ? invite.invitee_user_id!==user.id :
          invite.invitee_email?.trim().toLowerCase()!==user.email.trim().toLowerCase())) {
      return privateReply({error:"No pending invitation for this account."},{status:404});
    }
    const relationship=invite.relationship;
    if (status === "accepted") {
      const expected = invitedRole(relationship);
      if (!expected) return privateReply({error:"This relationship requires separate verification."},{status:403});
      if (invite.destination !== PLAYBOOK_ROLES[expected].osRoute)
        return privateReply({error:"This invitation needs a current workspace link."},{status:409});
      const { data: profile, error: profileError } = await supabase.from("profiles")
        .select("role,profile_mode,is_active").eq("id", user.id).maybeSingle();
      if (profileError) return privateReply({ error: "Cannot verify account type." }, { status: 400 });
      if (profile?.is_active !== true || isPlatformOperatorRole(profile.role))
        return privateReply({error:"Check your account before accepting."},{status:403});
      let actual: string;
      try { actual = requirePlaybookRole(profile?.profile_mode ?? profile?.role); }
      catch { return privateReply({ error: "Complete the correct Playbook account type before accepting." }, { status: 409 }); }
      if (actual !== expected) {
        return privateReply({
          error: `This invitation is for a ${expected} account, but your account is ${actual}. The Scholar must withdraw the pending invitation and invite you with your correct relationship type. Existing account roles are never changed automatically.`
        }, { status: 409 });
      }
    }

    const { data, error } = await supabase.rpc("claim_support_invitation", {
      invitation_token: token,
      desired_status: status,
    });

    if (error) {
      return privateReply(
        { error: error.message },
        { status: statusForClaimError(error.message) }
      );
    }

    const claim = Array.isArray(data) ? (data.length === 1 ? data[0] : null) : data;
    if (!claim) {
      return privateReply({ error: "Invitation claim returned no result." }, { status: 500 });
    }

    if (relationship !== claim.relationship ||
        !confirmsDecision(status, claim.status, claim.relationship, claim.activation_state,
          claim.destination, claim.validation_request_id)) {
      return privateReply({ error: "Check your invitations to confirm what was saved." }, {status:502});
    }

    const pendingMentorValidation = claim.activation_state === "pending_validation";

    return privateReply({
      ok: true,
      // Every accepted role enters its own Operating System. Mentor OS is
      // responsible for rendering the pending-validation gate without exposing
      // Scholar data before the threshold is satisfied.
      destination: claim.destination,
      activationState: claim.activation_state,
      validationRequestId: claim.validation_request_id ?? null,
      eventHint:
        status === "accepted"
          ? {
              type: pendingMentorValidation ? "mentor.validation_requested" : "invitation.accepted",
              scholarId: claim.scholar_id,
              payload: {
                title: pendingMentorValidation ? "Mentor validation requested" : "Support invitation accepted",
                detail: pendingMentorValidation
                  ? `${claim.invitee_name} accepted the mentor invitation and is awaiting support-system validation.`
                  : `${claim.invitee_name} joined the support network.`,
              },
            }
          : null,
      invitation: {
        token,
        scholar_id: claim.scholar_id,
        invitee_name: claim.invitee_name,
        relationship: claim.relationship,
        status: claim.status,
      },
    });
  } catch {
    return privateReply(
      { error: "Unable to process invitation." },
      { status: 500 }
    );
  }
}
