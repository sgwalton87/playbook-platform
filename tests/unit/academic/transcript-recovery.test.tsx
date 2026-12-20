import React from "react";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import TranscriptPage from "@/app/transcript/page";

import { type Section } from "@/lib/playbook-record/print";

const state=vi.hoisted(()=>({fail:"",activities:[] as Record<string, unknown>[],credentials:[] as Record<string, unknown>[],pdfInput:[] as Section[],router:{replace:vi.fn()}}));
vi.mock("next/navigation",()=>({useRouter:()=>state.router,usePathname:()=>"/transcript"}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{
  auth:{getUser:async()=>({data:{user:{id:"owner"}}})},
  rpc:async()=>state.fail==="learning_credentials"?{data:null,error:{message:"private failure"}}:{data:state.credentials},
  from(table:string) {
    const read=()=>table===state.fail ? {data:null,error:{message:"private failure"}} :
      {data:table==="profiles"?{id:"owner"}:table==="student_activities"?state.activities:[],error:null};
    const q={select:()=>q,eq:()=>q,single:read,order:()=>q,limit:read,...read()};
    return q;
  }
}}));
vi.mock("@/components/transcript/TranscriptUploadCard",()=>({default:({onParsed}:{onParsed:()=>void})=>
  <button onClick={onParsed}>Upload fixture</button>}));
vi.mock("@/components/playbook-record/SectionPdf", () => ({
  default: ({label, transcript}: {label: string; transcript?: {title: string; lines: string[]}[]}) => (
    <aside aria-label={label} data-capture={(() => { state.pdfInput = transcript ?? []; return "captured"; })()}>
      {transcript?.filter(section => ["Activities","Credentials"].includes(section.title)).flatMap(section => section.lines.map(line => <p key={line}>{line}</p>))}
    </aside>
  ),
}));
afterEach(()=>{state.fail="";state.activities=[];state.credentials=[];state.pdfInput=[];cleanup()});
it.each(["profiles","ag_progress","learning_credentials","student_activities"])("never prints a partial record when %s fails",async table=>{
  state.fail=table;
  render(<TranscriptPage/>);
  expect((await screen.findByRole("alert")).textContent).not.toContain("private failure");
  expect(screen.queryByText(/Preview transcript/)).toBeNull();
  expect(screen.queryByText("A–G requirements")).toBeNull();
  state.fail="";
  fireEvent.click(screen.getByText("Retry loading transcript"));
  expect(await screen.findByText("A–G requirements")).toBeTruthy();
});
it("preserves upload confirmation and hides stale totals after a failed refresh",async()=>{
  render(<TranscriptPage/>);
  const upload=await screen.findByText("Upload fixture");
  state.fail="ag_progress";
  fireEvent.click(upload);
  await screen.findByRole("alert");
  expect(screen.getByText("Upload fixture")).toBe(upload);
  expect(screen.queryByText("A–G requirements")).toBeNull();
});

it("keeps missing activity hours separate from a reported zero in the table and PDF preview", async () => {
  state.activities = [
    {id: "unknown", activity_name: "Hours pending", total_hours: null},
    {id: "zero", activity_name: "Reported zero", total_hours: 0},
    {id: "fraction", activity_name: "Legacy activity", hours: "12.5"},
  ];
  render(<TranscriptPage/>);

  const activities = within(await screen.findByRole("region", {name: "Activities"}));
  for (const [name, hours] of [["Hours pending", "—"], ["Reported zero", "0"], ["Legacy activity", "12.5"]]) {
    const row = within(activities.getByRole("row", {name: new RegExp(name)}));
    const hoursCell = row.getAllByRole("cell").find(cell => cell.getAttribute("data-label") === "Hours");
    expect(hoursCell?.textContent).toBe(hours);
  }

  const preview = within(screen.getByRole("complementary", {name: "Preview transcript"}));
  expect(preview.getByText(/Hours pending.*Hours not reported/)).toBeTruthy();
  expect(preview.getByText(/Reported zero.*0 hours/)).toBeTruthy();
  expect(preview.getByText(/Legacy activity.*12\.5 hours/)).toBeTruthy();
});

it("labels the PDF credential statuses as a dated Record snapshot, not verification", async () => {
  state.credentials = [
    {id:"active",credential_name:"Example active",standing:"active",standing_version:0,standing_since:"2026-12-11T09:00:00Z"},
    {id:"withdrawn",credential_name:"Example withdrawn",standing:"withdrawn",standing_version:1,standing_since:"2026-12-12T09:00:00Z"},
  ];
  render(<TranscriptPage/>);
  const preview = within(await screen.findByRole("complementary", {name:"Preview transcript"}));
  expect(preview.getByText(/Record loaded at \d{4}-\d{2}-\d{2}.*does not verify current standing/)).toBeTruthy();
  expect(preview.getByText(/Example active.*Active at load/)).toBeTruthy();
  expect(preview.getByText(/Example withdrawn.*Withdrawn at load/)).toBeTruthy();
  expect(preview.queryByText(/Active at export/)).toBeNull();
});


it("renders a stale transcript as a dated load snapshot even if its fictional source changes", async () => {
  state.credentials = [
    {id:"active",credential_name:"Practice",standing:"active",issued_at:"2026-12-17",standing_version:0,standing_since:"2026-12-17T09:00:00Z"},
    {id:"sibling",credential_name:"Practice",standing:"active",issued_at:"2026-12-18",standing_version:0,standing_since:"2026-12-18T09:00:00Z"},
  ];
  render(<TranscriptPage/>);
  const preview = within(await screen.findByRole("complementary", {name:"Preview transcript"}));
  const label=preview.getByText(/Record loaded at.*does not verify current standing/).textContent;
  const previous=state.pdfInput;
  state.credentials=state.credentials.map(row=>row.id==="active"?{...row,standing:"withdrawn",standing_version:1}:row);
  const snapshot = previous.find(section => section.title === "Credentials");
  expect(snapshot?.keepHeadingWithFirstLine).toBe(true);
  expect(snapshot?.lines[0]).toBe(label);
  expect(snapshot?.lines.filter(line => line.includes("Active at load"))).toHaveLength(2);
  expect(snapshot?.lines.join(" ")).not.toMatch(/Active at export|Withdrawn at load/);
});
