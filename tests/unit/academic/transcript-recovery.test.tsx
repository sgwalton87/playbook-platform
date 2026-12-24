import React from "react";
import {cleanup, fireEvent, render, screen, within} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import TranscriptPage from "@/app/transcript/page";

const state=vi.hoisted(()=>({fail:"",activityLimit:100,failSecond:false,activities:[] as Record<string, unknown>[],router:{replace:vi.fn()}}));
vi.mock("next/navigation",()=>({useRouter:()=>state.router,usePathname:()=>"/transcript"}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{
  auth:{getUser:async()=>({data:{user:{id:"owner"}}})},
  from(table:string) {
    const read=()=>table===state.fail ? {data:null,error:{message:"private failure"}} :
      {data:table==="profiles"?{id:"owner"}:table==="student_activities"?state.activities:[],error:null};
    const q={select:()=>q,eq:()=>q,single:read,order:()=>q,range:(start:number)=>{
      const result=read();
      if(table==="student_activities" && start && state.failSecond) return {data:null,error:{code:"partial"}};
      if(!Array.isArray(result.data)) return result;
      return {...result,data:result.data.slice(start,start+state.activityLimit),count:result.data.length};
    },...read()};
    return q;
  }
}}));
vi.mock("@/components/transcript/TranscriptUploadCard",()=>({default:({onParsed}:{onParsed:()=>void})=>
  <button onClick={onParsed}>Upload fixture</button>}));
vi.mock("@react-pdf/renderer", () => ({
  Document:"article", Page:"section", View:"div", Text:({children}:React.PropsWithChildren) => <p>{children}</p>, Font:{register:vi.fn()},
  renderToBuffer:(doc:React.ReactElement) => doc,
}));
afterEach(()=>{state.fail="";state.activityLimit=100;state.failSecond=false;state.activities=[];cleanup()});
it.each(["profiles","ag_progress","learning_credentials","student_activities"])("never prints a partial record when %s fails",async table=>{
  state.fail=table;
  render(<TranscriptPage/>);
  expect((await screen.findByRole("alert")).textContent).not.toContain("private failure");
  expect(screen.queryByText("Save or print")).toBeNull();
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

  fireEvent.click(screen.getByText("Save or print"));
  const form = screen.getByRole("button", {name:/Open PDF to print or share/}).closest("form");
  expect(form?.getAttribute("action")).toBe("/api/record/transcript");
  expect(form?.getAttribute("method")).toBe("post");
  const { transcriptPdf } = await import("@/lib/scholar/transcriptPdf");
  const { buildScholarRecord } = await import("@/lib/scholar");
  const document = await transcriptPdf(buildScholarRecord({activities:state.activities}), []);
  const preview = within(render(document as unknown as React.ReactElement).container);
  expect(preview.getByText(/Hours pending.*Hours not reported/)).toBeTruthy();
  expect(preview.getByText(/Reported zero.*0 hours/)).toBeTruthy();
  expect(preview.getByText(/Legacy activity.*12\.5 hours/)).toBeTruthy();
});

it("shows later activity pages and refuses incomplete refreshes", async () => {
  state.activityLimit=1;
  state.activities=[{id:"a",activity_name:"First activity"},{id:"b",activity_name:"Later activity"}];
  state.failSecond=true;
  render(<TranscriptPage/>);
  await screen.findByRole("alert");
  expect(screen.queryByText("Save or print")).toBeNull();
  state.failSecond=false;
  fireEvent.click(screen.getByText("Retry loading transcript"));
  expect(await screen.findByText("Later activity")).toBeTruthy();
  expect(screen.getByText("First activity")).toBeTruthy();
});
