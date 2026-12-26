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

it.each(PUBLIC_ONBOARDING_ROLES)("recovers a stalled %s receipt without showing late data", async role => {
  setup(role);
  const late = Promise.withResolvers<ReturnType<typeof result>>();
  api.rpc.mockReturnValueOnce(late.promise).mockResolvedValueOnce(result({role,receipt:nextReceipt}));
  render(<RolePage />);
  const button=await screen.findByRole("button",{name:"My Agreements"});
  vi.useFakeTimers();
  try {
    fireEvent.click(button);
    await act(async()=>{await vi.advanceTimersByTimeAsync(120000);});
    await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Check again"}));});
    expect(screen.getByText(nextReceipt)).toBeTruthy();
    await act(async()=>late.resolve(result({role})));
    expect(screen.queryByText(receipt)).toBeNull();
    expect(screen.getByText(nextReceipt)).toBeTruthy();
    expect(api.rpc.mock.calls.map(([,args])=>args.choice)).toEqual(["read","read"]);
  } finally { vi.useRealTimers(); }
});

it.each(["save","confirmation"])("does not replay a stalled %s or restore consent after a late response",async stage=>{
  const late=Promise.withResolvers<ReturnType<typeof result>>();
  const saved=result({receipt:nextReceipt});
  api.rpc.mockResolvedValueOnce(result({decision:"review",receipt:null,at:null}));
  if(stage==="confirmation") api.rpc.mockResolvedValueOnce(saved);
  api.rpc.mockReturnValueOnce(late.promise).mockResolvedValueOnce(result({decision:"review",receipt:null,at:null}));
  await open();
  fireEvent.click(await screen.findByLabelText(/I have read/));
  vi.useFakeTimers();
  try {
    await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Accept this version"}));});
    await act(async()=>{await vi.advanceTimersByTimeAsync(120000);});
    expect(screen.getByRole("alert").textContent).toMatch(/may have been saved/i);
    await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Check again"}));});
    await act(async()=>late.resolve(saved));
    expect(screen.getByLabelText(/I have read/)).toHaveProperty("checked",false);
    expect(screen.queryByText(nextReceipt)).toBeNull();
    expect(api.rpc.mock.calls.map(([,args])=>args.choice)).toEqual(stage==="save"
      ? ["read","accept","read"] : ["read","accept","read","read"]);
  } finally { vi.useRealTimers(); }
});

it("never repeats a withdrawal after its response times out",async()=>{
  const late=Promise.withResolvers<ReturnType<typeof result>>();
  const withdrawn=result({decision:"decline",receipt:nextReceipt});
  api.rpc.mockResolvedValueOnce(result()).mockReturnValueOnce(late.promise).mockResolvedValueOnce(withdrawn);
  await open();
  fireEvent.click(await screen.findByRole("button",{name:"Withdraw acceptance"}));
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole("button",{name:"Confirm withdrawal"}));
    await act(async()=>{await vi.advanceTimersByTimeAsync(120000);});
    expect(screen.queryByText("Accepted")).toBeNull();
    await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Check again"}));});
    await act(async()=>late.resolve(withdrawn));
    expect(screen.getByText("Declined")).toBeTruthy();
    expect(screen.getByText(nextReceipt)).toBeTruthy();
    expect(api.rpc.mock.calls.map(([,args])=>args.choice)).toEqual(["read","decline","read"]);
  } finally { vi.useRealTimers(); }
});

it("offers a fresh read after opening a hidden page without fetching in the background",async()=>{
  const hidden=vi.spyOn(document,"hidden","get").mockReturnValue(true);
  try {
    await open();
    expect(api.rpc).not.toHaveBeenCalled();
    hidden.mockReturnValue(false);
    fireEvent.click(screen.getByRole("button",{name:"Check again"}));
    expect(await screen.findByText(receipt)).toBeTruthy();
    expect(api.rpc.mock.calls.map(([,args])=>args.choice)).toEqual(["read"]);
  } finally { hidden.mockRestore(); }
});
