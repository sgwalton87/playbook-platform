// @vitest-environment node
// Actual route handlers and Supabase query builder. Identity and HTTP transport
// are fictional. Only the two tour migrations run, inside disposable PGlite.
import { PGlite } from "@electric-sql/pglite";
import { createClient } from "@supabase/supabase-js";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { expect, it, vi } from "vitest";
import { GET, PATCH } from "@/app/api/guided-tour/progress/route";
import { getFirstLoginTutorial } from "@/lib/tutorial";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";

const auth = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: auth }));

it("saves through the tour handlers, switches fictional owners and resumes after restart", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tour-route-"));
  let db = new PGlite(dir);
  const first = "00000000-0000-0000-0000-000000000001";
  const second = "00000000-0000-0000-0000-000000000002";
  const origin = "https://tour.invalid";
  let role = "scholar";
  const transport: typeof fetch = async (input, init) => {
    const req = new Request(input, init);
    const url = new URL(req.url);
    if (url.origin !== origin) throw Error("Unexpected origin");
    const eq = (field: string) => {
      const value = url.searchParams.get(field);
      if (!value?.startsWith("eq.")) throw Error("Missing equality filter " + field);
      return value.slice(3);
    };
    if (url.pathname === "/rest/v1/profiles" && req.method === "GET") {
      const match = await db.query<{ok:boolean}>("select auth.uid() = $1::uuid as ok", [eq("id")]);
      return Response.json(match.rows[0].ok ? [{role, profile_mode:role, is_active:true}] : []);
    }
    if (url.pathname !== "/rest/v1/guided_tour_progress") throw Error("Unexpected resource");
    if (req.method === "GET") {
      const result = await db.query("select completed_step_ids, updated_at from guided_tour_progress where user_id=$1", [eq("user_id")]);
      return Response.json(result.rows);
    }
    const body = await req.json();
    const values = [JSON.stringify(body.completed_step_ids), body.updated_at];
    if (req.method === "POST") {
      const result = await db.query(
        "insert into guided_tour_progress(completed_step_ids,updated_at,user_id,role) values ($1,$2,$3,$4) returning user_id,completed_step_ids",
        [...values, body.user_id, body.role]);
      return Response.json(result.rows, {status:201});
    }
    if (req.method !== "PATCH") throw Error("Unexpected method");
    const result = await db.query(
      "update guided_tour_progress set completed_step_ids=$1,updated_at=$2 where user_id=$3 and updated_at=$4 and completed_step_ids=$5::jsonb returning user_id,completed_step_ids",
      [...values, eq("user_id"), eq("updated_at"), eq("completed_step_ids")]);
    return Response.json(result.rows);
  };
  const supabase = createClient(origin, "fictional", {
    global:{fetch:transport}, auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
  });
  const switchTo = async (id: string) => {
    await db.exec("reset role; set role authenticated");
    await db.query("select set_config('test.uid',$1,false)", [id]);
    auth.mockResolvedValue({supabase,user:{id}});
  };
  const save = (owner:string,id:string,checked=true) => PATCH(new NextRequest(origin+"/api/guided-tour/progress",{
    method:"PATCH",body:JSON.stringify({owner,role,id,checked})
  }));
  const check = async (owner:string,reviewed:string[]) => {
    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
    expect(await res.json()).toEqual({owner,role,reviewed});
  };
  try {
    await db.exec(`create role authenticated; create schema auth;
      grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql as $$
        select nullif(current_setting('test.uid',true),'')::uuid
      $$;`);
    for (const migration of ["20260704_store_brand_guided_economy","202608160028_guided_tour_progress_authority"]) {
      await db.exec(readFileSync("supabase/migrations/"+migration+".sql","utf8"));
    }
    auth.mockResolvedValue({supabase,user:null});
    expect((await GET()).status).toBe(401);
    await switchTo(first);
    expect(PUBLIC_ONBOARDING_ROLES).toHaveLength(15);
    for (const key of PUBLIC_ONBOARDING_ROLES) {
      role=key;
      await check(first,[]);
      const id=getFirstLoginTutorial(key)[0].id;
      expect((await save(first,id)).status).toBe(200);
      await check(first,[id]);
    }
    role="scholar";
    const [a,b]=getFirstLoginTutorial("scholar");
    await switchTo(second);
    await check(second,[]);
    expect((await save(first,a.id)).status).toBe(409);
    expect((await save(second,b.id)).status).toBe(200);
    await db.close();
    db=new PGlite(dir);
    await switchTo(second);
    await check(second,[b.id]);
    expect((await save(second,b.id,false)).status).toBe(200);
    await check(second,[]);
    await switchTo(first);
    for (const key of PUBLIC_ONBOARDING_ROLES) {
      role=key;
      await check(first,[getFirstLoginTutorial(key)[0].id]);
    }
  } finally {
    auth.mockReset();
    await db.close();
    rmSync(dir,{recursive:true,force:true});
  }
},60000);
