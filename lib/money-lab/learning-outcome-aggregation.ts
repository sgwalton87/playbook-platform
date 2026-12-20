// Pure and unbound. Call only from a separately authorized, purpose-limited server reporting source.
const APPROVED_PURPOSE = "course-learning-evaluation";
const MINIMUM_CELL = 10;
type Ref = Readonly<{ instrumentId: string; version: number }>;
type Scope = Readonly<{ course: string; revision: string; fixedCohort: string }>;
type Option = Readonly<{ key: string; wordingDigest: string; rank: number | null }>;
type Measurement = Ref & Readonly<{
  question: string; promptDigest: string; contextDigest: string; options: readonly Option[];
}>;
type Timing = "before-first-content" | "after-confirmed-completion";
type Receipt = { state: "missing" | "unverified" } | (Ref & { state: "verified"; timing: Timing; optionKey?: string });
type Enrollment = Scope & Readonly<{
  // Opaque, unique within this fixed cohort. Never copied to output.
  cohortSlot: string;
  completion: "verified" | "not-verified";
  pairing: "allowed-for-current-purpose" | "unavailable";
  before: Receipt;
  after: Receipt;
  // Approved usefulness item from the same exact verified post receipt, normalized upstream.
  feedback?: "useful" | "not-yet-useful";
}>;
type ReviewedCohort = Readonly<{
  purpose: typeof APPROVED_PURPOSE;
  scope: Scope;
  minimumCellSize: number;
  before: Measurement;
  after: Measurement;
  enrollments: readonly Enrollment[];
}>;
type Status = "verified" | "missing" | "unverified";
type Change = "higher" | "same" | "lower" | "missing" | "incomparable" | "not-analyzed";
type Feedback = "useful" | "not-yet-useful" | "missing";

const key = (s: string) => typeof s === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(s);
const digest = (s: string) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
const version = (n: number) => Number.isSafeInteger(n) && n > 0;
const record = (value: unknown) => value !== null && typeof value === "object" && !Array.isArray(value);
const measurementRecords = (value: Measurement) => record(value)
  && Array.isArray(value.options) && Array.from(value.options).every(record);
const sameScope = (a: Scope, b: Scope) =>
  a.course === b.course && a.revision === b.revision && a.fixedCohort === b.fixedCohort;
const sameRef = (a: Ref, b: Ref) => a.instrumentId === b.instrumentId && a.version === b.version;
const portion = (numerator: number, denominator: number) => ({
  numerator, denominator, rate: denominator > 0 ? numerator / denominator : null,
});

function ordinalOptions(m: Measurement) {
  if (!key(m.instrumentId) || !version(m.version) || !key(m.question) || !digest(m.promptDigest)
    || !digest(m.contextDigest) || m.options.length < 2 || m.options.length > 50) return null;
  const scores = new Map<string, number | null>();
  const ranks = new Set<number>();
  for (const v of m.options) {
    if (!key(v.key) || !digest(v.wordingDigest) || scores.has(v.key)
      || (v.rank !== null && (!Number.isSafeInteger(v.rank) || v.rank < 0 || ranks.has(v.rank)))) return null;
    scores.set(v.key, v.rank);
    if (v.rank !== null) ranks.add(v.rank);
  }
  return ranks.size >= 2 ? scores : null;
}

function compare(before: Measurement, after: Measurement) {
  const scores = ordinalOptions(before);
  if (!scores || !ordinalOptions(after) || before.question !== after.question
    || before.promptDigest !== after.promptDigest || before.contextDigest !== after.contextDigest
    || before.options.length !== after.options.length) return null;
  if (!before.options.every((v, i) => {
    const b = after.options[i];
    return v.key === b.key && v.wordingDigest === b.wordingDigest && v.rank === b.rank;
  })) return null;
  return scores;
}

function receiptStatus(v: Receipt, reference: Ref, timing: Timing): Status {
  return v.state === "verified" ? (sameRef(v, reference) && v.timing === timing ? "verified" : "unverified") : v.state;
}

function direction(row: Enrollment, before: Status, after: Status, scores: ReturnType<typeof compare>): Change {
  if (row.pairing !== "allowed-for-current-purpose") return "not-analyzed";
  if (before === "unverified" || after === "unverified" || !scores) return "incomparable";
  if (before !== "verified" || after !== "verified") return "missing";
  if (row.before.state !== "verified" || row.after.state !== "verified"
    || !row.before.optionKey || !row.after.optionKey) return "missing";
  const a = scores.get(row.before.optionKey);
  const b = scores.get(row.after.optionKey);
  if (a === undefined || b === undefined) return "incomparable";
  if (a === null || b === null) return "missing";
  return b > a ? "higher" : b < a ? "lower" : "same";
}

/**
 * One fixed reviewed cohort only: no arbitrary filters, stories, identifiers, raw rows, or exports.
 * Cross-report and external disclosure review are deliberately outside this pure calculation.
 */
export function summarizePlaybookLearningOutcomes(cohort: ReviewedCohort | null = null) {
  if (!cohort || cohort.purpose !== APPROVED_PURPOSE || !version(cohort.minimumCellSize)
    || cohort.minimumCellSize < MINIMUM_CELL || !record(cohort.scope) || !Array.isArray(cohort.enrollments)
    || !measurementRecords(cohort.before) || !measurementRecords(cohort.after) || ![cohort.scope.course, cohort.scope.revision, cohort.scope.fixedCohort].every(key)
    || !key(cohort.before.instrumentId) || !version(cohort.before.version)
    || !key(cohort.after.instrumentId) || !version(cohort.after.version)) return { kind: "unavailable" as const };
  const seen = new Set<string>();
  const joint = new Map<string, number>();
  const statuses = { verified: 0, missing: 0, unverified: 0 };
  const baseline = { ...statuses };
  const post = { ...statuses };
  const feedback: Record<Feedback, number> = { useful: 0, "not-yet-useful": 0, missing: 0 };
  const paired: Record<Change, number> = {
    higher: 0, same: 0, lower: 0, missing: 0, incomparable: 0, "not-analyzed": 0,
  };
  let completed = 0;
  const scores = compare(cohort.before, cohort.after);
  const enrollments: readonly Enrollment[] = cohort.enrollments;
  for (const row of enrollments) {
    if (!record(row) || !record(row.before) || !record(row.after) || !sameScope(row, cohort.scope) || !key(row.cohortSlot) || seen.has(row.cohortSlot)
      || !["verified", "not-verified"].includes(row.completion)
      || !["allowed-for-current-purpose", "unavailable"].includes(row.pairing)
      || !Object.hasOwn(statuses, row.before.state) || !Object.hasOwn(statuses, row.after.state)
      || (row.feedback !== undefined && !["useful", "not-yet-useful"].includes(row.feedback))) {
      return { kind: "unavailable" as const };
    }
    seen.add(row.cohortSlot);
    const done = row.completion === "verified";
    const before = receiptStatus(row.before, cohort.before, "before-first-content");
    const after = done ? receiptStatus(row.after, cohort.after, "after-confirmed-completion") : "missing";
    const change = direction(row, before, after, scores);
    const response = after === "verified" && row.feedback !== undefined ? row.feedback : "missing";
    if (done) { completed++; post[after]++; }
    baseline[before]++;
    if (after === "verified") feedback[response]++;
    paired[change]++;
    // All released cells and denominators are sums of these disjoint cells. Complementary
    // suppression withholds the entire same-cohort release, never just the tiny cell.
    const jointKey = [done, before, after, change, response].join(":");
    joint.set(jointKey, (joint.get(jointKey) ?? 0) + 1);
  }
  const enrolled = seen.size;
  if (enrolled < cohort.minimumCellSize || [...joint.values()].some(n => n < cohort.minimumCellSize)) {
    return { kind: "suppressed" as const };
  }
  const measured = paired.higher + paired.same + paired.lower;
  const feedbackAnswers = feedback.useful + feedback["not-yet-useful"];
  return {
    kind: "aggregate" as const,
    unit: "enrollment" as const,
    interpretation: "descriptive-not-causal" as const,
    reach: { enrolled, verifiedCompletion: portion(completed, enrolled),
      baseline, baselineResponse: portion(baseline.verified, enrolled),
      post, postResponse: portion(post.verified, completed) },
    feedback: { answered: portion(feedbackAnswers, post.verified),
      useful: portion(feedback.useful, feedbackAnswers), notYetUseful: feedback["not-yet-useful"], missing: feedback.missing },
    pairedOutcome: { compared: portion(measured, enrolled), higher: portion(paired.higher, measured),
      same: paired.same, lower: paired.lower, missing: paired.missing, incomparable: paired.incomparable,
      notAnalyzed: paired["not-analyzed"] },
  };
}
