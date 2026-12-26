import type { AcademicCourse } from "@/lib/academic-intelligence/types";
import type { CompassReport } from "./types";
import { buildAcademicIntelligenceReport, buildAcademicDNA } from "@/lib/academic-intelligence";
import { matchOpportunitiesFromSignals } from "@/lib/opportunity-graph/matching/OpportunityMatcher";
import { buildCompassReasoning } from "./ReasoningEngine";
import { buildCompassRecommendations } from "./RecommendationEngine";
import { buildNextActions } from "./NextStepEngine";
import { inferCompassGoals } from "./GoalEngine";
import { explainCompassScore } from "./Explainability";

export function buildCompassReport(input: {
  courses?: AcademicCourse[];
  trustScore?: number;
} = {}): CompassReport {
  const courses = input.courses || [];
  const academic = buildAcademicIntelligenceReport(courses);
  const dna = buildAcademicDNA(courses);

  const opportunities = matchOpportunitiesFromSignals({
    skills: dna.strengths,
    majors: dna.interests,
    careers: dna.careerSignals,
    opportunities: dna.opportunitySignals,
  });

  const reasoning = buildCompassReasoning({
    academicScore: courses.length ? academic.score : undefined,
    trustScore: input.trustScore,
    opportunityScore: courses.length ? opportunities.score : undefined,
  });

  const goals = inferCompassGoals({ courses });

  const recommendations = buildCompassRecommendations({
    gaps: reasoning.gaps,
    opportunityTitles: opportunities.matches.map(m => m.opportunity.title),
  });

  return {
    score: reasoning.score,
    provisional: reasoning.provisional,
    missingInputs: reasoning.missingInputs,
    headline: !reasoning.provisional && reasoning.score >= 75 ? "You are building strong momentum." : "Your Playbook is ready to grow.",
    summary: `${reasoning.provisional ? "Preliminary guidance reflects the available signals. Missing signals are excluded." : explainCompassScore(reasoning.score)} ${goals[0] || ""}`.trim(),
    recommendations,
    nextActions: buildNextActions(recommendations),
  };
}
