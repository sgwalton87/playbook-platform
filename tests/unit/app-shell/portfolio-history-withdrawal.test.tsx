import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Portfolio from "@/app/portfolio/[shareId]/page";

const { rpc, shareId } = vi.hoisted(() => ({ rpc: vi.fn(), shareId: "b".repeat(64) }));
type SessionListener = (event: string, session: {user:{id:string}} | null) => void;
const { listen, unsubscribe } = vi.hoisted(() => ({ listen: vi.fn(), unsubscribe: vi.fn() }));
let notify: SessionListener = () => {};
vi.mock("@/lib/supabaseClient", () => ({ supabase: { rpc, auth: {
  onAuthStateChange: listen.mockImplementation((callback: SessionListener) => {
    notify = callback;
    callback("INITIAL_SESSION", { user: { id: "viewer" } });
    return { data: { subscription: { unsubscribe } } };
  }),
} } }));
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
  notify = () => {};
  unsubscribe.mockClear();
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

it("clears a previous viewer's content before checking access for a new viewer", async () => {
  rpc.mockResolvedValueOnce({ data: [share] }).mockResolvedValueOnce({ data: [] });
  const page = render(<Portfolio />);
  await screen.findByText(/Maple · Partner Media Kit/);
  act(() => notify("TOKEN_REFRESHED", { user: { id: "viewer" } }));
  expect(rpc).toHaveBeenCalledTimes(1);
  act(() => notify("SIGNED_IN", { user: { id: "other" } }));
  expectWithdrawn();
  expect(await screen.findByText("Portfolio unavailable")).toBeTruthy();
  expect(rpc).toHaveBeenCalledTimes(2);
  page.unmount();
  expect(unsubscribe).toHaveBeenCalledTimes(1);
});

it("discards a pending lookup on sign out even after focus returns", async () => {
  const old = Promise.withResolvers<{ data: typeof share[] }>();
  rpc.mockReturnValueOnce(old.promise);
  render(<Portfolio />);
  act(() => notify("SIGNED_OUT", null));
  fireEvent.focus(window);
  await act(async () => old.resolve({ data: [share] }));
  expectWithdrawn();
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Portfolio unavailable")).toBeTruthy();
});

it.each([
  [share, share],
  [{ ...share, packet: {} }],
  [{ ...share, packet: { include_profile_media: "yes" } }],
  [{ ...share, packet: { include_bio: true, private_notes: true } }],
])("withholds an ambiguous share or invalid selection %#", async (...rows) => {
  rpc.mockResolvedValueOnce({ data: rows });
  render(<Portfolio />);
  await screen.findByText("Portfolio unavailable");
  expectWithdrawn();
});

it("shows only the selected bio even if the response includes extra fields", async () => {
  rpc.mockResolvedValueOnce({ data: [{
    ...share, packet: { include_bio: true }, media: { profileMediaCount: 37 },
    scholar: { ...share.scholar, bio: "Fictional learner", brandInterests: ["Unselected"] },
    athlete: { ...share.athlete, sport: "Unselected" },
  }] });
  render(<Portfolio />);
  await screen.findByText("Fictional learner");
  expect(screen.queryAllByText("Unselected")).toHaveLength(0);
  expect(screen.queryByText("37")).toBeNull();
  expect(document.querySelector('a[href^="https://example.invalid/"]')).toBeNull();
});
