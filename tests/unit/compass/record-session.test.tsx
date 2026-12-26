import {afterEach,expect,it,vi} from "vitest";
import {cleanup,fireEvent,render,screen} from "@testing-library/react";
import Layout from "@/app/compass/layout";
import Page from "@/app/compass/page";
import {GET as summary} from "@/app/api/record/summary/route";
import {GET as achievements} from "@/app/api/record/achievements/route";
import {GET as evidence} from "@/app/api/record/evidence/route";

const fixture=vi.hoisted(()=>({
  id:"11111111-1111-4111-8111-111111111111", server:vi.fn(),
}));
vi.mock("@/lib/supabase/server",()=>({requireUser:fixture.server}));
vi.mock("@/lib/supabaseClient",()=>({supabase:{
  auth:{
    getUser:async()=>({data:{user:{id:fixture.id}}}),
    onAuthStateChange:()=>({data:{subscription:{unsubscribe:vi.fn()}}}),
  },
  from:()=>({select:()=>({eq:async()=>({data:[]})})}),
}}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();vi.resetAllMocks()});

// Real layout, panel, list, evidence and handlers. No remote network or database.
function setup(){
  const profile={id:fixture.id,role:"scholar",is_active:true,onboarding_completed:true};
  const db={
    from:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),
    is:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),
    maybeSingle:async()=>({data:profile}),
    limit:async()=>({data:[{id:fixture.id,title:"Synthetic achievement"}]}),
    rpc:vi.fn().mockImplementation(async(name:string)=>{
      if(name==="read_record_summary")return {data:[{summary:"Synthetic plan"}]};
      if(name==="current_achievement_evidence")return {data:[{title:"Synthetic exhibit",issued_at:"2026-01-01"}]};
      throw Error("Unexpected fixture command");
    }),
  };
  fixture.server.mockResolvedValue({user:{id:fixture.id},supabase:db});
  const receipts:number[]=[];
  vi.stubGlobal("fetch",async(path:string,init:RequestInit)=>{
    const request=new Request("https://fixture.invalid"+path,{headers:init.headers});
    const route=new URL(request.url).pathname;
    const handler=route==="/api/record/summary"?summary:route==="/api/record/achievements"?achievements:
      route==="/api/record/evidence"?evidence:null;
    if(!handler || init.cache!=="no-store") throw Error("Unexpected fixture request");
    const response=await handler(request);
    receipts.push(response.status);
    return response;
  });
  render(<Layout><Page/></Layout>);
  return {profile,receipts,db};
}
for(const step of ["list","evidence"]){
  it("hides all Compass details after a denied "+step+" read and rechecks before return",async()=>{
    const {profile,receipts,db}=setup();
    const list=await screen.findByRole("button",{name:"Review achievement evidence"});
    expect(screen.getByText("Synthetic plan")).toBeTruthy();
    if(step==="evidence"){
      fireEvent.click(list);
      const check=await screen.findByRole("button",{name:/Check evidence for Synthetic/});
      fireEvent.click(check);
      await screen.findByText(/Synthetic exhibit/);
      profile.is_active=false;
      fireEvent.click(check);
    }else{
      profile.is_active=false;
      fireEvent.click(list);
    }
    await screen.findByText(/Private guidance is hidden/);
    expect(screen.queryByText(/Synthetic/)).toBeNull();
    expect(screen.queryByText(/Ask for application support/)).toBeNull();
    expect(receipts).toEqual(step==="list"?[200,403]:[200,200,200,403]);
    expect(db.rpc).toHaveBeenCalledTimes(step==="list"?1:2);
    profile.is_active=true;
    fireEvent.click(screen.getByRole("button",{name:"Refresh Record"}));
    await screen.findByText("Synthetic plan");
    expect(receipts.at(-1)).toBe(200);
    expect(screen.queryByText(/Synthetic exhibit/)).toBeNull();
  });
}
it("keeps the authorized summary available after a temporary evidence error",async()=>{
  const {receipts,db}=setup();
  fireEvent.click(await screen.findByRole("button",{name:"Review achievement evidence"}));
  const check=await screen.findByRole("button",{name:/Check evidence for Synthetic/});
  db.rpc.mockResolvedValueOnce({error:{code:"PGRST202"}});
  fireEvent.click(check);
  await screen.findByText(/Could not confirm evidence/);
  expect(screen.getByText("Synthetic plan")).toBeTruthy();
  fireEvent.click(check);
  await screen.findByText(/Synthetic exhibit/);
  expect(receipts).toEqual([200,200,503,200]);
});
