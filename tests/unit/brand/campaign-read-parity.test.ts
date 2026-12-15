// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { GET } from "@/app/api/brand-partners/campaigns/route";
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
      status text, campaign_scope_approved boolean, compliance_scope_approved boolean);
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
}, 30000);
afterAll(async () => { await db.close(); });

// Keep the two decisions independent. The route double has no RLS to mask a
// missing guard. The direct SQL read has no owner filter to mask a policy gap.
async function compare(n: number, allowed: boolean) {
  const uid = id(n);
  await db.exec("reset role");
  const profile = (await db.query("select * from profiles where id=$1", [uid])).rows[0];
  const verification = (await db.query("select * from brand_partner_verification_requests where brand_user_id=$1", [uid])).rows[0];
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
      maybeSingle: () => ({ data: table === "profiles" ? profile : verification }),
      upsert: () => query,
      single: () => ({ data: { id: id(20+n) } }),
      order: () => ({ data: drafts.filter(row =>
        [...filters].every(([key, value]) => row[key] === value)).map(row => ({ title: row.title })) }),
    };
    return query;
  }
  vi.mocked(requireUser).mockResolvedValueOnce({ user: { id: uid }, supabase: { from } } as unknown as Awaited<ReturnType<typeof requireUser>>);
  const response = await GET();
  const body = await response.json();
  expect(response.status).toBe(allowed ? 200 : 403);
  expect(scopes.get("profiles")?.get("id")).toBe(uid);
  expect(scopes.get("brand_partner_verification_requests")?.get("brand_user_id")).toBe(uid);
  const expected = allowed ? [{ title: `Draft ${n}` }] : [];
  if (allowed) {
    expect(touched).toEqual(["profiles", "brand_partner_verification_requests", "brand_partners", "brand_campaign_drafts"]);
    expect(scopes.get("brand_campaign_drafts")?.get("brand_user_id")).toBe(uid);
    expect(scopes.get("brand_campaign_drafts")?.get("partner_id")).toBe(id(20+n));
    expect(body.campaigns).toEqual(expected);
  } else {
    expect(Object.keys(body)).toEqual(["error"]);
    expect(touched).toEqual(["profiles", "brand_partner_verification_requests"]);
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
