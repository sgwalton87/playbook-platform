import { getPermissionsForRelationship, type RelationshipKind } from "@/lib/permissions/rolePermissions";
export type RelationshipType =
  | "mother"
  | "father"
  | "guardian"
  | "grandparent"
  | "teacher"
  | "counselor"
  | "coach"
  | "mentor"
  | "employer"
  | "university_recruiter"
  | "district_admin";

export function createRelationship(input: {
  scholarId: string;
  personName: string;
  relationship: RelationshipType;
}) {
  return {
    id: `${input.scholarId}-${input.relationship}-${input.personName.toLowerCase().replaceAll(" ", "-")}`,
    ...input,
    permissions: inferPermissions(input.relationship),
  };
}

// A relationship label cannot certify an issuer or activate an institutional scope.
function inferPermissions(type: RelationshipType) {
  const kinds:Record<RelationshipType,RelationshipKind|null> = {
    mother:"parent_guardian",father:"parent_guardian",guardian:"parent_guardian",grandparent:null,
    teacher:"educator",counselor:"counselor",coach:"coach",mentor:"mentor",
    employer:"employer_partner",university_recruiter:"college_recruiter",district_admin:"district_admin",
  };
  const kind = kinds[type];
  return kind ? getPermissionsForRelationship(kind) : [];
}
