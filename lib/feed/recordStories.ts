import { isRecordPublicationValue, type RecordPublicationValue } from "@/lib/record/publication";

export const recordStoryAudiences = {
  only_me: "Only Me",
  friends: "Friends",
  public: "Public",
} as const;
export type RecordStoryAudience = keyof typeof recordStoryAudiences;

export type RecordStory = {
  id: string;
  audience: RecordStoryAudience;
  fields: RecordPublicationValue[];
  owned: boolean;
};

export type RecordStoryOption = RecordPublicationValue & { field_id: string; source_id: string };
export type RecordStoryPreview = Pick<RecordStory, "audience" | "fields"> & { confirmation: string };

function knownAudience(value: unknown): value is RecordStoryAudience {
  return typeof value === "string" && Object.hasOwn(recordStoryAudiences, value);
}

export function isRecordStoryOption(value: unknown): value is RecordStoryOption {
  return isRecordPublicationValue(value) && "field_id" in value && typeof value.field_id === "string"
    && "source_id" in value && typeof value.source_id === "string";
}

export function isRecordStory(value: unknown): value is RecordStory {
  return !!value && typeof value === "object" && "id" in value && typeof value.id === "string"
    && "audience" in value && knownAudience(value.audience) && "owned" in value && typeof value.owned === "boolean"
    && "fields" in value && Array.isArray(value.fields) && value.fields.every(isRecordPublicationValue);
}

export function isRecordStoryPreview(value: unknown): value is RecordStoryPreview {
  return !!value && typeof value === "object" && "confirmation" in value && typeof value.confirmation === "string"
    && "audience" in value && knownAudience(value.audience) && "fields" in value
    && Array.isArray(value.fields) && value.fields.every(isRecordPublicationValue);
}
