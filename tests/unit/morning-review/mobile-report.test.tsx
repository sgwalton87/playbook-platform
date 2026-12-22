import { readFileSync } from "node:fs";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import MorningReview from "@/app/admin/morning-review/MorningReview";
import type { Report } from "@/lib/morning-review/report";

const report: Report = { checkedAt: Date.now(), limited: false, drafts: 0, items: [], activity: null };
vi.mock("@/app/admin/morning-review/renderSummary", () => ({
  renderSummary: async () => new Blob(["fixture"], { type: "application/pdf" }),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("opens a prepared PDF without refreshing and revokes both links on expiry", async () => {
  const revoke = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = () => "blob:summary";
    static revokeObjectURL = revoke;
  });
  const view = render(<MorningReview report={report} now={report.checkedAt} commit={null}/>);
  fireEvent.click(screen.getByRole("button", { name: "Prepare summary PDF" }));
  expect(await screen.findByText(/PDF ready/)).toBeTruthy();
  const open = screen.getByRole("link", { name: "Open PDF" });
  const save = screen.getByRole("link", { name: "Download morning summary (PDF)" });
  expect(open.hasAttribute("download")).toBe(false);
  expect(open.getAttribute("href")).toBe("blob:summary");
  expect(save.getAttribute("href")).toBe("blob:summary");
  expect(save.getAttribute("download")).toBe("playbook-morning-review.pdf");
  view.rerender(<MorningReview report={report} now={report.checkedAt + 25*60000} commit={null}/>);
  expect(revoke).toHaveBeenCalledWith("blob:summary");
  expect(open.hasAttribute("href")).toBe(false);
  expect(save.hasAttribute("href")).toBe(false);
});

it("ships all three workshop PNG files with their declared dimensions", () => {
  const { container } = render(<MorningReview report={report} now={report.checkedAt} commit={null}/>);
  const images = container.querySelectorAll<HTMLImageElement>('img[src^="/rehearsal/"]');
  expect(images.length).toBe(3);
  for (const image of Array.from(images)) {
    const png = readFileSync("public" + image.getAttribute("src"));
    expect(png.subarray(0,8).toString("hex")).toBe("89504e470d0a1a0a");
    expect(png.readUInt32BE(16)).toBe(Number(image.getAttribute("width")));
    expect(png.readUInt32BE(20)).toBe(Number(image.getAttribute("height")));
  }
});

it("offers a single retry and prepares only the replacement report", async () => {
  const create = vi.fn(() => "blob:new");
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = vi.fn();
  });
  const now = report.checkedAt + 26*60000;
  const view = render(<MorningReview report={report} now={now} commit={null}/>);
  const retry = screen.getByRole("button", {name:"Refresh and prepare PDF"});
  expect(retry.closest("form")?.getAttribute("action")).toBe("/admin/morning-review#summary");
  expect(retry.getAttribute("name")).toBe("prepare");
  expect(retry.getAttribute("value")).toBe("pdf");
  for (const old of [null, report]) {
    view.rerender(<MorningReview preparePdf report={old} now={now} commit={null}/>);
    expect(screen.getByText(/couldn’t get a current report/)).toBeTruthy();
    expect(screen.queryByText("Open PDF")).toBeNull();
    expect(create).not.toHaveBeenCalled();
  }
  view.rerender(<MorningReview preparePdf report={{...report,checkedAt:now}} now={now} commit={null}/>);
  expect(await screen.findByText("Open PDF")).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);
});

it("shows a useful fallback instead of announcing a ready PDF when local links fail", async () => {
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL(): never { throw new Error("unavailable"); }
  });
  render(<MorningReview report={report} now={report.checkedAt} commit={null}/>);
  fireEvent.click(screen.getByRole("button", { name: "Prepare summary PDF" }));
  const notice = await screen.findByText(/File unavailable in this browser/);
  expect(notice.hidden).toBe(false);
  expect(screen.getByText(/PDF ready/).hidden).toBe(true);
  expect(screen.queryByRole("link", {name:"Open PDF"})).toBeNull();
});
