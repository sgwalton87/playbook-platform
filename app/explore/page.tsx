import { redirect } from "next/navigation";
import CapabilityDirectory from "@/components/explore/CapabilityDirectory";
import { requireUser } from "@/lib/supabase/server";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import { requirePlaybookRole, type PlaybookRole } from "@/lib/roles/registry";
import { getCapabilityCatalog } from "@/lib/platform/capabilityCatalog";

function catalogRole(value: unknown): PlaybookRole | null {
  if (typeof value !== "string") return null;
  try {
    return requirePlaybookRole(value);
  } catch {
    // Keep the shared catalog available without guessing a pathway.
    return null;
  }
}

export default async function ExplorePlaybookPage() {
  const { supabase, user } = await requireUser();
  if (!user) redirect("/login?next=/explore");

  const profile = await supabase
    .from("profiles")
    .select("id,role,profile_mode")
    .eq("id", user.id)
    .maybeSingle();

  const verifiedOwner = !profile.error && profile.data?.id === user.id;
  const durableRole = verifiedOwner ? catalogRole(profile.data?.profile_mode ?? profile.data?.role) : null;
  const includeFounder = verifiedOwner && isPlatformOperatorRole(profile.data?.role);

  return (
    <CapabilityDirectory
      groups={getCapabilityCatalog({ includeFounder })}
      currentRole={durableRole}
    />
  );
}
