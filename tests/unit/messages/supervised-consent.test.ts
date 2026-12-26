// @vitest-environment node
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/groups/consent/route";

const session = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: session }));
const viewer = "synthetic-viewer";
const row = {
  case_id: "11111111-1111-4111-8111-111111111111", group_id: "22222222-2222-4222-8222-222222222222",
  discovery: true, contact: false, actor_kind: "scholar", group_name: "Garden",
  can_contact: false, authorized_until: new Date(Date.now()+600000).toISOString(),
};
function setup(data: unknown = [row]) {
  const rpc = vi.fn().mockImplementation(async name =>
    name === "set_supervised_group_choice" ? {data:null} : {data});
  session.mockResolvedValue({ user: {id: viewer}, supabase: {rpc} });
  return rpc;
}
const send = (change = {}) => POST(new NextRequest("https://example.invalid/api/groups/consent", {
  method:"POST", headers:{"Content-Type":"application/json"},
  body:JSON.stringify({viewerId:viewer,caseId:row.case_id,purpose:"contact",allowed:false,...change}),
}));
async function failure(response: Response, status: number) {
  expect(response.status).toBe(status);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.text()).not.toMatch(/Garden|private detail|11111111/);
}
it("requires authentication on both routes",async()=>{
  session.mockResolvedValue({user:null});
  await failure(await GET(),401);
  await failure(await send(),401);
});
it("projects only the signed-in account's current choice fields",async()=>{
  setup([{...row,private_notes:"private detail"},{...row,case_id:row.group_id,
    authorized_until:"2025-01-01T00:00:00Z"}]);
  expect(await (await GET()).json()).toEqual({viewerId:viewer,choices:[row]});
});
it.each([{actor_kind:"guardian"},{discovery:false},{actor_kind:"admin"},{contact:"true"},
  {can_contact:true},{authorized_until:"tomorrow"},{case_id:""}])("fails closed on an inconsistent projection %#",async change=>{
  setup([{...row,...change}]);
  await failure(await GET(),503);
});
it("rejects duplicate cases",async()=>{
  setup([row,row]);
  await failure(await GET(),503);
});
it("does not turn an unavailable list into an empty consent record",async()=>{
  setup(null);
  await failure(await GET(),503);
});
it.each([{viewerId:"another"},{viewerId:null},{caseId:" "},{caseId:"other"},
  {allowed:"false"},{purpose:"upload"},{unexpected:true}])("denies ambiguous writes %#",async change=>{
  const rpc=setup();
  await failure(await send(change),"viewerId" in change ? 403 : 400);
  expect(rpc).not.toHaveBeenCalled();
});
it.each(["scholar","guardian"])("confirms a %s withdrawal against the same case",async actor_kind=>{
  const rpc=setup([{...row,actor_kind,group_name:null}]);
  const response=await send();
  expect(response.status).toBe(200);
  expect(rpc.mock.calls).toEqual([["set_supervised_group_choice",{
    p_case_id:row.case_id,p_purpose:"contact",p_allowed:false,
  }],["get_supervised_group_choices"]]);
  expect(await response.json()).toEqual({ok:true,viewerId:viewer,caseId:row.case_id,purpose:"contact",allowed:false});
});
it("confirms individual opt-in without assuming combined contact approval",async()=>{
  setup([{...row,contact:true,can_contact:false}]);
  expect((await (await send({allowed:true})).json()).allowed).toBe(true);
});
it.each([[],[{...row,contact:true}],[{...row,case_id:row.group_id}]].map(rows=>({rows})))(
  "withholds success after contradictory or missing readback %#",async ({rows})=>{
    const rpc=setup(rows);
    await failure(await send(),503);
    expect(rpc.mock.calls.filter(([n])=>n==="set_supervised_group_choice")).toHaveLength(1);
  });
it("returns a private error after a transport failure, without retry",async()=>{
  const rpc=setup().mockRejectedValueOnce(new Error("private detail"));
  await failure(await send(),503);
  expect(rpc).toHaveBeenCalledOnce();
});
it("retains database denials",async()=>{
  const rpc=setup().mockResolvedValueOnce({error:{code:"42501",message:"private detail"}});
  await failure(await send(),403);
  expect(rpc).toHaveBeenCalledOnce();
});
