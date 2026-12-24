// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";

const db = new PGlite();
const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const session = "00000000-0000-4000-8000-000000000003";
const asset = owner + "/feed/" + other;
const sql = (file: string) => readFileSync("supabase/migrations/" + file + ".sql", "utf8");

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth; create schema private; create schema storage;
    grant usage on schema auth, private, storage to authenticated, anon;
    create function auth.jwt() returns jsonb language sql stable
      as $$ select current_setting('request.jwt.claims', true)::jsonb $$;
    create function auth.uid() returns uuid language sql stable
      as $$ select (auth.jwt() ->> 'sub')::uuid $$;
    create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
    create table public.profiles(id uuid primary key, is_active boolean, onboarding_completed boolean);
    create table public.feed_posts(id uuid, user_id uuid, visibility text, moderation_state text);
    create table storage.objects(bucket_id text, name text);
    create table storage.buckets(id text, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
    create function private.user_block_exists(uuid,uuid) returns boolean language sql as $$ select false $$;
    alter table public.feed_posts enable row level security;
    alter table storage.objects enable row level security;
    grant insert on storage.objects to authenticated, anon;
    grant insert on public.feed_posts to authenticated;
    create policy avatar_insert on storage.objects for insert to authenticated with check (bucket_id='avatars');
    create policy permissive_legacy_insert on storage.objects for insert to anon with check (true);
  `);
  const createPost = sql("202608170087_feed_create_post_authority");
  await db.exec(createPost.slice(createPost.indexOf("create policy feed_posts_insert_owner"), createPost.indexOf("-- Explicit table grants")));
  await db.exec(sql("20261216214000_feed_withdrawal"));
  await db.exec(sql("20261217015500_private_feed_session_revocation"));
  await db.exec(sql("20261223191500_feed_write_session"));
  await db.query("insert into public.profiles values ($1,true,true),($2,true,true)", [owner, other]);
  await db.query("insert into auth.sessions values ($1,$2,null)", [session,owner]);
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
