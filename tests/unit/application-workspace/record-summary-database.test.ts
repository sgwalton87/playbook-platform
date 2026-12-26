import { createHash } from "node:crypto";
// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { requireUser } from "@/lib/supabase/server";
import { GET, POST } from "@/app/api/record/summary/route";

vi.mock("@/lib/supabase/server", () => ({requireUser:vi.fn()}));

const sql = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
const [owner, other, mentor, record, key, achievement, claim] = [1,2,3,4,5,6,7].map(n => "00000000-0000-0000-0000-00000000000" + n);
async function signIn(db:PGlite, actor:string, session=actor) {
  await db.exec("reset role");
  await db.query("select set_config('test.uid',$1,false),set_config('test.session',$2,false)",[actor,session]);
  await db.exec("set role authenticated");
}
async function setup(db:PGlite, beforeUpgrade?: () => Promise<void>) {
    await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
      grant usage on schema auth,private to authenticated;
      create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
      create function auth.jwt() returns jsonb language sql stable as $$
        select jsonb_build_object('session_id',current_setting('test.session',true)) $$;
      create table auth.sessions(id uuid primary key, user_id uuid, not_after timestamptz);
      create table profiles(id uuid primary key, is_active boolean default true, role text, profile_mode text, onboarding_completed boolean default true);
      insert into profiles(id,role) values ('${owner}','scholar'),('${other}','scholar'),('${mentor}','mentor');`);
    await db.exec(sql("20260701_playbook_graph").replace("create extension if not exists pgcrypto;", ""));
    const helper = sql("202608160022_application_workspace_authority_hardening").split("create or replace function private.current_user_is_onboarded_learner()")[1].split("$$;")[0];
    await db.exec("create or replace function private.current_user_is_onboarded_learner()" + helper + "$$;");
    await db.exec(sql("20261214080000_record_summary_command"));
    await db.exec("insert into auth.sessions select id,id,null from profiles");
    await db.exec("grant execute on function private.current_user_is_onboarded_learner() to authenticated; revoke execute on function private.current_user_is_onboarded_learner() from public,anon");
    await db.exec(sql("20261215202000_learner_role_convergence"));
    await db.exec(sql("20261214210000_current_achievement_evidence").split("create policy no_self")[0]);
    await db.exec(sql("20261217015500_private_feed_session_revocation").split("-- Compose")[0]);
    await beforeUpgrade?.();
    await db.exec(sql("20261223170500_record_session_boundary"));
    await db.exec(sql("20261223171000_record_summary_read"));
    if (!beforeUpgrade) await db.exec(`insert into playbook_records(id,profile_id,updated_at) values ('${record}','${owner}','2020-01-01');
      insert into achievements(id,record_id,title) values ('${achievement}','${record}','Reading');`);
    await db.exec(`grant select,update on playbook_records to authenticated;
      grant select on achievements to authenticated;
      grant select,insert,update,delete on verifications to authenticated;`);
}

// Replace HTTP transport and identity lookup only. Exercise the application
// handlers, learner check and SQL functions with the caller's database role.
function recordClient(db: PGlite, actor: string) {
  const client = {
    from(table: string) {
      expect(table).toBe("profiles");
      return {select: (columns: string) => ({eq: (field: string, id: string) => ({
        maybeSingle: async () => {
          expect([field,id]).toEqual(["id",actor]);
          expect(columns).toBe("id,is_active,role,profile_mode,onboarding_completed");
          const rows = await db.query("select id,is_active,role,profile_mode,onboarding_completed from profiles where id=auth.uid() and id=$1", [id]);
          return {data:rows.rows[0]};
        },
      })})};
    },
    async rpc(name: string, args: Record<string,unknown>) {
      try {
        if (name === "read_record_summary") {
          const result = await db.query("select id,summary,updated_at::text from public.read_record_summary($1)",[args.expected_owner]);
          return {data:result.rows};
        }
        expect(name).toBe("correct_record_summary");
        const result = await db.query("select public.correct_record_summary($1,$2,$3,$4,$5)",
          [args.target,args.revision,args.request_key,args.proposed,args.consent]);
        return {data:result.rows};
      } catch (error) {
        if (!(error instanceof Error) || !("code" in error)) throw error;
        return {error};
      }
    },
  };
  vi.mocked(requireUser).mockResolvedValue({user:{id:actor},supabase:client} as unknown as Awaited<ReturnType<typeof requireUser>>);
  const request = (body?: object) => new Request("https://fixture.invalid/api/record/summary", {
    headers:{"x-record-owner":actor,"Content-Type":"application/json"},
    method:body?"POST":"GET",body:JSON.stringify(body),
  });
  return {read:()=>GET(request()), save:(body:object)=>POST(request(body))};
}

it("denies a stale tab, then saves once after a fresh session without exposing another learner's Record", async () => {
  const db = new PGlite();
  try {
    await setup(db);
    await db.exec("grant select (id,is_active,role,profile_mode,onboarding_completed) on profiles to authenticated");
    await signIn(db, owner);
    const page = recordClient(db,owner);
    const first = await page.read();
    expect(first.status).toBe(200);
    const original = (await first.json()).record;
    expect(original).toEqual({id:record,revision:expect.any(String),summary:null});
    const change = {...original,summary:"Study ecology",consent:true,requestId:key};
    await db.exec("reset role; update auth.sessions set not_after=now(); set role authenticated");
    const denied = await page.read();
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({});
    expect((await page.save(change)).status).toBe(403);
    await db.exec("reset role");
    expect((await db.query("select actor from private.record_summary_receipts")).rows).toEqual([]);
    await db.query("insert into auth.sessions values ($1,$2,null)",[claim,owner]);
    await signIn(db,owner,claim);
    const fresh = recordClient(db,owner);
    expect((await (await fresh.read()).json()).record).toEqual(original);
    expect((await fresh.save(change)).status).toBe(200);
    expect((await fresh.save(change)).status).toBe(200);
    const saved = (await (await fresh.read()).json()).record;
    expect(saved).toEqual({id:record,summary:change.summary,revision:expect.any(String)});
    expect(saved.revision).not.toBe(original.revision);
    expect((await fresh.save({...change,requestId:other,summary:"Stale"})).status).toBe(409);
    expect((await fresh.save({...change,requestId:other,revision:saved.revision,reflection:"private"})).status).toBe(400);
    await db.exec("reset role");
    await db.query("insert into auth.sessions values ($1,$2,null)",[achievement,other]);
    await signIn(db,other,achievement);
    const peer = recordClient(db,other);
    const empty = await peer.read();
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({record:null});
    expect((await peer.save({...change,revision:saved.revision,requestId:other})).status).toBe(403);
    await signIn(db,owner,claim);
    expect((await (await recordClient(db,owner).read()).json()).record).toEqual(saved);
    await db.exec("reset role");
    expect((await db.query("select actor from private.record_summary_receipts")).rows).toEqual([{actor:owner}]);
  } finally { vi.resetAllMocks(); await db.close(); }
}, 30000);

it("enforces owner access, records a single consented change and preserves claim withdrawals", async () => {
  const db = new PGlite();
  const as = (actor:string) => signIn(db,actor);
  const correct = (text: string | null, consent = true, id = key, revision = "2020-01-01") =>
    db.query("select public.correct_record_summary($1,$2,$3,$4,$5)", [record, revision, id, text, consent]);
  const read = () => db.query("select summary from playbook_records");
  try {
    await setup(db);
    const summary = (expected = owner) => db.query("select * from public.read_record_summary($1)", [expected]);
    const preflight = readFileSync("supabase/tests/record_session_access_preflight.sql","utf8");
    await db.exec(preflight);
    await db.exec("grant execute on function public.read_record_summary(uuid) to anon");
    await expect(db.exec(preflight)).rejects.toThrow("Record session policy");
    await db.exec("revoke execute on function public.read_record_summary(uuid) from anon");
    await db.exec(preflight);
    await db.exec("set role anon");
    await expect(summary()).rejects.toMatchObject({code:"42501"});
    await as(other);
    expect((await summary(other)).rows).toEqual([]);
    await as(mentor);
    await expect(summary(mentor)).rejects.toMatchObject({code:"42501"});
    for (const actor of [other, mentor]) {
      await as(actor);
      await expect(summary()).rejects.toMatchObject({code:"42501"});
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
    // Keep the same signed-in subject while changing its session or profile.
    const unchanged = async () => {
      await db.exec("reset role");
      expect((await db.query("select id,summary,updated_at='2020-01-01' as original from playbook_records")).rows)
        .toEqual([{id:record,summary:null,original:true}]);
      expect((await db.query("select actor from private.record_summary_receipts")).rows).toEqual([]);
      await as(owner);
    };
    for (const deny of [
      "set test.session='invalid'",
      "set test.session='" + other + "'",
      "set test.session='" + key + "'",
      "reset role; update auth.sessions set not_after=now(); set role authenticated",
      "reset role; update auth.sessions set not_after=null; update profiles set is_active=false; set role authenticated",
      "reset role; update profiles set is_active=null; set role authenticated",
    ]) {
      await db.exec(deny);
      expect((await read()).rows,deny).toEqual([]);
      await expect(summary()).rejects.toMatchObject({code:"42501"});
      await expect(correct("Denied")).rejects.toMatchObject({code:"42501"});
      await unchanged();
    }
    await db.exec("reset role; update profiles set is_active=true");
    await as(owner);
    expect((await summary()).rows).toEqual([{id:record,summary:null,updated_at:expect.any(Date)}]);
    await correct("First");
    await correct("First");
    expect((await summary()).rows).toEqual([{id:record,summary:"First",updated_at:expect.any(Date)}]);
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

it("preserves historical Record IDs, receipt replay and mentor boundaries after upgrade and restore", async () => {
  const initial = new PGlite();
  const link = "00000000-0000-4000-8000-000000000009";
  const revision = "2020-01-01T00:00:00Z";
  const summary = "Historic summary";
  const change = {id:record, revision, summary, consent:true, requestId:key};
  async function fingerprints(db:PGlite) {
    await db.exec("reset role");
    const digests: string[] = [];
    for (const table of ["playbook_records","achievements","private.record_summary_receipts","support_relationships"]) {
      const {rows} = await db.query(`select to_jsonb(t)::text as value from ${table} t order by 1`);
      expect(rows).toHaveLength(1);
      digests.push(createHash("sha256").update(JSON.stringify(rows)).digest("hex"));
    }
    return digests;
  }
  let original: string[] = [];
  async function verify(db:PGlite) {
    expect(await fingerprints(db)).toEqual(original);
    for (const actor of [owner, other, mentor]) {
      await signIn(db, actor);
      const api = recordClient(db,actor);
      const response = await api.read();
      if (actor === owner) {
        expect(response.status).toBe(200);
        expect((await response.json()).record).toMatchObject({id:record,summary});
        expect((await api.save(change)).status).toBe(200);
        expect((await api.save({...change,summary:"Changed replay"})).status).toBe(409);
      } else {
        expect(response.status).toBe(actor === mentor ? 403 : 200);
        if (actor === other) expect(await response.json()).toEqual({record:null});
        expect((await api.save(change)).status).toBe(403);
      }
      expect((await db.query("select id from playbook_records")).rows)
        .toEqual(actor === owner ? [{id:record}] : []);
      expect((await db.query("select id,record_id from achievements")).rows)
        .toEqual(actor === owner ? [{id:achievement,record_id:record}] : []);
      expect((await db.query("select id from support_relationships")).rows)
        .toEqual(actor === other ? [] : [{id:link}]);
      await expect(db.query("select * from private.record_summary_receipts")).rejects.toMatchObject({code:"42501"});
    }
    expect(await fingerprints(db)).toEqual(original);
  }
  let backup: Blob;
  try {
    await setup(initial, async () => {
      await initial.exec(sql("20260704_support_relationships"));
      await initial.exec(`
        insert into playbook_records(id,profile_id,updated_at) values ('${record}','${owner}','${revision}');
        insert into achievements(id,record_id,title) values ('${achievement}','${record}','Reading');
        insert into support_relationships(id,scholar_id,supporter_id,supporter_email,relationship)
          values ('${link}','${owner}','${mentor}','mentor@example.invalid','mentor');
        grant select (id,is_active,role,profile_mode,onboarding_completed) on profiles to authenticated;`);
      await signIn(initial,owner);
      await initial.query("select public.correct_record_summary($1,$2,$3,$4,true)",[record,revision,key,summary]);
      original = await fingerprints(initial);
      await initial.exec(sql("202608160016_support_relationship_rls_hardening"));
    });
    await verify(initial);
    await initial.exec("checkpoint");
    backup = await initial.dumpDataDir();
  } finally { vi.resetAllMocks(); await initial.close(); }
  const restored = new PGlite({loadDataDir:backup});
  try { await verify(restored); }
  finally { vi.resetAllMocks(); await restored.close(); }
}, 45000);
