import { onEvent } from "../bus";
import { handleAchievementCreatedForCompass } from "@/lib/engines/compass/compassEngine";

export function registerCompassHandlers() {
  onEvent("AchievementCreated", async (event) => {
    await handleAchievementCreatedForCompass({
      recordId:event.payload.recordId,profileId:event.payload.profileId,
      title:typeof event.payload.title === "string" ? event.payload.title : "Achievement",
    });
  });
}
