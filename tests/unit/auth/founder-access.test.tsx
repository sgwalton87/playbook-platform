import { beforeEach, expect, it, vi } from "vitest";
import FounderLayout from "@/app/founder/layout";
import StudioLayout from "@/app/studio/layout";

const state = vi.hoisted(()=>({read:vi.fn(),user:vi.fn()}));
vi.mock("@/lib/supabase/server",()=>({requireUser:state.user}));
vi.mock("@/components/studio/StudioShell",()=>({default:()=>null}));
vi.mock("next/navigation",()=>({redirect:(url:string)=>{throw Error("Redirect "+url);}}));

beforeEach(()=>{
  vi.resetAllMocks();
  state.user.mockResolvedValue({user:{id:"operator"},supabase:{
    from:()=>({select:()=>({eq:()=>({maybeSingle:state.read})})}),
  }});
});

for(const [name,layout] of [["founder",FounderLayout],["studio",StudioLayout]] as const){
  const open=()=>layout({children:"Private workspace"});
  it(name+" sends anonymous requests to login before reading a profile",async()=>{
    state.user.mockResolvedValue({user:null});
    await expect(open()).rejects.toThrow("Redirect /login?next=/"+name);
    expect(state.read).not.toHaveBeenCalled();
  });
  it.each(["founder","admin","flagged"]) (name+" denies a revoked %s on the next request",async role=>{
    const profile={role:role==="flagged"?"scholar":role,is_admin:role==="flagged"};
    state.read.mockResolvedValueOnce({data:{...profile,is_active:true}});
    expect((await open()).props.children).toBe("Private workspace");
    for(const is_active of [false,null,undefined]){
      state.read.mockResolvedValueOnce({data:{...profile,is_active}});
      await expect(open()).rejects.toThrow(/^Redirect \/$/);
    }
  });
  it(name+" rejects a learner, missing profile or lookup error",async()=>{
    for(const result of [{data:{role:"scholar",is_active:true}},{data:null},
      {error:{message:"offline"},data:{role:"admin",is_active:true}}]){
      state.read.mockResolvedValueOnce(result);
      await expect(open()).rejects.toThrow(/^Redirect \/$/);
    }
  });
}
