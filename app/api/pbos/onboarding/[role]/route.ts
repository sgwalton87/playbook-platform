import { confirmCompletion } from "@/lib/onboarding/confirmCompletion";
import { requirePlaybookRole } from "@/lib/roles/registry";
import { hasSafetyAcceptance } from "@/lib/onboarding/safetyChoice";
import { NextRequest, NextResponse } from "next/server";
import { POST as completeScholarRecord } from "@/app/api/pbos/scholar/onboarding/route";
import {
  getRoleOnboardingCompletionContract,
} from "@/lib/onboarding";
import { requireUser } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  const response = await submit(request);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}

async function submit(request: NextRequest) {
  try {
    // Authority must fail closed before route-role parsing or completion-contract
    // validation. Anonymous callers receive the canonical 401 boundary even if
    // their URL role or request shape is invalid.
    const { supabase, user } = await requireUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const endpointRoleRaw = request.nextUrl.pathname.split("/").filter(Boolean).at(-1);
    const endpointRole = requirePlaybookRole(endpointRoleRaw);
    const contract = getRoleOnboardingCompletionContract(endpointRole);

    const profile = await supabase
      .from("profiles")
      .select("id,role,profile_mode,verification_status")
      .eq("id", user.id)
      .maybeSingle();
    if (profile.error) throw new Error(profile.error.message);
    if (!profile.data || profile.data.id !== user.id) {
      return NextResponse.json({ error: "A durable Playbook profile is required." }, { status: 409 });
    }

    const durableRole = requirePlaybookRole(profile.data.profile_mode ?? profile.data.role);
    if (durableRole !== endpointRole) {
      return NextResponse.json(
        {
          error: "Open Start Here for your current role.",
        },
        { status: 403 }
      );
    }

    if (contract.state !== "implemented") {
      if (!await hasSafetyAcceptance(supabase, user.id, durableRole, request.headers.get("X-Playbook-Safety-Receipt"))) {
        return NextResponse.json({ error: "Review the current community safety agreement in Start Here." }, { status: 409 });
      }
      const completion = await supabase.rpc("complete_playbook_onboarding", {
        expected_role: endpointRole,
        mark_verification_pending: true,
      });
      if (completion.error) throw new Error(completion.error.message);

      const completedAt = await confirmCompletion(supabase, user.id, endpointRole, completion.data, true);
      if (!completedAt) {
        return NextResponse.json({ error: "We couldn’t confirm your saved profile. Reload Start Here to check it." }, { status: 409 });
      }

      return NextResponse.json(
        {
          ok: true,
          role: contract.role,
          adapter: contract.adapter,
          onboardingSubmitted: true,
          onboardingCompletedAt: completedAt,
          activationState: contract.state,
          requirement: contract.requirement,
          destination: contract.destination,
          message: `${contract.role} onboarding is complete. Role authority remains fail-closed until its independent activation requirement is satisfied.`,
        },
        { status: 202 }
      );
    }

    // Implemented learner roles delegate only after URL-role and authenticated
    // durable-role equality are proven. The underlying service keeps PBOS
    // authority fail-closed while allowing the self-owned profile to complete
    // with activation pending when the activation plane is not configured.
    return await completeScholarRecord(request);
  } catch {
    return NextResponse.json(
      { error: "We couldn’t confirm onboarding. Check your account and reload Start Here." },
      { status: 400 }
    );
  }
}
