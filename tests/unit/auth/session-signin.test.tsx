import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Callback from "@/app/auth/callback/page";
import Login from "@/app/login/page";
import { SESSION_ACTIVITY_STORAGE_KEY as key } from "@/lib/auth/sessionTimeout";

const mock = vi.hoisted(() => ({
  params: new URLSearchParams(),
  exchange: vi.fn(),
  login: vi.fn(),
  replace: vi.fn(),
  profile: vi.fn(), rpc: vi.fn(),
  session: vi.fn(),
  logout: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: mock.replace }),
  useSearchParams: () => mock.params,
}));
vi.mock("next/image", () => ({ default: () => null }));
vi.mock("@/components/brand/PlaybookLogo", () => ({ default: () => null }));
vi.mock("@hcaptcha/react-hcaptcha", () => ({
  default: ({ onVerify }: { onVerify: (value: string) => void }) =>
    <button type="button" onClick={() => onVerify("fixture")}>Test verification</button>,
}));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    rpc: mock.rpc,
    auth: {
      verifyOtp: mock.exchange,
      setSession: mock.exchange,
      exchangeCodeForSession: mock.exchange,
      signInWithPassword: mock.login,
      getSession: mock.session,
      signOut: mock.logout,
      getUser: async () => ({ data: { user: { id: "one", email_confirmed_at: "verified" } } }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: mock.profile }) }) }),
  },
}));

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_HCAPTCHA_SITE_KEY", "fixture");
  mock.params = new URLSearchParams();
  mock.session.mockResolvedValue({ data: {session:{user:{id:"one"},access_token:"fixture"}} });
  localStorage.setItem(key, "1");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  history.replaceState(null, "", "/");
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it.each([
  ["", "one", false],
  ["code=fixture", "two", false],
  ["code=fixture", "one", true],
  ["token_hash=fixture&type=signup", "one", true],
] as const)("checks callback credentials %s against verified user %s", async (params, id, fresh) => {
  mock.params = new URLSearchParams(params);
  mock.exchange.mockResolvedValue({ data: { session: { user: { id } } } });
  // Stop before the browser redirect.
  mock.profile.mockReturnValue(new Promise(() => {}));
  await act(async () => { render(<Callback />); });
  expect(mock.profile).toHaveBeenCalledTimes(id === "one" ? 1 : 0);
  expect(localStorage.getItem(key)).toBe("1");
  expect(mock.exchange).toHaveBeenCalledTimes(fresh || id==="two" ? 1 : 0);
});

it.each([true, false])("starts a new activity window only after successful password login (success %s)", async success => {
  mock.login.mockResolvedValue(success ? { data: { user: { id: "one" }, session: {access_token:"fixture"} } } : { error: {} });
  mock.profile.mockResolvedValue({ data: { id: "one", role: "admin", is_admin: true, is_active: true } });
  const view = render(<Login />);
  fireEvent.click(screen.getByText("Test verification"));
  await act(async () => { fireEvent.submit(view.container.querySelector("form")!); });
  expect(mock.login).toHaveBeenCalledOnce();
  expect(Number(localStorage.getItem(key)) > 1).toBe(success);
  if (success) expect(mock.replace).toHaveBeenCalledWith("/admin");
  else expect(mock.replace).not.toHaveBeenCalled();
});

it.each([
  "?code=fixture&provider=google&role=family",
  "?token_hash=fixture&type=signup",
  "?provider=google#access_token=fixture&refresh_token=fixture&type=signup",
])("removes query and fragment before exchange at %s", async suffix => {
  history.replaceState(null, "", "/auth/callback" + suffix);
  mock.params = new URLSearchParams(location.search);
  let address = "";
  mock.exchange.mockImplementation(() => {
    address = location.pathname + location.search + location.hash;
    return new Promise(() => {});
  });
  await act(async () => { render(<Callback />); });
  expect(mock.exchange).toHaveBeenCalledOnce();
  expect(address).toBe("/auth/callback");
});

it.each([
  "?code=one&code=two",
  "?type=signup&token_hash=fixture&code=other",
  "?code=fixture#access_token=one&refresh_token=two",
  "?code=fixture&type=recovery",
  "?code=",
  "?error=access_denied",
  "?access_token=one&refresh_token=two",
  "#error=access_denied",
  "#access_token=one&refresh_token=two&type=recovery",
  "#access_token=one&access_token=two&refresh_token=three",
])("rejects ambiguous or failed callbacks without using the current user at %s", async suffix => {
  history.replaceState(null, "", "/auth/callback" + suffix);
  mock.params = new URLSearchParams(location.search);
  mock.exchange.mockReturnValue(new Promise(() => {}));
  mock.profile.mockReturnValue(new Promise(() => {}));
  await act(async () => { render(<Callback />); });
  expect(mock.exchange).not.toHaveBeenCalled();
  expect(mock.profile).not.toHaveBeenCalled();
  expect(localStorage.getItem(key)).toBe("1");
  expect(location.search + location.hash).toBe("");
});

it("does not use another stored identity when exchange returned no session", async () => {
  mock.params = new URLSearchParams("code=fixture");
  mock.exchange.mockResolvedValue({ data: { session: null } });
  mock.profile.mockReturnValue(new Promise(() => {}));
  await act(async () => { render(<Callback />); });
  expect(mock.profile).not.toHaveBeenCalled();
  expect(localStorage.getItem(key)).toBe("1");
});

it.each(["returned", "thrown", "changed user", "changed session", "offline", "logout failed", "closed"])(
  "handles profile failure after sign-in without affecting other sessions (%s)", async mode => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const user = { id: "one" };
    const session = { user, access_token: "fixture" };
    const error = new Error("private-provider-detail");
    mock.login.mockResolvedValue({ data: { user, session } });
    if (mode === "thrown") mock.profile.mockRejectedValue(error);
    else mock.profile.mockResolvedValue({ error });
    const current = mode === "changed user" ? { ...session, user: { id: "two" } }
      : mode === "changed session" ? { ...session, access_token: "other" }
      : mode === "closed" ? null : session;
    if (mode === "offline") mock.session.mockRejectedValue(error);
    else mock.session.mockResolvedValue({ data: { session: current }, error: null });
    mock.logout.mockResolvedValue({ error: mode === "logout failed" ? error : null });
    const view = render(<Login />);
    fireEvent.click(screen.getByText("Test verification"));
    await act(async () => { fireEvent.submit(view.container.querySelector("form")!); });
    expect(log).not.toHaveBeenCalled();
    expect(mock.replace).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe("1");
    expect(document.body.textContent).not.toContain(error.message);
    expect(screen.getByText("Security check required.")).toBeTruthy();
    expect(mock.session).toHaveBeenCalledOnce();
    if (["returned", "thrown", "logout failed"].includes(mode)) {
      expect(mock.logout).toHaveBeenCalledExactlyOnceWith({ scope: "local" });
    } else expect(mock.logout).not.toHaveBeenCalled();
    if (["offline", "logout failed"].includes(mode)) expect(screen.getByText(/confirm sign-out/i)).toBeTruthy();
    else if (mode.startsWith("changed")) expect(screen.getByText(/session changed/i)).toBeTruthy();
    else expect(screen.getByText(/access profile/i)).toBeTruthy();
  }
);

it("keeps provider exceptions out of login diagnostics and leaves existing sessions alone", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  mock.login.mockRejectedValue(new Error("private-provider-detail"));
  const view = render(<Login />);
  fireEvent.click(screen.getByText("Test verification"));
  await act(async () => { fireEvent.submit(view.container.querySelector("form")!); });
  expect(screen.getByRole("alert").textContent).toContain("could not complete your login");
  expect(document.body.textContent).not.toContain("private-provider-detail");
  expect(log).not.toHaveBeenCalled();
  expect(mock.logout).not.toHaveBeenCalled();
  expect(mock.replace).not.toHaveBeenCalled();
});

it.each([
  ["invite=inbox",true,true,"mentor","/invitations/received"],
  ["invite="+"b".repeat(64),true,true,"family","/invitations/received"],
  ["invite=inbox",false,true,"family","/start?first=1&role=family&invite=inbox"],
  ["invite=inbox",true,true,"admin","/admin"],
  ["invite=inbox&invite=inbox",true,true,"mentor","/mentor-os"],
  ["invite=https://example.invalid",true,true,"mentor","/mentor-os"],
] as const)("invitation return %s with setup %s and active %s for %s",async(query,done,active,role,expected)=>{
  mock.params=new URLSearchParams(query);
  mock.login.mockResolvedValue({data:{user:{id:"one"},session:{access_token:"fixture"}}});
  mock.profile.mockResolvedValue({data:{id:'one',role,is_admin:role==="admin",is_active:active,onboarding_completed:done}});
  const view=render(<Login/>);
  fireEvent.click(screen.getByText("Test verification"));
  await act(async()=>{fireEvent.submit(view.container.querySelector("form")!);});
  expect(mock.replace).toHaveBeenCalledExactlyOnceWith(expected);
});

it.each([
  ["code=fixture&provider=google&invite=inbox",true,"/invitations/received"],
  ["type=signup&token_hash=fixture&invite=inbox",false,"/start?first=1&role=mentor&invite=inbox"],
  ["code=fixture&provider=google&invite=inbox&invite=inbox",true,"/mentor-os"],
  ["code=fixture&provider=google&invite=external",true,"/mentor-os"],
  ["type=signup&token_hash=fixture&invite=inbox",true,"/invitations/received"],
] as const)("uses the verified callback and preserves setup for %s completed %s",async(query,complete,path)=>{
  mock.params=new URLSearchParams(query);
  mock.exchange.mockResolvedValue({data:{session:{user:{id:"one"},access_token:"fixture"}}});
  mock.profile.mockResolvedValue({data:{role:"mentor",id:"one",is_active:true,onboarding_completed:complete}});
  mock.rpc.mockResolvedValue({error:null});
  const replace=vi.fn();
  const browser=Object.create(window);
  Object.defineProperty(browser,"location",{value:{hash:"",search:"",replace}});
  vi.stubGlobal("window",browser);
  await act(async()=>{render(<Callback/>);});
  expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("initialize_playbook_profile",{desired_role:"mentor"});
  expect(replace).toHaveBeenCalledExactlyOnceWith(path);
});

const unavailable = [
  {role:"family",is_active:false}, {role:"mentor",is_active:null},
  {role:"admin",profile_mode:"scholar",is_active:true,is_admin:false},
  {role:"founder",profile_mode:"family",is_active:true},
  {role:"constructor",is_active:true}, {role:null,is_active:true}
];
it.each(unavailable)("blocks password routing and clears only this local session for %j",async fields=>{
  const user={id:"one",user_metadata:{role:"family"}};
  const session={user,access_token:"fixture"};
  mock.params=new URLSearchParams("invite=inbox");
  mock.login.mockResolvedValue({data:{user,session}});
  mock.profile.mockResolvedValue({data:{id:"one",...fields,onboarding_completed:true}});
  mock.session.mockResolvedValue({data:{session}});
  mock.logout.mockResolvedValue({error:null});
  const view=render(<Login/>);
  fireEvent.click(screen.getByText("Test verification"));
  await act(async()=>{fireEvent.submit(view.container.querySelector("form")!);});
  expect(mock.replace).not.toHaveBeenCalled();
  expect(mock.logout).toHaveBeenCalledExactlyOnceWith({scope:"local"});
  expect(localStorage.getItem(key)).toBe("1");
  expect(screen.getByRole("alert").textContent).toMatch(/access profile/);
});
it.each([...unavailable,{id:"other",role:"mentor",is_active:true}])("blocks callback before profile initialization for %j",async fields=>{
  const session={user:{id:"one"},access_token:"fixture"};
  mock.params=new URLSearchParams("code=fixture&provider=google&invite=inbox");
  mock.exchange.mockResolvedValue({data:{session}});
  mock.profile.mockResolvedValue({data:{id:"one",...fields,onboarding_completed:true}});
  mock.session.mockResolvedValue({data:{session}});
  mock.logout.mockResolvedValue({error:null});
  const replace=vi.fn();
  const browser=Object.create(window);
  Object.defineProperty(browser,"location",{value:{hash:"",search:"",replace}});
  vi.stubGlobal("window",browser);
  await act(async()=>{render(<Callback/>);});
  expect(mock.rpc).not.toHaveBeenCalled();
  expect(mock.logout).toHaveBeenCalledExactlyOnceWith({scope:"local"});
  expect(replace).toHaveBeenCalledExactlyOnceWith("/login?error=profile_unavailable&invite=inbox");
  expect(localStorage.getItem(key)).toBe("1");
});

it.each(["changed account","changed token","unavailable"])("does not clear a replacement callback session (%s)",async reason=>{
  const session={user:{id:"one"},access_token:"fixture"};
  mock.params=new URLSearchParams("code=fixture");
  mock.exchange.mockResolvedValue({data:{session}});
  mock.profile.mockResolvedValue({data:{id:"one",role:"family",is_active:false}});
  if(reason==="unavailable") mock.session.mockRejectedValue(new Error("private"));
  else mock.session.mockResolvedValue({data:{session:reason==="changed account"?
    {...session,user:{id:"two"}}:{...session,access_token:"changed"}}});
  const replace=vi.fn();
  const browser=Object.create(window);
  Object.defineProperty(browser,"location",{value:{hash:"",search:"",replace}});
  vi.stubGlobal("window",browser);
  await act(async()=>{render(<Callback/>);});
  expect(mock.rpc).not.toHaveBeenCalled();
  expect(mock.logout).not.toHaveBeenCalled();
  expect(replace).toHaveBeenCalledExactlyOnceWith(reason==="unavailable"?
    "/login?error=session_unconfirmed":"/login?error=profile_unavailable");
});

it.each(["before initialization","after initialization"])("checks the callback session %s", async stage=>{
  const session={user:{id:"one"},access_token:"fixture"};
  mock.params=new URLSearchParams("code=fixture");
  mock.exchange.mockResolvedValue({data:{session}});
  mock.profile.mockResolvedValue({data:{id:"one",role:"family",is_active:true,onboarding_completed:true}});
  if(stage==="after initialization") mock.session.mockResolvedValueOnce({data:{session}});
  mock.session.mockResolvedValue({data:{session:{user:{id:"two"},access_token:"new"}}});
  mock.rpc.mockResolvedValue({error:null});
  const replace=vi.fn();
  const browser=Object.create(window);
  Object.defineProperty(browser,"location",{value:{hash:"",search:"",replace}});
  vi.stubGlobal("window",browser);
  await act(async()=>{render(<Callback/>);});
  expect(mock.rpc).toHaveBeenCalledTimes(stage==="after initialization"?1:0);
  expect(mock.logout).not.toHaveBeenCalled();
  expect(replace).toHaveBeenCalledExactlyOnceWith("/login?error=profile_unavailable");
  expect(localStorage.getItem(key)).toBe("1");
});
it("stops routing a valid profile if the password session changed while reading it",async()=>{
  const user={id:"one"};
  mock.login.mockResolvedValue({data:{user,session:{user,access_token:"original"}}});
  mock.profile.mockResolvedValue({data:{id:"one",role:"family",is_active:true,onboarding_completed:true}});
  const view=render(<Login/>);
  fireEvent.click(screen.getByText("Test verification"));
  await act(async()=>{fireEvent.submit(view.container.querySelector("form")!);});
  expect(mock.replace).not.toHaveBeenCalled();
  expect(mock.logout).not.toHaveBeenCalled();
  expect(screen.getByText(/session changed/i)).toBeTruthy();
  expect(localStorage.getItem(key)).toBe("1");
});

it.each(["exchange", "identity check", "initialization", "cleanup", "rejection"])(
  "ignores a late callback after leaving during %s", async stage => {
    const session = { user: { id: "one" }, access_token: "fixture" };
    const response = { data: { session } };
    const profile = { data: { id: "one", role: "mentor", is_active: stage !== "cleanup", onboarding_completed: true } };
    const replace = vi.fn();
    const browser = Object.create(window);
    Object.defineProperty(browser, "location", { value: { hash: "", search: "", replace } });
    vi.stubGlobal("window", browser);
    mock.params = new URLSearchParams("code=fixture");
    mock.exchange.mockResolvedValue(response);
    mock.profile.mockResolvedValue(profile);
    mock.rpc.mockResolvedValue({ error: null });
    mock.logout.mockResolvedValue({ error: null });
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    if (stage === "exchange" || stage === "rejection") mock.exchange.mockImplementationOnce(async () => {
      await held;
      if (stage === "rejection") throw new Error("private provider detail");
      return response;
    });
    if (stage === "identity check" || stage === "cleanup") mock.session.mockReturnValueOnce(held.then(() => response));
    if (stage === "initialization") mock.rpc.mockReturnValueOnce(held.then(() => ({ error: null })));
    const view = render(<StrictMode><Callback /></StrictMode>);
    await act(async () => {});
    expect(mock.exchange).toHaveBeenCalledTimes(1);
    if (stage === "initialization") expect(mock.rpc).toHaveBeenCalledTimes(1);
    if (stage === "cleanup" || stage === "identity check") expect(mock.session).toHaveBeenCalledTimes(1);
    view.unmount();
    await act(async () => release());
    if (stage === "exchange") expect(mock.profile).not.toHaveBeenCalled();
    expect(mock.rpc).toHaveBeenCalledTimes(stage === "initialization" ? 1 : 0);
    expect(mock.logout).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe("1");
  });

it("closes a stalled callback without auto-replay or late profile initialization", async () => {
  vi.useFakeTimers();
  try {
    mock.params = new URLSearchParams("code=fixture");
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    mock.exchange.mockImplementation(async () => {
      await wait;
      return { data: { session: { user: { id: "one" }, access_token: "fixture" } } };
    });
    await act(async () => { render(<StrictMode><Callback /></StrictMode>); });
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(screen.getByRole("link", { name: "Return to sign in" }).getAttribute("href")).toBe("/login");
    await act(async () => release());
    expect(mock.exchange).toHaveBeenCalledTimes(1);
    expect(mock.profile).not.toHaveBeenCalled();
    expect(mock.rpc).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe("1");
  } finally {
    vi.useRealTimers();
  }
});

it("leaves a stalled password login closed when a late success arrives", async () => {
  vi.useFakeTimers();
  try {
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    mock.login.mockImplementation(async () => {
      await wait;
      return { data: { user: { id: "one" }, session: { access_token: "fixture" } } };
    });
    const view = render(<Login />);
    fireEvent.click(screen.getByText("Test verification"));
    await act(async () => { fireEvent.submit(view.container.querySelector("form")!); });
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(screen.getByRole("button", { name: "Reload to retry" })).toBeTruthy();
    await act(async () => release());
    expect(mock.login).toHaveBeenCalledOnce();
    expect(mock.profile).not.toHaveBeenCalled();
    expect(mock.replace).not.toHaveBeenCalled();
    expect(localStorage.getItem(key)).toBe("1");
  } finally {
    vi.useRealTimers();
  }
});
