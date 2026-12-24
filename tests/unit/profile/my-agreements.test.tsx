import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import RolePage from "@/app/profile/role/page";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { COMMUNITY_POLICY_VERSION } from "@/lib/trust/communityStandards";

const api = vi.hoisted(() => ({
  rpc: vi.fn(), single: vi.fn(), authChange: vi.fn(), unsubscribe: vi.fn(),
  router: { replace: vi.fn(), push: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => api.router }));
vi.mock("@/components/profile/AuthorizedAdminAccess", () => ({ default: () => null }));
vi.mock("@/components/profile/BrandPartnerLogoControl", () => ({ default: () => null }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: "fixture" } } }),
      onAuthStateChange: (listener: typeof api.authChange) => {
        api.authChange = listener;
        return { data: { subscription: { unsubscribe: api.unsubscribe } } };
      },
    },
    from: () => ({ select: () => ({ eq: () => ({ single: api.single }) }) }),
    rpc: api.rpc,
  },
}));
const receipt = "11111111-1111-4111-8111-111111111111";
const nextReceipt = "22222222-2222-4222-8222-222222222222";
const result = (changes: Record<string, unknown> = {}) => ({ data: {
  owner: "fixture", role: "scholar", decision: "accept", version: COMMUNITY_POLICY_VERSION,
  at: "2026-12-24T10:00:00Z", receipt, ...changes,
}, error: null });
function setup(role = "scholar", id = "fixture") {
  api.single.mockResolvedValue({ data: { id, role, onboarding_data: { community_safety_agreed: true } } });
  api.rpc.mockResolvedValue(result({ role }));
}
beforeEach(() => { setup(); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });
async function open() {
  render(<RolePage />);
  fireEvent.click(await screen.findByRole("button", { name: "My Agreements" }));
}

it.each(PUBLIC_ONBOARDING_ROLES)("reads only the current %s safety receipt on request", async role => {
  setup(role);
  render(<RolePage />);
  const button = await screen.findByRole("button", { name: "My Agreements" });
  expect(api.rpc).not.toHaveBeenCalled();
  fireEvent.click(button);
  expect(await screen.findByText(receipt)).toBeTruthy();
  expect(screen.getByText(COMMUNITY_POLICY_VERSION)).toBeTruthy();
  expect(api.rpc.mock.calls).toEqual([["onboarding_safety_choice", {
    expected_owner: "fixture", expected_role: role, expected_version: COMMUNITY_POLICY_VERSION,
    choice: "read", prior_receipt: null,
  }]]);
  fireEvent.click(button);
  expect(screen.queryByText(receipt)).toBeNull();
});

it.each(["accept", "decline"])("requires a fresh explicit %s after a context change and reads it back", async choice => {
  const changed = result({ decision: "review" });
  const saved = result({ receipt: nextReceipt, decision: choice });
  api.rpc.mockResolvedValueOnce(changed).mockResolvedValueOnce(saved).mockResolvedValueOnce(saved);
  await open();
  await screen.findByText("Review required");
  expect(screen.queryByText(receipt)).toBeNull();
  const accept = screen.getByRole("button", { name: "Accept this version" });
  expect(accept).toHaveProperty("disabled", true);
  if (choice === "accept") fireEvent.click(screen.getByLabelText(/I have read/));
  fireEvent.click(choice === "accept" ? accept : screen.getByRole("button", { name: "Decline this version" }));
  expect(await screen.findByText(nextReceipt)).toBeTruthy();
  expect(api.rpc.mock.calls.map(([, args]) => args.choice)).toEqual(["read", choice, "read"]);
  expect(api.rpc.mock.calls[1][1].prior_receipt).toBe(receipt);
});

it("discards a changed or missing receipt after a write without retrying the decision", async () => {
  api.rpc.mockResolvedValueOnce(result({decision:"review",receipt:null,at:null}))
    .mockResolvedValueOnce(result({decision:"decline"})).mockResolvedValueOnce(result({receipt:nextReceipt}));
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Decline this version" }));
  await screen.findByRole("button", { name: "Check again" });
  expect(screen.queryByText(receipt)).toBeNull();
  expect(screen.queryByText(nextReceipt)).toBeNull();
  expect(api.rpc).toHaveBeenCalledTimes(3);
});

it.each([{owner:"other"}, {role:"mentor"}, {version:"old"}, {receipt:null}])("withholds an invalid receipt %j", async data => {
  api.rpc.mockResolvedValue(result(data));
  await open();
  await screen.findByRole("button", { name: "Check again" });
  expect(screen.queryByText(receipt)).toBeNull();
  expect(api.rpc).toHaveBeenCalledTimes(1);
});

it("confirms withdrawal separately and never changes the profile draft", async () => {
  api.rpc.mockResolvedValueOnce(result()).mockResolvedValue(result({ decision: "decline", receipt: nextReceipt }));
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Withdraw acceptance" }));
  fireEvent.click(screen.getByRole("button", { name: "Keep acceptance" }));
  expect(api.rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Withdraw acceptance" }));
  fireEvent.click(screen.getByRole("button", { name: "Confirm withdrawal" }));
  await screen.findByText("Declined");
  expect(screen.getByText(nextReceipt)).toBeTruthy();
  expect(screen.queryByText(receipt)).toBeNull();
  expect(api.rpc.mock.calls.map(([name, args]) => [name, args.choice])).toEqual([
    ["onboarding_safety_choice", "read"], ["onboarding_safety_choice", "decline"], ["onboarding_safety_choice", "read"],
  ]);
  expect(api.rpc.mock.calls[1][1].prior_receipt).toBe(receipt);
  expect(screen.getByLabelText(/I have read/)).toHaveProperty("checked", false);
});

it("drops a pending response after sign-out", async () => {
  let finish!: (data: ReturnType<typeof result>) => void;
  api.rpc.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  await open();
  act(() => api.authChange("SIGNED_OUT", null));
  await act(async () => finish(result()));
  expect(screen.queryByText(receipt)).toBeNull();
  expect(screen.getByRole("button", { name: "Check again" })).toBeTruthy();
});

it("clears an open receipt when profile details change", async () => {
  await open();
  await screen.findByText(receipt);
  fireEvent.change(document.getElementById("school")!, { target: { value: "New fixture school" } });
  expect(screen.queryByText(receipt)).toBeNull();
  expect(screen.getByRole("button", { name: "My Agreements" })).toHaveProperty("disabled", true);
  expect(api.rpc).toHaveBeenCalledTimes(1);
});

it("never opens an agreement from a mismatched profile", async () => {
  setup("scholar","different");
  render(<RolePage />);
  await screen.findByRole("alert");
  expect(screen.queryByText("My Agreements")).toBeNull();
  expect(api.rpc).not.toHaveBeenCalled();
});
