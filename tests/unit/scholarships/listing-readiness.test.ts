import { describe, expect, it } from "vitest";
import { scholarshipListingReadiness as readiness } from "@/lib/scholarships/listing-readiness";

const listing = { deadline: "2027-03-14", externalUrl: "https://sponsor.example.invalid/award", eligibility: ["Fictional district seniors"] };
const date = (value: string) => Date.parse(value);
describe("scholarship date-only listing safety", () => {
  it("allows planning before the earliest possible sponsor calendar day, without declaring eligibility", () => {
    expect(readiness(listing, date("2027-03-13T09:59:59.999Z"))).toEqual({label:"Listed deadline 2027-03-14",canStart:true});
  });
  it("does not assume a close time while anywhere could still be on the date", () => {
    for (const instant of ["2027-03-13T10:00:00Z","2027-03-14T23:59:00-07:00","2027-03-15T11:59:59.999Z"]) {
      expect(readiness(listing,date(instant))).toEqual({label:"Confirm the cutoff with the sponsor",canStart:false});
    }
  });
  it("marks an elapsed date only after the last possible sponsor day ends", () => {
    expect(readiness(listing,date("2027-03-15T12:00:00Z"))).toEqual({label:"Listed deadline has passed",canStart:false});
  });
  it("does not invent a deadline from missing, malformed, invalid, or timed legacy inputs", () => {
    for (const deadline of [null,"2027-02-29","2027-02-31","2027-03-14T23:59:00Z","2027-3-14"]) {
      expect(readiness({...listing,deadline},0)).toEqual({label:"Deadline not confirmed",canStart:false});
    }
  });
  it("does not treat missing sponsor or criteria as actionable", () => {
    for (const incomplete of [{externalUrl:null},{externalUrl:"not a URL"},{externalUrl:"http://example.invalid"},{eligibility:[]},{eligibility:[" "]}]) {
      expect(readiness({...listing,...incomplete},0)).toEqual({label:"Sponsor details need confirmation",canStart:false});
    }
  });
});
