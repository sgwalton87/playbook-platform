import React from "react";
import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach, expect, it, vi} from "vitest";
import TranscriptPage from "@/app/transcript/page";

const state=vi.hoisted(()=>({fail:"",router:{replace:vi.fn()}}));
vi.mock("next/navigation",()=>({useRouter:()=>state.router,usePathname:()=>"/transcript"}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{
  auth:{getUser:async()=>({data:{user:{id:"owner"}}})},
  from(table:string) {
    const read=()=>table===state.fail ? {data:null,error:{message:"private failure"}} :
      {data:table==="profiles"?{id:"owner"}:[],error:null};
    const q={select:()=>q,eq:()=>q,single:read,order:read,...read()};
    return q;
  }
}}));
vi.mock("@/components/transcript/TranscriptUploadCard",()=>({default:({onParsed}:{onParsed:()=>void})=>
  <button onClick={onParsed}>Upload fixture</button>}));
afterEach(()=>{state.fail="";cleanup()});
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
