import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import NILMediaKitPage from "@/app/recruiting/nil/media-kit/page";

const { rpc, list, router } = vi.hoisted(() => ({
  rpc: vi.fn(), list: vi.fn(), router: { replace: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => router, usePathname: () => '/recruiting/nil/media-kit' }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    rpc,
    auth: { getUser: async () => ({ data: { user: { id: "fixture" } } }) },
    from: () => {
      const query = {
        select: () => query, eq: () => query, order: list,
        maybeSingle: async () => ({ data: null }),
      };
      return query;
    },
  },
}));
const share = { share_id: "a".repeat(64), status: "active", expires_at: null,
  created_at: "2026-12-20T00:00:00Z", packet: {}, target_use: "nil" };

afterEach(() => { cleanup(); list.mockReset(); rpc.mockReset(); });

async function start() {
  list.mockResolvedValueOnce({ data: [share] });
  render(<NILMediaKitPage />);
  const button = await screen.findByRole("button", { name: "Revoke" }, { timeout: 5000 });
  await act(async () => { fireEvent.click(button); });
}

function hidden() {
  expect(screen.queryByRole("button", { name: "Copy URL" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Preview" })).toBeNull();
}

it("withdraws link actions during revocation and preserves confirmed withdrawal when refresh fails", async () => {
  const pending = Promise.withResolvers<{ data: boolean }>();
  rpc.mockReturnValueOnce(pending.promise);
  await start();
  list.mockRejectedValueOnce(new Error("private detail"));
  hidden();
  await act(async () => { pending.resolve({ data: true }); });
  expect((await screen.findByRole("alert")).textContent).toMatch(/revoked/i);
  expect(screen.getByText("Revoked")).toBeTruthy();
  expect(screen.queryByText(/private detail/)).toBeNull();
  hidden();
});

it.each(["exception", "unconfirmed"])("keeps a failed %s result visibly uncertain", async (reason) => {
  if (reason === "exception") rpc.mockRejectedValueOnce(new Error("private detail"));
  else rpc.mockResolvedValueOnce({data:false});
  await start();
  expect((await screen.findByRole("alert")).textContent).toMatch(/may still work/i);
  expect(screen.queryByText("Revoked")).toBeNull();
  expect(screen.queryByText(/private detail/)).toBeNull();
  hidden();
});

it("describes signed-out access and the difference between blocking and revoking before sharing", async () => {
  list.mockResolvedValueOnce({ data: [share] });
  render(<NILMediaKitPage />);
  const button = await screen.findByRole("button", { name: "Create NIL media kit share" });
  const note = document.getElementById(button.getAttribute("aria-describedby") ?? "");
  expect(note?.textContent).toMatch(/without signing in/i);
  expect(note?.textContent).toMatch(/block/i);
  expect(note?.textContent).toMatch(/revoke/i);
});

it("keeps confirmed links withdrawn even when the list still says active", async () => {
  rpc.mockResolvedValueOnce({ data: true });
  list.mockResolvedValue({ data: [share] });
  await start();
  expect(screen.getByText("Revoked")).toBeTruthy();
  expect(rpc).toHaveBeenCalledWith("revoke_portfolio_share", { requested_share_id: share.share_id });
  hidden();
});
