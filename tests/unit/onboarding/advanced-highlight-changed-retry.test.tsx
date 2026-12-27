import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import AdvancedProfile from "@/app/profile/advanced/page";

const { read, rpc, router } = vi.hoisted(() => ({ read: vi.fn(), rpc: vi.fn(), router: { replace: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }), getUser: async () => ({ data: { user: { id: "owner" } } }) },
    from: () => ({ select: () => ({ eq: () => ({ single: read, maybeSingle: read }) }) }),
    rpc,
  },
}));

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

it.each([true, false])(
  "treats a changed highlight as a new edit after a lost response (first save committed: %s)",
  async (committed) => {
    const initial = {
      id: "owner", is_active: true, role: "scholar-athlete", editor_revision: "before",
      onboarding_data: { interests: ["art"] },
    };
    const first = "https://example.invalid/first";
    const replacement = "https://example.invalid/replacement";
    read.mockResolvedValue({ data: initial });
    rpc.mockImplementationOnce(async (_, { patch }) => {
      if (committed) read.mockResolvedValue({ data: { ...initial, ...patch, editor_revision: "first" } });
      throw new Error("Response lost");
    });

    render(<AdvancedProfile />);
    fireEvent.click(await screen.findByRole("button", { name: /recruiting/i }));
    const input = screen.getByPlaceholderText(/hudl\.com/);
    function save(value: string) {
      fireEvent.change(input, { target: { value } });
      fireEvent.click(screen.getAllByRole("button", { name: /save changes/i })[0]);
    }
    save(first);
    expect((await screen.findByRole("alert")).textContent).toMatch(/retry the same changes/i);
    const original = rpc.mock.calls[0][1];
    expect(original.patch.highlight_reel_url).toBe(first);
    expect(original.retry_key).toEqual(expect.any(String));

    rpc.mockImplementationOnce(async (_, { patch }) => {
      read.mockResolvedValue({ data: { ...initial, ...patch, editor_revision: "second" } });
      return { data: { saved: true, revision: "second" } };
    });
    save(replacement);
    if (committed) {
      await screen.findByText(/updated elsewhere/i);
      expect(input).toHaveProperty("value", replacement);
      expect(screen.queryByRole("status")).toBeNull();
      expect(rpc).toHaveBeenCalledTimes(1);
    } else {
      await screen.findByText(/all changes saved/i);
      expect(rpc).toHaveBeenCalledTimes(2);
      const next = rpc.mock.calls[1][1];
      expect(next.retry_key).toEqual(expect.any(String));
      expect(next.retry_key).not.toBe(original.retry_key);
      expect(next.expected_revision).toBe("before");
      expect(next.patch.highlight_reel_url).toBe(replacement);
      expect(next.patch.onboarding_data).toMatchObject({ highlight_link: replacement, interests: ["art"] });
    }
  },
);
