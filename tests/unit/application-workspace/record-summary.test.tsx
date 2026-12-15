import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import RecordPage from "@/app/record/page";
import SummaryReview from "@/components/playbook-record/SummaryReview";
import { buildScholarRecord } from "@/lib/scholar/record";
import { buildScholarApplicationData, buildCompassFromScholarData, buildResumeFromScholarData } from "@/lib/scholar-data/scholarApplicationData";

const auth = vi.hoisted(() => ({ getUser:vi.fn(), onAuthStateChange:vi.fn() }));
vi.mock("@/lib/supabaseClient", () => ({supabase:{auth}}));
vi.mock("@/components/playbook-record/CreateAchievementForm", () => ({default:({profileId}:{profileId:string}) => "Form " + profileId}));
afterEach(() => vi.unstubAllGlobals());

it("discards an old identity response after logout and verifies the next account", async () => {
  let change!: (event:string, session?:object) => void;
  auth.onAuthStateChange.mockImplementation(fn => {
    change = fn;
    return {data:{subscription:{unsubscribe:vi.fn()}}};
  });
  let finish!: (result:object) => void;
  auth.getUser.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }))
    .mockResolvedValue({data:{user:{id:"new"}}});
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json({record:null})));
  render(<RecordPage />);
  await act(async () => { change("SIGNED_OUT"); finish({data:{user:{id:"old"}}}); });
  expect(screen.queryByText("Form old")).toBeNull();
  expect(screen.getByText("Sign in required")).toBeTruthy();
  await act(async () => change("SIGNED_IN",{user:{id:"new"}}));
  expect(await screen.findByText("Form new")).toBeTruthy();
  const badges = screen.getByRole("link", { name: /View badges .*new tab/ });
  expect(badges.getAttribute("href")).toBe("/badges");
  expect(badges.getAttribute("target")).toBe("_blank");
  expect(badges.getAttribute("rel")).toContain("noopener");
  act(() => change("SIGNED_OUT"));
  expect(screen.queryByText("Form new")).toBeNull();
  expect(screen.queryByRole("link", { name: /View badges/ })).toBeNull();
});

it("exports only saved text, dismisses drafts and retries a confirmed edit with one key", async () => {
  const saved = {id:"record", summary:"Before", revision:"2026-01-01", private:"secret"};
  const send = vi.fn().mockResolvedValueOnce(Response.json({record:saved}))
    .mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({record:{...saved,summary:"After"}}));
  vi.stubGlobal("fetch", send);
  render(<SummaryReview owner="owner" />);
  const input = await screen.findByLabelText("Draft a correction");
  const click = (text:string) => fireEvent.click(screen.getByText(text));
  fireEvent.change(input,{target:{value:"After"}});
  click("Review change");
  fireEvent.click(screen.getByRole("button",{name:/Download saved summary/}));
  const printer=await import("@/lib/playbook-record/print");
  await waitFor(()=>expect(printer.scholarSections).toHaveBeenCalledWith(expect.objectContaining({summary:"Before"})));
  click("Dismiss change");
  expect(screen.getByDisplayValue("Before")).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Draft a correction"),{target:{value:"After"}});
  click("Review change");
  expect(send).toHaveBeenCalledTimes(1);
  click("Confirm and save");
  await screen.findByText(/Save could not be confirmed/);
  click("Confirm and save");
  await waitFor(() => expect(screen.getByDisplayValue("After")).toBeTruthy());
  expect(send.mock.calls[1][1].body).toEqual(send.mock.calls[2][1].body);
  expect(JSON.parse(send.mock.calls[1][1].body)).toMatchObject({summary:"After",consent:true});
  click("Remove summary");
  click("Dismiss change");
  expect(send).toHaveBeenCalledTimes(4);
});

it("keeps source IDs and unknown credits distinct from zero", () => {
  expect(buildScholarRecord()).toMatchObject({schemaVersion:1,sourceCourses:[]});
  expect(buildScholarRecord({courses:[{}, {id:42,title:"Art",credits:0}]}).sourceCourses)
    .toEqual([{sourceId:null,name:null,credits:null},{sourceId:"42",name:"Art",credits:0}]);
});

it("projects different allowlists without nested private fields", () => {
  const source = {profile:{full_name:"Sam", email:"hidden"},goals:[{title:"Art",notes:"hidden"}],
    evidence:[{name:"Prize",url:"hidden"}],courses:[{name:{text:"hidden"}}]};
  expect(buildCompassFromScholarData(source)).toEqual({goals:[{title:"Art"}],courses:[]});
  const resume = buildResumeFromScholarData(buildScholarApplicationData(source));
  expect(resume.sections.evidence).toEqual(["Prize"]);
  expect(JSON.stringify(resume)).not.toContain("hidden");
});

vi.mock("@/lib/playbook-record/print",()=>({
  makePdf:vi.fn(async()=>new Blob(["sample"],{type:"application/pdf"})),
  scholarSections:vi.fn(()=>[])
}));
