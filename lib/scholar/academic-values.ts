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
