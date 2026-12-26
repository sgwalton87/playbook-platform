// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GET } from "@/app/record/shared/[token]/route";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@supabase/supabase-js", () => ({ createClient: () => ({ rpc }) }));
vi.mock("@/lib/supabase/publicConfig", () => ({
  getPlaybookPublicSupabaseConfig: () => ({ url: "http://127.0.0.1", publishableKey: "fixture" }),
}));

const db = new PGlite();
const owner = crypto.randomUUID();
const migration = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");
const signIn = () => db.exec("reset role;set test.uid='" + owner + "';set role authenticated;");
const change = async (set: string) => {
  await db.exec("reset role;update profiles set " + set);
};
async function publish() {
  await signIn();
  const result = await db.query<{token:string}>(
    "select public.confirm_record_publication($1,$2,'record-public-provenance-v1') as token",
    [owner, JSON.stringify({ sport: "Basketball" })],
  );
  return result.rows[0].token;
}
async function open(token: string) {
  await db.exec("reset role;set test.uid='';set role anon;");
  return GET(new Request("https://example.invalid/record/shared/" + token), {
    params: Promise.resolve({token}),
  });
}

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql as $$
      select nullif(current_setting('test.uid',true),'')::uuid $$;
    create function private.current_user_is_verification_reviewer() returns boolean language sql as $$select false$$;
    create table auth.users(id uuid primary key,banned_until timestamptz);
    create table profiles(id uuid primary key, role text, profile_mode text, is_active boolean,
      onboarding_completed boolean,full_name text,sport text,position text,profile_visibility text);
    create table student_activities(id uuid,student_id uuid,verified boolean,volunteer_hours numeric);
    create table public_profile_publication_consents(scholar_id uuid,consent_version text,consented_at timestamptz,revoked_at timestamptz);
    create table achievements(id uuid,record_id uuid,deleted_at timestamptz,category text);
    create table playbook_records(id uuid,profile_id uuid,status text,deleted_at timestamptz);
  `);
  await db.exec(migration("20261217154200_record_publication"));
  await db.exec(migration("20261218041306_record_publication_provenance"));
  await db.exec(migration("20261226162500_active_record_publication"));
  await db.query("insert into auth.users(id) values ($1)", [owner]);
  await db.query("insert into profiles values ($1,'scholar',null,true,true,'Private Name','Basketball','Guard','private')", [owner]);
  await db.query("insert into private.record_publication_authority values ($1,gen_random_uuid(),now()+interval '1 day',null)", [owner]);
  rpc.mockImplementation(async (name, args) => {
    if (name !== "read_record_publication") throw new Error("Unexpected RPC");
    const result = await db.query("select public.read_record_publication($1) as data", [args.link_token]);
    return result.rows[0];
  });
},30000);
afterAll(async () => { await db.close(); });

async function withLink(run: (token: string) => Promise<void>) {
  await db.exec("begin");
  try {
    const token = await publish();
    const response = await open(token);
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain("Basketball");
    expect(html).not.toMatch(/Private Name|Guard/);
    await run(token);
  } finally {
    await db.exec("rollback");
  }
}

for (const update of ["is_active=false", "is_active=null", "role='founder',profile_mode='scholar'",
  "role='admin',profile_mode='scholar'", "onboarding_completed=false"]) {
  it("stops delivery and reconfirmation on " + update, () => withLink(async token => {
    await change(update);
    const result = await open(token);
    expect(result.status).toBe(404);
    expect(await result.text()).not.toContain("Basketball");
    await expect(publish()).rejects.toMatchObject({code:"42501"});
  }));
}

for (const update of ["is_active=false", "profile_mode='transition-youth'"]) {
  it("requires a fresh selection after " + update, () => withLink(async token => {
    await change(update);
    await change("is_active=true,profile_mode=null");
    expect((await open(token)).status).toBe(404);
    expect(await publish()).not.toBe(token);
  }));
}

it("preserves a link across an unrelated edit and honors withdrawal", () => withLink(async token => {
  await change("full_name='Different private name'");
  expect((await open(token)).status).toBe(200);
  await signIn();
  await db.query("select public.withdraw_record_publication($1)", [owner]);
  expect((await open(token)).status).toBe(404);
}));

it("withholds sensitive details on a transport outage", async () => {
  rpc.mockRejectedValueOnce(new Error("Private Name"));
  const result = await open(crypto.randomUUID());
  expect(result.status).toBe(503);
  expect(result.headers.get("cache-control")).toBe("private, no-store");
  expect(await result.text()).not.toContain("Private Name");
});

it("denies after eligibility is revoked", () => withLink(async token => {
  await db.exec("reset role;update private.record_publication_authority set revoked_at=now()");
  const response = await open(token);
  expect(response.status).toBe(404);
  expect(await response.text()).not.toContain("Basketball");
  await expect(publish()).rejects.toMatchObject({code:"42501"});
}));

it("denies a historical link whose original eligibility expired", async () => {
  await db.exec("begin;reset role");
  try {
    const decision = crypto.randomUUID();
    const token = crypto.randomUUID();
    // Review decisions are immutable. Seed a past decision with its own link.
    await db.exec("update private.record_publication_authority set revoked_at=now()");
    await db.query(`insert into private.record_publication_authority
      values ($1,$2,now()-interval '1 minute',null)`, [owner, decision]);
    await db.query(`insert into private.record_publications
      (token,scholar_id,decision_id,selection,confirmed_at,consent_version)
      values ($1,$2,$3,$4,now()-interval '1 hour','record-public-provenance-v1')`,
      [token, owner, decision, JSON.stringify({sport:"Basketball"})]);
    const response = await open(token);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain("Basketball");
    await expect(publish()).rejects.toMatchObject({code:"42501"});
  } finally {
    await db.exec("rollback");
  }
});

it("preserves owner-only withdrawal for a disabled learner", () => withLink(async token => {
  await change("is_active=false");
  await signIn();
  await db.query("select public.withdraw_record_publication($1)", [owner]);
  await change("is_active=true");
  expect((await open(token)).status).toBe(404);
}));

it("requires a new link after switching back from a masked operator", () => withLink(async token => {
  await change("role='admin',profile_mode='scholar'");
  await change("role='scholar',profile_mode=null");
  expect((await open(token)).status).toBe(404);
  expect(await publish()).not.toBe(token);
}));
