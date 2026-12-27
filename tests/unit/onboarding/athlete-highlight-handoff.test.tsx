import { cleanup, fireEvent, render, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AthleteProfile from "@/app/profile/athlete/page";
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

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function athlete() {
  const view = render(<AthleteProfile />);
  const ui = within(view.container);
  const field = await ui.findByLabelText("Highlight/video link", { exact: true });
  const save = () => fireEvent.click(ui.getByRole("button", { name: /save & verify now/i }));
  return { ui, field, save, close: view.unmount };
}

async function advanced() {
  const view = render(<AdvancedProfile />);
  const ui = within(view.container);
  fireEvent.click(await ui.findByRole("button", { name: /recruiting/i }));
  const field = ui.getByPlaceholderText(/hudl\.com/);
  const save = () => fireEvent.click(ui.getAllByRole("button", { name: /save changes/i })[0]);
  return { ui, field, save, close: view.unmount };
}

it("protects a highlight across the Athlete and Advanced editors when an Athlete save response is lost", async () => {
  const original = "https://example.invalid/original";
  const selected = "https://example.invalid/selected";
  const draft = "https://example.invalid/other";
  const profile = {
    id: "owner", is_active: true, role: "scholar-athlete", editor_revision: "before",
    highlight_reel_url: original,
    onboarding_data: { highlight_link: original, target_major: "Biology" },
  };
  read.mockResolvedValue({ data: profile });
  const first = await athlete();
  const second = await advanced();
  fireEvent.change(first.field, { target: { value: selected } });
  fireEvent.change(second.field, { target: { value: draft } });

  // The Athlete editor stores its link in the private answers. The older column can lag behind.
  rpc.mockImplementationOnce(async (_, { patch }) => {
    read.mockResolvedValue({ data: { ...profile, ...patch, editor_revision: "after" } });
    throw new Error("Response lost after commit");
  });
  first.save();
  await first.ui.findByText(/retry the same changes/i);
  expect(first.field).toHaveProperty("value", selected);
  expect(rpc).toHaveBeenCalledWith("confirm_profile_changes", expect.objectContaining({
    editor: "role", expected_revision: "before", owner_id: "owner", consent: true, retry_key: expect.any(String),
    patch: expect.objectContaining({
      onboarding_data: expect.objectContaining({ highlight_link: selected, target_major: "Biology" }),
    }),
  }));

  second.save();
  await second.ui.findByText(/updated elsewhere/i);
  expect(second.field).toHaveProperty("value", draft);
  expect(rpc).toHaveBeenCalledTimes(1);

  rpc.mockResolvedValueOnce({ data: { saved: true, revision: "after" } });
  first.save();
  await first.ui.findByText(/saved and verified/i);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);

  first.close();
  second.close();
  expect((await athlete()).field).toHaveProperty("value", selected);
  expect((await advanced()).field).toHaveProperty("value", selected);
});
