import React from "react";
import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import Reset from "@/app/reset-password/page";

const auth=vi.hoisted(()=>({verifyOtp:vi.fn(),exchangeCodeForSession:vi.fn(),resetPasswordForEmail:vi.fn(),onAuthStateChange:()=>({data:{subscription:{unsubscribe:vi.fn()}}})}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{auth}}));
vi.mock("@/components/brand/PlaybookLogo",()=>({default:()=>null}));
vi.mock("@hcaptcha/react-hcaptcha",()=>({default:({onVerify,onExpire,onError}:{onVerify:(token:string)=>void;onExpire:()=>void;onError:()=>void})=>
  <><button type="button" onClick={()=>onVerify("fixture")}>Complete fixture</button>
    <button type="button" onClick={onExpire}>Expire fixture</button>
    <button type="button" onClick={onError}>Fail fixture</button></>}));
afterEach(()=>{cleanup();window.history.replaceState(null,"","/");vi.unstubAllEnvs();vi.clearAllMocks()});
async function open(){
  vi.stubEnv("NEXT_PUBLIC_HCAPTCHA_SITE_KEY","fixture");
  render(<Reset/>);
  fireEvent.change(await screen.findByLabelText("Email"),{target:{value:"sample@example.org"}});
  fireEvent.click(screen.getByText("Complete fixture"));
  return screen.getByRole("button",{name:"Send reset link"}) as HTMLButtonElement;
}
it.each(["offline","provider","success"])("requires fresh verification after %s without losing the email",async mode=>{
  if(mode==="offline")auth.resetPasswordForEmail.mockRejectedValueOnce(new Error("offline"));
  else auth.resetPasswordForEmail.mockResolvedValueOnce({error:mode==="provider"?{}:null});
  const send=await open();
  fireEvent.click(send);
  await waitFor(()=>expect(screen.getByText("Send reset link")).toBeTruthy());
  expect(send.disabled).toBe(true);
  expect(screen.getByDisplayValue("sample@example.org")).toBeTruthy();
  fireEvent.click(send);
  expect(auth.resetPasswordForEmail).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Complete fixture"));
  expect(send.disabled).toBe(false);
});
it.each(["Expire","Fail"])("lets the user restart a failed challenge (%s) without sending",async mode=>{
  const send=await open();
  fireEvent.click(screen.getByText(mode+" fixture"));
  fireEvent.click(screen.getByText("Reload security check"));
  expect(send.disabled).toBe(true);
  expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("sample@example.org")).toBeTruthy();
});

it.each(["missing", "rejected"])("offers a same-browser retry on %s verifier without resending", async mode => {
  vi.stubEnv("NEXT_PUBLIC_HCAPTCHA_SITE_KEY","fixture");
  window.history.replaceState(null,"","/reset-password?code=fixture");
  if (mode === "missing") auth.exchangeCodeForSession.mockRejectedValueOnce(new Error("missing"));
  else auth.exchangeCodeForSession.mockResolvedValueOnce({data:{session:null},error:{message:"rejected"}});
  render(<Reset/>);
  expect(await screen.findByText(/Request a fresh link here/)).toBeTruthy();
  expect(location.search).toBe("");
  expect(screen.queryByLabelText("New password")).toBeNull();
  expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  expect((screen.getByRole("button", {name:"Send reset link"}) as HTMLButtonElement).disabled).toBe(true);
});

it.each([
  "?code=fixture&access_token=unsupported",
  "?token_hash=fixture&refresh_token=unsupported",
  "?code=fixture&error_description=expired",
  "?token_hash=fixture#error_description=expired",
  "?token_hash=fixture&type=recovery#type=signup",
  "?code=first&code=second",
  "?token_hash=fixture&type=recovery&type=signup",
  "?code=fixture&token_hash=other",
  "?error_code=otp_expired#error_description=expired",
  "?code=fixture#access_token=unsupported",
  "#refresh_token=unsupported",
])("clears an invalid recovery address without exchanging or resending (%#)", async suffix => {
  window.history.replaceState(null, "", "/reset-password" + suffix);
  const entries = history.length;
  render(<React.StrictMode><Reset/></React.StrictMode>);
  await screen.findByLabelText("Email");
  expect(location.pathname + location.search + location.hash).toBe("/reset-password");
  expect(history.length).toBe(entries);
  expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
  expect(auth.verifyOtp).not.toHaveBeenCalled();
  expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("New password")).toBeNull();
});

it("removes the token before verification and exchanges exactly once under effect replay", async () => {
  window.history.replaceState(null, "", "/reset-password?token_hash=fixture&type=recovery");
  const entries = history.length;
  let addressAtExchange = "";
  auth.verifyOtp.mockImplementationOnce(async () => {
    addressAtExchange = location.pathname + location.search + location.hash;
    return { data: { session: { user: { id: "fixture" } } }, error: null };
  });
  render(<React.StrictMode><Reset/></React.StrictMode>);
  await screen.findByLabelText("New password");
  expect(addressAtExchange).toBe("/reset-password");
  expect(history.length).toBe(entries);
  expect(auth.verifyOtp).toHaveBeenCalledExactlyOnceWith({ token_hash: "fixture", type: "recovery" });
  expect(auth.exchangeCodeForSession).not.toHaveBeenCalled();
});
