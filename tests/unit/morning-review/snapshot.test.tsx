import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import MorningReview from "@/app/admin/morning-review/MorningReview";
import { github, type Report } from "@/lib/morning-review/report";

const report={checkedAt:Date.now(),limited:false,drafts:2,
  activity:{scheduled:4,manual:1,other:0,running:0,failed:1,latest:100},
  items:[{number:99,title:"Sample",topic:"currency-and-rewards",sha:"a".repeat(40),
    status:"Ready for review",checks:[{name:"validate",state:"passed"}],request:null}]} satisfies Report;
afterEach(cleanup);
it("links to the run, handles clipboard denial and withdraws stale approval text",async()=>{
  const original=Object.getOwnPropertyDescriptor(navigator,"clipboard");
  Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:vi.fn().mockRejectedValue(Error())}});
  try {
    const view=render(<MorningReview report={report} now={report.checkedAt} commit={null}/>);
    expect(screen.getByText("Inspect latest run").getAttribute("href")).toBe(github+"/actions/runs/100");
    fireEvent.click(screen.getByText("Copy approval"));
    expect(await screen.findByText(/manually/)).toBeTruthy();
    view.rerender(<MorningReview report={report} now={report.checkedAt+25*60000} commit={null}/>);
    expect(screen.queryByText("Copy approval")).toBeNull();
    expect(screen.queryByText("Inspect latest run")).toBeNull();
    expect(screen.getByText(/Run counts unavailable/)).toBeTruthy();
  } finally {
    if (original) Object.defineProperty(navigator,"clipboard",original);
    else Reflect.deleteProperty(navigator,"clipboard");
  }
});

it("restores only fresh links and review actions after a failed or expired report",()=>{
  const view=render(<MorningReview report={null} now={report.checkedAt} commit={null}/>);
  expect(screen.getByText(/couldn’t return a complete report/)).toBeTruthy();
  expect(screen.getByText("Open Founder Command Center").getAttribute("href")).toBe("/founder");
  expect(screen.getByText(/PDF unavailable/)).toBeTruthy();
  expect(screen.queryByText("Copy approval")).toBeNull();
  const now=report.checkedAt+26*60000;
  view.rerender(<MorningReview report={report} now={now} commit={null}/>);
  expect(screen.queryByText("Inspect latest run")).toBeNull();
  expect(screen.queryByText("Copy approval")).toBeNull();
  const fresh:Report={...report,checkedAt:now,activity:{...report.activity,latest:101}};
  view.rerender(<MorningReview report={fresh} now={now} commit={null}/>);
  expect(screen.getByText("Inspect latest run").getAttribute("href")).toBe(github+"/actions/runs/101");
  expect(screen.getByText("Copy approval")).toBeTruthy();
  expect(screen.queryByText(/Run counts unavailable/)).toBeNull();
  expect(screen.queryByText(/PDF unavailable/)).toBeNull();
  expect(screen.getByText("Prepare summary PDF")).toBeTruthy();
});

it("withdraws the PDF option when the snapshot expires", () => {
  const view = render(<MorningReview report={report} now={report.checkedAt} commit={null}/>);
  expect(screen.getByText("Prepare summary PDF")).toBeTruthy();
  view.rerender(<MorningReview report={report} now={report.checkedAt+25*60000} commit={null}/>);
  expect(screen.queryByText("Prepare summary PDF")).toBeNull();
});
