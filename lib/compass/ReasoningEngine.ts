export function buildCompassReasoning(input: {
  academicScore?: number;
  trustScore?: number;
  opportunityScore?: number;
}) {
  const normalize = (value?: number) =>
    value === undefined || !Number.isFinite(value) ? undefined : Math.max(0, Math.min(100, value));
  const academic = normalize(input.academicScore);
  const trust = normalize(input.trustScore);
  const opportunity = normalize(input.opportunityScore);
  const scores = [academic, trust, opportunity].filter(value => value !== undefined);
  const missingInputs = [
    academic === undefined ? "Academic record" : null,
    trust === undefined ? "Trust and verification evidence" : null,
    opportunity === undefined ? "Opportunity matching signals" : null,
  ].filter((name): name is string => name !== null);
  const score = scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length) : 0;

  return {
    score,
    provisional: missingInputs.length > 0,
    missingInputs,
    strengths: [
      academic !== undefined && academic >= 70 && "Academic readiness is building.",
      trust !== undefined && trust >= 60 && "Trust signals are strengthening.",
      opportunity !== undefined && opportunity >= 60 && "Opportunity matches are active.",
    ].filter(Boolean) as string[],
    gaps: [
      (academic === undefined || academic < 70) && "Academic readiness needs more evidence.",
      trust === undefined ? "Trust evidence is unavailable." : trust < 60 && "Trust score can improve with verification.",
      (opportunity === undefined || opportunity < 60) && "Opportunity graph needs more learner signals.",
    ].filter(Boolean) as string[],
  };
}
