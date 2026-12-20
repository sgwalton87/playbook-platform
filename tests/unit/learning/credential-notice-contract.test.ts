import { expect, it } from "vitest";
import { fictionalNoticeWindow } from "../../fixtures/learning/credential-notice-contract";

const proposal = { proposal: "f-sh", revision: 2, recipient: "fictional-learner" };
const delivered = { ...proposal, receipt: "fixture-receipt-1", state: "accessible" as const, at: 100 };
const options = { observedAt: 160, minResponseMs: 60 };

it.each([
  { label: "missing", receipts: [] },
  { label: "queued only", receipts: [{ ...delivered, state: "queued" as const }] },
  { label: "prior revision", receipts: [{ ...delivered, revision: 1 }] },
  { label: "other learner", receipts: [{ ...delivered, recipient: "different-learner" }] },
  { label: "other case", receipts: [{ ...delivered, proposal: "other-case" }] },
  { label: "future delivery", receipts: [{ ...delivered, at: 161 }] },
])("holds for a $label receipt", ({ receipts }) => {
  expect(fictionalNoticeWindow(proposal, receipts, options)).toEqual({ status: "hold", dueAt: null });
});

it("expires to human review, never withdrawal, exactly at the approved boundary", () => {
  expect(fictionalNoticeWindow(proposal,[delivered],{...options,observedAt:159})).toEqual({status:"awaiting-response",dueAt:160});
  expect(fictionalNoticeWindow(proposal,[delivered],options)).toEqual({status:"human-review",dueAt:160});
});

it("extends but never shortens the window", () => {
  expect(fictionalNoticeWindow(proposal,[delivered],{...options,extensionUntil:200})).toEqual({status:"awaiting-response",dueAt:200});
  expect(fictionalNoticeWindow(proposal,[delivered],{...options,extensionUntil:140})).toEqual({status:"human-review",dueAt:160});
});

it("identical replays are harmless; altered receipts are held", () => {
  expect(fictionalNoticeWindow(proposal,[delivered,delivered],options)).toEqual(fictionalNoticeWindow(proposal,[delivered],options));
  expect(fictionalNoticeWindow(proposal,[delivered,{...delivered,at:110}],options)).toEqual({status:"hold",dueAt:null});
});

it("holds when access becomes disputed, even if a worker later retries", () => {
  const blocked = {...delivered,receipt:"fixture-2",state:"blocked" as const,at:150};
  const retry = {...delivered,receipt:"fixture-3",at:155};
  expect(fictionalNoticeWindow(proposal,[delivered,blocked,retry],options)).toEqual({status:"hold",dueAt:null});
});

it("does not guess a missing or invalid response interval", () => {
  expect(fictionalNoticeWindow(proposal,[delivered],{...options,minResponseMs:0})).toEqual({status:"hold",dueAt:null});
});
