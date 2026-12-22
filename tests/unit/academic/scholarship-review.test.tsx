import { afterEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import ScholarshipReview from "@/components/ScholarshipReview";
import { assess, reviewListing, type Listing } from "@/lib/scholar/scholarship-review";

afterEach(cleanup);
const offer: Listing = {
  id: "a", title: "Art", description: "", organization_name: "Foundation",
  opportunity_type: "scholarship", tags: ["painting"], requirements: [],
  eligibility: ["Enrolled", "Resident"], compensation_summary: "Tuition",
  external_url: "https://example.org/art", renewal: "Once",
  deadline: "2027-01-01", published_at: "2026-12-17T12:00:00Z",
};
const now = Date.parse("2026-12-21T12:00:00Z");

it("applies the earliest possible deadline across offsets and hides a closed workspace", () => {
  const before = Date.parse("2026-12-31T01:59:59.999-08:00");
  const after = Date.parse("2026-12-31T19:00:00+09:00");
  expect(reviewListing(offer,before).readiness.canStart).toBe(true);
  expect(reviewListing(offer,after).readiness.canStart).toBe(false);
  render(<ScholarshipReview item={offer} now={after}>Start application</ScholarshipReview>);
  expect(screen.queryByText("Start application")).toBeNull();
});

it("flags incomplete, stale, malformed and future listings", () => {
  const incomplete = reviewListing({...offer, deadline:"2027-02-29", renewal:null, external_url:"javascript:void(0)"},now);
  expect(incomplete.source).toBeNull();
  expect(incomplete.missing).toEqual(["secure source link","deadline","renewal terms"]);
  expect(reviewListing({...offer,deadline:null},now).status).toBe("Details incomplete");
  expect(reviewListing({...offer,published_at:"2027-01-01"},now).publication).toBeNull();
  const boundary = Date.parse(offer.published_at!) + 90*86400000;
  const ongoing = {...offer,deadline:"2027-12-31"};
  expect(reviewListing(ongoing,boundary-1).stale).toBe(false);
  expect(reviewListing(ongoing,boundary).stale).toBe(true);
});

it("keeps fit and unanswered questions separate from a hard exclusion", () => {
  render(<ScholarshipReview item={offer} now={now}>Workspace</ScholarshipReview>);
  fireEvent.click(screen.getByText("Check eligibility"));
  fireEvent.change(screen.getByLabelText("Optional interest"),{target:{value:"painting"}});
  expect(screen.getByText(/Related topic found/)).toBeTruthy();
  const fields=screen.getAllByRole("combobox");
  fireEvent.change(fields[0],{target:{value:"yes"}});
  expect(screen.getByRole("status").textContent).toContain("Check eligibility");
  fireEvent.change(fields[1],{target:{value:"no"}});
  expect(screen.getByRole("status").textContent).toContain("unmet");
  fireEvent.change(fields[1],{target:{value:"yes"}});
  expect(screen.getByRole("status").textContent).toContain("sponsor decides");
  expect(assess([],[])).toContain("Check eligibility");
});
