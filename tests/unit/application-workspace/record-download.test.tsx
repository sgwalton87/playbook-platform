import React from "react";
import {act,cleanup,fireEvent,render,screen} from "@testing-library/react";
import {afterEach,beforeEach,expect,it,vi} from "vitest";
import RecordDownload from "@/components/playbook-record/RecordDownload";

const create=vi.fn(()=>"blob:copy"),revoke=vi.fn(),send=vi.fn();
const file=(extra:object={})=>Response.json({version:1,exportedAt:"2026-12-14",summary:null,
  achievements:[],activities:[],requirements:[],credentials:[],badges:[],...extra},
  {headers:{"Content-Disposition":'attachment; filename="playbook-record.json"'}});
const click=()=>fireEvent.click(screen.getByRole("button",{name:/^Preview/}));
beforeEach(()=>{
  vi.stubGlobal("fetch",send);
  Object.defineProperty(HTMLDialogElement.prototype,"showModal",{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute("open","")}});
  vi.stubGlobal("URL",class extends URL {static createObjectURL=create;static revokeObjectURL=revoke});
  vi.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
});
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();vi.clearAllMocks()});
it("offers a manual copy without another request and clears it on account change",async()=>{
  send.mockResolvedValueOnce(file());
  const view=render(<RecordDownload owner="owner"/>);
  click();
  const link=await screen.findByRole("link",{name:"Save PDF"});
  expect(link.getAttribute("download")).toBe("playbook-scholar-record.pdf");
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledWith("/api/record/export",expect.objectContaining({cache:"no-store",headers:{"x-record-owner":"owner"}}));
  view.rerender(<RecordDownload owner="next"/>);
  expect(revoke).toHaveBeenCalledWith("blob:copy");
  expect(screen.queryByRole("link")).toBeNull();
});
it.each([401,403,409,503,200])("does not download failed or incomplete responses (%i)",async status=>{
  send.mockResolvedValueOnce(status===200 ? file({badges:null}) : new Response(null,{status}));
  render(<RecordDownload owner="owner"/>);
  click();
  await screen.findByText(/try again/i);
  expect(create).not.toHaveBeenCalled();
  expect(screen.queryByRole("link")).toBeNull();
});
it("ignores a late response after the page is hidden",async()=>{
  let finish!:(r:Response)=>void;
  send.mockReturnValueOnce(new Promise(resolve=>{finish=resolve}));
  render(<RecordDownload owner="owner"/>);
  click();click();
  expect(send).toHaveBeenCalledTimes(1);
  fireEvent(window,new Event("pagehide"));
  await act(async()=>finish(file()));
  expect(create).not.toHaveBeenCalled();
});

vi.mock("@/lib/playbook-record/print",()=>({
  makePdf:vi.fn(async()=>new Blob(["sample"],{type:"application/pdf"})),
  scholarSections:vi.fn(()=>[])
}));

it("previews the owner-scoped learning file before save or print",async()=>{
  send.mockResolvedValueOnce(Response.json({version:1,requirements:[],credentials:[],badges:[]},
    {headers:{"Content-Disposition":'attachment; filename="playbook-learning.json"'}}));
  render(<RecordDownload owner="owner" learning/>);click();
  expect((await screen.findByRole("link",{name:"Save PDF"})).getAttribute("download")).toBe("playbook-learning.pdf");
  expect(send).toHaveBeenCalledWith("/api/record/learning",expect.objectContaining({headers:{"x-record-owner":"owner"}}));
  expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Close"));expect(screen.queryByRole("dialog")).toBeNull();
  expect(revoke).toHaveBeenCalledWith("blob:copy");
});
