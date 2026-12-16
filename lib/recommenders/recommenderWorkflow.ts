export type RecommenderRequestStatus =
  | "draft"
  | "sent"
  | "viewed"
  | "in_progress"
  | "submitted"
  | "approved"
  | "revision_requested";

export const RECOMMENDER_ROLES = ["educator", "mentor", "coach", "family", "employer"] as const;
export type RecommenderRole = (typeof RECOMMENDER_ROLES)[number];

export function isRecommenderRole(value: unknown): value is RecommenderRole {
  return typeof value === "string" && (RECOMMENDER_ROLES as readonly string[]).includes(value);
}

export function buildRecommenderRequest(input: {
  scholarId: string;
  scholarName: string;
  recommenderName: string;
  recommenderEmail: string;
  recommenderRole: RecommenderRole;
  opportunityName: string;
  evidence: string[];
}) {
  return {
    id: `rec-${input.scholarId}-${input.recommenderEmail.toLowerCase().replace(/[^a-z0-9]/g, "-")}`,
    ...input,
    status: "draft" as RecommenderRequestStatus,
    createdAt: new Date().toISOString(),
  };
}

export function updateRecommenderRequestStatus(
  request: ReturnType<typeof buildRecommenderRequest>,
  status: RecommenderRequestStatus
) {
  return {
    ...request,
    status,
    updatedAt: new Date().toISOString(),
  };
}

export function buildRecommenderEmail(input: {
  recommenderName: string;
  scholarName: string;
  opportunityName: string;
  requestUrl: string;
}) {
  return {
    subject: `${input.scholarName} requested a recommendation letter`,
    text: `Hi ${input.recommenderName},

${input.scholarName} requested a recommendation letter for ${input.opportunityName}.

Review the opportunity and deadline before you decide. If you can help, use the private link to submit your letter.
${input.requestUrl}

A specific example of the scholar’s work helps readers understand their strengths. Please keep the link private and submit the letter in Playbook rather than by email.

- Playbook`,
  };
}
