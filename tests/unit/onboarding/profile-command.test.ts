// @vitest-environment node
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import {expect,it,vi} from "vitest";
import {prepareEdit} from "@/lib/onboarding/profileCommand";
const rpc=vi.hoisted(()=>vi.fn());
vi.mock("@/lib/supabaseClient",()=>({supabase:{rpc}}));
it("retains one key only for identical retries after lost responses",async()=>{
  const patch={onboarding_data:{bio:"Art"}};
  const edit=prepareEdit(null,"me",null,"role",patch);
  rpc.mockRejectedValueOnce(new Error());
  expect((await edit.submit()).data).toBeNull();
  const retry=prepareEdit(edit.pending,"me",null,"role",patch);
  expect(retry.pending.key).toBe(edit.pending.key);
  expect(prepareEdit(edit.pending,"me",null,"role",{...patch,bio:"Art"}).retry).toBe(false);
  expect(prepareEdit(edit.pending,"other",null,"role",patch).retry).toBe(false);
});
it("enforces owner, consent, grants, replay and revision in a single transaction",async()=>{
  const db=new PGlite();
  const [actor,other,key]=[crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()];
  const save=(request=key,revision:string|null=null,extra:object={},consent=true,id=actor)=>
    db.query<{receipt:{revision:string}}>("select public.confirm_profile_changes($1,$2,$3,'role',$4,$5) receipt",
      [id,revision,request,{first_name:"Ada",onboarding_data:{first_name:"Ada"},...extra},consent]);
  try{
    await db.exec(`create role authenticated;create role anon;create schema private; create schema auth;
      grant usage on schema auth,private to authenticated;
      create function auth.uid() returns uuid language sql as $$select '${actor}'::uuid$$;
      create table profiles(id uuid primary key,role text,profile_mode text,first_name text,onboarding_data jsonb,bio text);
      insert into profiles(id,role) values ('${actor}','scholar'),('${other}','mentor');
      alter table profiles enable row level security;
      create policy owner_access on profiles for all to authenticated using (id=auth.uid());
      grant select,update(first_name,onboarding_data) on profiles to authenticated;`);
    await db.exec(readFileSync("supabase/migrations/20261214230000_confirm_profile_changes.sql","utf8"));
    await db.exec("set role anon");
    await expect(save()).rejects.toThrow();
    await db.exec("set role authenticated");
    await expect(save(key,null,{},false)).rejects.toThrow();
    await expect(save(key,null,{},true,other)).rejects.toThrow();
    await expect(save(key,null,{role:"admin"})).rejects.toThrow();
    await expect(save(key,null,{bio:"denied by column grants"})).rejects.toThrow();
    const first=(await save()).rows[0].receipt;
    expect(first.revision).toBeTruthy();
    expect((await save()).rows[0].receipt).toEqual(first);
    await expect(save(key,null,{first_name:"Conflict"})).rejects.toThrow();
    await expect(save(crypto.randomUUID())).rejects.toThrow();
    expect((await db.query("select first_name from profiles")).rows).toEqual([{first_name:"Ada"}]);
    expect((await db.query("select source from private.profile_edit_receipts")).rows).toEqual([{source:"role"}]);
    await db.exec("update profiles set first_name='Later'");
    await expect(save()).rejects.toThrow();
    await expect(save(crypto.randomUUID(),first.revision)).rejects.toThrow();
  }finally{await db.close();}
},30000);
