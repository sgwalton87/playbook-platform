/**
 * Pure offer selection. The caller must supply server-verified learner/course
 * context and authoritative progress. Nothing is persisted or transmitted here.
 */
type CourseContext = Readonly<{ courseSlug: string; revision: string; participantKey: string }>;
type SurveyRef = Readonly<{ id: string; version: number }>;
type Phase = "before" | "after";
type Receipt = Readonly<{
  context: CourseContext;
  phase: Phase;
  survey: SurveyRef;
  disposition: "submitted" | "skipped";
}>;
type EnrollmentProgress = Readonly<{
  context: CourseContext;
  state: "before-first-lesson" | "started" | "completed" | "unverified";
}>;
type ApprovedSurveyMapping = Readonly<{
  courseSlug: string;
  revision: string;
  before: SurveyRef;
  after: SurveyRef;
}>;
export type SurveyOffer = Readonly<{
  phase: Phase;
  survey: SurveyRef;
  optional: true;
}>;
type OfferInput = Readonly<{
  authenticatedContext: CourseContext | null;
  verifiedProgress: EnrollmentProgress | null;
  approvedMapping: ApprovedSurveyMapping | null;
  surveyReceipts: readonly Receipt[] | null;
}>;

function sameContext(left: CourseContext, right: CourseContext): boolean {
  return left.courseSlug === right.courseSlug
    && left.revision === right.revision
    && left.participantKey === right.participantKey;
}

function validSurvey(ref: SurveyRef): boolean {
  return ref.id.trim().length > 0 && Number.isSafeInteger(ref.version) && ref.version > 0;
}

export function getOptionalCourseSurveyOffer(input: OfferInput): SurveyOffer | null {
  const { authenticatedContext, verifiedProgress, approvedMapping, surveyReceipts } = input;
  if (!authenticatedContext || !verifiedProgress || !approvedMapping || surveyReceipts === null) return null;
  if (![authenticatedContext.courseSlug, authenticatedContext.revision, authenticatedContext.participantKey]
    .every(value => value.length > 0 && value === value.trim())) return null;
  if (!sameContext(verifiedProgress.context, authenticatedContext)
    || approvedMapping.courseSlug !== authenticatedContext.courseSlug
    || approvedMapping.revision !== authenticatedContext.revision
    || !validSurvey(approvedMapping.before) || !validSurvey(approvedMapping.after)
    || approvedMapping.before.id === approvedMapping.after.id) return null;

  const phase = verifiedProgress.state === "before-first-lesson" ? "before"
    : verifiedProgress.state === "completed" ? "after" : null;
  if (!phase) return null;

  // Receipts are once per participant + course revision + phase, even if copy
  // within the approved mapping changes. A different course revision is separate.
  if (surveyReceipts.some(receipt => sameContext(receipt.context, authenticatedContext)
    && receipt.phase === phase
    && (receipt.disposition === "submitted" || receipt.disposition === "skipped"))) return null;

  // Do not expose the participant key on the UI offer or pass it to the questionnaire.
  const { id, version } = approvedMapping[phase];
  return { phase, survey: { id, version }, optional: true };
}
