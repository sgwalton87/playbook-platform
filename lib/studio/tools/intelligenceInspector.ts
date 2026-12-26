import { buildAcademicDNA } from "@/lib/academic-intelligence";
import { buildCompassReport } from "@/lib/compass";
import { askOracle, completedOracleCourses } from "@/lib/oracle";

export function inspectLearnerIntelligence(input: readonly unknown[], trustScore?: number) {
  const courses = completedOracleCourses(input);
  const academic = askOracle({ question: "Review my courses", courses });
  const dna = buildAcademicDNA(courses);
  const opportunities = askOracle({ question: "Which opportunities match?", courses });
  const oracle = askOracle({ question: "What scholarships match this student?", courses });
  const supported = opportunities.evidence.length > 0;
  const trust = typeof trustScore === "number" && Number.isFinite(trustScore) && trustScore >= 0 && trustScore <= 100
    ? trustScore : undefined;
  const compass = supported ? buildCompassReport({ courses, trustScore: trust }) : null;
  const missing = "Needs evidence";

  return [
    { stage: "Transcript", status: courses.length ? "Sample" : missing,
      output: courses.length ? `${courses.length} completed courses supplied.` : "No completed courses supplied." },
    { stage: "Academic Intelligence", status: academic.evidence.length ? "Estimate" : missing, output: academic.answer },
    { stage: "Academic DNA", status: dna.strengths.length ? "Course signals" : missing,
      output: dna.strengths.length ? dna.strengths.join(", ") : "No recognized course skills." },
    { stage: "Opportunity Graph", status: supported ? "Examples" : missing,
      output: supported ? "Examples based on course signals. Eligibility is unconfirmed." : opportunities.answer },
    { stage: "Compass", status: compass ? "Preliminary" : missing,
      output: !compass ? "No course-based guidance available." : trust === undefined
        ? "Missing trust evidence. Check verification before relying on this guidance."
        : `${compass.recommendations.length} suggested actions from the example data.` },
    { stage: "Oracle", status: oracle.evidence.length ? "Sample answer" : missing,
      output: oracle.evidence.length ? oracle.evidence.join(" • ") : oracle.answer },
  ];
}
