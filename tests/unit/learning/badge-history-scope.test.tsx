import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import BadgesPage from "@/app/badges/page";

const { replace, getUser, eq, rpc } = vi.hoisted(() => ({
  replace: vi.fn(),
  getUser: vi.fn(),
  eq: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("next/navigation", () => {
  const router = { replace };
  return { useRouter: () => router, usePathname: () => "/badges" };
});
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    auth: { getUser },
    rpc,
    from: () => ({ select: () => ({ eq }) }),
  },
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it("preserves the earned badge but tells the authenticated learner where to check standing", async () => {
  getUser.mockResolvedValue({ data: { user: { id: "fictional-owner" } } });
  rpc.mockResolvedValue({data:null,error:{message:"private provider detail"}});
  const common = { description: "Example accomplishment.", awarded_at: "2026-12-04T15:00:00Z" };
  eq.mockReturnValue({ order: async () => ({
    data: [
      { ...common, id: "course-badge", badge_name: "Money Lab Graduate", source_type: "course", source_id: "money-lab" },
      { ...common, id: "event-badge", badge_name: "Volunteer Badge", source_type: "event", source_id: "fictional-event" },
    ],
  }) });

  render(<BadgesPage />);
  await screen.findByText("Money Lab Graduate");
  expect(screen.getByText("Certificate status unavailable.")).toBeTruthy();
  expect(screen.queryByText(/private provider detail/)).toBeNull();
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

it("keeps same-name course badges separate by course and omits unknown status claims", async () => {
  getUser.mockResolvedValue({data:{user:{id:"fictional-owner"}}});
  eq.mockReturnValue({order:async()=>({data:["alpha","beta","gamma"].map(slug=>({
    id:slug,badge_name:"Workshop",source_type:"course",source_id:slug,
    description:slug,awarded_at:"2026-12-04T15:00:00Z"
  }))})});
  rpc.mockResolvedValue({data:["alpha","beta"].map((slug,i)=>({
    id:slug,course_slug:slug,standing:i?"active":"withdrawn",standing_version:1,
    standing_since:"2026-12-12",credential_name:"Workshop"
  })),error:null});
  render(<BadgesPage/>);
  await screen.findByText("Certificate withdrawn.");
  for(const [slug,status] of [["alpha","Certificate withdrawn."],["beta","Certificate active at load."],["gamma","Certificate status unavailable."]]){
    const card=screen.getByText(slug).closest("article");
    expect(card).toBeTruthy();
    expect(within(card!).getByText(status)).toBeTruthy();
  }
});
