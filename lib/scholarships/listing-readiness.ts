// The Marketplace stores a calendar date, not an instant or a sponsor time zone.
// UTC+14 starts a civil day first; UTC-12 finishes it last.
const hour = 60 * 60 * 1000;

export function scholarshipListingReadiness(input: {
  deadline: string | null;
  externalUrl: string | null;
  eligibility: readonly string[] | null;
}, now: number) {
  const date = input.deadline;
  const start = date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date + "T00:00:00Z") : NaN;
  if (!Number.isFinite(start) || new Date(start).toISOString().slice(0, 10) !== date) {
    return { label: "Deadline not confirmed", canStart: false };
  }
  if (now >= start + 36 * hour) return { label: "Listed deadline has passed", canStart: false };
  if (now >= start - 14 * hour) return { label: "Confirm the cutoff with the sponsor", canStart: false };
  const sponsorListed = scholarshipSource(input.externalUrl) !== null;
  const criteriaListed = input.eligibility?.some(value => typeof value === "string" && value.trim().length > 0);
  if (!sponsorListed || !criteriaListed || !Number.isFinite(now)) {
    return { label: "Sponsor details need confirmation", canStart: false };
  }
  return { label: "Listed deadline " + date, canStart: true };
}

export function scholarshipSource(value: string | null): string | null {
  try {
    const sponsor = value ? new URL(value) : null;
    return sponsor?.protocol === "https:" && !sponsor.username && !sponsor.password ? sponsor.href : null;
  } catch {
    return null;
  }
}
