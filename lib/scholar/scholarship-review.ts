import { scholarshipListingReadiness, scholarshipSource } from "@/lib/scholarships/listing-readiness";

export type Listing = {
  id: string;
  organization_name: string;
  title: string;
  opportunity_type: string;
  description: string;
  external_url: string | null;
  deadline: string | null;
  compensation_summary: string | null;
  eligibility: string[];
  requirements: string[];
  tags: string[];
  published_at: string | null;
  renewal?: string | null;
};

export type Answer = "yes" | "no" | "unknown";

export function criteria(item: Listing) {
  return Array.isArray(item.eligibility)
    ? Array.from(new Set(item.eligibility.filter(v => typeof v === "string").map(v => v.trim()).filter(Boolean)))
    : [];
}

export function assess(rules: string[], answers: readonly Answer[]) {
  if (rules.some((_, i) => answers[i] === "no")) return "A required condition is unmet";
  if (!rules.length || rules.some((_, i) => answers[i] !== "yes")) return "Check eligibility with the sponsor";
  return "Self-check complete. The sponsor decides eligibility.";
}

export function reviewListing(item: Listing, now: number) {
  const source = scholarshipSource(item.external_url);
  const readiness = scholarshipListingReadiness({
    deadline:item.deadline, externalUrl:item.external_url, eligibility:criteria(item),
  },now);
  // A calendar date alone cannot establish an exact sponsor cutoff.
  const date = item.deadline ?? "";
  const midnight = Date.parse(date + "T00:00:00Z");
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(midnight)
    && new Date(midnight).toISOString().slice(0, 10) === date;

  const published = Date.parse(item.published_at ?? "");
  const dated = Number.isFinite(published) && published <= now;
  const stale = dated && now - published >= 90 * 86_400_000;
  const missing = [
    !item.organization_name?.trim() && "sponsor",
    !source && "secure source link",
    !valid && "deadline",
    !item.compensation_summary?.trim() && "award",
    !criteria(item).length && "eligibility",
    !item.renewal?.trim() && "renewal terms",
    !dated && "publication date",
  ].filter((v): v is string => typeof v === "string");
  return {
    source, readiness, missing, stale,
    deadline: valid ? date : null,
    publication: dated ? new Date(published).toISOString().slice(0, 10) : null,
    status: stale ? "Recheck with sponsor" :
      missing.length ? "Details incomplete" : "Published within 90 days",
  };
}
