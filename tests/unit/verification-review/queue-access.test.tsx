import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/verification/page";

const mocks = vi.hoisted(() => ({
  router: { replace: vi.fn() }, getUser: vi.fn(), fetch: vi.fn(), rpc: vi.fn(),
}));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router, usePathname: () => "/admin/verification" }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: { auth: { getUser: mocks.getUser }, rpc: mocks.rpc } }));
vi.mock("@/components/brand/VerificationCommunicationLog", () => ({ default: () => <span>Private log</span> }));
vi.mock("@/components/brand/BrandVerificationDocumentLibrary", () => ({ default: () => <span>Private files</span> }));
vi.mock("@/components/admin/RecordPublicationReviewForm", () => ({ default: () => <span>Publication controls</span> }));

const queue = () => Response.json({ requests: [{
  request_type: "coach", request_id: "fixture", status: "pending",
  submitted_at: "2026-12-20T00:00:00Z", evidence: { name: "Private evidence" },
}] });
beforeEach(() => {
  mocks.getUser.mockResolvedValue({ data: { user: { id: "reviewer" } } });
  mocks.rpc.mockResolvedValue({ data: true });
  vi.stubGlobal("fetch", mocks.fetch);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

function expectHidden() {
  for (const text of ["Private evidence", "Private log", "Private files", "Publication controls", "All clear", "internal detail"]) {
    expect(screen.queryByText(text)).toBeNull();
  }
}

for (const status of [401, 403]) {
  it("removes all reviewer content after decision denial " + status, async () => {
    mocks.fetch.mockResolvedValueOnce(queue()).mockResolvedValueOnce(Response.json({error:"internal detail"}, {status}));
    render(<AdminPage />);
    await screen.findByText("Publication controls");
    fireEvent.click(screen.getByText("Mark reviewing"));
    await screen.findByText("Reviewer authority required");
    expectHidden();
    if (status === 401) expect(mocks.router.replace).toHaveBeenCalled();
  });
}

it("hides stale evidence on refresh failure and retries only the read", async () => {
  mocks.fetch.mockResolvedValueOnce(queue()).mockResolvedValueOnce(Response.json({review:true}))
    .mockRejectedValueOnce(new Error("internal detail")).mockResolvedValueOnce(queue());
  render(<AdminPage />);
  fireEvent.click(await screen.findByText("Mark reviewing"));
  await screen.findByRole("alert");
  expectHidden();
  fireEvent.click(screen.getByText("Reload queue"));
  await screen.findByText("Private evidence");
  expect(mocks.fetch.mock.calls.filter(([, init]) => init?.method === "PATCH")).toHaveLength(1);
});

it("never labels a malformed response as an empty queue", async () => {
  mocks.fetch.mockResolvedValueOnce(Response.json({}));
  render(<AdminPage />);
  await screen.findByRole("alert");
  expectHidden();
});
