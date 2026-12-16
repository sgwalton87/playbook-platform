import React from "react";
import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen,waitFor} from "@testing-library/react";
import Reset from "@/app/reset-password/page";

const auth=vi.hoisted(()=>({resetPasswordForEmail:vi.fn(),onAuthStateChange:()=>({data:{subscription:{unsubscribe:vi.fn()}}})}));
const params=new URLSearchParams();
vi.mock("next/navigation",()=>({useSearchParams:()=>params}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{auth}}));
vi.mock("@/components/brand/PlaybookLogo",()=>({default:()=>null}));
vi.mock("@hcaptcha/react-hcaptcha",()=>({default:({onVerify,onExpire,onError}:{onVerify:(token:string)=>void;onExpire:()=>void;onError:()=>void})=>
  <><button type="button" onClick={()=>onVerify("fixture")}>Complete fixture</button>
    <button type="button" onClick={onExpire}>Expire fixture</button>
    <button type="button" onClick={onError}>Fail fixture</button></>}));
afterEach(()=>{cleanup();vi.unstubAllEnvs();vi.clearAllMocks()});
function open(){
  vi.stubEnv("NEXT_PUBLIC_HCAPTCHA_SITE_KEY","fixture");
  render(<Reset/>);
  fireEvent.change(screen.getByLabelText("Email"),{target:{value:"sample@example.org"}});
  fireEvent.click(screen.getByText("Complete fixture"));
  return screen.getByRole("button",{name:"Send reset link"}) as HTMLButtonElement;
}
it.each(["offline","provider","success"])("requires fresh verification after %s without losing the email",async mode=>{
  if(mode==="offline")auth.resetPasswordForEmail.mockRejectedValueOnce(new Error("offline"));
  else auth.resetPasswordForEmail.mockResolvedValueOnce({error:mode==="provider"?{}:null});
  const send=open();
  fireEvent.click(send);
  await waitFor(()=>expect(screen.getByText("Send reset link")).toBeTruthy());
  expect(send.disabled).toBe(true);
  expect(screen.getByDisplayValue("sample@example.org")).toBeTruthy();
  fireEvent.click(send);
  expect(auth.resetPasswordForEmail).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByText("Complete fixture"));
  expect(send.disabled).toBe(false);
});
it.each(["Expire","Fail"])("lets the user restart a failed challenge (%s) without sending",mode=>{
  const send=open();
  fireEvent.click(screen.getByText(mode+" fixture"));
  fireEvent.click(screen.getByText("Reload security check"));
  expect(send.disabled).toBe(true);
  expect(auth.resetPasswordForEmail).not.toHaveBeenCalled();
  expect(screen.getByDisplayValue("sample@example.org")).toBeTruthy();
});
