import { buildPortfolioAIContext } from "./ai";
export function createRecommendationContext(input: LegacyValue) {
  const portfolio = buildPortfolioAIContext(input ?? {});
  return {
    scholarName: portfolio?.identity?.fullName || "Scholar",
    school: portfolio?.identity?.school,
    careerGoal: portfolio?.career?.idealProfession,
    dreamSchool: portfolio?.academics?.dreamSchool,
    pillars: portfolio?.pillars || [],
  };
}
