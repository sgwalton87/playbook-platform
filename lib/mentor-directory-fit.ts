export const mentorGoals = {
  academic_planning: "Academic planning",
  career_exploration: "Career exploration",
  application_preparation: "Application preparation",
} as const;

export const mentorModalities = {
  virtual: "Virtual",
  in_person: "In person",
} as const;

export type MentorGoal = keyof typeof mentorGoals;
export type MentorModality = keyof typeof mentorModalities;

export function isMentorGoal(value: unknown): value is MentorGoal {
  return typeof value === "string" && Object.hasOwn(mentorGoals, value);
}

export function isMentorModality(value: unknown): value is MentorModality {
  return typeof value === "string" && Object.hasOwn(mentorModalities, value);
}
