import { getCanonicalOnboardingRoute } from "@/lib/onboarding";
import { getRoleDestination, requirePlaybookRole } from "@/lib/roles/registry";

import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";

export type LoginProfile = {
  is_active?: boolean | null;
  is_admin?: boolean | null;
  onboarding_completed: boolean | null;
  profile_mode: string | null;
  role: string | null;
};

// Only a persisted platform administrator can skip public onboarding.
// Server and database permissions remain authoritative on every request.
export function isBackOfficeProfile(profile: LoginProfile | null): boolean {
  return profile?.role === "admin" && profile.is_admin === true && profile.is_active === true;
}

export function requireActivePublicPathway(profile: LoginProfile) {
  if (profile.is_active !== true || isPlatformOperatorRole(profile.role)) {
    throw new Error("Profile unavailable.");
  }
  return requirePlaybookRole(profile.profile_mode ?? profile.role);
}

export function getLoginDestination(
  profile: LoginProfile | null,
  metadataRole?: string | null
): string {
  if (isBackOfficeProfile(profile)) return "/admin";
  // Durable profile truth always outranks mutable auth user metadata, including
  // before onboarding is complete. Metadata is only a bootstrap source when no
  // profile row exists yet.
  const role = profile ? requireActivePublicPathway(profile) : requirePlaybookRole(metadataRole);

  return profile?.onboarding_completed === true
    ? getRoleDestination(role)
    : getCanonicalOnboardingRoute(role);
}

export function getLoginErrorMessage(): string {
  return "We couldn't log you in with those credentials. Check your email and password, then try again.";
}
