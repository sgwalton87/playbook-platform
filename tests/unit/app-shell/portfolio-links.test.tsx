import React from "react";
import {afterEach,expect,it,vi} from "vitest";
import {act,cleanup,render,screen} from "@testing-library/react";
import Portfolio from "@/app/portfolio/[shareId]/page";
import {isPublicRoute,shouldUseAppShell} from "@/lib/app-shell";
const {rpc,params}=vi.hoisted(()=>({rpc:vi.fn(),params:{shareId:"a".repeat(64)}}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{rpc,auth:{
  onAuthStateChange: (notify: (event: string, session: null) => void) => {
    notify("INITIAL_SESSION", null);
    return {data:{subscription:{unsubscribe:vi.fn()}}};
  },
}}}));
vi.mock("next/navigation",()=>({useParams:()=>params,usePathname:()=>"/portfolio/"+params.shareId}));
afterEach(()=>{cleanup();vi.useRealTimers();rpc.mockReset();});
const row={share_id:params.shareId,target_use:"nil",expires_at:null,scholar:{displayName:"River"},packet:{include_bio:true}};
it("opens only exact issued link shapes without private navigation",()=>{
  const path="/portfolio/"+params.shareId;
  expect(isPublicRoute(path)).toBe(true);
  expect(shouldUseAppShell(path)).toBe(false);
  for(const invalid of ["/portfolio","/record",path+"/settings",path.slice(0,-1),path+"x","/portfolio/manage"])
    expect(isPublicRoute(invalid)).toBe(false);
});
it("withdraws the last result on focus and rejects a late response",async()=>{
  let finish!:(result:object)=>void;
  rpc.mockResolvedValueOnce({data:[row]}).mockReturnValueOnce(new Promise(resolve=>{finish=resolve;})).mockResolvedValueOnce({data:[]});
  render(<Portfolio/>);
  await screen.findByText(/River · Partner/);
  await act(async()=>{window.dispatchEvent(new Event("focus"));});
  expect(screen.queryByText(/River/)).toBeNull();
  await act(async()=>{window.dispatchEvent(new Event("focus"));finish({data:[row]});});
  await screen.findByText("Portfolio unavailable");
  expect(screen.queryByText(/River/)).toBeNull();
});
it("expires an already visible share without another network request",async()=>{
  vi.useFakeTimers();
  rpc.mockResolvedValue({data:[{...row,expires_at:new Date(Date.now()+5000).toISOString()}]});
  await act(async()=>{render(<Portfolio/>);});
  expect(screen.getByText(/River · Partner/)).toBeTruthy();
  await act(async()=>{vi.advanceTimersByTime(5001);});
  expect(screen.queryByText(/River/)).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
});
