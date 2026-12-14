import React from "react";
import { cleanup,fireEvent,render,screen } from "@testing-library/react";
import { afterEach,expect,it,vi } from "vitest";
import Form from "@/components/playbook-record/CreateAchievementForm";
const save=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/playbook-record/services/achievements",()=>({createAchievementWithEvidence:save}));
afterEach(()=>{cleanup();save.mockReset()});
const click=(name:string)=>fireEvent.click(screen.getByRole("button",{name}));
const fill=(value:string)=>fireEvent.change(screen.getByLabelText("Achievement title"),{target:{value}});
async function interrupt(){
  save.mockRejectedValueOnce(new TypeError("offline")).mockResolvedValueOnce("replayed");
  const view=render(<Form profileId="first"/>);
  fill("Music");click("Review achievement");click("Confirm and save achievement");
  await screen.findByRole("alert");
  click("Edit draft");
  return view;
}
it("keeps the original request when the same draft is reviewed again",async()=>{
  await interrupt();
  fill(" Music ");
  click("Review achievement");
  expect(save).toHaveBeenCalledTimes(1);
  click("Confirm and save achievement");
  await screen.findByRole("status");
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1]);
});
it("requires a new explicit decision for a changed draft and does not reuse a receipt",async()=>{
  await interrupt();
  fill("Art");click("Review achievement");
  expect(screen.getByText(/previous save may have succeeded/i)).toBeTruthy();
  expect(save).toHaveBeenCalledTimes(1);
  click("Confirm and save achievement");
  await screen.findByRole("status");
  expect(save.mock.calls[0][1].requestId).not.toBe(save.mock.calls[1][1].requestId);
  expect(save.mock.calls[1][1]).toMatchObject({consent:true,proposed:{title:"Art"}});
});
it("drops unsent fields and retry context on owner change",async()=>{
  const view=await interrupt();
  view.rerender(<Form profileId="next"/>);
  expect(screen.getByLabelText("Achievement title")).toHaveProperty("value","");
  expect(save).toHaveBeenCalledTimes(1);
});
