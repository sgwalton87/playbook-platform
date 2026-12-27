import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AdvancedProfile from "@/app/profile/advanced/page";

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
        eq: (field: string, id: string) => {
          expect([table, field, id]).toEqual(["profiles", "id", "owner"]);
          return { single: read, maybeSingle: read };
        },
      }),
    }),
    rpc,
  },
}));

const initial = {
  id: "owner", is_active: true, role: "scholar-athlete", editor_revision: "original",
  onboarding_data: { interests: ["art"] },
};
const link = "https://example.invalid/reel";

async function editor() {
  const view = render(<AdvancedProfile />);
  const ui = within(view.container);
  fireEvent.click(await ui.findByRole("button", { name: /recruiting/i }));
  const input = ui.getByPlaceholderText(/hudl\.com/) as HTMLInputElement;
  return {
    ui, input,
    change: (value: string) => fireEvent.change(input, { target: { value } }),
    save: () => fireEvent.click(ui.getAllByRole("button", { name: /save changes/i })[0]),
  };
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it("recovers a lost highlight save without sending a stale second editor's draft", async () => {
  read.mockResolvedValue({ data: initial });
  const first = await editor();
  const second = await editor();
  first.change(link);
  second.change("https://example.invalid/other");

  rpc.mockImplementationOnce(async (_, { patch }) => {
    read.mockResolvedValue({ data: { ...initial, ...patch, editor_revision: "saved" } });
    throw new Error("Response lost after commit");
  });
  first.save();
  expect((await first.ui.findByRole("alert")).textContent).toMatch(/retry the same changes/i);
  expect(first.ui.queryByRole("status")).toBeNull();

  second.save();
  expect((await second.ui.findByRole("alert")).textContent).toMatch(/updated elsewhere/i);
  expect(second.input.value).toBe("https://example.invalid/other");
  expect(rpc).toHaveBeenCalledTimes(1);

  rpc.mockResolvedValueOnce({ data: { saved: true, revision: "saved" } });
  first.save();
  expect((await first.ui.findByRole("status")).textContent).toMatch(/all changes saved/i);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc.mock.calls[0]).toEqual(["confirm_profile_changes", expect.objectContaining({
    owner_id: "owner", editor: "advanced", expected_revision: "original", retry_key: expect.any(String),
    patch: expect.objectContaining({
      highlight_reel_url: link,
      onboarding_data: expect.objectContaining({ highlight_link: link, interests: ["art"] }),
    }),
  })]);
  expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
  expect((await editor()).input.value).toBe(link);
});

it.each(["access lost", "revision changed", "highlight changed"])(
  "withholds confirmation after a successful receipt when readback fails (%s)",
  async reason => {
    read.mockResolvedValue({ data: initial });
    const form = await editor();
    form.change(link);
    rpc.mockImplementationOnce(async (_, { patch }) => {
      const persisted = {
        ...initial,
        editor_revision: reason === "revision changed" ? "later" : "saved",
        onboarding_data: reason === "highlight changed"
          ? { ...patch.onboarding_data, highlight_link: null }
          : patch.onboarding_data,
      };
      read.mockResolvedValue({ data: reason === "access lost" ? null : persisted });
      return { data: { saved: true, revision: "saved" } };
    });
    form.save();
    const alert = await form.ui.findByRole("alert");
    if (reason === "access lost") {
      expect(alert.textContent).toMatch(/profile is closed/i);
      expect(form.input.isConnected).toBe(false);
      expect(router.replace).toHaveBeenCalledWith("/login?error=role_mismatch");
    } else {
      expect(alert.textContent).toMatch(/could not be verified/i);
      expect(form.input.isConnected).toBe(true);
    }
    expect(form.ui.queryByRole("status")).toBeNull();
    expect(form.input.value).toBe(link);
    expect(rpc).toHaveBeenCalledTimes(1);
  },
);
