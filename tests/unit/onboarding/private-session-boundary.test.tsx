import React, {useState} from "react";
import {act,fireEvent,render,screen,cleanup} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import SessionGuard from "@/components/auth/SessionGuard";
const auth=vi.hoisted(()=>({getUser:vi.fn(),onAuthStateChange:vi.fn(),path:"/record"}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{auth}}));
vi.mock("next/navigation",()=>({usePathname:()=>auth.path}));
afterEach(()=>{cleanup();vi.resetAllMocks();localStorage.clear();});

function Draft(){
  const [value,setValue]=useState("");
  return <input aria-label="Draft" value={value} onChange={e=>setValue(e.target.value)} />;
}

it.each(["/record","/profile","/transcript","/dashboard","/messages","/studio","/login/private"])("holds %s until identity is verified and discards the previous account",async path=>{
  auth.path=path;
  let change!:(event:string,session:object|null)=>void;
  auth.onAuthStateChange.mockImplementation(fn=>{change=fn;return {data:{subscription:{unsubscribe:vi.fn()}}};});
  const user=(id:string)=>({user:{id}});
  let finish!:(result:object)=>void;
  auth.getUser.mockResolvedValueOnce({data:user("one")}).mockReturnValueOnce(new Promise(resolve=>{finish=resolve;}))
    .mockResolvedValueOnce({data:user("three")});
  render(<SessionGuard><Draft/></SessionGuard>);
  expect(screen.queryByLabelText("Draft")).toBeNull();
  fireEvent.change(await screen.findByLabelText("Draft"),{target:{value:"private"}});
  await act(async()=>change("SIGNED_IN",user("two")));
  expect(screen.queryByLabelText("Draft")).toBeNull();
  await act(async()=>{change("SIGNED_IN",user("three"));finish({data:user("two")});});
  expect(await screen.findByLabelText("Draft")).toHaveProperty("value","");
  expect(auth.getUser).toHaveBeenCalledTimes(3);
});
it.each(["/","/about","/news","/preview","/invite/example","/login","/auth/callback","/reset-password","/check-email"])("keeps %s accessible",path=>{
  auth.path=path;
  render(<SessionGuard><Draft/></SessionGuard>);
  expect(screen.getByLabelText("Draft")).toBeTruthy();
  expect(auth.getUser).not.toHaveBeenCalled();
});
