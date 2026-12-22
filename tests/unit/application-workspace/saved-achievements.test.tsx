import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import SavedAchievements from "@/components/playbook-record/SavedAchievements";
import { achievementExport, matchingAchievements } from "@/lib/playbook-record/achievement-list";

const rows = Array.from({length:7}, (_, i) => ({
  title: "Project " + i, category: "financial_literacy", description: i === 0 ? "Savings" : null,
  savedAt: null, sourceId:String(i), metadata:"private", evidence_url:"private", verification:"private",
}));
const page = (next:string|null = null) => Response.json({version:1, items:rows, next});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("only exports allowed fields and handles category, title and description searches", () => {
  expect(matchingAchievements(rows," financial LITERACY ")).toHaveLength(7);
  expect(matchingAchievements(rows,"project 4")).toEqual([rows[4]]);
  const download = achievementExport(matchingAchievements(rows,"savings"));
  expect(JSON.parse(download).achievements).toHaveLength(1);
  expect(download).not.toContain("private");
});

it("withholds incomplete downloads, retries and clears the link when no items match", async () => {
  const fetcher=vi.fn().mockResolvedValueOnce(page("abc")).mockResolvedValueOnce(new Response("",{status:503}))
    .mockResolvedValueOnce(page());
  vi.stubGlobal("fetch",fetcher);
  const revoke = vi.fn();
  vi.stubGlobal("URL",{createObjectURL:()=>"blob:example",revokeObjectURL:revoke});
  render(<SavedAchievements owner="test-owner"/>);
  await screen.findByRole("alert");
  expect(fetcher.mock.calls[1][0]).toContain("?after=abc");
  expect(fetcher.mock.calls[1][1].headers["x-record-owner"]).toBe("test-owner");
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(screen.getByText("Try again"));
  expect(await screen.findByRole("button",{name:/Preview 7/})).toBeTruthy();
  expect(screen.getAllByRole("listitem")).toHaveLength(5);
  fireEvent.click(screen.getByText("Show more"));
  expect(screen.getAllByRole("listitem")).toHaveLength(7);
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"no matches"}});
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.queryByRole("button",{name:/Preview 7/})).toBeNull();expect(revoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Clear search"));
  expect(await screen.findByRole("button",{name:/Preview 7/})).toBeTruthy();
  fireEvent.click(screen.getByText("More export options"));
  expect((await screen.findByRole("link",{name:/JSON/})).getAttribute("download")).toBe("playbook-achievements.json");
  fireEvent.change(screen.getByRole("searchbox"),{target:{value:"no matches"}});
  expect(revoke).toHaveBeenCalledWith("blob:example");
});

vi.mock("@/lib/playbook-record/print",()=>({
  makePdf:vi.fn(async()=>new Blob(["sample"],{type:"application/pdf"})),
  scholarSections:vi.fn(()=>[])
}));
