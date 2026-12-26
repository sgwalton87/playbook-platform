import type { SupabaseClient } from "@supabase/supabase-js";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import { requirePlaybookRole, type PlaybookRole } from "@/lib/roles/registry";

export const LEARNER_ROLES = ["scholar", "scholar-athlete", "transition-youth"] as const satisfies readonly PlaybookRole[];

export type LearnerRole = (typeof LEARNER_ROLES)[number];

export async function requireLearnerAuthority(
  supabase: Pick<SupabaseClient, "from">,
  userId: string,
  options: { requireOnboarding?: boolean; requireActiveOwner?: boolean } = {}
): Promise<LearnerRole> {
  const profiles = supabase.from("profiles");
  const query = options.requireActiveOwner
    ? profiles.select("id,is_active,role,profile_mode,onboarding_completed")
    : profiles.select("role,profile_mode,onboarding_completed");
  const profile = await query
    .eq("id", userId)
    .maybeSingle();

  if (profile.error) throw new Error(profile.error.message);
  if (!profile.data) throw new Error("A durable Playbook learner profile is required.");

  if (options.requireActiveOwner && (
    !("id" in profile.data) || profile.data.id !== userId ||
    !("is_active" in profile.data) || profile.data.is_active !== true ||
    isPlatformOperatorRole(profile.data.role)
  )) {
    throw new Error("An active learner account is required.");
  }

  // Match private.current_user_is_onboarded_learner(). Input aliases must be resolved before persistence.
  const stored = profile.data.profile_mode ?? profile.data.role;
  const role = requirePlaybookRole(stored);
  if ((options.requireOnboarding && stored !== role) || !(LEARNER_ROLES as readonly PlaybookRole[]).includes(role)) {
    throw new Error("This capability is restricted to Scholar, Scholar-Athlete, and Transition-Aged Youth accounts.");
  }
  if (options.requireOnboarding && profile.data.onboarding_completed !== true) {
    throw new Error("Complete learner onboarding before using this capability.");
  }

  return role as LearnerRole;
}
