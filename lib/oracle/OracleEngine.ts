import { buildAcademicIntelligenceReport, COURSE_ONTOLOGY, findCourseOntology, type AcademicCourse } from "@/lib/academic-intelligence";
import { academicNumber, countsAsCompleted } from "@/lib/scholar/academic-values";
import { matchOpportunitiesFromSignals } from "@/lib/opportunity-graph/matching/OpportunityMatcher";
import { classifyOracleQuery } from "./OracleClassifier";
import type { OracleAnswer } from "./types";

export function askOracle(input: {
  question: string;
  courses?: readonly unknown[];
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
  if (type === "opportunities" || type === "academic") {
    const courses = completedOracleCourses(input.courses);
    return type === "opportunities" ? opportunityAnswer(input.question, courses) : academicAnswer(input.question, courses);
  }

  return {
    query: input.question,
    type,
    answer: "Oracle needs more specific context. Try asking about academics, opportunities, trust, or achievements.",
    evidence: [],
    nextActions: ["Ask a more specific question"],
  };
}

export function completedOracleCourses(rows: readonly unknown[] | undefined): AcademicCourse[] {
  if (!Array.isArray(rows)) return [];
  const completed: AcademicCourse[] = [];
  for (const entry of rows) {
    if (!entry || typeof entry !== "object") continue;
    const row = entry as Record<string, unknown>;
    if (!countsAsCompleted(row) || row.completed !== true || typeof row.name !== "string" || !row.name.trim()) continue;
    completed.push({
      name: row.name.trim(),
      subject: typeof row.subject === "string" ? row.subject : "unknown",
      credits: academicNumber(row.credits ?? row.credit),
      completed: true,
      grade: typeof row.grade === "string" && /^(A-?|[BC][+-]?|D|F)$/.test(row.grade) ? row.grade : undefined,
      agCategory: typeof row.agCategory === "string" && /^[A-G]$/.test(row.agCategory) ? row.agCategory as AcademicCourse["agCategory"] : undefined,
    });
  }
  return completed;
}

function academicAnswer(query: string, courses: AcademicCourse[]): OracleAnswer {
  const type = "academic";
  const report = buildAcademicIntelligenceReport(courses);
  if (report.creditsEarned === null) return {
    type, query, answer: "Progress is unavailable. Check for missing completed courses or credit amounts.",
    evidence: [], nextActions: ["Check your transcript for missing credits."],
  };
  const grades = courses.every(course => course.grade);
  const categories = courses.every(course => course.agCategory);
  const details = [
    `The supplied completed courses total ${report.creditsEarned} credits.`,
    grades ? `The unweighted grade average is ${report.gpa}.` : "Some grades are missing.",
    categories ? `These courses cover ${report.agProgress}% of A-G categories.` : "A-G coverage is unknown without course categories.",
    grades && categories ? `Estimated academic readiness is ${report.score}%.` : "",
    "Confirm graduation requirements with your school.",
  ];
  return { query, type, answer: details.filter(Boolean).join(" "),
    evidence: [`Completed courses supplied to this view (${courses.length})`],
    nextActions: ["Compare the course list with your transcript."] };
}

function opportunityAnswer(query: string, courses: AcademicCourse[]): OracleAnswer {
  const words = " " + query.toLowerCase().replace(/[^a-z0-9]+/g, " ") + " ";
  const named = COURSE_ONTOLOGY.filter(course => [course.canonicalName, ...course.aliases]
    .some(name => words.includes(" " + name.toLowerCase() + " ")));
  const scholarship = /\bscholarships?\b/.test(words);
  const mentor = /\bmentor(?:ship)?s?\b/.test(words);
  const examples = new Map<string, string>();
  for (const course of courses) {
    const source = findCourseOntology(course.name);
    if (!source || (named.length && !named.includes(source))) continue;
    const { matches } = matchOpportunitiesFromSignals(source);
    for (const { opportunity, reasons } of matches) {
      // The graph also suggests high-weight defaults. They are not evidence.
      if (!reasons.length || examples.has(opportunity.id)) continue;
      if ((scholarship || mentor) && !(scholarship && opportunity.type === "scholarship") &&
          !(mentor && opportunity.type === "mentor")) continue;
      examples.set(opportunity.id, `${opportunity.title} — ${source.canonicalName} · ${reasons[0]}`);
    }
  }
  const evidence = [...examples.values()].slice(0, 3);
  return {
    query, type: "opportunities", evidence,
    answer: evidence.length
      ? "These examples of matched opportunities come from the Playbook course and opportunity catalogs. They do not confirm eligibility or an open application."
      : "No matched opportunities could be supported by the supplied coursework. I cannot confirm eligibility.",
    nextActions: evidence.length ? ["Check the listing requirements and deadline."] : ["Check your completed courses."],
  };
}
