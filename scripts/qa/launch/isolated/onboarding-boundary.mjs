// Local interaction check only. No provider, registry writes or network access.
// Pass a directory with the pinned missing migrations for a partial checkout.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";

const sources = [
  ["202608160020_profile_role_alias_hardening.sql", "a31f8955b3a74ec81a53bc772869c47fddf2cb73"],
  ["20261223192100_feed_public_authority.sql", "b348b9676c4b99e92c9e7a48f552ee961a130ee9"],
  ["20261224001500_onboarding_safety_choice.sql", "3cb04304993fcba5b3cfae9ebf820943c81c25cf"],
  ["20261224235000_feed_binding_visibility_boundary.sql", "a75e40e2384092a285ebd86b8a9f6ce67d31815f"],
  ["20261226021000_profile_selection_role_disambiguation.sql", "d01386b658492e81997d77e8d25a5271f43cc5e6"],
  ["20261226162500_active_record_publication.sql", "1ca328ff7591a6b721a0c8cb06d9a82e171f1597"],
  ["20261226221500_active_role_selection.sql", "64bc109a2061554331723f0b709dca8a54583233"],
  ["20261226222500_retire_feed_authority_on_account_change.sql", "ea5ca16dcfe181b64b74f8ce41faa1f342b5f9ee"],
];
const sql = sources.map(([file, expected]) => {
  const path = join("supabase/migrations", file);
  const bytes = readFileSync(existsSync(path) ? path : join(process.argv[2] ?? "supabase/migrations", file));
  const blob = createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
  assert.equal(blob, expected, "Review changed migration " + file);
  return bytes.toString("utf8");
});

const db = new PGlite();
const scalar = async query => {
  const { rows } = await db.query(query);
  assert.equal(rows.length, 1);
  return Object.values(rows[0])[0];
};
const owner = "'00000000-0000-4000-8000-000000000001'";
const story = "'00000000-0000-4000-8000-000000000002'";
const bound = () => scalar("select private.feed_public_binding_current(" + story + "," + owner + ")");
const choice = async (action, receipt = null) => (await db.query(
  "select public.onboarding_safety_choice(auth.uid(),'scholar','playbook-safety-v2-20261028',$1,$2) as result",
  [action, receipt],
)).rows[0].result;
try {
  // Minimal pre-existing objects. Writer and session checks are stubs, so this
  // cannot certify Feed access or a live caller. Only synthetic rows are used.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private; create schema auth; create schema storage;
    grant usage on schema private,auth to authenticated,anon;
    create function auth.uid() returns uuid language sql as $$ select ${owner}::uuid $$;
    create table auth.users(id uuid primary key, banned_until timestamptz);
    create table public.profiles(id uuid primary key, is_active boolean default true, is_admin boolean default false,
      role text, profile_mode text, requested_role text, onboarding_completed boolean default false,
      onboarding_completed_at timestamptz, verification_status text, verification_requested_at timestamptz,
      verification_expires_at timestamptz, verified_at timestamptz, verified_by uuid, updated_at timestamptz,
      date_of_birth date, school text, onboarding_data jsonb, sport text, position text, profile_visibility text,
      community_safety_agreed boolean, community_safety_agreed_at timestamptz, community_safety_policy_version text);
    create table private.record_publications(scholar_id uuid, revoked_at timestamptz, selection jsonb);
    create table private.record_publication_values(scholar_id uuid, id uuid, field text);
    create table public.feed_posts(id uuid primary key,user_id uuid,visibility text,moderation_state text);
    create table public.feed_post_shares(user_id uuid,post_id uuid);
    create policy feed_post_shares_insert_owner_public_post on public.feed_post_shares for insert with check(false);
    create table storage.objects(bucket_id text);
    create function private.feed_writer_active() returns boolean language sql as $$ select true $$;
    create function private.has_active_feed_session() returns boolean language sql as $$ select true $$;
    insert into auth.users(id) values(auth.uid());
    insert into public.profiles(id,role,profile_mode) values(auth.uid(),'family','family');
  `);
  for (const migration of sql) await db.exec(migration);
  await db.exec("set role authenticated");
  assert.equal(await scalar("select private.select_playbook_role('scholar')"), "scholar");
  await assert.rejects(db.query("select * from private.complete_playbook_onboarding('scholar')"), {code:"42501"});
  assert.equal((await choice("accept")).decision, "accept");
  assert.equal((await db.query("select * from private.complete_playbook_onboarding('scholar')")).rows.length, 1);
  assert.equal(await scalar("select public.can_publish_feed_publicly()"), false);
  await db.exec(`
    reset role;
    insert into private.record_publications(scholar_id) values(auth.uid());
    insert into private.feed_public_authority values
      (gen_random_uuid(),auth.uid(),'scholar','adult',now(),now(),now(),now()+interval '1 day',null);
    insert into public.feed_posts values(${story},auth.uid(),'public','visible');
    set role anon;
  `);
  assert.equal(await bound(), true);
  await db.exec("reset role; update public.feed_posts set moderation_state='hidden'; set role anon");
  assert.equal(await bound(), false);
  await db.exec("reset role; update public.feed_posts set moderation_state='visible'; update public.profiles set is_active=false; set role authenticated");
  assert.equal(await bound(), false);
  await assert.rejects(choice("read"), {code:"42501"});
  await assert.rejects(db.query("select private.select_playbook_role('scholar')"), {code:"42501"});
  await db.exec("reset role; update public.profiles set is_active=true");
  assert.equal(await scalar("select revoked_at is not null from private.record_publications"), true);
  await db.exec("set role authenticated");
  assert.equal((await choice("read")).decision, "review");
  await assert.rejects(db.query("select * from private.complete_playbook_onboarding('scholar')"), {code:"42501"});
  assert.equal(await bound(), false, "Reactivating an account must not restore its old public audience");
  const issue = `insert into private.feed_public_authority values
    (gen_random_uuid(),auth.uid(),'scholar','adult',now(),now(),now(),now()+interval '1 day',null)`;
  const fresh = "'00000000-0000-4000-8000-000000000003'";
  await choice("accept",(await choice("read")).receipt);
  await db.exec(`reset role; ${issue};
    insert into public.feed_posts values(${fresh},auth.uid(),'public','visible');
    update public.profiles set role=role;
    set role anon`);
  assert.equal(await bound(), false);
  assert.equal(await scalar("select private.feed_public_binding_current(" + fresh + "," + owner + ")"), true);
  for (const [leave, restore] of [
    ["is_admin=true","is_admin=false"], ["is_admin=null","is_admin=false"],
    ["profile_mode='family'","profile_mode='scholar'"], ["role='founder'","role='scholar'"],
    ["onboarding_completed=false","onboarding_completed=true"],
  ]) {
    await db.exec("reset role; update public.profiles set " + leave);
    assert.equal(await scalar("select count(*)::int from private.feed_public_authority where revoked_at is null"), 0);
    // Model an older decision present during an ineligible state.
    await db.exec(issue);
    assert.equal(await scalar("select public.can_publish_feed_publicly()"), false);
    await db.exec("update public.profiles set " + restore);
    assert.equal(await scalar("select public.can_publish_feed_publicly()"), false);
    await db.exec(issue);
    assert.equal(await scalar("select public.can_publish_feed_publicly()"), true);
    assert.equal(await scalar("select private.feed_public_binding_current(" + fresh + "," + owner + ")"), false);
  }
  console.log("Eight pinned migrations applied in sequence. Local onboarding, Record and binding assertions passed.");
} finally {
  await db.close();
}
