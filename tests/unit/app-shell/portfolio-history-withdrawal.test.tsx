import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Portfolio from "@/app/portfolio/[shareId]/page";

const { rpc, shareId } = vi.hoisted(() => ({ rpc: vi.fn(), shareId: "b".repeat(64) }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: { rpc } }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ shareId }),
  usePathname: () => "/portfolio/" + shareId,
}));

const share = {
  share_id: shareId,
  target_use: "nil",
  expires_at: null,
  packet: { include_profile_media: true, include_highlight_film: true, include_social_links: true },
  scholar: {
    displayName: "Maple",
    avatarUrl: "https://example.invalid/photo",
    coverUrl: "https://example.invalid/cover",
    socialLinks: { instagram: "https://example.invalid/social" },
  },
  athlete: { highlightUrl: "https://example.invalid/film" },
};

afterEach(() => {
  cleanup();
  rpc.mockReset();
});

function transition(type: "pagehide" | "pageshow") {
  fireEvent(window, new PageTransitionEvent(type, { persisted: true }));
}

function expectWithdrawn() {
  expect(screen.queryByText(/Maple/)).toBeNull();
  expect(document.querySelector('a[href^="https://example.invalid/"]')).toBeNull();
}

it("removes visible identity and media on pagehide and rechecks a revoked link on history restore", async () => {
  const restored = Promise.withResolvers<{ data: [] }>();
  rpc.mockResolvedValueOnce({ data: [share] }).mockReturnValueOnce(restored.promise);
  render(<Portfolio />);
  await screen.findByText(/Maple · Partner Media Kit/);
  for (const path of ["photo", "cover", "film", "social"]) {
    expect(document.querySelector('a[href="https://example.invalid/' + path + '"]')).toBeTruthy();
  }

  transition("pagehide");
  expectWithdrawn();
  expect(rpc).toHaveBeenCalledTimes(1);

  transition("pageshow");
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc).toHaveBeenLastCalledWith("resolve_portfolio_share", { requested_share_id: shareId });
  expectWithdrawn();
  await act(async () => restored.resolve({ data: [] }));
  expect(screen.getByText("Portfolio unavailable")).toBeTruthy();
  expectWithdrawn();
});

it("discards an outstanding lookup while cached, even before the restore request starts", async () => {
  const previous = Promise.withResolvers<{ data: (typeof share)[] }>();
  rpc.mockReturnValueOnce(previous.promise).mockResolvedValueOnce({ data: [], error: { message: "Offline" } });
  render(<Portfolio />);
  expect(rpc).toHaveBeenCalledTimes(1);
  transition("pagehide");
  await act(async () => previous.resolve({ data: [share] }));
  expectWithdrawn();

  transition("pageshow");
  expect((await screen.findByRole("alert")).textContent).toMatch(/could not be resolved/i);
  expect(rpc).toHaveBeenCalledTimes(2);
  expectWithdrawn();
});
