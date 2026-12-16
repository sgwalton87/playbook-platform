// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const sql = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
it("enforces owner access, records a single consented change and preserves claim withdrawals", async () => {
  const db = new PGlite();
  const [owner, other, mentor, record, key, achievement, claim] = [1,2,3,4,5,6,7].map(n => "00000000-0000-0000-0000-00000000000" + n);
  const as = (actor: string) => db.exec("reset role; set test.uid='" + actor + "'; set role authenticated;");
  const correct = (text: string | null, consent = true, id = key, revision = "2020-01-01") =>
    db.query("select public.correct_record_summary($1,$2,$3,$4,$5)", [record, revision, id, text, consent]);
  const read = () => db.query("select summary from playbook_records");
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
      grant usage on schema auth,private to authenticated;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table profiles(id uuid primary key, role text, profile_mode text, onboarding_completed boolean default true);
      insert into profiles(id,role) values ('${owner}','scholar'),('${other}','scholar'),('${mentor}','mentor');`);
    await db.exec(sql("20260701_playbook_graph").replace("create extension if not exists pgcrypto;", ""));
    const helper = sql("202608160022_application_workspace_authority_hardening").split("create or replace function private.current_user_is_onboarded_learner()")[1].split("$$;")[0];
    await db.exec("create or replace function private.current_user_is_onboarded_learner()" + helper + "$$;");
    await db.exec(sql("20261214080000_record_summary_command"));
    await db.exec(`insert into playbook_records(id,profile_id,updated_at) values ('${record}','${owner}','2020-01-01');
      insert into achievements(id,record_id,title) values ('${achievement}','${record}','Reading');
      grant select,update on playbook_records to authenticated;
      grant select on achievements to authenticated;
      grant select,insert,update,delete on verifications to authenticated;`);
    for (const actor of [other, mentor]) {
      await as(actor);
      expect((await read()).rows).toEqual([]);
      expect((await db.query("update playbook_records set summary='wrong' returning id")).rows).toEqual([]);
      await expect(correct("wrong")).rejects.toThrow();
    }
    await as(owner);
    await expect(db.query("update playbook_records set summary='bypass'")).rejects.toThrow();
    await expect(correct("wrong", false)).rejects.toThrow();
    await expect(correct(" ")).rejects.toThrow();
    await expect(correct("x".repeat(601))).rejects.toThrow();
    expect((await read()).rows).toEqual([{ summary: null }]);
    await correct("First");
    await correct("First");
    await expect(correct("Altered")).rejects.toThrow("Request conflict");
    await expect(correct("Stale", true, other)).rejects.toThrow("Revision conflict");
    expect((await read()).rows).toEqual([{ summary: "First" }]);
    const revision = (await db.query<{r:string}>("select updated_at::text r from playbook_records")).rows[0].r;
    await correct(null, true, other, revision);
    await correct("First");
    expect((await read()).rows).toEqual([{ summary: null }]);
    await expect(db.query("select * from private.record_summary_receipts")).rejects.toThrow();
    await db.exec(`insert into verifications(id,achievement_id,status,verified_by,verified_at)
      values ('${claim}','${achievement}','verified','${mentor}',now());
      update verifications set deleted_at=now() where id='${claim}';`);
    await expect(db.query("select * from private.record_claim_events")).rejects.toThrow();
    await db.exec("reset role");
    expect((await db.query("select actor from private.record_summary_receipts")).rows).toEqual([{actor: owner},{actor: owner}]);
    expect((await db.query("select actor,reported_verifier,event_kind from private.record_claim_events order by event_id")).rows)
      .toEqual(["reported","withdrawn"].map(event_kind => ({actor: owner, reported_verifier: mentor, event_kind})));
    await db.exec("delete from playbook_records");
    expect((await db.query("select * from private.record_claim_events")).rows).toEqual([]);
  } finally { await db.close(); }
}, 30000);

it("makes an active portfolio link unreadable immediately after owner revocation", async () => {
  const db = new PGlite();
  const owner = "00000000-0000-0000-0000-000000000001";
  const link = "a".repeat(48);
  const resolve = () => db.query("select scholar from public.resolve_portfolio_share($1)", [link]);
  const revoke = () => db.query("select public.revoke_portfolio_share($1) as revoked", [link]);
  try {
    await db.exec(`create role anon; create role authenticated; create schema private; create schema auth;
      grant usage on schema private to anon,authenticated;
      create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;
      create table profiles(id uuid,full_name text,username text,bio text,avatar_url text,cover_url text,
        nil_instagram text,instagram text,nil_tiktok text,tiktok text,nil_twitter text,twitter text,nil_brand_interests text);
      create table athlete_profiles(id uuid,scholar_id uuid,sport text,position text,secondary_position text,graduation_year int,highlight_url text);
      create table portfolio_shares(share_id text,scholar_id uuid,target_use text,expires_at timestamptz,packet jsonb,status text);
      insert into profiles(id,full_name,bio) values ('${owner}','Sam','private');
      insert into portfolio_shares values ('${link}','${owner}','nil',now()+interval '1 day','{}','active');`);
    const source = sql("202608160069_governed_portfolio_nil_media_kit");
    await db.exec(source.slice(source.indexOf("create or replace function private.revoke_portfolio_share"),
      source.indexOf("comment on function public.create_nil_media_kit_share")));
    await db.exec("set role authenticated; set test.uid='00000000-0000-0000-0000-000000000002'");
    expect((await revoke()).rows).toEqual([{revoked:false}]);
    await db.exec("set role anon");
    expect((await resolve()).rows).toEqual([{scholar:{displayName:"Sam"}}]);
    await db.exec(`set role authenticated; set test.uid='${owner}'`);
    expect((await revoke()).rows).toEqual([{revoked:true}]);
    await db.exec("set role anon");
    expect((await resolve()).rows).toEqual([]);
  } finally { await db.close(); }
}, 30000);
