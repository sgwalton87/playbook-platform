import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import CurrentEvidence from "@/components/playbook-record/CurrentEvidence";
import { GET } from "@/app/api/record/evidence/route";
const session=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabase/server",()=>({requireUser:session}));
afterEach(()=>vi.unstubAllGlobals());

it("drops the last decision on retry and hides stale results on failure",async()=>{
  const read=vi.fn().mockResolvedValueOnce(Response.json({items:[{title:"Award",issuedAt:"2026-01-01"}]}))
    .mockResolvedValueOnce(Response.json({items:[]})).mockRejectedValueOnce(new Error());
  vi.stubGlobal("fetch",read);
  render(<CurrentEvidence owner="owner" achievement="id" title="Service"/>);
  const check=()=>fireEvent.click(screen.getByRole("button",{name:"Check evidence for Service"}));
  check();await screen.findByText(/Award/);
  check();expect(screen.queryByText(/Award/)).toBeNull();
  await screen.findByText(/No current issuer/);
  check();await screen.findByText(/Could not confirm/);
  expect(read.mock.calls[2][1].cache).toBe("no-store");
});

it("discards a displayed result when selecting another achievement with the same title",async()=>{
  const read=vi.fn()
    .mockResolvedValueOnce(Response.json({items:[{title:"School service award",issuedAt:"2026-01-01"}]}))
    .mockResolvedValueOnce(Response.json({items:[{title:"Neighborhood service award",issuedAt:"2026-02-01"}]}));
  vi.stubGlobal("fetch",read);
  const {rerender}=render(<CurrentEvidence owner="owner" achievement="school" title="Service"/>);
  fireEvent.click(screen.getByRole("button",{name:"Check evidence for Service"}));
  await screen.findByText(/School service award/);
  rerender(<CurrentEvidence owner="owner" achievement="neighborhood" title="Service"/>);
  expect(screen.queryByText(/School service award/)).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Check evidence for Service"}));
  expect(await screen.findByText(/Neighborhood service award/)).toBeTruthy();
  expect(read.mock.calls.map(([url]) => url)).toEqual([
    "/api/record/evidence?achievement=school",
    "/api/record/evidence?achievement=neighborhood",
  ]);
});

it("checks identity on every request and strips private issuer fields",async()=>{
  const id=crypto.randomUUID();
  const get=(owner:string)=>GET(new Request("https://example.org/api/record/evidence?achievement="+id,
    {headers:{"x-record-owner":owner}}));
  session.mockResolvedValue({user:null});
  expect((await get(id)).status).toBe(401);
  const rpc=vi.fn().mockResolvedValue({data:[{title:"Art",issued_at:"2026-01-01",notes:"private"}]});
  const db={from:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),
    maybeSingle:vi.fn().mockResolvedValue({data:{role:"scholar",onboarding_completed:true}}),rpc};
  session.mockResolvedValue({user:{id},supabase:db});
  expect((await get("other")).status).toBe(403);
  const result=await get(id);
  expect(await result.json()).toEqual({items:[{title:"Art",issuedAt:"2026-01-01"}],more:false});
  db.maybeSingle.mockResolvedValue({data:{role:"mentor",onboarding_completed:true}});
  expect((await get(id)).status).toBe(403);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("withholds evidence when permission changes while the lookup is running", async () => {
  const id=crypto.randomUUID();
  const db={from:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),
    maybeSingle:vi.fn().mockResolvedValueOnce({data:{role:"scholar",onboarding_completed:true}})
      .mockResolvedValueOnce({data:{role:"scholar",onboarding_completed:false}}),
    rpc:vi.fn().mockResolvedValue({data:[{title:"Withheld",issued_at:"2026-01-01"}]})};
  session.mockResolvedValue({user:{id},supabase:db});
  const response=await GET(new Request("https://example.org/api/record/evidence?achievement="+id,
    {headers:{"x-record-owner":id}}));
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({});
  expect(response.headers.get("cache-control")).toBe("private, no-store");
});
