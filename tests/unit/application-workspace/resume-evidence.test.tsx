import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import ResumeEvidence from "@/components/playbook-record/ResumeEvidence";
import { evidenceRows, proposal, restoreOrder } from "@/lib/playbook-record/resume-draft";

const pdf = vi.hoisted(()=>vi.fn(async(title:string,sections:{lines:string[]}[])=>new Blob([title,JSON.stringify(sections)])));
vi.mock("@/lib/playbook-record/print",()=>({makePdf:pdf}));
vi.mock("@/lib/playbook-record/preview",()=>({previewFile:()=>vi.fn()}));
const data = {
  version:1,
  achievements:[
    {sourceId:"a",title:"Mentor",savedAt:"2026-04-12",description:"Private note 4444"},
    {sourceId:"b",title:"Mentor",savedAt:"2026-08-19"},
  ],
  credentials:[{sourceId:"a",name:"Budgeting",issuer:"Playbook Learning",verification:"current",outcome:"completed",courseSlug:"budget",issuedAt:"2026-10-12T05:00:00Z"}],
};
const click = (name:string)=>fireEvent.click(screen.getByRole("button",{name}));
async function load() {
  click("Load current evidence");
  return screen.findAllByRole("checkbox");
}
afterEach(()=>{pdf.mockClear();cleanup(); vi.unstubAllGlobals();sessionStorage.clear();});

it("keeps same-title items and cross-type IDs distinct and rejects ambiguous or stale sources",()=>{
  const rows=evidenceRows(data);
  expect(rows.map(r=>r.key)).toEqual(["achievements/a","achievements/b","credentials/a"]);
  expect(rows.map(r=>r.date)).toEqual(["2026-04-12","2026-08-19","2026-10-12"]);
  expect(restoreOrder(rows,["credentials/a","unknown","credentials/a"])).toEqual(["credentials/a"]);
  expect(()=>evidenceRows({...data,credentials:[...data.credentials,...data.credentials]})).toThrow();
  expect(evidenceRows({...data,credentials:[{sourceId:"a",name:"Unconfirmed"}]})).toHaveLength(2);
  expect(proposal(rows[0])).toBeNull();
  expect(proposal({...rows[2],title:"Saved 99%"})).toBeNull();
  expect(JSON.stringify(rows)).not.toContain("4444");
});

it("restores only selected IDs and order for the same owner and keeps hidden rows out of PDF input",async()=>{
  const fetcher=vi.fn(async()=>Response.json(data));
  vi.stubGlobal("fetch",fetcher);
  const root=render(<ResumeEvidence owner="one"/>);
  const choices=await load();
  fireEvent.click(choices[0]);fireEvent.click(choices[2]);
  click("Move item 2 up");click("Save selection");
  expect(sessionStorage.getItem("playbook:resume-order:v1:one")).toBe('["credentials/a","achievements/a"]');
  root.unmount();
  const second=render(<ResumeEvidence owner="one"/>);
  const restored=await load();
  expect(screen.getAllByRole("listitem")[0].textContent).toContain("Budgeting");
  fireEvent.click(restored[0]);
  click("Recheck and preview PDF");
  await waitFor(()=>expect(pdf).toHaveBeenCalledOnce());
  const output=pdf.mock.calls[0][1][0].lines.join("\n");
  expect(output).toContain("Budgeting");
  expect(output).not.toContain("Mentor");
  expect(fetcher).toHaveBeenLastCalledWith("/api/record/export",expect.objectContaining({
    cache:"no-store",headers:{"x-record-owner":"one","x-record-purpose":"resume"},
  }));
  second.unmount();
  render(<ResumeEvidence owner="two"/>);
  await load();
  expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  expect(data.achievements).toHaveLength(2);
});

it("supports rejection and undo, and drops a withdrawn completion before preview",async()=>{
  const fetcher=vi.fn().mockResolvedValueOnce(Response.json(data))
    .mockResolvedValueOnce(Response.json({...data,credentials:[]}));
  vi.stubGlobal("fetch",fetcher);
  render(<ResumeEvidence owner="one"/>);
  fireEvent.click((await load())[2]);
  click("Suggest wording");click("Reject wording");
  expect(screen.queryByText(/I completed/)).toBeNull();
  click("Suggest wording");click("Use wording");
  expect(screen.getByText(/I completed/).textContent).toContain("2026-10-12");
  click("Restore original");
  expect(screen.queryByText(/I completed/)).toBeNull();
  click("Recheck and preview PDF");
  await screen.findByText(/Evidence changed/);
  expect(pdf).not.toHaveBeenCalled();
  expect(screen.queryByText(/Budgeting/)).toBeNull();
});

it("clears stale selections when a fresh owner check fails",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(Response.json(data))
    .mockResolvedValueOnce(new Response(null,{status:403})));
  render(<ResumeEvidence owner="one"/>);
  fireEvent.click((await load())[0]);
  click("Recheck and preview PDF");
  await waitFor(()=>expect(screen.getByRole("status").textContent).toContain("Unable to confirm"));
  expect(screen.queryAllByRole("checkbox")).toHaveLength(0);
  expect(pdf).not.toHaveBeenCalled();
});

it("pauses preview if only the selected credential's source course changed",async()=>{
  const snapshot=(courseSlug:string)=>Response.json({...data,credentials:[
    {...data.credentials[0],courseSlug},
    {...data.credentials[0],sourceId:"b",courseSlug:"second-course"},
  ]});
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(snapshot("first-course"))
    .mockResolvedValueOnce(snapshot("replacement-course")));
  render(<ResumeEvidence owner="one"/>);
  await load();
  expect(screen.getByRole("checkbox",{name:/second-course/})).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox",{name:/first-course/}));
  click("Recheck and preview PDF");
  await screen.findByText(/Evidence changed/);
  expect(screen.getByRole("checkbox",{name:/replacement-course/})).toBeTruthy();
  expect(pdf).not.toHaveBeenCalled();
});

it("drops unverifiable completions and preserves the issuer and distinct source on the draft",async()=>{
  for(const change of [{issuer:"Self"},{verification:"expired"},{outcome:"pending"},{courseSlug:null}]){
    expect(evidenceRows({...data,credentials:[{...data.credentials[0],...change}]})).toHaveLength(2);
  }
  const next={...data,credentials:[{...data.credentials[0],issuedAt:"2026-10-12T05:30:00Z"}]};
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(Response.json(data)).mockResolvedValueOnce(Response.json(next)));
  render(<ResumeEvidence owner="one"/>);
  fireEvent.click((await load())[2]);
  expect(screen.getByRole("listitem").textContent).toContain("Playbook Learning · Course budget");
  click("Recheck and preview PDF");
  await screen.findByText(/Evidence changed/);
  expect(pdf).not.toHaveBeenCalled();
});

it("keeps the selected evidence and accepted wording after a PDF rendering error",async()=>{
  vi.stubGlobal("fetch",vi.fn(async()=>Response.json(data)));
  pdf.mockRejectedValueOnce(new Error("PDF unavailable"));
  render(<ResumeEvidence owner="one"/>);
  fireEvent.click((await load())[2]);
  click("Suggest wording");click("Use wording");
  click("Recheck and preview PDF");
  await screen.findByText(/Your selection is still here/);
  expect(screen.getByText(/I completed/).textContent).toContain("Budgeting");
  click("Recheck and preview PDF");
  await waitFor(()=>expect(pdf).toHaveBeenCalledTimes(2));
});
