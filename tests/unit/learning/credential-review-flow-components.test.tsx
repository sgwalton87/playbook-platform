import {cleanup, render, screen} from "@testing-library/react";
import {afterEach, describe, expect, it, vi} from "vitest";
import {CredentialReviewStatus} from "@/components/learning/CredentialReviewStatus";
import {classifyCredentialReviewPacket, type CredentialReviewPacket} from "@/lib/scholar/credential-review-readiness";
import {fictionalNoticeWindow} from "../../fixtures/learning/credential-notice-contract";

afterEach(cleanup);
const proposal={proposal:"fictional-private-proposal",revision:2,recipient:"fictional-private-learner"};
const now=Date.parse("2026-12-20T16:00:00Z"),hour=3600_000;
const receipt={...proposal,receipt:"fictional-receipt",state:"accessible" as const,at:now-2*hour};
type Response=CredentialReviewPacket["response"];
const packet = (args: {
 receipts?: Parameters<typeof fictionalNoticeWindow>[1];
 response?: Response;
 accommodationPending?: boolean;
 extensionUntil?: number;
}={}):CredentialReviewPacket=>{
 const receipts=args.receipts??[receipt];
 const window=fictionalNoticeWindow(proposal,receipts,{observedAt:now,minResponseMs:hour,extensionUntil:args.extensionUntil});
 return {
  noticeRevision:proposal.revision,observedAt:now,accommodationPending:args.accommodationPending??false,
  receipt:window.dueAt===null?null:{noticeRevision:2,accessibleAt:receipt.at,responseDueAt:window.dueAt,access:"confirmed"},
  response:args.response??{state:"none"},
 };
};
const renderAuthorized = (authorized:boolean, read:()=>CredentialReviewPacket) => {
 const entry=authorized?<CredentialReviewStatus readiness={classifyCredentialReviewPacket(read())}/>:
  <p role="status">Review status is unavailable.</p>;
 render(entry);
};
describe("credential staff status with fictional notice and verified packet",()=>{
 it("does not read the case at all for an unavailable staff scope",()=>{
  const read=vi.fn(packet);renderAuthorized(false,read);
  expect(read).not.toHaveBeenCalled();
  expect(screen.getByRole("status").textContent).toBe("Review status is unavailable.");
 });
 it("holds disputed accessible delivery or the wrong notice revision without identifiers",()=>{
  const disputed={...receipt,receipt:"fictional-dispute",state:"blocked" as const};
  renderAuthorized(true,()=>packet({receipts:[receipt,disputed]}));
  expect(screen.getByRole("status").textContent).toContain("Confirm that the learner can access");
  expect(screen.getByRole("status").textContent).not.toMatch(/fictional-private|fictional-receipt/);
  cleanup();renderAuthorized(true,()=>packet({receipts:[{...receipt,revision:1}]}));
  expect(screen.getByRole("status").textContent).toContain("Review on hold");
 });
 it("keeps an accommodation or unread response on hold, even after the original window",()=>{
  renderAuthorized(true,()=>packet({accommodationPending:true}));
  expect(screen.getByRole("status").textContent).toContain("Resolve the accessibility request");
  cleanup();renderAuthorized(true,()=>packet({response:{state:"pending-review",noticeRevision:2}}));
  expect(screen.getByRole("status").textContent).toContain("Read the learner’s response");
 });
 it("shows an extended window exactly and makes no decision on expiry",()=>{
  const extension=now+hour;
  renderAuthorized(true,()=>packet({extensionUntil:extension}));
  expect(screen.getByRole("status").querySelector("time")?.dateTime).toBe(new Date(extension).toISOString());
  cleanup();renderAuthorized(true,()=>packet());
  expect(screen.getByRole("status").textContent).toContain("This status does not record a decision.");
  expect(screen.queryByRole("button")).toBeNull();expect(screen.queryByRole("link")).toBeNull();
 });
});
