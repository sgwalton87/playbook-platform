import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import AthletePage from "@/app/profile/athlete/page";
import Profile from "@/app/profile/page";
import { hasSafetyAcceptance } from "@/lib/onboarding/safetyChoice";
import RolePage from "@/app/profile/role/page";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { COMMUNITY_POLICY_VERSION } from "@/lib/trust/communityStandards";

const api = vi.hoisted(() => ({
  getUser: vi.fn(), rpc: vi.fn(), single: vi.fn(), maybeSingle: vi.fn(),
  listeners: new Set<(event: string, session: { user: { id: string } } | null) => void>(),
  router: { replace: vi.fn(), push: vi.fn() },
}));
vi.mock("next/navigation", () => ({ useRouter: () => api.router }));
vi.mock("@/components/profile/AuthorizedAdminAccess", () => ({ default: () => null }));
vi.mock("@/components/profile/BrandPartnerLogoControl", () => ({ default: () => null }));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getUser: api.getUser,
      onAuthStateChange: (listener: (event: string, session: { user: { id: string } } | null) => void) => {
        api.listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => api.listeners.delete(listener) } } };
      },
    },
    from: () => ({ select: () => ({ eq: () => ({ single: api.single, maybeSingle: api.maybeSingle }) }) }),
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
  api.getUser.mockResolvedValue({ data: { user: { id: "fixture" } } });
  api.single.mockResolvedValue({ data: { id, role, is_active: true, onboarding_data: { community_safety_agreed: true } } });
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
  act(() => api.listeners.forEach(listener => listener("SIGNED_OUT", null)));
  await act(async () => finish(result()));
  expect(screen.queryByText(receipt)).toBeNull();
  expect(screen.queryByRole("button", { name: "My Agreements" })).toBeNull();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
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

const baseline = { data: { id: "fixture", role: "scholar", is_active: true, onboarding_data: { community_safety_agreed: true } } };
const saveButton = () => screen.getByRole("button", { name: "Save & verify now" });
const agreements = () => screen.getByRole("button", { name: "My Agreements" });
const school = () => document.getElementById("school") as HTMLInputElement;
const changeSchool = (value: string) => fireEvent.change(school(), { target: { value } });
async function editSchool() {
  render(<RolePage />);
  await screen.findByRole("button", { name: "My Agreements" });
  changeSchool("First fixture school");
}
function verified(index: number, revision: string, role = "scholar") {
  return { data: { ...api.rpc.mock.calls[index][1].patch, editor_revision: revision, id: "fixture", role, is_active: true } };
}

it("keeps edits typed during verification and uses the confirmed revision for the next save", async () => {
  const late = Promise.withResolvers<unknown>();
  api.maybeSingle.mockResolvedValueOnce(baseline).mockReturnValueOnce(late.promise);
  api.rpc.mockResolvedValueOnce({ data: { saved: true, revision: "rev1" } })
    .mockResolvedValueOnce({ data: { saved: true, revision: "rev2" } });
  await editSchool();
  await act(async () => { fireEvent.click(saveButton()); });
  expect(api.maybeSingle).toHaveBeenCalledTimes(2);
  changeSchool("Second fixture school");
  const first = verified(0, "rev1");
  await act(async () => late.resolve(first));
  expect(school().value).toBe("Second fixture school");
  expect(agreements()).toHaveProperty("disabled", true);
  expect(screen.getByText(/Earlier changes saved/)).toBeTruthy();
  api.maybeSingle.mockResolvedValueOnce(first).mockImplementationOnce(async () => verified(1, "rev2"));
  await act(async () => { fireEvent.click(saveButton()); });
  expect(api.rpc.mock.calls[1]).toEqual(["confirm_profile_changes", expect.objectContaining({
    expected_revision: "rev1", patch: expect.objectContaining({ school: "Second fixture school" }),
  })]);
  expect(agreements()).toHaveProperty("disabled", false);
  changeSchool("Third fixture school");
  expect(screen.queryByText(/Saved and verified/)).toBeNull();
  expect(agreements()).toHaveProperty("disabled", true);
});

it.each(["freshness", "write", "readback"])("keeps a timed-out %s from completing a save later", async stage => {
  const late = Promise.withResolvers<unknown>();
  const saved = { data: { saved: true, revision: "rev1" } };
  api.maybeSingle.mockResolvedValue(baseline);
  if (stage === "freshness") api.maybeSingle.mockReturnValueOnce(late.promise);
  if (stage === "readback") api.maybeSingle.mockResolvedValueOnce(baseline).mockReturnValueOnce(late.promise);
  api.rpc.mockResolvedValue(saved);
  if (stage === "write") api.rpc.mockReturnValueOnce(late.promise);
  await editSchool();
  vi.useFakeTimers();
  try {
    await act(async () => { fireEvent.click(saveButton()); });
    await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
    expect(saveButton()).toHaveProperty("disabled", false);
    expect(agreements()).toHaveProperty("disabled", true);
    expect(school().value).toBe("First fixture school");
    expect(api.rpc).toHaveBeenCalledTimes(stage === "freshness" ? 0 : 1);
    const count = stage === "freshness" ? 0 : 1;
    api.maybeSingle.mockResolvedValueOnce(baseline).mockImplementationOnce(async () => verified(count, "rev1"));
    await act(async () => { fireEvent.click(saveButton()); });
    expect(agreements()).toHaveProperty("disabled", false);
    if (count) expect(api.rpc.mock.calls[1][1].retry_key).toBe(api.rpc.mock.calls[0][1].retry_key);
    changeSchool("Later fixture school");
    await act(async () => late.resolve(stage === "freshness" ? baseline : stage === "write" ? saved : verified(0, "rev1")));
    expect(api.maybeSingle).toHaveBeenCalledTimes(stage === "readback" ? 4 : 3);
    expect(api.rpc).toHaveBeenCalledTimes(count + 1);
    expect(agreements()).toHaveProperty("disabled", true);
    expect(school().value).toBe("Later fixture school");
  } finally { vi.useRealTimers(); }
});

it("does not submit an edit after leaving the profile during the freshness check", async () => {
  const late = Promise.withResolvers<unknown>();
  api.maybeSingle.mockReturnValueOnce(late.promise);
  await editSchool();
  fireEvent.click(saveButton());
  cleanup();
  await act(async () => late.resolve(baseline));
  expect(api.rpc).not.toHaveBeenCalled();
});

it.each(["authentication", "profile"])("recovers a stalled %s read and ignores its late response", async stage => {
  const late = Promise.withResolvers<unknown>();
  if (stage === "authentication") api.getUser.mockReturnValueOnce(late.promise);
  else api.single.mockReturnValueOnce(late.promise);
  vi.useFakeTimers();
  try {
    await act(async () => { render(<RolePage />); });
    await act(async () => { await vi.advanceTimersByTimeAsync(120000); });
    expect(screen.queryByRole("button", { name: "My Agreements" })).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Try again" })); });
    changeSchool("Recovered fixture school");
    await act(async () => late.resolve(stage === "authentication"
      ? { data: { user: null } }
      : { data: { id: "fixture", role: "scholar", onboarding_data: { school: "Old fixture school" } } }));
    expect(api.router.replace).not.toHaveBeenCalled();
    expect(school().value).toBe("Recovered fixture school");
    expect(agreements()).toHaveProperty("disabled", true);
    expect(api.rpc).not.toHaveBeenCalled();
    expect(api.getUser).toHaveBeenCalledTimes(2);
  } finally { vi.useRealTimers(); }
});

it("offers a read-only retry after a profile read error", async () => {
  api.single.mockResolvedValueOnce({ data: null, error: { message: "fixture internal error" } });
  render(<RolePage />);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByRole("button", { name: "My Agreements" });
  expect(api.getUser).toHaveBeenCalledTimes(2);
  expect(api.rpc).not.toHaveBeenCalled();
});

it("keeps rejected reads private and allows an explicit retry", async () => {
  api.getUser.mockRejectedValueOnce(new Error("private fixture error"));
  render(<RolePage />);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await screen.findByRole("button", { name: "My Agreements" });
  api.maybeSingle.mockRejectedValueOnce(new Error("private fixture error"));
  changeSchool("Private fixture school");
  await act(async () => { fireEvent.click(saveButton()); });
  expect(screen.queryByText(/private fixture error/)).toBeNull();
  expect(agreements()).toHaveProperty("disabled", true);
  expect(saveButton()).toHaveProperty("disabled", false);
  expect(api.rpc).not.toHaveBeenCalled();
});

it.each(["SIGNED_OUT", "SIGNED_IN"])("clears private edits and stops a pending save on %s for a different session", async event => {
  const late = Promise.withResolvers<unknown>();
  api.maybeSingle.mockReturnValueOnce(late.promise);
  await editSchool();
  act(() => api.listeners.forEach(listener => listener("TOKEN_REFRESHED", { user: { id: "fixture" } })));
  expect(school().value).toBe("First fixture school");
  fireEvent.click(saveButton());
  act(() => api.listeners.forEach(listener => listener(event, event === "SIGNED_OUT" ? null : { user: { id: "other" } })));
  await act(async () => late.resolve(baseline));
  expect(api.rpc).not.toHaveBeenCalled();
  expect(screen.queryByDisplayValue("First fixture school")).toBeNull();
  expect(screen.queryByRole("button", { name: "My Agreements" })).toBeNull();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  cleanup();
  expect(api.listeners.size).toBe(0);
});

it("protects the athlete's newer team during save and clears it on account change", async () => {
  setup("scholar-athlete");
  const late = Promise.withResolvers<unknown>();
  api.maybeSingle.mockResolvedValueOnce({data:{...baseline.data,role:"scholar-athlete"}}).mockReturnValueOnce(late.promise);
  api.rpc.mockResolvedValueOnce({ data: { saved: true, revision: "rev1" } });
  render(<AthletePage />);
  const team = await screen.findByLabelText("Current team / club", { exact: true });
  fireEvent.change(team, { target: { value: "First fixture team" } });
  await act(async () => { fireEvent.click(saveButton()); });
  fireEvent.change(team, { target: { value: "Second fixture team" } });
  await act(async () => late.resolve(verified(0, "rev1", "scholar-athlete")));
  expect(screen.getByDisplayValue("Second fixture team")).toBeTruthy();
  expect(saveButton()).toHaveProperty("disabled", false);
  expect(screen.queryByRole("button", { name: "My Agreements" })).toBeNull();
  act(() => api.listeners.forEach(listener => listener("SIGNED_IN", { user: { id: "other" } })));
  expect(screen.queryByDisplayValue("Second fixture team")).toBeNull();
  expect(api.rpc).toHaveBeenCalledTimes(1);
});

it("ignores a delayed profile read after the account changes", async () => {
  const late = Promise.withResolvers<unknown>();
  api.single.mockReturnValueOnce(late.promise);
  await act(async () => { render(<RolePage />); });
  expect(api.single).toHaveBeenCalledTimes(1);
  act(() => api.listeners.forEach(listener => listener("SIGNED_IN", { user: { id: "other" } })));
  await act(async () => late.resolve({ data: { id: "fixture", role: "scholar", onboarding_data: { school: "Former school" } } }));
  expect(screen.queryByDisplayValue("Former school")).toBeNull();
  expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  expect(api.rpc).not.toHaveBeenCalled();
});

it.each([
  { is_active: false }, { is_active: null }, { is_active: undefined },
  { role:"admin", profile_mode:"scholar" }, { role:"founder", profile_mode:"scholar" },
  { role:"constructor" },
])("withholds profile and agreements before opening an unavailable account %j",async change=>{
  api.single.mockResolvedValueOnce({data:{...baseline.data,...change}});
  await act(async()=>{render(<RolePage/>);});
  expect(screen.queryByRole("button",{name:"My Agreements"})).toBeNull();
  expect(screen.queryByRole("button",{name:"Save & verify now"})).toBeNull();
  expect(screen.getByRole("button",{name:"Try again"})).toBeTruthy();
  expect(api.rpc).not.toHaveBeenCalled();
});

it.each(["before","after"])("clears answers when access changes %s submission", async phase=>{
  await editSchool();
  const changed={data:{...baseline.data,role:"mentor"}};
  if(phase==="before") api.maybeSingle.mockResolvedValueOnce(changed);
  else {
    api.maybeSingle.mockResolvedValueOnce(baseline).mockImplementationOnce(async()=>verified(0,"rev1","mentor"));
    api.rpc.mockResolvedValueOnce({data:{saved:true, revision:"rev1"}});
  }
  await act(async()=>{fireEvent.click(saveButton());});
  expect(api.rpc).toHaveBeenCalledTimes(phase==="before"?0:1);
  expect(screen.queryByDisplayValue("First fixture school")).toBeNull();
  expect(screen.queryByText(/Saved and verified/)).toBeNull();
  expect(screen.queryByRole("button",{name:"My Agreements"})).toBeNull();
  fireEvent.click(screen.getByRole("button",{name:"Try again"}));
  await screen.findByRole("button",{name:"My Agreements"});
  expect(api.rpc).toHaveBeenCalledTimes(phase==="before"?0:1);
});

it.each([
  {data:null,error:null}, {data:null,error:{code:"42501"}},
  {data:{...baseline.data,id:"other"}}, {data:{...baseline.data,is_active:false}},
  {data:{...baseline.data,role:"admin",profile_mode:"scholar"}}
])("drops private edits after a failed account check %j",async response=>{
  await editSchool();
  api.maybeSingle.mockResolvedValueOnce(response);
  await act(async()=>{fireEvent.click(saveButton());});
  expect(api.rpc).not.toHaveBeenCalled();
  expect(screen.queryByDisplayValue("First fixture school")).toBeNull();
  expect(screen.getByRole("button",{name:"Try again"})).toBeTruthy();
});

it("protects the athlete editor when an active account becomes inactive",async()=>{
  setup("scholar-athlete");
  render(<AthletePage/>);
  fireEvent.change(await screen.findByLabelText("Current team / club",{exact:true}),{target:{value:"Team fixture"}});
  api.maybeSingle.mockResolvedValueOnce({data:{...baseline.data,role:"scholar-athlete",is_active:false}});
  await act(async()=>{fireEvent.click(saveButton());});
  expect(api.rpc).not.toHaveBeenCalled();
  expect(screen.queryByDisplayValue("Team fixture")).toBeNull();
});

it.each([{code:"42501"},{status:401},{status:403}])("clears the editor when the database denies the write after a valid read %j",async denial=>{
  await editSchool();
  api.maybeSingle.mockResolvedValueOnce(baseline);
  api.rpc.mockResolvedValueOnce({data:null,status:denial.status,error:{code:denial.code,message:"private detail"}});
  await act(async()=>{fireEvent.click(saveButton());});
  expect(screen.queryByDisplayValue("First fixture school")).toBeNull();
  expect(screen.queryByText("private detail")).toBeNull();
  expect(screen.getByRole("button",{name:"Try again"})).toBeTruthy();
  expect(api.rpc).toHaveBeenCalledTimes(1);
  expect(api.maybeSingle).toHaveBeenCalledTimes(1);
});

it.each(PUBLIC_ONBOARDING_ROLES)("re-signs in /profile for %s with a new receipt for the same instant", async role => {
  setup(role);
  api.rpc.mockResolvedValueOnce(result({ role, decision: "review" }))
    .mockResolvedValueOnce(result({ role, receipt: nextReceipt, at: "2026-12-24T10:00:00.000081Z" }))
    .mockResolvedValueOnce(result({ role, receipt: nextReceipt, at: "2026-12-24T02:00:00.000081-08:00" }));
  render(<Profile />);
  fireEvent.click(await screen.findByRole("button", { name: "My Agreements" }));
  fireEvent.click(await screen.findByLabelText(/I have read/));
  fireEvent.click(screen.getByRole("button", { name: "Accept this version" }));
  await screen.findByText(nextReceipt);
  expect(screen.queryByText(receipt)).toBeNull();
  expect(api.rpc.mock.calls.map(([, a]) => [a.expected_role, a.choice, a.prior_receipt]))
    .toEqual([[role, "read", null], [role, "accept", receipt], [role, "read", null]]);
});

it.each(["accept", "decline"])("withholds a reused receipt on %s even if returned twice", async decision => {
  api.rpc.mockResolvedValueOnce(result({ decision: "review" })).mockResolvedValue(result({ decision }));
  await open();
  await screen.findByText("Review required");
  if (decision === "accept") fireEvent.click(screen.getByLabelText(/I have read/));
  fireEvent.click(screen.getByRole("button", { name: decision === "accept" ? "Accept this version" : "Decline this version" }));
  await screen.findByRole("button", { name: "Check again" });
  expect(screen.queryByText(receipt)).toBeNull();
  expect(api.rpc.mock.calls.map(([, a]) => a.choice)).toEqual(["read", decision]);
});

it("withholds a decision if readback differs by one microsecond", async () => {
  api.rpc.mockResolvedValueOnce(result({ decision: "review" }))
    .mockResolvedValueOnce(result({ decision: "decline", receipt: nextReceipt, at: "2026-12-24T10:00:00.000081Z" }))
    .mockResolvedValueOnce(result({ decision: "decline", receipt: nextReceipt, at: "2026-12-24T10:00:00.000082Z" }));
  await open();
  fireEvent.click(await screen.findByRole("button", { name: "Decline this version" }));
  await screen.findByRole("button", { name: "Check again" });
  expect(screen.queryByText(nextReceipt)).toBeNull();
  expect(api.rpc).toHaveBeenCalledTimes(3);
});

it.each(["2026-02-30T10:00:00Z", "2026-12-24", "2026-12-24T10:00:00.1234567Z"])(
  "rejects an invalid safety instant %s at the completion boundary", async at => {
    api.rpc.mockResolvedValue(result({ at }));
    expect(await hasSafetyAcceptance(api, "fixture", "scholar", receipt)).toBe(false);
  });
