import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import OpportunityMarketplace from "@/components/opportunity-marketplace/OpportunityMarketplace";
import { hasJourneyConfiguration } from "@/lib/pbos/activation-config";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("requires each runtime setting and the specific approval", () => {
  const approval = "PBOS_OPPORTUNITY_JOURNEY_APPROVAL_ID";
  const keys = [approval,"PBOS_API_URL","PBOS_ORGANIZATION_ID","PBOS_CONNECTOR_ID","PBOS_CONNECTOR_KEY_ID","PBOS_CONNECTOR_SECRET_BASE64"];
  const env = Object.fromEntries(keys.map(key=>[key,"fixture"]));
  expect(hasJourneyConfiguration(approval,env)).toBe(true);
  for (const key of keys) expect(hasJourneyConfiguration(approval,{...env,[key]:" "})).toBe(false);
  expect(hasJourneyConfiguration("PBOS_APPLICATION_JOURNEY_APPROVAL_ID",env)).toBe(false);
});

it.each([200,503])("preserves published listings when guidance cannot update (%s)", async status => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ opportunities:[{id:"test",title:"Summer scholarship",opportunity_type:"scholarship",organization_name:"Test"}] }))
    .mockResolvedValueOnce(Response.json({writesAvailable:false,error:"PBOS_API_URL"},{status})));
  render(<OpportunityMarketplace />);
  await screen.findByText("Summer scholarship");
  await screen.findByText(/temporarily unavailable|guidance could not be loaded/);
  expect((screen.getByRole("button",{name:"Refresh my guidance"}) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByText(/PBOS_API_URL|Nothing in this view yet/)).toBeNull();
});
