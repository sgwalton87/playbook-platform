import { buildAcademicIntelligenceReport, buildAcademicDNA } from "@/lib/academic-intelligence";
import { matchOpportunitiesFromSignals } from "@/lib/opportunity-graph/matching/OpportunityMatcher";
import { classifyOracleQuery } from "./OracleClassifier";
import type { OracleAnswer } from "./types";

export function askOracle(input: {
  question: string;
  courses?: LegacyValue[];
  trustScore?: number;
}): OracleAnswer {
  const type = classifyOracleQuery(input.question);
  if (type === "records") {
    return {
      query: input.question, type,
      answer: "Open your Digital Scholar Record™ to review achievements and verification status. This answer hasn’t checked your private entries.",
      evidence: [], nextActions: ["Review my Digital Scholar Record"],
    };
  }
  if (type === "trust") {
    const score = input.trustScore;
    const known = typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= 100;
    return {
      query: input.question, type,
      answer: known ? `Current trust signal is ${score}%. Check the evidence for each achievement separately.`
        : "No trust score is available. Check the verification status beside each achievement.",
      evidence: known ? ["Trust score supplied to this view"] : [],
      nextActions: ["Review my Digital Scholar Record"],
    };
  }
  const courses = input.courses || [];

  const academic = buildAcademicIntelligenceReport(courses);
  const dna = buildAcademicDNA(courses);
  const opportunities = matchOpportunitiesFromSignals({
    skills: dna.strengths,
    majors: dna.interests,
    careers: dna.careerSignals,
    opportunities: dna.opportunitySignals,
  });

  if (type === "opportunities") {
    return {
      query: input.question,
      type,
      answer: `Oracle found ${opportunities.matches.length} matched opportunities with an average opportunity score of ${opportunities.score}%.`,
      evidence: opportunities.matches.slice(0, 3).map(m => m.opportunity.title),
      nextActions: ["Open Opportunity Marketplace", "Save top matches", "Choose one next step"],
    };
  }

  if (type === "academic") {
    return {
      query: input.question,
      type,
      answer: `Academic readiness is ${academic.score}%. A-G progress is ${academic.agProgress}% and graduation progress is ${academic.graduationProgress}%.`,
      evidence: academic.strengths,
      nextActions: academic.nextActions,
    };
  }

  return {
    query: input.question,
    type,
    answer: "Oracle needs more specific context. Try asking about academics, opportunities, trust, or achievements.",
    evidence: [],
    nextActions: ["Ask a more specific question"],
  };
}
