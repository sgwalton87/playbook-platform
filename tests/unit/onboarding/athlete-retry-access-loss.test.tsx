import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AthleteProfile from "@/app/profile/athlete/page";

const { read, rpc, router } = vi.hoisted(() => ({
  read: vi.fn(),
  rpc: vi.fn(),
  router: { replace: vi.fn() },
}));

vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }), getUser: async () => ({ data: { user: { id: "owner" } } }) },
    from: (table: string) => ({
      select: () => ({
        eq: (column: string, id: string) => {
          expect([table, column, id]).toEqual(["profiles", "id", "owner"]);
          return { single: read, maybeSingle: read };
        },
      }),
    }),
    rpc,
  },
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it.each([
  { reason: "the owner row is no longer visible", error: null },
  { reason: "the owner read is interrupted", error: { code: "NETWORK" } },
  { reason: "the owner read is denied", error: { code: "42501" } },
])("blocks a highlight retry after a lost response when $reason", async ({ error }) => {
  const profile = {
    id: "owner", is_active: true, role: "scholar-athlete", editor_revision: "before",
    onboarding_data: { highlight_link: "https://example.invalid/original" },
  };
  const draft = "https://example.invalid/draft";
  read.mockResolvedValue({ data: profile, error: null });
  rpc.mockRejectedValueOnce(new Error("Response lost"));

  render(<AthleteProfile />);
  const field = await screen.findByLabelText("Highlight/video link", { exact: true });
  const save = screen.getByRole("button", { name: /save & verify now/i });
  fireEvent.change(field, { target: { value: draft } });
  fireEvent.click(save);
  await screen.findByText(/retry the same changes/i);
  expect(rpc).toHaveBeenCalledWith("confirm_profile_changes", expect.objectContaining({
    owner_id: "owner", expected_revision: "before", retry_key: expect.any(String),
    patch: expect.objectContaining({
      onboarding_data: expect.objectContaining({ highlight_link: draft }),
    }),
  }));

  // An identical retry can bypass a stale snapshot check, but still needs an owner read.
  read.mockClear().mockResolvedValue({ data: null, error });
  fireEvent.click(save);
  if (error?.code === "NETWORK") {
    await screen.findByText(/unable to check for newer changes.*reload before saving/i);
    expect(field).toHaveProperty("value", draft);
    expect(screen.getByText(/you have unsaved changes/i)).toBeTruthy();
  } else {
    await screen.findByText(/your profile access changed/i);
    expect(field.isConnected).toBe(false);
    expect(screen.queryByDisplayValue(draft)).toBeNull();
    expect(screen.queryByText(/you have unsaved changes/i)).toBeNull();
  }
  expect(read).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(/saved and verified/i)).toBeNull();
});
