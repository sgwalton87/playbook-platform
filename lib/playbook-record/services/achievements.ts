import { emitEvent, registerPlaybookEventHandlers } from "@/lib/events";
import type { Command } from "../reviewed-achievement";

export async function createAchievementWithEvidence(profileId:string, command:Command) {
  const response = await fetch("/api/record/achievement-command",{
    method:"POST", headers:{"Content-Type":"application/json","x-record-owner":profileId},
    body:JSON.stringify(command),
  });
  if (!response.ok) throw new Error("Save not confirmed");
  const result = await response.json();
  if (!result?.recordId || !result.achievementId || typeof result.created !== "boolean") throw new Error("Invalid receipt");
  if (!result.created) return "replayed";
  try {
    registerPlaybookEventHandlers();
    await emitEvent({
      type:"AchievementCreated", source:"achievement_workflow",
      payload:{profileId,recordId:result.recordId,achievementId:result.achievementId,
        title:command.proposed.title,category:command.proposed.category,timelineSaved:true},
    });
    return "saved";
  } catch {
    return "delayed";
  }
}
