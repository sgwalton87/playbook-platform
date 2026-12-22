import {render, screen, fireEvent, cleanup} from "@testing-library/react";
import {it,expect,vi,afterEach} from "vitest";
import RecordStart from "@/components/playbook-record/RecordStart";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabaseClient",()=>({supabase:{rpc}}));
afterEach(()=>{cleanup();rpc.mockReset();});
it("checks without submitting until confirmed",async()=>{
  rpc.mockResolvedValueOnce({data:{state:null,reference:null}}).mockResolvedValueOnce({data:{reference:"1234abcd",state:"Open"}});
  render(<RecordStart owner="learner"/>);
  expect(screen.getByRole("heading").textContent).toContain("Digital Scholar Record");
  expect(screen.getByText("MY DSR")).toBeTruthy();
  fireEvent.click(screen.getByText("Get help with verification"));
  const send=await screen.findByText("Send review request");
  expect(rpc).toHaveBeenCalledWith("dsr_review",{expected_owner:"learner",submit_request:false});
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.click(send);
  expect(await screen.findByText(/1234abcd/)).toBeTruthy();
  expect(rpc).toHaveBeenLastCalledWith("dsr_review",{expected_owner:"learner",submit_request:true});
  expect(screen.queryByText("Send review request")).toBeNull();
});
it("offers an email draft without claiming submission if intake is missing",async()=>{
  rpc.mockResolvedValue({error:{code:"PGRST202"}});
  render(<RecordStart owner="secret-id"/>);
  fireEvent.click(screen.getByText("Get help with verification"));
  const link=await screen.findByText("Open email draft");
  expect(link.getAttribute("href")).toMatch(/^mailto:support@playbookseriesinc.org/);
  expect(link.getAttribute("href")).not.toContain("secret-id");
  expect(screen.queryByText(/Review requested/)).toBeNull();
});
