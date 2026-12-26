import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Toolkit from "@/app/opportunity-toolkit/page";
import { POST } from "@/app/api/portfolio/pdf/route";

type Viewer = { user: {id:string} } | null;
let signal: (event:string, session: Viewer) => void;
const { preview, close, unsubscribe, session, renderPdf } = vi.hoisted(() => ({
  preview: vi.fn(), close: vi.fn(), unsubscribe: vi.fn(), session: vi.fn(), renderPdf: vi.fn(),
}));
vi.mock("@/lib/supabaseClient", () => ({supabase:{auth:{
  onAuthStateChange: (callback: typeof signal) => {
    signal = callback;
    signal("INITIAL_SESSION", {user:{id:"maple"}});
    return {data:{subscription:{unsubscribe}}};
  },
}}}));
vi.mock("@/lib/supabase/server", () => ({requireUser: session}));
vi.mock("@/lib/playbook-record/preview", () => ({previewFile: preview}));
vi.mock("@react-pdf/renderer", async importOriginal => ({
  ...await importOriginal<typeof import("@react-pdf/renderer")>(), renderToBuffer:renderPdf,
}));
const bridge = vi.fn(async (path: string, init:RequestInit) => {
  return POST(new NextRequest("https://example.invalid" + path, {
    method: "POST", headers:init.headers, body: String(init.body),
  }));
});
beforeEach(() => {
  preview.mockReturnValue(close);
  renderPdf.mockResolvedValue(Buffer.from("%PDF-1.4\n%%EOF"));
  const owner = {id:"maple",role:"scholar",is_active:true,onboarding_completed:true};
  session.mockResolvedValue({user:owner,supabase:{from:()=>({select:()=>({eq:()=>({
    maybeSingle:async()=>({data:owner}),
  })})})}});
  vi.stubGlobal("fetch", bridge);
});
afterEach(() => {cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks();});

const fill = (label:string,value:string) => fireEvent.change(screen.getByLabelText(label),{target:{value}});
const button = () => screen.getByRole("button",{name:"Preview portfolio PDF"}) as HTMLButtonElement;
function begin() {
  const page = render(<Toolkit/>);
  fill("Full name","River Example");
  fill("Education details","Fictional Academy");
  return page;
}
it("requires name and selected facts without sending any draft on edit", () => {
  render(<Toolkit/>);
  expect(button().disabled).toBe(true);
  fill("Full name","River Example");
  expect(button().disabled).toBe(true);
  fill("Skills details","Writing");
  expect(button().disabled).toBe(false);
  fireEvent.click(screen.getByLabelText("Include Skills"));
  expect(button().disabled).toBe(true);
  expect(bridge).not.toHaveBeenCalled();
});
it("passes only selected facts in learner order through the handler to the preview", async () => {
  begin();
  fill("Experience details","Omit me");
  fireEvent.click(screen.getByLabelText("Include Experience"));
  fill("Leadership details","Club president");
  fireEvent.click(screen.getByLabelText("Move Leadership up"));
  fireEvent.click(screen.getByLabelText("Move Leadership up"));
  fill("Portfolio purpose","scholarship");
  fill("My goals","Study ecology");
  fill("What I am proud of","Built a garden");
  fireEvent.click(button());
  await waitFor(()=>expect(preview).toHaveBeenCalledOnce());
  const [path,options] = bridge.mock.calls[0];
  expect(path).toBe("/api/portfolio/pdf");
  expect(options).toMatchObject({method:"POST", credentials:"same-origin",cache:"no-store"});
  expect(JSON.parse(String(options.body))).toEqual({
    scholarId:"maple", scholarName:"River Example", headline:"", targetUse:"scholarship",
    sections:[{title:"Leadership",text:"Club president"},{title:"Education",text:"Fictional Academy"}],
    goals:"Study ecology", proudMoments:"Built a garden",
  });
  expect(renderPdf).toHaveBeenCalledOnce();
  expect(JSON.stringify(preview.mock.calls[0][2])).not.toMatch(/Omit me|Coach Taylor/);
  expect(preview.mock.calls[0][1]).toBe("Playbook-Portfolio.pdf");
  act(()=>signal("SIGNED_OUT",null));
  expect(close).toHaveBeenCalled();
  expect(screen.queryByDisplayValue("River Example")).toBeNull();
});
it.each(["switch", "edit", "leave"])("discards a delayed PDF after %s", async action => {
  const pending = Promise.withResolvers<Response>();
  bridge.mockReturnValueOnce(pending.promise);
  const page=begin();
  fireEvent.click(button());
  expect(button().disabled).toBe(true);
  if(action==="switch") act(()=>signal("SIGNED_IN",{user:{id:"pine"}}));
  if(action==="edit") fill("Full name","Updated Example");
  if(action==="leave") fireEvent(window,new PageTransitionEvent("pagehide",{persisted:true}));
  await act(async()=>pending.resolve(new Response("%PDF-1.4\n%%EOF",{headers:{"Content-Type":"application/pdf"}})));
  expect(preview).not.toHaveBeenCalled();
  expect(screen.queryByDisplayValue("River Example")).toBeNull();
  expect(bridge.mock.calls[0][1].signal?.aborted).toBe(true);
  page.unmount();
  expect(unsubscribe).toHaveBeenCalled();
});
it("keeps the same learner draft across token refresh", () => {
  begin();
  act(()=>signal("TOKEN_REFRESHED",{user:{id:"maple"}}));
  expect(screen.getByDisplayValue("River Example")).toBeTruthy();
  expect(button().disabled).toBe(false);
});
it.each([401,403,503,200])("withholds bad replies (%s) and allows a deliberate retry", async status => {
  begin();
  bridge.mockResolvedValueOnce(new Response("private failure",{status}));
  fireEvent.click(button());
  expect((await screen.findByRole("alert")).textContent).not.toContain("private failure");
  expect(preview).not.toHaveBeenCalled();
  expect(bridge).toHaveBeenCalledOnce();
  expect(button().disabled).toBe(false);
});

it("takes a selected draft through real rendering, Save PDF and viewer cleanup", async () => {
  const renderer = await vi.importActual<typeof import("@react-pdf/renderer")>("@react-pdf/renderer");
  const dialog = await vi.importActual<typeof import("@/lib/playbook-record/preview")>("@/lib/playbook-record/preview");
  renderPdf.mockImplementationOnce(renderer.renderToBuffer);
  preview.mockImplementationOnce(dialog.previewFile);
  const create = vi.fn<(file: Blob) => string>(() => "blob:synthetic-portfolio");
  const revoke = vi.fn();
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = create;
    static revokeObjectURL = revoke;
  });
  const original = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, "showModal");
  Object.defineProperty(HTMLDialogElement.prototype,"showModal",{
    configurable:true, value(this:HTMLDialogElement) {this.open=true;},
  });
  try {
    begin();
    fill("My goals","Study ecology");
    fill("Skills details","Excluded detail");
    fireEvent.click(screen.getByLabelText("Include Skills"));
    fireEvent.click(button());
    const save = await screen.findByRole("link",{name:"Save PDF"},{timeout:4000});
    expect(save.getAttribute("download")).toBe("Playbook-Portfolio.pdf");
    expect(save.getAttribute("href")).toBe("blob:synthetic-portfolio");
    const file = create.mock.calls[0][0];
    expect(file.type).toBe("application/pdf");
    expect(file.size).toBeGreaterThan(1000);
    const text = screen.getByRole("dialog").textContent;
    expect(text).toContain("Study ecology");
    expect(text).not.toMatch(/Excluded detail|Coach Taylor/);
    act(()=>signal("SIGNED_IN",{user:{id:"pine"}}));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(revoke).toHaveBeenCalledWith("blob:synthetic-portfolio");
  } finally {
    if(original) Object.defineProperty(HTMLDialogElement.prototype,"showModal",original);
    else Reflect.deleteProperty(HTMLDialogElement.prototype,"showModal");
  }
});
