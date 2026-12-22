import { expect, it } from "vitest";
import { snapshotCareerPlan } from "@/components/journey/careerPlan";

it("pins evidence to the original plan after edits, even when the path name stays identical",()=>{
  const fields=["Custom studio","Practice","Original requirement","Visit"];
  const first=snapshotCareerPlan(fields,1);
  fields[2]="Updated requirement";
  const second=snapshotCareerPlan(fields,2);
  expect(Object.isFrozen(first)).toBe(true);
  expect(first.evidence).toBe("Original requirement");
  expect(second).toEqual({revision:2,path:"Custom studio",motivation:"Practice",evidence:"Updated requirement",firstStep:"Visit"});
});
it("keeps unsupported credentials out of custom drafts and rejects malformed versions",()=>{
  expect(snapshotCareerPlan(["Nurse","","",""],1)).toEqual({revision:1,path:"Nurse",motivation:"",evidence:"",firstStep:""});
  expect(()=>snapshotCareerPlan(["Nurse","","","", "credential"],1)).toThrow();
  expect(()=>snapshotCareerPlan(["Nurse","","",""],0)).toThrow();
});
