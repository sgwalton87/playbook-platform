// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { PLAYBOOK_ROLES } from "@/lib/roles/registry";
import { GET, POST } from "@/app/api/brand-partners/campaigns/route";
import { requireUser } from "@/lib/supabase/server";

vi.mock("@/lib/supabase/server", () => ({ requireUser: vi.fn() }));

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const db = new PGlite();
const migration = (name: string) => readFileSync("supabase/migrations/" + name, "utf8");

beforeAll(async () => {
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    create schema private;
    grant usage on schema auth, private to authenticated;
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    create table profiles(id uuid primary key, profile_mode text, role text, requested_role text, onboarding_completed boolean);
    create table brand_partner_verification_requests(id uuid primary key, brand_user_id uuid,
      status text, campaign_scope_approved boolean, compliance_scope_approved boolean,
      campaign_types jsonb default '["example"]'::jsonb);
    grant select on brand_partner_verification_requests to authenticated;
    alter table brand_partner_verification_requests enable row level security;
    create policy own_verification on brand_partner_verification_requests for select to authenticated
      using (brand_user_id=auth.uid());
    create table brand_partners(id uuid primary key);
    alter table brand_partners enable row level security;
    create table nil_store_campaigns(id uuid primary key);
  `);
  await db.exec(migration("202608160023_brand_campaign_authority_hardening.sql"));
  await db.exec(migration("20261118230000_restore_approved_brand_campaign_authority_rls.sql"));
  for (const n of [1, 2]) {
    await db.exec(`
      insert into profiles values('${id(n)}','brand-partner',null,null,true);
      insert into brand_partner_verification_requests values('${id(10+n)}','${id(n)}','approved',true,true);
      insert into brand_partners(id,brand_user_id,verification_request_id) values('${id(20+n)}','${id(n)}','${id(10+n)}');
      insert into brand_campaign_drafts(partner_id,brand_user_id,verification_request_id,title,campaign_type)
        values('${id(20+n)}','${id(n)}','${id(10+n)}','Draft ${n}','example');
    `);
  }
  await db.exec(migration("202608160075_brand_marketplace_foundation.sql"));
}, 30000);
afterAll(async () => { await db.close(); });

// Keep the two decisions independent. The route double has no RLS to mask a
// missing guard. The direct SQL read has no owner filter to mask a policy gap.
async function session(n: number, duringRead?: () => Promise<unknown>) {
  const uid = id(n);
  await db.exec("reset role");

  const inserts: Record<string, unknown>[] = [];
  const drafts = (await db.query<Record<string, string>>("select title,brand_user_id,partner_id from brand_campaign_drafts")).rows;
  const touched: string[] = [];
  const scopes = new Map<string, Map<string, string>>();
  function from(table: string) {
    touched.push(table);
    const filters = new Map<string, string>();
    scopes.set(table, filters);
    const query = {
      select: () => query,
      eq: (key: string, value: string) => { filters.set(key, value); return query; },
      maybeSingle: async () => ({ data: table === "profiles" ?
        (await db.query("select * from profiles where id=$1", [uid])).rows[0] :
        (await db.query("select * from brand_partner_verification_requests where brand_user_id=$1", [uid])).rows[0] }),
      insert: (row: Record<string, unknown>) => { inserts.push(row); return query; },
      upsert: () => query,
      single: () => ({ data: table === "brand_partners" ? { id: id(20+n) } : inserts.at(-1) }),
      order: async () => {
        await duringRead?.();
        return { data: drafts.filter(row =>
        [...filters].every(([key, value]) => row[key] === value)).map(row => ({ title: row.title })) };
      },
    };
    return query;
  }
  vi.mocked(requireUser).mockResolvedValueOnce({ user: { id: uid }, supabase: { from } } as unknown as Awaited<ReturnType<typeof requireUser>>);
  return { uid, touched, scopes, inserts };
}

async function compare(n: number, allowed: boolean, deniedBeforeVerification = false) {
  const { uid, touched, scopes } = await session(n);
  const response = await GET();
  const body = await response.json();
  expect(response.status).toBe(allowed ? 200 : 403);
  expect(scopes.get("profiles")?.get("id")).toBe(uid);
  if (!deniedBeforeVerification) expect(scopes.get("brand_partner_verification_requests")?.get("brand_user_id")).toBe(uid);
  const expected = allowed ? [{ title: `Draft ${n}` }] : [];
  if (allowed) {
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(touched).toEqual(["profiles", "brand_partner_verification_requests", "brand_partners",
      "brand_campaign_drafts", "profiles", "brand_partner_verification_requests"]);
    expect(scopes.get("brand_campaign_drafts")?.get("brand_user_id")).toBe(uid);
    expect(scopes.get("brand_campaign_drafts")?.get("partner_id")).toBe(id(20+n));
    expect(body.campaigns).toEqual(expected);
  } else {
    expect(Object.keys(body)).toEqual(["error"]);
    expect(touched).toEqual(deniedBeforeVerification ? ["profiles"] : ["profiles", "brand_partner_verification_requests"]);
  }
  await db.exec(`set test.uid='${uid}'; set role authenticated;`);
  const result = await db.query("select title from brand_campaign_drafts");
  expect(result.rows).toEqual(expected);
  await db.exec("reset role");
}

it("keeps draft reads owner-scoped through withdrawal and restoration of each approval", async () => {
  await compare(1, true);
  for (const change of ["status='pending'", "campaign_scope_approved=false", "compliance_scope_approved=false"]) {
    await db.exec(`update brand_partner_verification_requests set ${change} where brand_user_id='${id(1)}'`);
    await compare(1, false);
    await compare(2, true);
    await db.exec(`update brand_partner_verification_requests set status='approved',
      campaign_scope_approved=true, compliance_scope_approved=true where brand_user_id='${id(1)}'`);
    await compare(1, true);
  }
}, 30000);


const writeRequest = (override = {}) => new NextRequest("https://example.invalid/api/brand-partners/campaigns", {
  method: "POST", body: JSON.stringify({ title: "Example", campaignType: "example", ...override }),
});

// Never use the route double to decide whether SQL should allow the insert.
async function directWrite(owner: number, organization: number, allowed: boolean) {
  await db.exec(`begin; set local test.uid='${id(1)}'; set local role authenticated;`);
  try {
    const insert = db.query(`insert into brand_campaign_drafts
      (partner_id,brand_user_id,verification_request_id,title,campaign_type)
      values($1,$2,$3,'Example','example') returning brand_user_id`,
      [id(20+organization), id(owner), id(10+organization)]);
    if (allowed) expect((await insert).rows).toEqual([{ brand_user_id: id(1) }]);
    else await expect(insert).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.exec("rollback");
  }
}

async function writePair(allowed: boolean) {
  const { inserts } = await session(1);
  const result = await POST(writeRequest());
  expect(result.status).toBe(allowed ? 201 : 403);
  if (allowed) expect(inserts).toMatchObject([{
    brand_user_id: id(1), partner_id: id(21), verification_request_id: id(11), status: "draft",
  }]);
  else expect(inserts).toHaveLength(0);
  await directWrite(1, 1, allowed);
}

it("compares draft creation with direct SQL after each withdrawal and restoration", async () => {
  await writePair(true);
  for (const change of ["status='pending'", "campaign_scope_approved=false", "compliance_scope_approved=false"]) {
    await db.exec(`update brand_partner_verification_requests set ${change} where brand_user_id='${id(1)}'`);
    try {
      await writePair(false);
    } finally {
      await db.exec(`reset role; update brand_partner_verification_requests set status='approved',
        campaign_scope_approved=true, compliance_scope_approved=true where brand_user_id='${id(1)}'`);
    }
    await writePair(true);
  }
  expect((await db.query("select title from brand_campaign_drafts order by title")).rows)
    .toEqual([{title: "Draft 1"}, {title: "Draft 2"}]);
});

it("rejects a supplied partner in the API and mismatched ownership in SQL", async () => {
  const { inserts } = await session(1);
  expect((await POST(writeRequest({partnerId: id(22)}))).status).toBe(400);
  expect(inserts).toHaveLength(0);
  await directWrite(1, 2, false);
  await directWrite(2, 2, false);
});

it("withholds the response when approval is withdrawn while drafts load", async () => {
  await session(1, () => db.query(
    "update brand_partner_verification_requests set compliance_scope_approved=false where brand_user_id=$1", [id(1)]));
  try {
    const response = await GET();
    expect(response.status).toBe(403);
    expect(Object.keys(await response.json())).toEqual(["error"]);
    expect(response.headers.get("cache-control")).toContain("no-store");
    await compare(1, false);
    await compare(2, true);
  } finally {
    await db.exec(`reset role; update brand_partner_verification_requests set compliance_scope_approved=true where brand_user_id='${id(1)}'`);
  }
  await compare(1, true);
});

it("blocks drafts when onboarding ends during the request", async () => {
  await session(1, () => db.query("update profiles set onboarding_completed=false where id=$1", [id(1)]));
  try {
    const response = await GET();
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({error: "Unable to load Brand campaigns."});
  } finally {
    await db.query("update profiles set onboarding_completed=true where id=$1", [id(1)]);
  }
});

it("revokes campaign access when the active profile switches to mentor during a read", async () => {
  // A stale fallback role and still-approved scopes must not override the active profile.
  await db.query("update profiles set role='brand-partner' where id=$1", [id(1)]);
  try {
    await compare(1, true);
    const { uid, touched } = await session(1, () =>
      db.query("update profiles set profile_mode='mentor' where id=$1", [id(1)]));
    const response = await GET();
    expect(touched).toContain("brand_campaign_drafts");
    expect(response.status).toBe(403);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ error: "Unable to load Brand campaigns." });

    await db.exec(`set test.uid='${uid}'; set role authenticated;`);
    expect((await db.query("select title from brand_campaign_drafts")).rows).toEqual([]);
    await db.exec("reset role");
    await writePair(false);
    await compare(2, true);
  } finally {
    await db.exec("reset role");
    await db.query("update profiles set profile_mode='brand-partner', role=null where id=$1", [id(1)]);
  }
  await compare(1, true);
  await writePair(true);
});

it.each([
  ...Object.keys(PLAYBOOK_ROLES), "brand_partner", " BRand-Partner ", "", null,
])("agrees on reads and writes with active profile mode %j", async mode => {
  // A null mode falls back to the persisted role. An explicit mode wins,
  // including unrecognized values that signup might otherwise normalize.
  const allowed = mode === null || mode === "brand-partner";
  await db.query("update profiles set role='brand-partner',profile_mode=$1 where id=$2", [mode, id(1)]);
  try {
    await compare(1, allowed, !allowed);
    await writePair(allowed);
    await compare(2, true);
  } finally {
    await db.exec("reset role");
    await db.query("update profiles set profile_mode='brand-partner',role=null where id=$1", [id(1)]);
  }
}, 15000);
