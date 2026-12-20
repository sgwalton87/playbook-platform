import React from "react";
import { cleanup,fireEvent,render,screen,waitFor } from "@testing-library/react";
import { afterEach,beforeEach,describe,expect,it,vi } from "vitest";
const mocks=vi.hoisted(()=>({getUser:vi.fn(),fetch:vi.fn(),replace:vi.fn(),noDocuments:false,noScreenshot:false}));
vi.mock("next/navigation",()=>({useRouter:()=>({replace:mocks.replace}),usePathname:()=>"/admin"}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{auth:{getUser:mocks.getUser}}}));
import AdminPage from "@/app/admin/verification/page";
const requestId="11111111-1111-4111-8111-111111111111";
const row={request_type:"brand-partner",request_id:requestId,status:"pending",submitted_at:"2026-10-28T18:25:00Z",evidence:{organization_name:"Example Brand"}};
beforeEach(()=>{
 vi.resetAllMocks();mocks.noDocuments=false;mocks.noScreenshot=false;mocks.getUser.mockResolvedValue({data:{user:{id:"reviewer"}}});
 mocks.fetch.mockImplementation(async(url:string,init?:RequestInit)=>{
  if(url.includes("/communications"))return Response.json({communications:[]});
  if(url.includes("/registry/snapshot"))return Response.json({snapshots:mocks.noScreenshot?[]:[{id:"22222222-2222-4222-8222-222222222222",reviewer_id:"33333333-3333-4333-8333-333333333333",source_url:"https://bizfileonline.sos.ca.gov/search/business",captured_at:"2026-11-18T18:00:00Z",source_label:"Reviewer-provided"}]});
  if(url.includes("/brand-review")&&init?.method==="POST")return Response.json({saved:true,delivery:{status:"sent",message:"Accepted by mail server"}});
  if(url.includes("/brand-review"))return Response.json({registry:{human_outcome:"matched_active",source_url:"https://sos.ca.gov",review_note:"Reviewed",safety_reviewed:true},registration:{formation_state:"California",entity_type:"LLC",entity_number:"123",safety_answers:{}}});
  if(url.includes("brand-evidence"))return Response.json({documents:!url.includes("requestId=")||mocks.noDocuments?[]:[{name:"business-card.jpg",type:"Business card",url:"/api/admin/verification/brand-evidence/file?documentId=example"}]});
  return Response.json({requests:[row]});
 });vi.stubGlobal("fetch",mocks.fetch);
});
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
describe("admin dashboard review and invitation",()=>{
 it("requires document acknowledgement and explicit scopes before approval and email",async()=>{
  render(<AdminPage/>);await screen.findByText("Example Brand");
  fireEvent.change(screen.getByLabelText("Review outcome"),{target:{value:"approved"}});
  const approve=screen.getByRole("button",{name:"Approve and send invitation"}) as HTMLButtonElement;expect(approve.disabled).toBe(true);
  fireEvent.click(screen.getByRole("button",{name:"Open submitted evidence"}));
  expect((await screen.findByRole("link",{name:/Business card — view/})).getAttribute("href")).toContain("/brand-evidence/file");
  fireEvent.click(screen.getByRole("checkbox",{name:/I reviewed the business documentation/}));expect(approve.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox",{name:/Approve the requested Brand Partner campaign/}));
  fireEvent.click(screen.getByRole("checkbox",{name:/Approve the requested student-protection/}));expect(approve.disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox",{name:"Confirm applicant email preview"}));await waitFor(()=>expect(approve.disabled).toBe(false));
  fireEvent.click(approve);
  await waitFor(()=>expect(mocks.fetch).toHaveBeenCalledWith("/api/admin/verification/brand-review",expect.objectContaining({method:"POST",body:expect.stringContaining('"outcome":"approved"')})));
 });
 it("blocks California approval when no registry screenshot is retained",async()=>{
  mocks.noScreenshot=true; render(<AdminPage/>);await screen.findByText("Example Brand");
  fireEvent.change(screen.getByLabelText("Review outcome"),{target:{value:"approved"}});
  fireEvent.click(screen.getByRole("button",{name:"Open submitted evidence"}));
  await screen.findByRole("link",{name:/Business card — view/});
  fireEvent.click(screen.getByRole("checkbox",{name:/I reviewed the business documentation/}));
  fireEvent.click(screen.getByRole("checkbox",{name:/Approve the requested Brand Partner campaign/}));
  fireEvent.click(screen.getByRole("checkbox",{name:/Approve the requested student-protection/}));
  expect((screen.getByRole("button",{name:"Approve and send invitation"}) as HTMLButtonElement).disabled).toBe(true);
 });
 it("shows editable approval email templates in the exact preview",async()=>{
  render(<AdminPage/>);await screen.findByText("Example Brand");
  fireEvent.change(screen.getByLabelText("Review outcome"),{target:{value:"approved"}});
  const template=await screen.findByLabelText("Approval email message template");
  fireEvent.change(template,{target:{value:"welcome"}});
  expect(screen.getByLabelText("Email preview").textContent).toContain("Welcome to Playbook!");
  expect((screen.getByLabelText(/Additional message to the applicant/) as HTMLTextAreaElement).value).toContain("Welcome to Playbook!");
  expect(mocks.fetch).not.toHaveBeenCalledWith("/api/admin/verification/brand-review",expect.objectContaining({method:"POST"}));
 });
 it("confirms human-review save only after server readback and never sends an email",async()=>{
  render(<AdminPage/>);await screen.findByText("Example Brand");
  fireEvent.change(screen.getByLabelText("Human registration determination"),{target:{value:"matched_active"}});
  fireEvent.change(screen.getByLabelText("Official record or alternative evidence URL"),{target:{value:"https://sos.ca.gov"}});
  fireEvent.change(screen.getByLabelText("Registration and safeguarding review note"),{target:{value:"Reviewed"}});
  fireEvent.click(screen.getByRole("checkbox",{name:/I completed an individual human safeguarding review/}));
  mocks.fetch.mockImplementationOnce(async()=>Response.json({saved:true}));
  fireEvent.click(screen.getByRole("button",{name:"Save human review"}));
  expect(await screen.findByText(/Saved and reloaded from Playbook/)).toBeTruthy();
  const posts=mocks.fetch.mock.calls.filter(([,init])=>init?.method==="POST");
  expect(posts.some(([url])=>url==="/api/admin/verification/brand-review")).toBe(false);
 });
 it("blocks approval without supporting documents",async()=>{
  mocks.noDocuments=true;render(<AdminPage/>);await screen.findByText("Example Brand");fireEvent.change(screen.getByLabelText("Review outcome"),{target:{value:"approved"}});
  fireEvent.click(screen.getByRole("button",{name:"Open submitted evidence"}));await screen.findByText(/No business documents on file/);
  expect((screen.getByRole("button",{name:"Approve and send invitation"}) as HTMLButtonElement).disabled).toBe(true);
 });
 it("does not expose review controls to a non-reviewer",async()=>{
  mocks.fetch.mockResolvedValue(Response.json({error:"Reviewer authority required"},{status:403}));render(<AdminPage/>);await screen.findByText("Reviewer authority required");expect(screen.queryByRole("button",{name:"Open submitted evidence"})).toBeNull();
 });
 it("selects an additional-information template without including private notes in its preview",async()=>{
  render(<AdminPage/>);await screen.findByText("Example Brand");
  fireEvent.change(screen.getByLabelText("Applicant-facing reason"),{target:{value:"legal_name_mismatch"}});
  fireEvent.change(screen.getByLabelText("Private admin notes"),{target:{value:"Staff-only investigation context"}});
  expect(screen.getByLabelText("Email preview").textContent).toContain("DBA");expect(screen.getByLabelText("Email preview").textContent).not.toContain("Staff-only");
 });
});

describe("draft lifetime across a different application decision", () => {
  for (const result of ["authorized", "denied", "offline", "different reviewer", "removed"] as const) {
    it("handles refresh when the result is " + result, async () => {
      const original = mocks.fetch.getMockImplementation()!;
      let finish!: (response: Response) => void;
      const pending = new Promise<Response>(resolve => { finish = resolve; });
      let reads = 0;
      mocks.fetch.mockImplementation(async (url: string, init?: RequestInit) => {
        if (url !== "/api/admin/verification") return original(url, init);
        if (init?.method === "PATCH") return Response.json({ review: true });
        if (++reads === 1) return Response.json({requests: [
          {...row, request_id: "coach-request", request_type: "coach", evidence: {name:"Other application"}},
          row,
        ]});
        if (result === "offline") throw new Error("offline");
        return pending;
      });

      render(<AdminPage />);
      await screen.findByDisplayValue("Reviewed");
      const draft = [
        ["Review outcome", "rejected"],
        ["Registration and safeguarding review note", "Unsaved registration"],
        ["Additional message to the applicant", "Unsaved message"],
        ["Private admin notes", "Unsaved notes"],
      ];
      for (const [label, value] of draft) {
        fireEvent.change(screen.getByLabelText(new RegExp(label)), {target: {value}});
      }
      if (result === "different reviewer") mocks.getUser.mockResolvedValue({data:{user:{id:"other"}}});
      fireEvent.click(screen.getByRole("button", {name:"Mark reviewing"}));

      if (result === "authorized" || result === "removed") {
        await waitFor(() => expect(reads).toBe(2));
        expect(screen.queryByRole("textbox", {name:"Private admin notes"})).toBeNull();
        finish(Response.json({requests: result === "removed" ? [] : [row]}));
        if (result === "authorized") {
          await screen.findByRole("textbox", {name:"Private admin notes"});
          for (const [label, value] of draft) {
            expect((screen.getByLabelText(new RegExp(label)) as HTMLInputElement).value).toBe(value);
          }
          expect(screen.queryByText("Other application")).toBeNull();
          return;
        }
        await screen.findByText("All clear");
      } else if (result === "offline") {
        await screen.findByRole("alert");
      } else {
        finish(result === "different reviewer" ? Response.json({requests:[row]}) : Response.json({}, {status:403}));
        await screen.findByText("Reviewer authority required");
      }
      expect(screen.queryByLabelText("Private admin notes")).toBeNull();
      expect(screen.queryByText("Example Brand")).toBeNull();
    });
  }
});
