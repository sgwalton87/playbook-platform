// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { safetyChoice, hasSafetyAcceptance, type SafetyChoice } from "@/lib/onboarding/safetyChoice";

it("preserves context and prior decisions through re-signing and withdrawal in disposable Postgres", async () => {
  const db = new PGlite();
  const owner = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";
  try {
    // Stand in only for account identity, canonical fixture role and the pre-existing table.
    await db.exec(`
      create schema auth;
      create schema private;
      create role authenticated;
      create role anon;
      -- Pre-existing privilege from 202608160018_profile_authority_hardening.sql.
      grant usage on schema private to authenticated;
      create function auth.uid() returns uuid language sql as $$ select '${owner}'::uuid $$;
      create function private.normalize_playbook_profile_role(text) returns text language sql as $$ select $1 $$;
      create table public.profiles(
        id uuid primary key, role text, profile_mode text, requested_role text, school text, date_of_birth date,
        is_active boolean, onboarding_data jsonb, community_safety_agreed boolean,
        community_safety_agreed_at timestamptz, community_safety_policy_version text,
        onboarding_completed boolean, onboarding_completed_at timestamptz, verification_status text, updated_at timestamptz
      );
      insert into public.profiles(id,role,is_active,school) values
        ('${owner}','scholar',true,'Fixture A'), ('${other}','scholar',true,'Fixture B');
    `);
    await db.exec(readFileSync("supabase/migrations/20261224001500_onboarding_safety_choice.sql","utf8"));
    const client: Parameters<typeof safetyChoice>[0] = {
      async rpc(_, args) {
        const response = await db.query<{decision: SafetyChoice}>(
          "select public.onboarding_safety_choice($1,$2,$3,$4,$5) as decision",
          [args.expected_owner,args.expected_role,args.expected_version,args.choice,args.prior_receipt],
        );
        return { data: response.rows[0].decision, error: null };
      },
    };
    const read = () => safetyChoice(client,owner,"scholar");
    await db.exec("set role authenticated");
    expect((await read()).decision).toBe("review");
    await expect(safetyChoice(client,other,"scholar")).rejects.toThrow();
    await expect(safetyChoice(client,owner,"mentor")).rejects.toThrow();
    const original = await safetyChoice(client,owner,"scholar","accept");
    expect(await hasSafetyAcceptance(client,owner,"scholar",original.receipt)).toBe(true);
    await db.exec("reset role");
    await db.query("update public.profiles set school = 'Changed school' where id=$1", [owner]);
    await db.exec("set role authenticated");
    const change = await read();
    expect(change.decision).toBe("review");
    expect(await hasSafetyAcceptance(client,owner,"scholar",original.receipt)).toBe(false);
    await expect(safetyChoice(client,owner,"scholar","accept",original.receipt)).rejects.toThrow();
    const fresh = await safetyChoice(client,owner,"scholar","accept",change.receipt);
    expect(fresh.receipt).not.toBe(original.receipt);
    expect(await read()).toEqual(fresh);
    const withdrawal = await safetyChoice(client,owner,"scholar","decline",fresh.receipt);
    expect(await read()).toEqual(withdrawal);
    expect(await hasSafetyAcceptance(client,owner,"scholar",fresh.receipt)).toBe(false);
    await expect(db.query("select * from private.onboarding_safety_events")).rejects.toThrow();
    await db.exec("reset role");
    const history = await db.query("select decision,receipt_id from private.onboarding_safety_events order by sequence_id");
    expect(history.rows).toEqual([
      {decision:"accept",receipt_id:original.receipt},
      {decision:"context_changed",receipt_id:change.receipt},
      {decision:"accept",receipt_id:fresh.receipt},
      {decision:"decline",receipt_id:withdrawal.receipt},
    ]);
  } finally {
    await db.close();
  }
}, 30000);
