import { supabase } from "@/lib/supabaseClient";
import { createTrustReport } from "@/lib/repositories/trustRepository";

export async function handleAchievementCreatedForTrust(payload: LegacyValue) {
  if (!payload?.recordId) return;

  const { data: achievements, error } = await supabase
    .from("achievements")
    .select("id")
    .eq("record_id", payload.recordId)
    .is("deleted_at", null);

  if (error) throw error;
  const count = achievements?.length || 0;
  // Self-reported volume cannot establish evidence, verification or outcomes.
  const trustScore = Math.min(30, count * 10);
  const trustLevel = count ? "achievement" : "activity";

  return createTrustReport({
    recordId: payload.recordId,
    trustScore,
    trustLevel,
    signals: [
      {
        id: "achievement_count",
        label: "Achievements added",
        points: trustScore,
      },
    ],
    missing: ["Add evidence and request independent verification."],
    profileId: payload.profileId,
  });
}
