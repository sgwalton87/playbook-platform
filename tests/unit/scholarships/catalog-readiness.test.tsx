import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ScholarshipsPage from "@/app/scholarships/page";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("shows sponsor links but not a start action for elapsed or incomplete listings", async () => {
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2027-03-16T00:00:00Z"));
  const row = { opportunity_type:"scholarship", organization_name:"Fictional Sponsor", description:"Synthetic school award", eligibility:["Eligible grades are listed"], requirements:[], tags:[], external_url:"https://sponsor.example.invalid/info" };
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json({opportunities:[
    {...row,id:"old",title:"Elapsed award",deadline:"2027-03-14"},
    {...row,id:"unknown",title:"Unknown deadline award",deadline:null},
    {...row,id:"criteria",title:"Missing criteria award",deadline:"2027-03-23",eligibility:[]},
    {...row,id:"future",title:"Future award",deadline:"2027-03-23"},
  ]})));
  render(<ScholarshipsPage/>);
  await screen.findByText("Listed deadline has passed");
  expect(screen.getByText("Deadline not confirmed")).toBeTruthy();
  expect(screen.getByText("Sponsor details need confirmation")).toBeTruthy();
  const links=screen.getAllByRole("link",{name:/Start Application Workspace/});
  expect(links).toHaveLength(1);
  expect(links[0].getAttribute("href")).toContain("opportunityId=future");
  expect(screen.getAllByRole("link",{name:/Official listing/})).toHaveLength(4);
});
