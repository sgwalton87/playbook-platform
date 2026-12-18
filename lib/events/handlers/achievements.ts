import { onEvent } from "../bus";

export function registerAchievementHandlers() {
  onEvent("AchievementCreated", async () => {
    console.info("[Playbook Event] AchievementCreated");
  });
}
