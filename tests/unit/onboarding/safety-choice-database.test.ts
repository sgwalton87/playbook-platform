// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { PLAYBOOK_ROLES, PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { COMMUNITY_POLICY_VERSION } from "@/lib/trust/communityStandards";
import { confirmOnboardingChoice, type SafetyChoice } from "@/lib/onboarding/safetyChoice";

import { NextRequest } from "next/server";
import { getOnboardingCompletionEndpoint } from "@/lib/onboarding/engine";
import { POST } from "@/app/api/pbos/onboarding/[role]/route";
import { POST as submitPartner } from "@/app/api/pbos/onboarding/community-partner/route";

const login = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/server", () => ({ requireUser: login }));
vi.mock("@/lib/pbos/activation-config", () => ({ getMissingPbosActivationConfiguration: () => ["PBOS_API_URL"] }));
vi.mock("@/lib/pbos/scholar-onboarding-service", () => ({
  ScholarOnboardingService: class { complete() { throw Error("PBOS disabled"); } },
}));

it("guards profile completion with owner-only, versioned safety decisions", async () => {
  const db = new PGlite();
  const a = "00000000-0000-4000-8000-000000000001";
  const b = "00000000-0000-4000-8000-000000000002";
  const choice = async (decision = "read", prior: string | null = null, role = "scholar",
    owner = a, version: string = COMMUNITY_POLICY_VERSION) =>
    (await db.query<{result: SafetyChoice}>("select public.onboarding_safety_choice($1,$2,$3,$4,$5) as result",
      [owner,role,version,decision,prior])).rows[0].result;
  const complete = () => db.query("select * from private.complete_playbook_onboarding('scholar', true)");
  const admin = async (sql: string) => {
    await db.exec("reset role");
    await db.exec(sql);
    await db.exec("set role authenticated");
  };
  try {
    await db.exec(`create role authenticated; create role anon; create schema auth; create schema private;
      grant usage on schema auth,private to authenticated;
      create function auth.uid() returns uuid language sql as $$
       select nullif(current_setting('test.uid',true),'')::uuid $$;
      create table public.profiles(id uuid primary key, role text, profile_mode text, requested_role text,
        school text, date_of_birth date, onboarding_data jsonb, is_active boolean default true, is_admin boolean default false, onboarding_completed boolean default false,
        onboarding_completed_at timestamptz, updated_at timestamptz, verification_status text,
        community_safety_agreed boolean default true, community_safety_agreed_at timestamptz,
        community_safety_policy_version text default 'old');
      insert into public.profiles(id,role) values ('${a}','scholar'), ('${b}','scholar');`);
    for (const file of ["202608160020_profile_role_alias_hardening","20261224001500_onboarding_safety_choice",
      "20261226021000_profile_selection_role_disambiguation","20261226221500_active_role_selection"]) {
      await db.exec(readFileSync("supabase/migrations/"+file+".sql","utf8"));
    }
    await db.exec("set role anon");
    await expect(choice()).rejects.toThrow(/permission denied/);
    await db.exec("reset role; set role authenticated");
    await expect(choice()).rejects.toThrow(/Check account/);
    await db.query("select set_config('test.uid',$1,false)",[a]);
    expect(await choice()).toMatchObject({decision:"review",receipt:null});
    await expect(complete()).rejects.toThrow(/Review current/);
    await expect(choice("accept",null,"scholar",b)).rejects.toThrow(/Check account/);
    await expect(choice("accept",null,"mentor")).rejects.toThrow(/Check active/);
    await expect(choice("accept",null,"scholar",a,"old")).rejects.toThrow(/Check account/);
    await expect(db.query("select * from private.onboarding_safety_events")).rejects.toThrow(/permission denied/);
    await expect(db.query("delete from private.onboarding_safety_events")).rejects.toThrow(/permission denied/);
    const first = await choice("accept");
    expect(first).toMatchObject({decision:"accept",owner:a,role:"scholar",version:COMMUNITY_POLICY_VERSION});
    expect(await choice("accept",first.receipt)).toEqual(first);
    await expect(choice("decline")).rejects.toThrow(/changed/);
    const refusal = await choice("decline",first.receipt);
    expect(refusal.decision).toBe("decline");
    await expect(choice("accept",first.receipt)).rejects.toThrow(/changed/);
    await expect(complete()).rejects.toThrow(/Review current/);
    await choice("accept",refusal.receipt);
    expect((await complete()).rows[0]).toMatchObject({verification_status:"pending"});
    await db.query("select set_config('test.uid',$1,false)",[b]);
    expect((await choice("read",null,"scholar",b)).decision).toBe("review");
    await expect(complete()).rejects.toThrow(/Review current/);
    await db.query("select set_config('test.uid',$1,false)",[a]);
    for (const flag of ["true","null"]) {
      const prior = await choice("accept",(await choice()).receipt);
      await admin("update public.profiles set is_admin="+flag+" where id=auth.uid()");
      await expect(choice()).rejects.toMatchObject({code:"42501"});
      await expect(choice("accept",prior.receipt)).rejects.toMatchObject({code:"42501"});
      await expect(complete()).rejects.toMatchObject({code:"42501"});
      await admin("update public.profiles set is_admin=false where id=auth.uid()");
      expect((await choice()).decision).toBe("review");
      await expect(choice("accept",prior.receipt)).rejects.toThrow(/changed/);
      await expect(complete()).rejects.toThrow(/Review current/);
    }
    await choice("accept",(await choice()).receipt);
    await admin("update public.profiles set school='Fictional High'");
    expect((await choice()).decision).toBe("review");
    await choice("accept",(await choice()).receipt);
    await admin("update public.profiles set role='family'; update public.profiles set role='scholar'");
    expect((await choice()).decision).toBe("review");
    for (const field of ["date_of_birth","organization_name","school","school_district","school_state"]) {
      const accepted = await choice("accept",(await choice()).receipt);
      await admin("update public.profiles set onboarding_data=coalesce(onboarding_data,'{}')||jsonb_build_object('bio','example')");
      expect(await choice()).toEqual(accepted);
      await admin("update public.profiles set onboarding_data=onboarding_data||jsonb_build_object('"+field+"','changed')");
      expect((await choice()).decision).toBe("review");
      await expect(complete()).rejects.toThrow(/Review current/);
    }
    for (const [legacy, canonical] of [["college","college-admissions"], ["university","college-admissions"],
      ["athlete-abroad-enrollment","athlete-abroad"]]) {
      await admin("update public.profiles set role='"+legacy+"' where id=auth.uid()");
      const pending = await choice("read",null,canonical);
      expect(pending.decision).toBe("review");
      await choice("accept",pending.receipt,canonical);
      expect((await db.query("select * from private.complete_playbook_onboarding($1,false)",[canonical])).rows).toHaveLength(1);
    }
    await admin("update public.profiles set is_active=false");
    await expect(choice()).rejects.toThrow(/Check active/);
    // Run the real HTTP handlers and SQL in process. Only transport, auth and unavailable PBOS are fixtures.
    await admin(`grant select on public.profiles to authenticated;
      create table public.athlete_profiles(scholar_id uuid primary key);
      insert into public.athlete_profiles values ('${a}');
      grant select on public.athlete_profiles to authenticated;
      create function public.complete_playbook_onboarding(expected_role text, mark_verification_pending boolean)
      returns table(onboarding_completed_at timestamptz,verification_status text)
      language sql security invoker set search_path='' as $$
        select * from private.complete_playbook_onboarding(expected_role,mark_verification_pending)
      $$;`);
    const rpc = async (name: string, args: Record<string, string | null>) => {
      if (name === "onboarding_safety_choice") {
        return {data:(await db.query<{result:SafetyChoice}>("select public.onboarding_safety_choice($1,$2,$3,$4,$5) as result",
          [args.expected_owner,args.expected_role,args.expected_version,args.choice,args.prior_receipt])).rows[0].result,error:null};
      }
      if (name !== "complete_playbook_onboarding") throw Error("unexpected call");
      // Use the database JSON wire format, preserving timestamp offsets and microseconds.
      const result = await db.query<{ row_data: unknown }>(
        "select to_jsonb(c) as row_data from public.complete_playbook_onboarding($1,$2) c",
        [args.expected_role,args.mark_verification_pending]);
      return {data:result.rows.map(row => row.row_data),error:null};
    };
    const from = (table: string) => {
      if (table !== "profiles" && table !== "athlete_profiles") throw Error("unexpected table");
      const q = {select:()=>q,eq:(key:string,id:string)=>{
        if (id !== a || key !== (table==="profiles"?"id":"scholar_id")) throw Error("wrong owner");
        const read = async () => ({ data: (await db.query<{ row_data: unknown }>(
          "select to_jsonb(p) as row_data from public."+table+" p where "+key+"=$1",[id])).rows[0]?.row_data, error:null });
        return {maybeSingle:read,single:read};
      }};
      return q;
    };
    login.mockResolvedValue({user:{id:a},supabase:{rpc,from}});
    const request = (role: string, token: string) => new NextRequest("http://localhost"+getOnboardingCompletionEndpoint(role), {
      method:"POST",headers:{"X-Playbook-Safety-Receipt":token},
      body: JSON.stringify({displayName:"Synthetic Example",goalTitle:"Test goal"}),
    });
    for (const role of PUBLIC_ONBOARDING_ROLES) {
      await admin("update public.profiles set is_active=true,onboarding_completed=false,onboarding_completed_at=null,role='"+role+"'");
      const submit = role === "other" ? submitPartner : POST;
      if (role === "scholar") {
        login.mockResolvedValueOnce({ user: null, supabase: { rpc, from } });
        expect((await submitPartner(request("other",first.receipt!))).status).toBe(401);
        expect((await submitPartner(request("other",first.receipt!))).status).toBe(403);
      }
      const pending = await choice("read",null,role);
      expect(pending.decision).toBe("review");
      expect((await submit(request(role,first.receipt!))).status).toBe(409);
      // Drive the same confirmation path as Start against the migrated disposable database.
      const client = {rpc};
      const accepted = await confirmOnboardingChoice(client, pending, "accept", () => true);
      expect(await confirmOnboardingChoice(client, accepted, "accept", () => true)).toEqual(accepted);
      expect(accepted.role).toBe(role);
      const ok = await submit(request(role,accepted.receipt!));
      expect(ok.status,role).toBe(202);
      const body = await ok.json();
      expect(body).toMatchObject({onboardingSubmitted:true, destination:PLAYBOOK_ROLES[role].osRoute});
      if (role === "other") {
        expect(body).toMatchObject({ role: "other", activationState: "authority-pending" });
        expect((await submitPartner(request(role, ""))).status).toBe(409);
        const repeated = await submitPartner(request(role,accepted.receipt!));
        expect(repeated.status).toBe(202);
        expect(await repeated.json()).toMatchObject({
          activationState: "authority-pending", onboardingCompletedAt: body.onboardingCompletedAt,
        });
      }
      const next = await confirmOnboardingChoice(client, accepted, "decline", () => true);
      // A stale tab must never convert a prior acceptance into renewed consent.
      await expect(confirmOnboardingChoice(client, accepted, "accept", () => true)).rejects.toThrow(/changed/);
      expect(await choice("read",null,role)).toEqual(next);
      expect(next.decision).toBe("decline");
      expect((await submit(request(role,accepted.receipt!))).status).toBe(409);
    }
    await db.exec("reset role");
    expect((await db.query("select decision from private.onboarding_safety_events where receipt_id=$1",[first.receipt])).rows)
      .toEqual([{decision:"accept"}]);
  } finally { await db.close(); }
},60000);
