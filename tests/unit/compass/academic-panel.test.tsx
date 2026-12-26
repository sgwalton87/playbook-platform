import {progressCourses} from "@/lib/compass/progress";
import {act, cleanup, fireEvent, render, screen, waitFor} from "@testing-library/react";
import {afterEach, beforeEach, expect, it, vi} from "vitest";
import Layout from "@/app/compass/layout";
import Page from "@/app/compass/page";

const api = vi.hoisted(()=>({
  getUser:vi.fn(), progress:vi.fn(), rpc:vi.fn(), summary:vi.fn(), change:vi.fn(),
}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{
  auth:{getUser:api.getUser,onAuthStateChange:(fn:typeof api.change)=>{
    api.change=fn;
    return {data:{subscription:{unsubscribe:vi.fn()}}};
  }},
  from:(name:string)=>{
    if(name!=="ag_progress") throw Error("Unexpected fixture table");
    return {select:()=>({eq:api.progress})};
  },rpc:api.rpc,
}}));
const course={subject:"D",subject_name:"Laboratory science",years_completed:1,current_course:"Biology"};
const user=(id:string)=>({data:{user:{id}}});
beforeEach(()=>{
  vi.resetAllMocks();
  api.getUser.mockResolvedValue(user("owner"));
  api.summary.mockImplementation(async()=>Response.json({record:{summary:"Synthetic study plan"}}));
  api.progress.mockResolvedValue({data:[course]});
  api.rpc.mockResolvedValue({data:{dueAt:null,checkedAt:"2026-12-26T10:00:00Z"}});
  vi.stubGlobal("fetch",api.summary);
});
afterEach(()=>{cleanup();vi.unstubAllGlobals()});
function mount(){render(<Layout><Page/></Layout>)}
it("does not query a second account under the first owner's summary",async()=>{
  api.getUser.mockResolvedValueOnce(user("owner")).mockResolvedValueOnce(user("other"));
  mount();
  await screen.findByText("Synthetic study plan");
  await waitFor(()=>expect(api.getUser.mock.calls.length).toBeGreaterThanOrEqual(2));
  expect(api.progress).not.toHaveBeenCalled();
  expect(screen.queryByText("Ask for application support")).toBeNull();
  expect(api.rpc).not.toHaveBeenCalled();
});
it("withholds results and action links when the account changes during the course read",async()=>{
  api.progress.mockImplementation(async()=>{
    api.getUser.mockResolvedValue(user("other"));
    return {data:[course]};
  });
  mount();
  await screen.findByText("Synthetic study plan");
  await waitFor(()=>expect(api.progress).toHaveBeenCalled());
  expect(screen.queryByText("Provisional")).toBeNull();
  expect(screen.queryByText("Ask for application support")).toBeNull();
  expect(api.rpc).not.toHaveBeenCalled();
});
it("refreshes the whole Record after a read failure and discloses the data source",async()=>{
  api.progress.mockResolvedValueOnce({error:{message:"private detail"}});
  mount();
  await screen.findByRole("alert");
  expect(screen.queryByText("Ask for application support")).toBeNull();
  expect(screen.queryByText(/private detail/)).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Refresh Record"}));
  await screen.findByText("Provisional");
  expect(screen.getByText(/Based on your saved A–G progress/)).toBeTruthy();
  expect(api.summary).toHaveBeenCalledTimes(2);
  expect(api.progress).toHaveBeenCalledWith("user_id","owner");
  expect(api.rpc.mock.calls.every(([,args])=>args.owner_check==="owner"&&args.command==="read")).toBe(true);
});
it("does not present missing progress as verified course credit",async()=>{
  api.progress.mockResolvedValue({data:[{...course,years_completed:null}]});
  mount();
  await screen.findByText("Synthetic study plan");
  await waitFor(()=>expect(api.progress).toHaveBeenCalled());
  expect(screen.queryByText("Provisional")).toBeNull();
  expect(screen.getByText(/No usable A–G progress/)).toBeTruthy();
});
it("clears pending course reads on sign-out",async()=>{
  let finish!:(x:unknown)=>void;
  api.progress.mockReturnValue(new Promise(resolve=>{finish=resolve}));
  mount();
  await waitFor(()=>expect(api.progress).toHaveBeenCalled());
  act(()=>api.change("SIGNED_OUT"));
  await act(async()=>finish({data:[course]}));
  expect(screen.queryByText("Synthetic study plan")).toBeNull();
  expect(screen.queryByText("Ask for application support")).toBeNull();
  expect(api.rpc).not.toHaveBeenCalled();
});
it("distinguishes zero, partial and completed requirements without manufacturing credits",()=>{
  expect(progressCourses([null,{...course,years_completed:"?"},{...course,years_completed:-1}])).toEqual([]);
  const rows=progressCourses([0,1,"2"].map(years_completed=>({...course,years_completed})));
  expect(rows.map(row=>row.completed)).toEqual([false,false,true]);
  expect(rows.every(row=>row.name==="Laboratory Science" && row.credits===null && row.agCategory==="D")).toBe(true);
  expect(progressCourses([{...course,years_required:1}])[0].completed).toBe(true);
});
it("hides both panels if the course permission is revoked",async()=>{
  api.progress.mockResolvedValue({status:403,error:{code:"42501"}});
  mount();
  await screen.findByText(/Private guidance is hidden/);
  expect(screen.queryByText("Synthetic study plan")).toBeNull();
  expect(screen.queryByText("Review achievement evidence")).toBeNull();
  expect(api.rpc).not.toHaveBeenCalled();
});
it("recovers from an interrupted course request without starting another automatically",async()=>{
  api.progress.mockRejectedValueOnce(new Error("private exception"));
  mount();
  await screen.findByRole("alert");
  expect(api.progress).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/private exception/)).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Refresh Record"}));
  await screen.findByText("Provisional");
  expect(api.progress).toHaveBeenCalledTimes(2);
});
