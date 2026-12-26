import React from "react";
import { act, fireEvent, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CanonicalRoleIdentityBoundary from "@/components/role-os/CanonicalRoleIdentityBoundary";
import VerifiedRoleActivationBridge from "@/components/role-os/VerifiedRoleActivationBridge";

let identity: (event:string,session:{user:{id:string}}|null)=>void;
const mocks = vi.hoisted(() => ({ unsubscribe: vi.fn(), replace: vi.fn(), getUser: vi.fn(), maybeSingle: vi.fn(), fetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: {
  auth: { getUser: mocks.getUser, onAuthStateChange: (callback:typeof identity) => {
    identity=callback;
    return {data:{subscription:{unsubscribe:mocks.unsubscribe}}};
  } },
  from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mocks.maybeSingle }) }) }),
} }));
vi.mock("@/components/role-os/dashboards/RoleDashboardExperience", () => ({ default: () => <p>Approved dashboard</p> }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "synthetic" } }, error: null });
  mocks.fetch.mockResolvedValue(Response.json({ request: null }));
  vi.stubGlobal("fetch", mocks.fetch);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const show = () => render(<VerifiedRoleActivationBridge role="educator" roleOS="educator"
  verificationEndpoint="/api/educator-verification"><p>Private educator verification</p></VerifiedRoleActivationBridge>);

describe("verification dashboard role entry boundary", () => {
  it("redirects another role without rendering or fetching educator verification", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id:"synthetic", is_active:true, role: "family", profile_mode: "family", onboarding_completed: true }, error: null });
    show();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/family-os"));
    expect(screen.queryByText("Private educator verification")).toBeNull();
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("requires completed onboarding before mounting role verification", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id:"synthetic", is_active:true, role: "educator", profile_mode: "educator", onboarding_completed: false }, error: null });
    show();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledWith("/start?first=1&role=educator"));
    expect(mocks.fetch).not.toHaveBeenCalled();
  });
  it("preserves the matching role's unapproved verification experience", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: { id:"synthetic", is_active:true, role: "educator", profile_mode: "educator", onboarding_completed: true }, error: null });
    show();
    expect(await screen.findByText("Private educator verification")).toBeTruthy();
    await waitFor(() => expect(mocks.fetch).toHaveBeenCalledWith("/api/educator-verification", { cache: "no-store" }));
    expect(screen.queryByText("Approved dashboard")).toBeNull();
  });
});

const profile = {id:"synthetic",is_active:true,role:"brand-partner",onboarding_completed:true};
function brand() {
  return render(<CanonicalRoleIdentityBoundary role="brand-partner">
    <div>Private partner registration</div>
  </CanonicalRoleIdentityBoundary>);
}
const hidden = () => expect(screen.queryByText("Private partner registration")).toBeNull();
describe("account lifecycle",()=>{
  it.each([{is_active:false},{is_active:null},{id:"wrong"},{role:"admin",profile_mode:"brand-partner"},
    {role:"founder",profile_mode:"brand-partner"},{onboarding_completed:"true"}])("locks invalid account %#",async change=>{
    mocks.maybeSingle.mockResolvedValue({data:{...profile,...change}});
    brand();
    await waitFor(()=>expect(mocks.maybeSingle).toHaveBeenCalled());
    hidden();
  });
  it("clears registration on sign-out and unsubscribes",async()=>{
    mocks.maybeSingle.mockResolvedValue({data:profile});
    const page=brand();
    await screen.findByText("Private partner registration");
    act(()=>identity("SIGNED_OUT",null));
    hidden();
    expect(mocks.replace).toHaveBeenCalledWith("/login");
    page.unmount();
    expect(mocks.unsubscribe).toHaveBeenCalledOnce();
  });
  it("keeps a same-user refresh but closes the previous account before rerouting",async()=>{
    mocks.maybeSingle.mockResolvedValue({data:profile});
    brand();
    await screen.findByText("Private partner registration");
    act(()=>identity("TOKEN_REFRESHED",{user:{id:"synthetic"}}));
    expect(screen.getByText("Private partner registration")).toBeTruthy();
    mocks.getUser.mockResolvedValue({data:{user:{id:"new"}}});
    mocks.maybeSingle.mockResolvedValue({data:{...profile,id:"new",role:"family"}});
    act(()=>identity("SIGNED_IN",{user:{id:"new"}}));
    hidden();
    await waitFor(()=>expect(mocks.replace).toHaveBeenCalledWith("/family-os"));
    hidden();
  });
  it("ignores a delayed profile after sign-out",async()=>{
    const pending=Promise.withResolvers<{data:typeof profile}>();
    mocks.maybeSingle.mockReturnValueOnce(pending.promise);
    brand();
    await waitFor(()=>expect(mocks.maybeSingle).toHaveBeenCalled());
    act(()=>identity("SIGNED_OUT",null));
    await act(async()=>pending.resolve({data:profile}));
    hidden();
  });
  it("checks account status again on history restore",async()=>{
    mocks.maybeSingle.mockResolvedValueOnce({data:profile}).mockResolvedValue({data:{...profile,is_active:false}});
    brand();
    await screen.findByText("Private partner registration");
    fireEvent(window,new PageTransitionEvent("pagehide",{persisted:true}));
    hidden();
    fireEvent(window,new PageTransitionEvent("pageshow",{persisted:true}));
    await waitFor(()=>expect(mocks.maybeSingle).toHaveBeenCalledTimes(2));
    hidden();
  });
});

describe("session recovery",()=>{
  it("opens a clean registration for an eligible replacement account",async()=>{
    mocks.maybeSingle.mockResolvedValue({data:profile});
    const page=render(<CanonicalRoleIdentityBoundary role="brand-partner">
      <input aria-label="Registration" defaultValue=""/>
    </CanonicalRoleIdentityBoundary>);
    fireEvent.change(await screen.findByLabelText("Registration"),{target:{value:"Previous applicant"}});
    mocks.getUser.mockResolvedValue({data:{user:{id:"pine"}}});
    mocks.maybeSingle.mockResolvedValue({data:{...profile,id:"pine"}});
    act(()=>identity("SIGNED_IN",{user:{id:"pine"}}));
    expect(screen.queryByDisplayValue("Previous applicant")).toBeNull();
    expect((await screen.findByLabelText("Registration") as HTMLInputElement).value).toBe("");
    page.unmount();
  });
  it("keeps transport details private and the verification child closed",async()=>{
    mocks.maybeSingle.mockRejectedValueOnce(new Error("private database detail"));
    brand();
    expect((await screen.findByRole("alert")).textContent).not.toContain("private database detail");
    hidden();
  });
  it("withholds a role when the replacement identity cannot be confirmed",async()=>{
    mocks.maybeSingle.mockResolvedValue({data:profile});
    brand();
    await screen.findByText("Private partner registration");
    act(()=>identity("SIGNED_IN",{user:{id:"pine"}}));
    expect(await screen.findByRole("alert")).toBeTruthy();
    hidden();
  });
});
