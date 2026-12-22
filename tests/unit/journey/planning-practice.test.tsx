import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import PlanningPractice, { CareerPay, wageFor, type WageRelease } from "@/components/journey/PlanningPractice";

afterEach(()=>{cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals();});

const fixture: WageRelease = {
  career:"Fixture",region:"Test region",source:"https://www.bls.gov/oes/fixture",
  asOf:"2026-01-01",reviewedUntil:"2026-07-01",annualMedianDollars:10,reviewed:true,
};
it("attaches the reviewed source, area and date to the matching occupation only",()=>{
  const now=Date.parse("2026-02-01");
  expect(wageFor(" fixture ",[fixture],now)).toEqual(fixture);
  expect(wageFor("Other",[fixture],now)).toBeUndefined();
  expect(wageFor("Fixture",[],now)).toBeUndefined();
});
it("withholds expired, missing, future, unapproved and malformed entries",()=>{
  for (const change of [{region:" "},{reviewed:false},{source:"https://www.bls.gov.example.invalid/oes/x"},
    {source:""},{annualMedianDollars:NaN},{asOf:"2026-02-30"},{asOf:"2026-05-02"},{reviewedUntil:"2026-05-01"}])
    expect(wageFor("Fixture",[{...fixture,...change}],Date.parse("2026-05-01"))).toBeUndefined();
});
it("keeps the rate fictional and recalculates without storage or network requests",()=>{
  const fetch = vi.fn();
  vi.stubGlobal("fetch",fetch);
  const write=vi.spyOn(Storage.prototype,"setItem");
  const view=render(<><CareerPay career="Coach"/><PlanningPractice/></>);
  expect(screen.getByText(/No current, reviewed/)).toBeTruthy();
  fireEvent.click(screen.getByText(/Practice with a fictional/));
  const [hours,cost]=screen.getAllByRole("slider");
  fireEvent.change(hours,{target:{value:"10"}});
  expect(screen.getByText(/Shortfall \$50/)).toBeTruthy();
  fireEvent.change(cost,{target:{value:"100"}});
  expect(screen.getByText(/Remaining \$50/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button",{name:"Reset example"}));
  expect(screen.getByText(/Gross pay \$300/)).toBeTruthy();
  view.unmount();
  expect(fetch).not.toHaveBeenCalled();
  expect(write).not.toHaveBeenCalled();
});
