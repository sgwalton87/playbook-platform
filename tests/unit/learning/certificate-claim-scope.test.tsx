import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import CertificatesPage from "@/app/certificates/page";

const fixture = vi.hoisted(() => ({
  replace: vi.fn(),
  credentials: vi.fn(),
  scopedTo: vi.fn(),
}));
vi.mock("next/navigation", () => { const router={replace:fixture.replace}; return { useRouter: () => router, usePathname: () => "/certificates" }; });
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    auth: { getUser: async () => ({data:{user:{id:"fictional-owner"}}}) },
    rpc: (_:string,args:{p_expected_owner:string}) => {
    fixture.scopedTo("user_id",args.p_expected_owner);
    return fixture.credentials();
  },
  from: () => ({ select: () => ({ in: () => ({ order: async () => ({data:[],error:null}) }) }) }),
  },
}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

it("labels platform completions without independent verification and preserves same-title records", async () => {
  fixture.credentials.mockResolvedValue({data:[
    {id:"one",credential_name:"Workshop",course_slug:"budget",issued_at:"2026-12-12",completed_modules:2,standing:"active",standing_version:0,standing_since:"2026-12-12"},
    {id:"two",credential_name:"Workshop",course_slug:"saving",issued_at:"2026-12-13",standing:"withdrawn",standing_version:1,standing_since:"2026-12-14"},
  ],error:null});
  render(<CertificatesPage/>);
  await screen.findByText(/2 required modules recorded\./);
  expect(screen.getAllByRole("heading",{name:"Workshop"})).toHaveLength(2);
  expect(screen.getAllByText("Playbook course completion")).toHaveLength(2);
  expect(screen.queryByText("Verified completion")).toBeNull();
  expect(screen.getByText("Withdrawn")).toBeTruthy();
  expect(screen.getByText(/Module count not available\./)).toBeTruthy();
  expect(screen.getAllByRole("link",{name:"Review evidence"}).map(x=>x.getAttribute("href"))).toEqual(["/courses/saving","/courses/budget"]);
  expect(fixture.scopedTo).toHaveBeenCalledWith("user_id","fictional-owner");
});

it("does not disclose a provider failure or represent unavailable data as an empty wallet", async () => {
  fixture.credentials.mockResolvedValue({data:null,error:new Error("Synthetic private provider detail")});
  render(<CertificatesPage/>);
  expect((await screen.findByRole("alert")).textContent).toBe("Certificates could not be loaded. Refresh and try again.");
  expect(screen.queryByText("Synthetic private provider detail")).toBeNull();
  expect(screen.queryByRole("heading",{name:"Your first credential is still ahead"})).toBeNull();
});

it("keeps a course completion when its issue date is unavailable", async () => {
  fixture.credentials.mockResolvedValue({data:[
    {id:"one",credential_name:"Fictional workshop",course_slug:"fictional",
      issued_at:"not a recorded date",completed_modules:2,standing:"active",
      standing_version:0,standing_since:"2026-12-12"},
  ],error:null});
  render(<CertificatesPage/>);
  await screen.findByRole("heading",{name:"Fictional workshop"});
  expect(screen.getByText(/Issue date not available/)).toBeTruthy();
  expect(screen.queryByText(/Invalid Date/)).toBeNull();
  expect(screen.getByText("Playbook course completion")).toBeTruthy();
});
