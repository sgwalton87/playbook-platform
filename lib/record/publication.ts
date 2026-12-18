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
