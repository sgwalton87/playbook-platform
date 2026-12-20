/**
 * Release preflight for Playbook before/after survey coverage. The caller must obtain
 * a complete, revision-pinned course catalog (including the candidate publish)
 * and authoritative current survey versions. This does not query or gate a live app.
 */
type CourseRow = Readonly<{ slug: string; status: string }>;
type SurveyRef = Readonly<{ id: string; version: number }>;
type ComparableItem = Readonly<{
  id: string;
  contextId: string;
  prompt: string;
  choices: readonly Readonly<{ id: string; label: string; rank: number | null }>[];
}>;
type CurrentSurvey = SurveyRef & Readonly<{
  phase: "before" | "after";
  comparableItems: readonly ComparableItem[];
}>;
type Mapping = Readonly<{
  courseSlug: string;
  before: SurveyRef;
  after: SurveyRef;
  outcomes: { kind: "separate" } | { kind: "gain"; matchedItemId: string; contextId: string };
}>;

type CoverageInput = Readonly<{
  catalog: {
    revision: string;
    complete: boolean;
    expectedPublishedCount: number;
    courses: readonly CourseRow[];
  };
  currentSurveys: readonly CurrentSurvey[];
  mappings: readonly Mapping[];
}>;

type IssueCode = "catalog-incomplete" | "catalog-count-mismatch" | "invalid-course"
  | "duplicate-course" | "invalid-current-survey" | "duplicate-current-survey"
  | "unknown-mapped-course" | "missing-mapping" | "duplicate-mapping" | "invalid-before" | "invalid-after"
  | "invalid-gain-pair";
type Issue = Readonly<{ code: IssueCode; courseSlug?: string; surveyId?: string }>;

function validItem(item: ComparableItem): boolean {
  if (!item.id.trim() || !item.contextId.trim() || !item.prompt.trim()
    || item.choices.length < 2 || item.choices.length > 50) return false;
  const ids = new Set<string>();
  const ranks = new Set<number>();
  for (const choice of item.choices) {
    if (!choice.id.trim() || !choice.label.trim() || ids.has(choice.id)) return false;
    ids.add(choice.id);
    if (choice.rank === null) continue;
    if (!Number.isSafeInteger(choice.rank) || choice.rank < 0 || ranks.has(choice.rank)) return false;
    ranks.add(choice.rank);
  }
  return ranks.size >= 2;
}

function matchItem(
  mapping: Extract<Mapping["outcomes"], { kind: "gain" }>,
  before: CurrentSurvey,
  after: CurrentSurvey,
): boolean {
  const matches = (item: ComparableItem) => item.id === mapping.matchedItemId
    && item.contextId === mapping.contextId;
  const first = before.comparableItems.filter(matches);
  const second = after.comparableItems.filter(matches);
  const a = first[0];
  const b = second[0];
  return first.length === 1 && second.length === 1 && validItem(a) && validItem(b)
    && a.prompt === b.prompt && a.choices.length === b.choices.length
    && a.choices.every((choice, index) =>
      choice.id === b.choices[index].id && choice.label === b.choices[index].label
      && choice.rank === b.choices[index].rank);
}

export function checkCourseSurveyCoverage(input: CoverageInput): Readonly<{
  ok: boolean;
  revision: string;
  publishedCount: number;
  issues: readonly Issue[];
}> {
  const { catalog, currentSurveys, mappings } = input;
  const issues: Issue[] = [];
  if (!catalog.complete || !catalog.revision.trim()) issues.push({ code: "catalog-incomplete" });
  const published = catalog.courses.filter(course => course.status === "published");
  if (published.length === 0 || published.length !== catalog.expectedPublishedCount) {
    issues.push({ code: "catalog-count-mismatch" });
  }
  const seenCourses = new Set<string>();
  const duplicatedCourses = new Set<string>();
  for (const { slug } of catalog.courses) {
    if (!slug.trim() || slug !== slug.trim()) issues.push({ code: "invalid-course", courseSlug: slug });
    if (seenCourses.has(slug)) duplicatedCourses.add(slug);
    seenCourses.add(slug);
  }
  for (const slug of duplicatedCourses) issues.push({ code: "duplicate-course", courseSlug: slug });

  const surveys = new Map<string, CurrentSurvey>();
  const duplicateSurveys = new Set<string>();
  for (const survey of currentSurveys) {
    if (!survey.id.trim() || !Number.isSafeInteger(survey.version) || survey.version <= 0) {
      issues.push({ code: "invalid-current-survey", surveyId: survey.id });
      continue;
    }
    if (surveys.has(survey.id)) duplicateSurveys.add(survey.id);
    surveys.set(survey.id, survey);
  }
  for (const id of duplicateSurveys) issues.push({ code: "duplicate-current-survey", surveyId: id });

  const byCourse = new Map<string, Mapping[]>();
  for (const mapping of mappings) {
    const existing = byCourse.get(mapping.courseSlug);
    if (existing) existing.push(mapping);
    else byCourse.set(mapping.courseSlug, [mapping]);
  }
  const publishedSlugs = new Set(published.map(course => course.slug));
  for (const [slug, rows] of byCourse) {
    if (input.catalog.complete && !seenCourses.has(slug)) {
      issues.push({ code: "unknown-mapped-course", courseSlug: slug });
    }
    else if (rows.length > 1 && !publishedSlugs.has(slug)) {
      issues.push({ code: "duplicate-mapping", courseSlug: slug });
    }
  }

  const resolve = (ref: SurveyRef, phase: CurrentSurvey["phase"]) => {
    const current = surveys.get(ref.id);
    return !duplicateSurveys.has(ref.id) && current?.phase === phase
      && current.version === ref.version ? current : undefined;
  };

  for (const { slug } of published) {
    const courseMappings = byCourse.get(slug) ?? [];
    if (courseMappings.length !== 1) {
      issues.push({ code: courseMappings.length === 0 ? "missing-mapping" : "duplicate-mapping", courseSlug: slug });
      continue;
    }
    const { before, after, outcomes } = courseMappings[0];
    const baseline = resolve(before, "before");
    const followUp = resolve(after, "after");
    if (!baseline) issues.push({ code: "invalid-before", courseSlug: slug });
    if (!followUp) issues.push({ code: "invalid-after", courseSlug: slug });
    if (outcomes.kind === "gain" && (!baseline || !followUp || !matchItem(outcomes, baseline, followUp))) {
      issues.push({ code: "invalid-gain-pair", courseSlug: slug });
    }
  }
  return { ok: issues.length === 0, revision: catalog.revision, publishedCount: published.length, issues };
}
