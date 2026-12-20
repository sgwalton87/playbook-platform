export const recordPublicationFields = {
  display_name: "Display name",
  sport: "Sport",
  position: "Position",
  service_title: "Service activity",
  service_hours: "Service hours",
  leadership_title: "Leadership",
  skill_label: "Skill",
  work_title: "Work role",
  project_title: "Project",
} as const;

export type RecordPublicationValue = {
  field: keyof typeof recordPublicationFields;
  value: string | number;
};
export type RecordPublicationOption = RecordPublicationValue & { key: string };

export function isRecordPublicationValue(input: unknown): input is RecordPublicationValue {
  if (!input || typeof input !== "object" || !("field" in input) || !("value" in input)) return false;
  if (typeof input.field !== "string" || !Object.hasOwn(recordPublicationFields, input.field)) return false;
  return input.field === "service_hours"
    ? typeof input.value === "number" && Number.isFinite(input.value) && input.value >= 0
    : typeof input.value === "string" && input.value.length > 0;
}

export function isRecordPublicationOption(input: unknown): input is RecordPublicationOption {
  return isRecordPublicationValue(input) && "key" in input && typeof input.key === "string";
}

const featuredFields = new Set<RecordPublicationValue["field"]>([
  "service_title", "service_hours", "leadership_title", "skill_label", "work_title", "project_title",
]);

type SharedRecordProvenance = {
  schemaVersion: "record-publication-provenance.v1";
  source: "reviewed-record-evidence" | null;
  sourceReviewedOn: string | null;
  generatedOn: string;
  engineVersion: string | null;
};

function isDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function isSharedRecordProvenance(value: unknown): value is SharedRecordProvenance {
  if (!value || typeof value !== "object") return false;
  const provenance = value as Partial<SharedRecordProvenance>;
  const hasSource = provenance.source === "reviewed-record-evidence" && isDay(provenance.sourceReviewedOn);
  const missingSource = provenance.source === null && provenance.sourceReviewedOn === null;
  return provenance.schemaVersion === "record-publication-provenance.v1" &&
    (hasSource || missingSource) &&
    isDay(provenance.generatedOn) &&
    (provenance.engineVersion === null ||
      (typeof provenance.engineVersion === "string" && /^[a-z][a-z0-9.-]{0,63}$/.test(provenance.engineVersion)));
}

export function sharedRecordProvenanceLabels(value: RecordPublicationValue): string[] {
  if (!featuredFields.has(value.field)) return [];
  const provenance = "provenance" in value ? value.provenance : null;
  if (!isSharedRecordProvenance(provenance)) return ["Source details unavailable"];

  return [
    provenance.sourceReviewedOn
      ? `Source: reviewed Record evidence, reviewed on ${provenance.sourceReviewedOn} (UTC)`
      : "Source details unavailable",
    `Published on ${provenance.generatedOn} (UTC)`,
    provenance.engineVersion ? `Publication engine: ${provenance.engineVersion}` : "Publication engine version unavailable",
  ];
}
