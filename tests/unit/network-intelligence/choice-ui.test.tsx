import React from "react";
import { cleanup,fireEvent,render,screen } from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import NetworkChoice from "@/components/network-intelligence/NetworkChoice";
const client=vi.hoisted(()=>({auth:{getUser:vi.fn(),onAuthStateChange:vi.fn()},rpc:vi.fn()}));
vi.mock("@/lib/supabaseClient",()=>({supabase:client}));
afterEach(()=>{cleanup();vi.resetAllMocks();vi.unstubAllGlobals();});
it("saves only a decision and refuses a stale account or an extra click",async()=>{
  const send=vi.fn();
  vi.stubGlobal("fetch",send);
  client.auth.onAuthStateChange.mockReturnValue({data:{subscription:{unsubscribe:vi.fn()}}});
  client.auth.getUser.mockResolvedValue({data:{user:{id:"A"}}});
  client.rpc.mockResolvedValueOnce({data:{decision:"planned",revision:"first",canUndo:true}})
    .mockResolvedValueOnce({data:{decision:"later",revision:"second",canUndo:true}})
    .mockResolvedValueOnce({data:{decision:"planned",revision:"third",canUndo:false}});
  render(<NetworkChoice actionKey="request" title="Get help"/>);
  fireEvent.click(screen.getByText("My decision"));
  const later=await screen.findByText("Save for later");
  fireEvent.click(later);fireEvent.click(later);
  await screen.findByText(/For later/);
  expect(client.rpc).toHaveBeenCalledTimes(2);
  expect(client.rpc).toHaveBeenLastCalledWith("network_action_choice",
    {owner_check:"A",target:"request",expected:"first",command:"later"});
  fireEvent.click(screen.getByText("Undo"));
  await screen.findByText(/In my plan/);
  expect(screen.getByText("Undo")).toHaveProperty("disabled",true);
  client.auth.getUser.mockResolvedValue({data:{user:{id:"B"}}});
  fireEvent.click(screen.getByText("Dismiss"));
  await screen.findByRole("alert");
  expect(client.rpc).toHaveBeenCalledTimes(3);
  expect(send).not.toHaveBeenCalled();
});
