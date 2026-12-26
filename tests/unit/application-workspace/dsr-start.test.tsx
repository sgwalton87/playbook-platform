import {act,render, screen, fireEvent, cleanup} from "@testing-library/react";
import {it,expect,vi,afterEach} from "vitest";
import RecordStart from "@/components/playbook-record/RecordStart";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabaseClient",()=>({supabase:{rpc}}));
afterEach(()=>{cleanup();vi.useRealTimers();rpc.mockReset();});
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

async function openReview() {
  render(<RecordStart owner="learner"/>);
  fireEvent.click(screen.getByText("Get help with verification"));
}

it("requires both empty fields before offering a new request",async()=>{
  rpc.mockResolvedValueOnce({data:{state:null,reference:"1234abcd"}})
     .mockResolvedValueOnce({data:{state:null,reference:null}});
  await openReview();
  fireEvent.click(await screen.findByText("Check request status"));
  expect(await screen.findByText("Send review request")).toBeTruthy();
  expect(rpc.mock.calls.map(call=>call[1].submit_request)).toEqual([false,false]);
});

it("keeps retries read-only after lost confirmation and another failed lookup",async()=>{
  rpc.mockResolvedValueOnce({data:{state:null,reference:null}})
     .mockRejectedValueOnce(new Error("lost response"))
     .mockResolvedValueOnce({error:{code:"PGRST202"}})
     .mockResolvedValueOnce({data:{state:"In progress",reference:"12ab34cd"}});
  await openReview();
  fireEvent.click(await screen.findByText("Send review request"));
  for (let i=0;i<2;i++) {
    const check=await screen.findByText("Check request status");
    expect(screen.queryByText("Open email draft")).toBeNull();
    expect(screen.queryByText("Send review request")).toBeNull();
    fireEvent.click(check);
  }
  expect(await screen.findByText(/12ab34cd/)).toBeTruthy();
  expect(rpc.mock.calls.map(call=>call[1].submit_request)).toEqual([false,true,false,false]);
});

it.each([true,false])("expires stalled requests and ignores late replies (submit %s)",async submit=>{
  let resolveLate!:(result:unknown)=>void;
  const stalled=new Promise(resolve=>{resolveLate=resolve;});
  if(submit) rpc.mockResolvedValueOnce({data:{state:null,reference:null}});
  rpc.mockReturnValueOnce(stalled).mockResolvedValueOnce({data:{state:"Open",reference:"face1234"}});
  vi.useFakeTimers();
  await openReview();
  // Native details toggle is queued by the browser.
  fireEvent(screen.getByText("Get help with verification").closest("details")!,new Event("toggle"));
  await act(async()=>{await vi.advanceTimersByTimeAsync(1);});
  if(submit) fireEvent.click(screen.getByText("Send review request"));
  await act(async()=>{await vi.advanceTimersByTimeAsync(120000);});
  expect(screen.queryByText("Send review request")).toBeNull();
  if(submit) expect(screen.queryByText("Open email draft")).toBeNull();
  await act(async()=>{fireEvent.click(screen.getByText("Check request status"));});
  await act(async()=>{resolveLate({data:{state:"Resolved",reference:"0123abcd"}});});
  expect(screen.getByText(/face1234/)).toBeTruthy();
  expect(screen.queryByText("Send review request")).toBeNull();
  expect(rpc.mock.calls.map(call=>call[1].submit_request)).toEqual(submit?[false,true,false]:[false,false]);
});

it("allows another explicit request only after reading a closed case",async()=>{
  rpc.mockResolvedValueOnce({data:{state:"Resolved",reference:"dead1234"}})
     .mockResolvedValueOnce({data:{state:"Resolved",reference:"dead1234"}});
  await openReview();
  expect(await screen.findByText(/dead1234/)).toBeTruthy();
  fireEvent.click(screen.getByText("Send review request"));
  expect(await screen.findByText("Check request status")).toBeTruthy();
  expect(screen.queryByText("Send review request")).toBeNull();
});
