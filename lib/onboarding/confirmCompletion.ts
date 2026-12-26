import type { requireUser } from "@/lib/supabase/server";
import { requirePlaybookRole } from "@/lib/roles/registry";
import { receiptInstant } from "@/lib/trust/communityReceipt";

type Client = Awaited<ReturnType<typeof requireUser>>["supabase"];

// The completion RPC returns a single table row, even for repeat submissions.
// A pre-existing profile timestamp alone cannot confirm this operation.
export async function confirmCompletion(client: Client, owner: string, role: string,
  result: unknown, pending: boolean): Promise<string | null> {
  if (!Array.isArray(result) || result.length !== 1) return null;
  const row = result[0];
  const instant = receiptInstant(row?.onboarding_completed_at);
  if (!instant || !(row.verification_status === null || typeof row.verification_status === "string") ||
      (pending && !["approved", "pending"].includes(row.verification_status))) return null;
  const { data, error } = await client.from("profiles")
    .select("id,role,profile_mode,onboarding_completed,onboarding_completed_at,verification_status")
    .eq("id", owner).single();
  if (error || !data || data.id !== owner || data.onboarding_completed !== true ||
      data.verification_status !== row.verification_status ||
      receiptInstant(data.onboarding_completed_at) !== instant) return null;
  try {
    return requirePlaybookRole(data.profile_mode ?? data.role) === role ? data.onboarding_completed_at : null;
  } catch {
    return null;
  }
}
