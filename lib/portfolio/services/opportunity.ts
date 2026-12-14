import { buildPortfolioAIContext } from "./ai";
export function getOpportunitySignals(input: LegacyValue) {
  const portfolio = buildPortfolioAIContext(input ?? {});
  return {
    careerGoal: portfolio?.career?.idealProfession,
    dreamSchool: portfolio?.academics?.dreamSchool,
    grade: portfolio?.identity?.grade,
    pillars: portfolio?.pillars || [],
  };
}
