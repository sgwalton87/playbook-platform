// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name: string) => readFileSync("supabase/migrations/" + name, "utf8");

it("uses the stored profile role for advanced saves and rechecks it before replay", async () => {
  const db = new PGlite();
  const owner = randomUUID();
  const key = randomUUID();
  const save = (id = owner, request = key, revision: string | null = null) =>
    db.query<{ result: { saved: boolean; revision: string } }>(
      "select public.confirm_profile_changes($1,$2,$3,'advanced',$4,true) as result",
      [id, revision, request, { first_name: "Maple", onboarding_data: { first_name: "Maple" } }],
    );

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema private;
      create schema auth;
      grant usage on schema auth, private to authenticated;
      create function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$;
      create table profiles (
        id uuid primary key, role text, profile_mode text, first_name text, onboarding_data jsonb
      );
      insert into profiles (id, role) values ('${owner}', 'scholar');
      alter table profiles enable row level security;
      create policy own_profile on profiles to authenticated using (id = auth.uid());
      grant select, update(first_name, onboarding_data) on profiles to authenticated;
    `);
    await db.exec(migration("20261214230000_confirm_profile_changes.sql"));
    await db.exec(migration("20261216001100_advanced_profile_role_resolution.sql"));
    await db.exec("set role anon");
    await expect(save()).rejects.toMatchObject({ code: "42501" });
    await db.exec("set role authenticated");
    await expect(save(randomUUID())).rejects.toMatchObject({ code: "42501" });

    const receipt = (await save()).rows[0].result;
    expect(receipt.saved).toBe(true);
    expect(receipt.revision).toBeTruthy();
    expect((await save()).rows[0].result).toEqual(receipt);
    await expect(save(owner, randomUUID())).rejects.toThrow("Profile changed");

    // The database login stays authenticated while the selected profile mode changes.
    await db.exec("reset role; update profiles set profile_mode = 'mentor'; set role authenticated");
    const { rows } = await db.query<{ editor_revision: string }>("select editor_revision from profiles");
    await expect(save()).rejects.toMatchObject({ code: "42501" });
    await expect(save(owner, randomUUID(), rows[0].editor_revision)).rejects.toMatchObject({ code: "42501" });
    expect((await db.query("select first_name from profiles")).rows).toEqual([{ first_name: "Maple" }]);
    expect((await db.query("select source from private.profile_edit_receipts")).rows)
      .toEqual([{ source: "advanced" }]);
  } finally {
    await db.close();
  }
}, 30_000);
