export function academicNumber(value: unknown): number | null {
  if (typeof value !== "number" && !(typeof value === "string" && /^\d+(\.\d+)?$/.test(value.trim()))) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

export function courseCredits(rows: unknown): number | null {
  if (!Array.isArray(rows) || !rows.length) return null;
  let total = 0;
  for (const row of rows) {
    const credits = academicNumber(row?.credits ?? row?.credit);
    if (credits === null) return null;
    total += credits;
  }
  return Number.isFinite(total) ? total : null;
}

// Older transcript imports have credit amounts but no completion fields.
// Keep that format while respecting explicit evidence that credit is not earned.
export function countsAsCompleted(course: unknown): boolean {
  if (!course || typeof course !== "object" || Array.isArray(course)) return false;
  const row = course as Record<string, unknown>;
  if (row.in_progress === true || row.completed === false || row.passed === false) return false;
  if (row.status != null && row.status !== "") {
    return typeof row.status === "string" && /^(completed?|passed|earned)$/i.test(row.status.trim());
  }
  return (row.completed == null || row.completed === true) && (row.passed == null || row.passed === true);
}

export function earnedCredits(rows: unknown): number | null {
  return Array.isArray(rows) ? courseCredits(rows.filter(countsAsCompleted)) : null;
}
