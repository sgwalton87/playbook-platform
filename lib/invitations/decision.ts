import { PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";

const roles: Record<string, PlaybookRole> = {
  parent_guardian: "family", mentor: "mentor", educator: "educator",
  counselor: "high-school-counselor", coach: "coach", district_admin: "district",
  college_recruiter: "college-coach", college_admissions: "college-admissions",
  community_partner: "other", brand_partner: "brand-partner", employer_partner: "employer",
};

export function invitedRole(relationship:unknown):PlaybookRole | null {
  return typeof relationship==="string" && Object.hasOwn(roles,relationship) ? roles[relationship] : null;
}

export type Decision = "accepted" | "declined";

// Match the governed claim result. Relationship-only and pending are not record access.
export function confirmsDecision(decision:Decision, status:unknown, relationship:unknown,
  state:unknown, destination:unknown, validationId:unknown):boolean {
  if(status!==decision) return false;
  if(decision==="declined") return state==="declined";
  const role=invitedRole(relationship);
  if(!role || destination!==PLAYBOOK_ROLES[role].osRoute) return false;
  if(role==="mentor") return state==="pending_validation" && typeof validationId==="string" && !!validationId.trim();
  return state===(role==="family" ? "active" : "active_relationship_only");
}
