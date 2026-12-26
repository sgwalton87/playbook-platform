import React from "react";
import {afterEach,expect,it,vi} from "vitest";
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import Page from "@/app/record/issuer/page";

vi.mock("@/lib/supabaseClient",()=>({supabase:{auth:{
  onAuthStateChange(callback:(event:string,session:{user:{id:string}})=>void){
    callback("INITIAL_SESSION",{user:{id:"issuer"}});
    return {data:{subscription:{unsubscribe:vi.fn()}}};
  },
}}}));
afterEach(()=>{cleanup();vi.useRealTimers();vi.unstubAllGlobals()});
const now=Date.parse("2030-01-01T00:00:00Z");
const item=(ms:number,issued=false)=>({id:String(ms),title:"Evidence "+ms,achievement:"Music",issued,
  expiresAt:new Date(now+ms).toISOString()});
async function open(issued=false) {
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const read=vi.fn().mockImplementation(async()=>Response.json({owner:"issuer",items:[
    item(-1), {...item(-2),expiresAt:"invalid"},item(1000,issued),item(3_000_000_000,!issued),
  ]}));
  vi.stubGlobal("fetch",read);
  await act(async()=>{render(<Page/>)});
  fireEvent.click(screen.getByText(issued?"Withdraw verification":"Review evidence"));
  return read;
}
it.each([true,false])("expires an open confirmation without removing later work (%s)", async issued=>{
  const read=await open(issued);
  expect(screen.queryByText(/Evidence -/)).toBeNull();
  expect(screen.getByText(/Confirm (withdrawal|verification)/)).toBeTruthy();
  act(()=>vi.advanceTimersByTime(1000));
  expect(screen.queryByText(/Confirm (withdrawal|verification)/)).toBeNull();
  expect(screen.queryByText("Evidence 1000")).toBeNull();
  expect(screen.getByText("Evidence 3000000000")).toBeTruthy();
  act(()=>vi.advanceTimersByTime(2_147_483_647));
  expect(screen.getByText("Evidence 3000000000")).toBeTruthy();
  act(()=>vi.advanceTimersByTime(900_000_000));
  expect(screen.getByText("No current assignments.")).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(1);
});
it("checks expiry again if the browser suspended timers",async()=>{
  const read=await open();
  vi.setSystemTime(now+1500);
  await act(async()=>fireEvent.click(screen.getByText("Confirm verification")));
  expect(read.mock.calls.every(([,options])=>!options.method)).toBe(true);
  expect(screen.getByText(/No decision was sent/)).toBeTruthy();
});
