// @vitest-environment node
import { readFileSync } from "node:fs";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { reviewFeedConsent, withdrawFeedConsent } from "@/lib/feed/publication";

// A synthetic transport forwards only the two named calls to the actual SQL
// functions. No hosted auth, PostgREST or network request participates.
vi.mock("@/lib/supabaseClient", () => ({ supabase: {
  auth: { getUser: async () => ({data:{user:{id:owner}}}) },
  async rpc(name: string, args: Record<string,string>) {
    const statement = name === "feed_consent_for_withdrawal"
      ? "select public.feed_consent_for_withdrawal(expected_owner => $1) as result"
      : name === "withdraw_feed_consent"
        ? "select public.withdraw_feed_consent(expected_owner => $1,expected_decision => $2) as result" : null;
    if (!statement) throw new Error("Unexpected RPC");
    const values = [args.expected_owner];
    if (name === "withdraw_feed_consent") values.push(args.expected_decision);
    const response = await db.query<{result:unknown}>(statement,values);
    return {data:response.rows[0].result,error:null};
  },
} }));

const db = new PGlite();
const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const session = "00000000-0000-4000-8000-000000000003";
const asset = owner + "/feed/" + other;
const sql = (file: string) => readFileSync("supabase/migrations/" + file + ".sql", "utf8");

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private; create schema storage;
    grant usage on schema auth, private, storage to authenticated, anon;
    create function auth.jwt() returns jsonb language sql stable
      as $$ select current_setting('request.jwt.claims', true)::jsonb $$;
    create function auth.uid() returns uuid language sql stable
      as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
    create table public.profiles(id uuid primary key, is_active boolean, onboarding_completed boolean, role text default 'scholar', profile_mode text);
    create function private.current_user_is_onboarded_learner() returns boolean language sql security definer as $$ select false $$;
    revoke all on function private.current_user_is_onboarded_learner() from public, anon;
    grant execute on function private.current_user_is_onboarded_learner() to authenticated;
    create table public.feed_posts(id uuid primary key default gen_random_uuid(), user_id uuid, visibility text, moderation_state text default 'visible');
    alter table public.feed_posts add column created_at timestamptz default now();
    create table storage.objects(bucket_id text, name text);
    create table storage.buckets(id text, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
    create function private.user_block_exists(uuid,uuid) returns boolean language sql as $$ select false $$;
    alter table public.feed_posts enable row level security;
    alter table storage.objects enable row level security;
    grant insert on storage.objects to authenticated, anon;
    grant insert on public.feed_posts to authenticated;
    grant select on public.feed_posts to authenticated,anon;
    create policy visible_public on public.feed_posts for select using (visibility='public' and moderation_state='visible');
    create policy read_owned on public.feed_posts for select to authenticated using (user_id=auth.uid());
    create policy avatar_insert on storage.objects for insert to authenticated with check (bucket_id='avatars');
    create policy permissive_legacy_insert on storage.objects for insert to anon with check (true);
  `);
  await db.exec(sql("202608170093_feed_infinite_scroll"));
  const createPost = sql("202608170087_feed_create_post_authority");
  await db.exec(createPost.slice(createPost.indexOf("create policy feed_posts_insert_owner"), createPost.indexOf("-- Explicit table grants")));
  await db.exec(sql("20261216214000_feed_withdrawal"));
  await db.exec(sql("20261217015500_private_feed_session_revocation"));
  await db.exec(sql("20261215202000_learner_role_convergence"));
  await db.exec(sql("20261223191500_feed_write_session"));
  await db.exec(sql("20261223192100_feed_public_authority"));
  await db.exec(sql("20261223201500_feed_consent_withdrawal"));
  await db.exec(sql("20261223211700_public_story_read"));
  await db.query("insert into public.profiles values ($1,true,true),($2,true,true)", [owner, other]);
  await db.query("insert into auth.sessions values ($1,$2,null)", [session,owner]);
  await grantPublic("adult","scholar");
}, 30000);
afterAll(async () => { await db.close(); });

async function login(id: string | null) {
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:owner,session_id:id})]);
  await db.exec("set role authenticated");
}
const post = (visibility: string, actor=owner) => db.query("insert into public.feed_posts(user_id,visibility) values ($1,$2)",[actor,visibility]);
const upload = (bucket: string, path=asset) => db.query("insert into storage.objects values ($1,$2)",[bucket,path]);
const denied = (promise: Promise<unknown>) => expect(promise).rejects.toMatchObject({code:"42501"});
async function denyStoryWrites() {
  await denied(post("private"));
  await denied(post("public"));
  await denied(upload("story-images"));
  await denied(upload("story-videos"));
  await upload("avatars");
}
it("preserves the existing owner and path boundaries on an active session", async () => {
  await login(session);
  await post("private");
  await upload("story-images");
  await denied(post("private",other));
  await denied(upload("story-images",other+"/feed/"+owner));
  await denied(upload("photos",asset));
});
it("refuses missing, malformed, expired, wrong-owner and withdrawn sessions", async () => {
  for (const claim of [null,"malformed"]) {
    await login(claim);
    await denyStoryWrites();
  }
  await db.exec("reset role; update auth.sessions set not_after=now()-interval '1 minute'");
  await login(session);
  await denyStoryWrites();
  await db.exec("reset role");
  await db.query("update auth.sessions set not_after=null,user_id=$1",[other]);
  await login(session);
  await denyStoryWrites();
  await db.exec("reset role; delete from auth.sessions");
  await login(session);
  await denyStoryWrites();
  await db.exec("reset role");
  await db.query("insert into auth.sessions values ($1,$2,null)",[session,owner]);
});
it("rechecks active and onboarding flags at insert even after an upload", async () => {
  await login(session);
  await upload("story-images");
  for (const flags of [[false,true],[null,true],[true,false],[true,null]]) {
    await db.exec("reset role");
    await db.query("update public.profiles set is_active=$1,onboarding_completed=$2 where id=$3",[...flags,owner]);
    await login(session);
    await denyStoryWrites();
  }
  await db.exec("reset role; update public.profiles set is_active=true,onboarding_completed=true");
  await login(session);
  await post("private");
});
it("keeps anonymous story uploads closed despite a permissive legacy rule", async () => {
  await db.exec("reset role; set role anon");
  await denied(upload("story-images"));
  await denied(upload("story-videos"));
  await denied(db.query("select private.feed_writer_active()"));
});

const roles = [...Object.keys(PLAYBOOK_ROLES), "founder", "admin"];
it.each(roles)("applies the stored Feed writer scope for %s", async role => {
  await db.exec("reset role");
  await db.query("update public.profiles set role=$1,profile_mode=null where id=$2",[role,owner]);
  await login(session);
  if (["scholar","scholar-athlete","transition-youth"].includes(role)) {
    await post("private");
  } else {
    await denyStoryWrites();
  }
});
it("uses the active mode and never defaults unknown values or input aliases to Scholar", async () => {
  expect(new Set(roles).size).toBe(17);
  for (const mode of ["mentor","founder","admin","learner","student","tay","","unknown"]) {
    await db.exec("reset role");
    await db.query("update public.profiles set role='scholar', profile_mode=$1 where id=$2",[mode,owner]);
    await login(session);
    await denyStoryWrites();
  }
  await db.exec("reset role; update public.profiles set role=null, profile_mode=null");
  await login(session);
  await denyStoryWrites();
});

async function grantPublic(age: string, role: string) {
  await db.query(`insert into private.feed_public_authority
    values(gen_random_uuid(),$1,$2,$3,now(),now(),now(),now()+interval '1 hour',null)`,[owner,role,age]);
}
async function revokePublic() {
  await db.exec("reset role; update private.feed_public_authority set revoked_at=now() where revoked_at is null");
}
async function allowed() {
  return (await db.query<{ok:boolean}>("select public.can_publish_feed_publicly() as ok")).rows[0].ok;
}
async function publicCount() {
  await db.exec("reset role; set role anon");
  return (await db.query("select id from public.feed_posts where visibility='public'")).rows.length;
}

it("requires current verified adult scope and consent, preserves private writing, and prevents revival", async () => {
  await revokePublic();
  await db.exec("update public.profiles set role='scholar',profile_mode=null");
  await login(session);
  await denied(db.query("select * from private.feed_public_authority"));
  await denied(db.query("update private.feed_public_authority set revoked_at=null"));
  await denied(post("school"));
  expect(await allowed()).toBe(false);
  await denied(post("public"));
  await post("private");
  await db.exec("reset role; set role service_role");
  await denied(db.query("update private.feed_public_authority set revoked_at=null"));
  for (const [age,role] of [["minor","scholar"],["adult","transition-youth"]]) {
    await revokePublic();
    await grantPublic(age,role);
    await login(session);
    expect(await allowed()).toBe(false);
    await denied(post("public"));
    await denied(upload("story-images"));
    await denied(upload("story-videos"));
    await post("private");
  }
  for (const condition of ["valid_until=now()", "public_consent_at=now()+interval '1 hour'", "public_scope_verified_at=now()+interval '1 hour'", "verified_at=now()+interval '1 hour'"]) {
    await revokePublic();
    await grantPublic("adult","scholar");
    await db.exec("update private.feed_public_authority set "+condition+" where revoked_at is null");
    await login(session);
    expect(await allowed()).toBe(false);
    await denied(post("public"));
  }
  await revokePublic();
  await grantPublic("adult","scholar");
  await login(session);
  expect(await allowed()).toBe(true);
  await post("public");
  expect(await publicCount()).toBe(1);
  await revokePublic();
  expect(await publicCount()).toBe(0);
  await db.exec("reset role");
  await grantPublic("adult","scholar");
  expect(await publicCount()).toBe(0);
  await login(session);
  await post("public");
  expect(await publicCount()).toBe(1);
});

it.each(["scholar","scholar-athlete","transition-youth"])("applies adult and minor scope for %s at both write boundaries",async role => {
  await revokePublic();
  await db.query("update public.profiles set role=$1,profile_mode=null where id=$2",[role,owner]);
  await grantPublic("minor",role);
  await login(session);
  await post("private");
  await denied(post("public"));
  await denied(upload("story-images"));
  await revokePublic();
  await grantPublic("adult",role);
  await login(session);
  await upload("story-images");
  await revokePublic();
  await login(session);
  await denied(post("public"));
  await revokePublic();
  await grantPublic("adult",role);
  await login(session);
  await post("public");
  expect(await publicCount()).toBe(1);
});

async function consent(actor = owner) {
  return (await db.query<{id:string|null}>("select public.feed_consent_for_withdrawal($1) as id",[actor])).rows[0].id;
}
async function withdraw(id:string, actor = owner) {
  return (await db.query<{ok:boolean}>("select public.withdraw_feed_consent($1,$2) as ok",[actor,id])).rows[0].ok;
}
it("only a current owner session can withdraw the reviewed decision, even after losing publishing eligibility",async () => {
  await revokePublic();
  await db.exec("update public.profiles set role='scholar',profile_mode=null,is_active=true");
  await grantPublic("adult","scholar");
  await login(session);
  const decision = await consent();
  if (!decision) throw new Error("Missing synthetic decision");
  await post("public");
  expect(await publicCount()).toBe(1);
  await denied(consent());
  await denied(withdraw(decision));
  await login(null);
  expect(await consent()).toBeNull();
  expect(await withdraw(decision)).toBe(false);
  await db.exec("reset role");
  await db.query("insert into auth.sessions values ($1,$1,null)",[other]);
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:other,session_id:other})]);
  await db.exec("set role authenticated");
  expect(await consent()).toBeNull();
  expect(await withdraw(decision)).toBe(false);
  expect(await withdraw(decision,other)).toBe(false);
  await login(session);
  expect(await withdraw(decision,other)).toBe(false);
  expect(await publicCount()).toBe(1);
  await login(session);
  expect(await withdraw(decision)).toBe(true);
  expect(await withdraw(decision)).toBe(false);
  expect(await consent()).toBeNull();
  expect(await allowed()).toBe(false);
  await denied(post("public"));
  await denied(upload("story-images"));
  await post("private");
  expect(await publicCount()).toBe(0);
  await db.exec("reset role");
  await grantPublic("adult","scholar");
  expect(await publicCount()).toBe(0);
  await login(session);
  expect(await withdraw(decision)).toBe(false);
  expect(await allowed()).toBe(true);
  await db.exec("reset role; update public.profiles set is_active=false");
  await login(session);
  const renewed = await consent();
  if (!renewed || renewed === decision) throw new Error("Expected fresh decision");
  expect(await withdraw(renewed)).toBe(true);
});

it("connects the Feed client calls to SQL and removes the story on the next anonymous page", async () => {
  await revokePublic();
  await db.exec("update public.profiles set is_active=true,role='scholar',profile_mode=null");
  await grantPublic("adult","scholar");
  await login(session);
  await post("public");
  const page = async () => {
    await db.exec("reset role; set role anon");
    return (await db.query<{id:string}>("select id from public.get_feed_page(null,null,20)")).rows;
  };
  const publicPage = await page();
  expect(publicPage).toHaveLength(1);
  const links = async () => (await db.query<{ids:string[]}>("select public.my_shareable_feed_stories($1) as ids",[[publicPage[0].id]])).rows[0].ids;
  await denied(links());
  await login(session);
  expect(await links()).toEqual([publicPage[0].id]);
  const id = await reviewFeedConsent(owner, () => true);
  if (!id) throw new Error("Missing review");
  await expect(withdrawFeedConsent(owner,id,() => false)).rejects.toThrow(/account changed/);
  expect(await allowed()).toBe(true);
  await withdrawFeedConsent(owner,id,() => true);
  expect(await reviewFeedConsent(owner, () => true)).toBeNull();
  await expect(withdrawFeedConsent(owner,id,() => true)).rejects.toThrow(/not confirmed/);
  expect(await links()).toEqual([]);
  expect(await page()).toHaveLength(0);
  await db.exec("reset role");
  await grantPublic("adult","scholar");
  await login(session);
  expect(await allowed()).toBe(true);
  expect(await links()).toEqual([]);
});

it("separates owner history from a public link for the owner, a peer and anonymous readers",async () => {
  await revokePublic();
  await db.exec("update public.profiles set is_active=true,role='scholar',profile_mode=null");
  await grantPublic("adult","scholar");
  await login(session);
  const story = (await db.query<{id:string}>("insert into public.feed_posts(user_id,visibility) values ($1,'public') returning id",[owner])).rows[0].id;
  const visible = async (author = owner) => (await db.query<{ok:boolean}>(
    "select public.is_public_feed_story($1,$2) as ok",[story,author])).rows[0].ok;
  const batch = async () => (await db.query<{ids:string[]}>("select public.current_public_feed_ids($1) as ids",[[story]])).rows[0].ids;
  const decision = await consent();
  if (!decision) throw new Error("Missing synthetic decision");
  expect(await batch()).toEqual([story]);
  expect(await visible()).toBe(true);
  expect(await visible(other)).toBe(false);
  await db.exec("reset role; set role anon");
  expect(await visible()).toBe(true);
  await db.exec("reset role; update public.feed_posts set moderation_state='hidden'; set role anon");
  expect(await visible()).toBe(false);
  await db.exec("reset role");
  await db.query("update public.feed_posts set moderation_state='visible' where id=$1",[story]);
  await db.query("insert into auth.sessions values ($1,$1,null) on conflict do nothing",[other]);
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({sub:other,session_id:other})]);
  await db.exec("set role authenticated");
  expect(await visible()).toBe(true);
  await login(session);
  expect(await withdraw(decision)).toBe(true);
  expect((await db.query("select id from public.feed_posts where id=$1",[story])).rows).toHaveLength(1);
  expect(await visible()).toBe(false);
  expect(await batch()).toEqual([]);
  await db.exec("reset role; set role anon");
  expect(await visible()).toBe(false);
  await db.exec("reset role");
  await grantPublic("adult","scholar");
  await login(session);
  expect(await visible()).toBe(false);
});
