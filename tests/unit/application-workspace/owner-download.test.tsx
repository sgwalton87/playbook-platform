import {cleanup, fireEvent, render, screen} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import RecordDownload from "@/components/playbook-record/RecordDownload";
import {ownerCredentials,sourceRecord} from "@/lib/scholar/source-record";

afterEach(()=>{
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps private course references out of shared records",()=>{
  const rows=[{id:"a",credential_name:"Art",course_slug:"art-one",evidence:"private"}];
  expect(ownerCredentials(rows)).toEqual([{sourceId:"a",name:"Art",issuedAt:null,courseSlug:"art-one"}]);
  expect(sourceRecord({certificates:rows}).credentials).toEqual([{sourceId:"a",name:"Art",issuedAt:null}]);
});

it.each([true,false])("binds each download to the visible owner and discards prepared links on change (learning=%s)", async learning=>{
  const filename=learning?"playbook-learning.json":"playbook-record.json";
  const revoke=vi.fn();
  vi.stubGlobal("URL",class extends URL {
    static createObjectURL=()=> "blob:fixture";
    static revokeObjectURL=revoke;
  });
  vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
  const data={version:1,credentials:[],requirements:[],badges:[],
    ...(!learning?{activities:[],achievements:[],summary:null,exportedAt:"2026-12-22"}:{})};
  const request=vi.fn().mockResolvedValueOnce(Response.json(data,{headers:{
    "Content-Disposition":'attachment; filename="'+filename+'"',
  }})).mockResolvedValueOnce(new Response(null,{status:403}));
  vi.stubGlobal("fetch",request);
  const view=render(<RecordDownload owner="first" learning={learning}/>);
  fireEvent.click(screen.getByRole("button",{name:/^Export data/}));
  expect((await screen.findByRole("link")).getAttribute("download")).toBe(filename);
  expect(request).toHaveBeenCalledWith(learning?"/api/record/learning":"/api/record/export",
    expect.objectContaining({cache:"no-store",headers:{"x-record-owner":"first"}}));
  view.rerender(<RecordDownload owner="second" learning={learning}/>);
  expect(revoke).toHaveBeenCalledWith("blob:fixture");
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:/^Export data/}));
  await screen.findByText(/Check your sign-in/);
  expect(screen.queryByRole("link")).toBeNull();
});
