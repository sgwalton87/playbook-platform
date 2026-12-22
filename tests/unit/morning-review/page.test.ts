import { beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(()=>({access:vi.fn(),read:vi.fn()}));
vi.mock("@/lib/auth/requirePlatformOperator",()=>({requirePlatformOperator:state.access}));
vi.mock("@/lib/morning-review/report",()=>({readReport:state.read}));
vi.mock("@/app/admin/morning-review/MorningReview",()=>({default:()=>null}));
vi.mock("next/cache",()=>({unstable_cache:(load:unknown)=>load}));
vi.mock("next/navigation",()=>({
  redirect:(url:string)=>{throw Error(url);},
  notFound:()=>{throw Error("denied");},
}));
import MorningPage from "@/app/admin/morning-review/page";

beforeEach(()=>vi.resetAllMocks());
const operator = {authenticated:true,authorized:true};
const denied = {authenticated:true,authorized:false};

it("never reads the report for anonymous or unauthorized visitors",async()=>{
  state.access.mockResolvedValueOnce({authenticated:false,authorized:false}).mockResolvedValueOnce(denied);
  await expect(MorningPage({})).rejects.toThrow("/login");
  await expect(MorningPage({})).rejects.toThrow("denied");
  expect(state.read).not.toHaveBeenCalled();
});
it("checks active status again before returning data",async()=>{
  state.access.mockResolvedValueOnce(operator).mockResolvedValueOnce(denied);
  state.read.mockResolvedValue({items:[]});
  await expect(MorningPage({})).rejects.toThrow("denied");
  expect(state.read).toHaveBeenCalledTimes(1);
  expect(state.access.mock.calls).toEqual([[{requireActive:true}],[{requireActive:true}]]);
});
it("renders a safe fallback for operators when the service fails",async()=>{
  state.access.mockResolvedValue(operator);
  state.read.mockRejectedValue(Error("offline"));
  expect((await MorningPage({})).props.report).toBeNull();
});

it("reauthorizes after a failed read and only returns a fresh report to a current operator",async()=>{
  state.access.mockResolvedValue(operator);
  const fresh={items:[],checkedAt:Date.now(),activity:null,drafts:0,limited:false};
  state.read.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce(fresh);
  expect((await MorningPage({})).props.report).toBeNull();
  expect((await MorningPage({})).props.report).toEqual(fresh);
  expect(state.access.mock.calls).toEqual(Array(4).fill([{requireActive:true}]));
  state.access.mockResolvedValueOnce(denied);
  await expect(MorningPage({})).rejects.toThrow("denied");
  expect(state.read).toHaveBeenCalledTimes(2);
});

it("checks operator access before and after a PDF retry", async () => {
  const request = {searchParams: Promise.resolve({prepare:"pdf"})};
  state.access.mockResolvedValueOnce(denied);
  await expect(MorningPage(request)).rejects.toThrow("denied");
  expect(state.read).not.toHaveBeenCalled();
  state.access.mockResolvedValueOnce(operator).mockResolvedValueOnce(denied);
  state.read.mockResolvedValueOnce({items:[]});
  await expect(MorningPage(request)).rejects.toThrow("denied");
  state.access.mockResolvedValue(operator);
  state.read.mockRejectedValueOnce(Error("offline"));
  expect((await MorningPage(request)).props.report).toBeNull();
  const report = {checkedAt: Date.now(), items: [], limited:false, drafts:0, activity:null};
  state.read.mockResolvedValueOnce(report);
  expect((await MorningPage(request)).props).toMatchObject({preparePdf:true, report});
  expect(state.access.mock.calls).toEqual(Array(7).fill([{requireActive:true}]));
});
