// Local interaction check only. No provider, registry writes or network access.
// Pass a directory with the pinned missing migrations for a partial checkout.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { PGlite } from "@electric-sql/pglite";

const sources = [
  ["202608160017_support_invitation_rls_hardening.sql", "348b8ca942c5b7fad6f9c82918ef2d314ddb044c"],
  ["202608160020_profile_role_alias_hardening.sql", "a31f8955b3a74ec81a53bc772869c47fddf2cb73"],
  ["202608160022_application_workspace_authority_hardening.sql", "70f77e53bc6f405174b9596e34700fc5b3dc53dd"],
  ["202608160067_verified_recruiting_directory_connections.sql", "207e883fe6b4381188e58e3e8bb84309b84e38eb"],
  ["202608160069_governed_portfolio_nil_media_kit.sql", "ed06c3d6d0212e7ef1b20e2a99daa97ff94a2510"],
  ["20261214230000_confirm_profile_changes.sql", "28fcb5eaf5d46dd779c5622b9b020ba3c480919c"],
  ["20261215202000_learner_role_convergence.sql", "cdc946f432ea267ed877964a1522ba0b170fc0c4"],
  ["20261216001100_advanced_profile_role_resolution.sql", "d52fb41ae39dd6f4ac833de304b0c625042bfca3"],
  ["20261216180000_portfolio_share_creation.sql", "b880de77723e7d318935589634ce8ffc9341b638"],
  ["20261216212200_portfolio_block_withdrawal.sql", "c010bfb6af47cda3874fd6b2a9f7ffd02616bb7a"],
  ["20261217015500_private_feed_session_revocation.sql", "b60c14a2883a812461e5a9978c678d6fec69958b"],
  ["20261222092000_media_kit_random_source.sql", "15e8921f08eca6a9fff37466519b83513559e3b9"],
  ["20261222150000_optional_media_summary.sql", "7aefb211c0d924c760752cc4dc93ba1274319a7d"],
  ["20261223191500_feed_write_session.sql", "5f761a74427f7777b09d6085fe18580c3c94cd7a"],
  ["20261223192100_feed_public_authority.sql", "b348b9676c4b99e92c9e7a48f552ee961a130ee9"],
  ["20261223201500_feed_consent_withdrawal.sql", "7c68ebc509ad1d07b34cf44afb2921caa76e5c84"],
  ["20261223211700_public_story_read.sql", "3c1711154295e3692bde1c5b6db623356225b5e2"],
  ["20261224001500_onboarding_safety_choice.sql", "3cb04304993fcba5b3cfae9ebf820943c81c25cf"],
  ["20261224235000_feed_binding_visibility_boundary.sql", "a75e40e2384092a285ebd86b8a9f6ce67d31815f"],
  ["20261226021000_profile_selection_role_disambiguation.sql", "d01386b658492e81997d77e8d25a5271f43cc5e6"],
  ["20261226033000_explicit_invitation_decision.sql", "e345417d30988267a77ef8fcb5eaadedf3ac3a88"],
  ["20261226051000_active_profile_edits.sql", "abc2bc6c42f20d7cc2f358bf8596ed336fe7a31d"],
  ["20261226162000_active_record_issuer.sql", "6efdea13701d845560c3816b9bace5ec59052d1c"],
  ["20261226162500_active_record_publication.sql", "1ca328ff7591a6b721a0c8cb06d9a82e171f1597"],
  ["20261226164000_media_kit_owner_access.sql", "0bec419bdd6aff0a1f843eccdfb06215533058cb"],
  ["20261226191000_messaging_current_reader_consent.sql", "17fcaab4c8ea7b859049c232c2ddd52021b919cc"],
  ["20261226221500_active_role_selection.sql", "64bc109a2061554331723f0b709dca8a54583233"],
  ["20261226222500_retire_feed_authority_on_account_change.sql", "ea5ca16dcfe181b64b74f8ce41faa1f342b5f9ee"],
  ["20261226235500_stabilize_feed_authority_trigger.sql", "7efb9fbddbd4514baef5ef5e741906e59888352f"],
];
const sql = new Map(sources.map(([file, expected]) => {
  const path = join("supabase/migrations", file);
  const bytes = readFileSync(existsSync(path) ? path : join(process.argv[2] ?? "supabase/migrations", file));
  const blob = createHash("sha1").update("blob " + bytes.length + "\0").update(bytes).digest("hex");
  assert.equal(blob, expected, "Review changed migration " + file);
  return [file.split("_")[0], bytes.toString("utf8")];
}));
assert.equal(sql.size, sources.length);

function invitation(version, schema) {
  const file = sql.get(version);
  const start = file.indexOf("create or replace function " + schema + ".claim_support_invitation(");
  const end = file.indexOf("$$;", start);
  assert.ok(start >= 0 && end > start);
  return file.slice(start, end + 3);
}

const db = new PGlite({ extensions: { pgcrypto } });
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
  // Synthetic identity and earlier dependencies, never a hosted caller.
  // Use the shipped session, writer and audience checks over reduced tables.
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
    create schema extensions;
    create extension pgcrypto with schema extensions;
    create table public.athlete_profiles(scholar_id uuid);
    create table public.portfolio_shares(share_id text primary key,scholar_id uuid,scholar_name text,
      target_use text,packet jsonb,status text,expires_at timestamptz,created_at timestamptz default now(),
      revoked_at timestamptz,updated_at timestamptz);
    create table private.record_issuer_scopes(id uuid primary key,issuer uuid);
    create table public.support_invitations(id uuid primary key,token text);
    create function private.user_block_exists(uuid,uuid) returns boolean language sql as $$ select false $$;
    create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
    create function auth.jwt() returns jsonb language sql as $$
      select jsonb_build_object('session_id',current_setting('test.session',true))
    $$;
    set test.session='00000000-0000-4000-8000-000000000007';
    insert into auth.sessions values(current_setting('test.session')::uuid,auth.uid(),null);
    alter table public.feed_posts enable row level security;
    create policy fixture_owner on public.feed_posts for select to authenticated using(user_id=auth.uid());
    grant select on public.feed_posts to authenticated;
    insert into public.feed_posts values(gen_random_uuid(),auth.uid(),'private','visible');
    insert into auth.users(id) values(auth.uid());
    insert into public.profiles(id,role,profile_mode) values(auth.uid(),'family','family');
  `);
  await db.exec(invitation("202608160067", "private"));
  await db.exec(invitation("202608160017", "public"));
  const learner = sql.get("202608160022").split("-- Parent workspace:");
  assert.equal(learner.length, 2);
  await db.exec(learner[0]);
  await db.exec("grant execute on function private.current_user_is_onboarded_learner() to authenticated");
  for (const version of ["202608160020", "202608160069", "20261214230000", "20261215202000",
    "20261216001100", "20261216180000", "20261216212200", "20261217015500",
    "20261222092000", "20261222150000"]) await db.exec(sql.get(version));

  const late = [...sql.keys()].filter(version => version >= "20261223191500");
  assert.equal(late.length, 16);
  assert.deepEqual(late, [...late].sort());
  // Match the legacy single-transaction replay. Some PL/pgSQL bodies
  // bind only on first use, so installation alone does not prove behavior.
  await db.transaction(async tx => {
    for (const version of late) await tx.exec(sql.get(version));
  });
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
  const privateRows = () => scalar("select count(*)::int from public.feed_posts where visibility='private'");
  await db.exec("reset role; set role authenticated");
  assert.equal(await privateRows(), 1);
  assert.equal(await scalar("select public.can_publish_feed_publicly()"), true);
  await assert.rejects(db.query("select * from public.claim_support_invitation('missing')"), {code:"22023"});
  await db.exec("reset role; update auth.sessions set not_after=now()-interval '1 second'; set role authenticated");
  assert.equal(await privateRows(), 0);
  assert.equal(await scalar("select public.can_publish_feed_publicly()"), false);
  await db.exec("set test.session='invalid'");
  assert.equal(await privateRows(), 0);
  await db.exec(`reset role;
    set test.session='00000000-0000-4000-8000-000000000008';
    insert into auth.sessions values(current_setting('test.session')::uuid,auth.uid(),null);
    set role authenticated`);
  assert.equal(await privateRows(), 1);
  await db.exec("reset role; set role anon");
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
  console.log("16 late migrations applied in one local transaction. Synthetic onboarding, session, invitation, Record and audience assertions passed.");
} finally {
  await db.close();
}
