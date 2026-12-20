import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import BadgesPage from "@/app/badges/page";

const { replace, getUser, eq } = vi.hoisted(() => ({
  replace: vi.fn(),
  getUser: vi.fn(),
  eq: vi.fn(),
}));
vi.mock("next/navigation", () => {
  const router = { replace };
  return { useRouter: () => router, usePathname: () => "/badges" };
});
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    auth: { getUser },
    from: () => ({ select: () => ({ eq }) }),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("preserves the earned badge but tells the authenticated learner where to check standing", async () => {
  getUser.mockResolvedValue({ data: { user: { id: "fictional-owner" } } });
  const common = { description: "Example accomplishment.", awarded_at: "2026-12-04T15:00:00Z" };
  eq.mockReturnValue({ order: async () => ({
    data: [
      { ...common, id: "course-badge", badge_name: "Money Lab Graduate", source_type: "course", source_id: "money-lab" },
      { ...common, id: "event-badge", badge_name: "Volunteer Badge", source_type: "event", source_id: "fictional-event" },
    ],
  }) });

  render(<BadgesPage />);
  await screen.findByText("Money Lab Graduate");
  const explanation = screen.getByText(/This badge records a past completion/);
  expect(within(explanation).getByRole("link", { name: "My certificates" }).getAttribute("href")).toBe("/certificates");
  expect(screen.getByText("Course completed")).toBeTruthy();
  expect(screen.getAllByText("Earned")).toHaveLength(1);
  expect(eq).toHaveBeenCalledWith("user_id", "fictional-owner");
});

it("does not load badge history without a signed-in owner", async () => {
  getUser.mockResolvedValue({ data: { user: null } });

  render(<BadgesPage />);
  await screen.findByText("No badges yet");
  expect(replace).toHaveBeenCalledWith("/login?next=/badges");
  expect(eq).not.toHaveBeenCalled();
});
