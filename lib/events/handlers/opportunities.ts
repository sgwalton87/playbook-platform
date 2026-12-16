import { onEvent } from "../bus";
import { handleAchievementCreatedForOpportunities } from "@/lib/engines/opportunities/opportunityEngine";

export function registerOpportunityHandlers() {
  onEvent("AchievementCreated", async (event) => {
    await handleAchievementCreatedForOpportunities({
      recordId:event.payload.recordId,profileId:event.payload.profileId,
      category:typeof event.payload.category === "string" ? event.payload.category : "other",
    });
  });
}
