import type { LearnerRole } from "@/lib/auth/learner-authority";
import type { PlaybookRole } from "@/pbos/connector/contracts";

const roles = {
  scholar: "SCHOLAR",
  "scholar-athlete": "SCHOLAR_ATHLETE",
  "transition-youth": "TRANSITION_YOUTH",
} as const satisfies Record<LearnerRole, PlaybookRole>;

export type PbosLearnerRole = (typeof roles)[LearnerRole];

export function pbosRoleForLearner(role: LearnerRole): PbosLearnerRole {
  if (!Object.hasOwn(roles, role)) throw new Error("Learner authority required.");
  return roles[role];
}
