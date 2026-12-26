export type GroupPurpose = "discovery" | "contact";
export type GroupChoice = {
  case_id: string; group_id: string; actor_kind: "scholar" | "guardian";
  discovery: boolean; contact: boolean; group_name: string | null; can_contact: boolean; authorized_until: string;
};

export function groupId(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
}

// Discovery and contact are separate votes. A vote alone never grants access.
export function currentGroupChoices(data: unknown, now = Date.now()): GroupChoice[] | null {
  if (!Array.isArray(data)) return null;
  const cases = new Set<string>();
  const choices: GroupChoice[] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") return null;
    const {case_id,group_id,actor_kind,discovery,contact,group_name,can_contact,authorized_until} = row;
    if (!groupId(case_id) || !groupId(group_id) || cases.has(case_id) ||
        !["scholar","guardian"].includes(actor_kind) ||
        typeof discovery !== "boolean" || typeof contact !== "boolean" || typeof can_contact !== "boolean" ||
        typeof authorized_until !== "string" || !/^\d{4}-\d\d-\d\dT.+(Z|[+-]\d\d:\d\d)$/.test(authorized_until) ||
        !Number.isFinite(Date.parse(authorized_until))) return null;
    cases.add(case_id);
    if (Date.parse(authorized_until) <= now) continue;
    if (group_name !== null && (typeof group_name !== "string" || !group_name.trim() ||
        actor_kind !== "scholar" || !discovery)) return null;
    if (can_contact && (!group_name || !contact)) return null;
    choices.push({case_id,group_id,actor_kind,discovery,contact,group_name,can_contact,authorized_until});
  }
  return choices;
}
