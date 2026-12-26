import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import Page from "@/app/profile/advanced/page";

const api = vi.hoisted(() => ({
  user: vi.fn(), initial: vi.fn(), read: vi.fn(), rpc: vi.fn(), upload: vi.fn(),
  link: vi.fn(), update: vi.fn(), router: { replace: vi.fn() },
  listeners: new Set<(event: string, session: { user: { id: string } } | null) => void>(),
}));
vi.mock("next/navigation", () => ({useRouter: () => api.router}));
vi.mock("@/lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getUser: api.user,
      onAuthStateChange: (fn: (event: string, session: {user:{id:string}} | null) => void) => {
        api.listeners.add(fn);
        return {data:{subscription:{unsubscribe:()=>api.listeners.delete(fn)}}};
      },
    },
    from: () => ({
      select: () => ({eq: () => ({single: api.initial, maybeSingle: api.read})}),
      update: api.update,
    }),
    storage: {from: () => ({upload:api.upload, getPublicUrl:()=>({data:{publicUrl:"/fixture.png"}})})},
    rpc: api.rpc,
  },
}));

const owner = {id:"fixture", role:"scholar", profile_mode:null, is_active:true,
  first_name:"Synthetic", onboarding_data:{}, editor_revision:null};
beforeEach(()=>{
  vi.resetAllMocks();
  api.initial.mockResolvedValue({data:owner});
  api.user.mockResolvedValue({data:{user:{id:owner.id}}});
  api.read.mockResolvedValue({data:owner});
  api.upload.mockResolvedValue({error:null});
  const filter = {eq:vi.fn(),is:vi.fn(), select:()=>({maybeSingle:api.link})};
  filter.eq.mockReturnValue(filter);
  filter.is.mockReturnValue(filter);
  api.update.mockReturnValue(filter);
  api.link.mockResolvedValue({data:{id:owner.id}});
});
afterEach(()=>{cleanup(); expect(api.listeners.size).toBe(0)});
async function open(){
  const view = render(<Page/>);
  await screen.findByDisplayValue("Synthetic");
  return view;
}
function save(){ fireEvent.click(screen.getAllByRole("button",{name:/Save changes/i})[0]); }
function photo(view: ReturnType<typeof render>){
  fireEvent.change(view.container.querySelector('input[type="file"]')!,{
    target:{files:[new File(["fixture"],"fixture.png",{type:"image/png"})]},
  });
}
async function closed(){
  await waitFor(()=>expect(screen.queryByDisplayValue("Synthetic")).toBeNull());
  expect(screen.queryAllByRole("button",{name:/Save changes/i})).toHaveLength(0);
}

for (const change of [{is_active:false},{is_active:null},{id:"other"},
  {role:"admin",profile_mode:"scholar"},{role:"founder",profile_mode:"athlete"},{profile_mode:""}]){
  it("does not display a restricted profile "+JSON.stringify(change),async()=>{
    api.initial.mockResolvedValue({data:{...owner,...change}});
    render(<Page/>);
    await waitFor(()=>expect(api.router.replace).toHaveBeenCalledWith("/login?error=role_mismatch"));
    await closed();
  });
}
it("routes Family to their own editor",async()=>{
  api.initial.mockResolvedValue({data:{...owner,role:"family"}});
  render(<Page/>);
  await waitFor(()=>expect(api.router.replace).toHaveBeenCalledWith("/profile/role"));
  await closed();
});
it("keeps the athlete alias on the athlete pathway",async()=>{
  api.initial.mockResolvedValue({data:{...owner,role:"athlete"}});
  await open();
  expect(screen.getByRole("button",{name:/Recruiting/i})).toBeTruthy();
});
it("drops the form on sign-out",async()=>{
  await open();
  act(()=>api.listeners.forEach(fn=>fn("SIGNED_OUT",null)));
  await closed();
});
it("stops the write when the session changes during the read",async()=>{
  await open();
  api.read.mockImplementation(async()=>{
    api.listeners.forEach(fn=>fn("SIGNED_IN",{user:{id:"other"}}));
    return {data:owner};
  });
  save();
  await closed();
  expect(api.rpc).not.toHaveBeenCalled();
});
it("blocks a pathway change even to another supported pathway",async()=>{
  await open();
  api.read.mockResolvedValue({data:{...owner,profile_mode:"scholar-athlete"}});
  save();
  await closed();
  expect(api.rpc).not.toHaveBeenCalled();
});
it("drops the draft on RPC permission denial",async()=>{
  await open();
  api.rpc.mockResolvedValue({error:{code:"42501",message:"private detail"}});
  save();
  await closed();
  expect(api.rpc).toHaveBeenCalledOnce();
  expect(screen.queryByText(/private detail/)).toBeNull();
});
for(const active of [true,false]){
  it("rechecks status after a committed edit, active="+active,async()=>{
    await open();
    api.rpc.mockImplementation(async(_name,{patch})=>{
      api.read.mockResolvedValue({data:{...owner,is_active:active,editor_revision:"next",onboarding_data:patch.onboarding_data}});
      return {data:{saved:true,revision:"next"}};
    });
    save();
    if(active) expect(await screen.findByText(/Saved!/)).toBeTruthy();
    else await closed();
    expect(api.rpc).toHaveBeenCalledOnce();
  });
}
it("checks the current user before sending a photo",async()=>{
  const view=await open();
  api.user.mockResolvedValue({data:{user:{id:"other"}}});
  photo(view);
  await closed();
  expect(api.upload).not.toHaveBeenCalled();
});
it("does not link a photo after access is withdrawn during upload",async()=>{
  const view=await open();
  api.upload.mockImplementation(async()=>{
    api.read.mockResolvedValue({data:{...owner,is_active:false}});
    return {error:null};
  });
  photo(view);
  await closed();
  expect(api.upload).toHaveBeenCalledOnce();
  expect(api.update).not.toHaveBeenCalled();
});
it("links an active owner's photo",async()=>{
  const view=await open();
  photo(view);
  await waitFor(()=>expect(api.link).toHaveBeenCalledOnce());
  expect(api.upload).toHaveBeenCalledOnce();
});

it("closes when the guarded photo update no longer matches",async()=>{
  const view=await open();
  api.link.mockResolvedValue({data:null,error:null});
  photo(view);
  await closed();
  const query = api.update.mock.results[0].value;
  expect(query.eq).toHaveBeenCalledWith("is_active",true);
  expect(query.eq).toHaveBeenCalledWith("role","scholar");
  expect(query.is).toHaveBeenCalledWith("profile_mode",null);
});
it("preserves the draft and unlocks manual retry on a transient read failure",async()=>{
  await open();
  api.read.mockRejectedValueOnce(new Error("secret detail"));
  save();
  expect((await screen.findByRole("alert")).textContent).toMatch(/connection/i);
  expect(screen.queryByText(/secret detail/)).toBeNull();
  expect(api.rpc).not.toHaveBeenCalled();
  api.rpc.mockResolvedValue({error:{code:"42501"}});
  save();
  await closed();
  expect(api.rpc).toHaveBeenCalledOnce();
});
it("rejects late load results after account replacement",async()=>{
  api.initial.mockImplementation(async()=>{
    api.listeners.forEach(fn=>fn("SIGNED_IN",{user:{id:"other"}}));
    return {data:owner};
  });
  render(<Page/>);
  await screen.findByRole("alert");
  await closed();
});
