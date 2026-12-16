import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect,it,vi } from "vitest";
import CreateAchievementForm from "@/components/playbook-record/CreateAchievementForm";
const save = vi.hoisted(()=>vi.fn());
vi.mock("@/lib/playbook-record/services/achievements",()=>({createAchievementWithEvidence:save}));

it("edits and discards without writes and retries the reviewed snapshot",async()=>{
  save.mockRejectedValueOnce(new Error()).mockResolvedValueOnce("replayed");
  render(<CreateAchievementForm profileId="owner"/>);
  const click = (name:string)=>fireEvent.click(screen.getByRole("button",{name}));
  const fill = (value:string)=>fireEvent.change(screen.getByLabelText("Achievement title"),{target:{value}});
  fill("Art");
  click("Review achievement");
  click("Discard draft");
  expect(screen.getByLabelText("Achievement title")).toHaveProperty("value","");
  fill("Art");click("Review achievement");click("Edit draft");fill("Music");click("Review achievement");
  expect(save).not.toHaveBeenCalled();
  click("Confirm and save achievement");
  await screen.findByRole("alert");
  click("Confirm and save achievement");
  await screen.findByRole("status");
  expect(save.mock.calls[0]).toEqual(save.mock.calls[1]);
  expect(save.mock.calls[0][1]).toMatchObject({consent:true,proposed:{title:"Music"}});
});
