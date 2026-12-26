// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { PUBLIC_ONBOARDING_ROLES, ROLE_ALIASES } from "@/lib/roles/registry";
import { expect, it } from "vitest";

const migration = (name: string) => readFileSync("supabase/migrations/" + name, "utf8");

it("denies role edits and replays when write permission is withdrawn during a signed-in session", async () => {
  const db = new PGlite();
  const owner = randomUUID();
  const key = randomUUID();
  const save = (id = owner, request = key, revision: string | null = null) =>
    db.query<{ result: { saved: boolean; revision: string } }>(
      "select public.confirm_profile_changes($1,$2,$3,'role',$4,true) as result",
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
        id uuid primary key, role text, profile_mode text, is_active boolean default true, first_name text, onboarding_data jsonb
      );
      insert into profiles (id, role) values ('${owner}', 'scholar');
      alter table profiles enable row level security;
      create policy own_profile on profiles to authenticated using (id = auth.uid());
      grant select, update(first_name, onboarding_data) on profiles to authenticated;
    `);
    await db.exec(migration("20261214230000_confirm_profile_changes.sql"));
    await db.exec(migration("20261216001100_advanced_profile_role_resolution.sql"));
    await db.exec(migration("20261226051000_active_profile_edits.sql"));
    await db.exec("set role authenticated");
    const first = (await save()).rows[0].result;
    expect(first.saved).toBe(true);
    // Keep the owner signed in with read access and withdraw only UPDATE.
    await db.exec(`
      reset role;
      create policy restrict_edits on profiles as restrictive for update
        to authenticated using (false) with check (false);
      set role authenticated;
    `);
    expect((await db.query("select id from profiles")).rows).toEqual([{ id: owner }]);
    await expect(save()).rejects.toMatchObject({ code: "42501" });
    await expect(save(owner, randomUUID(), first.revision)).rejects.toMatchObject({ code: "42501" });
    expect((await db.query("select editor_revision from profiles")).rows)
      .toEqual([{ editor_revision: first.revision }]);
    expect((await db.query("select request_id from private.profile_edit_receipts")).rows)
      .toEqual([{ request_id: key }]);
  } finally {
    await db.close();
  }
}, 30_000);

it("checks current active public account before both editor commands and receipt replay", async () => {
  const db = new PGlite();
  const owner = randomUUID();
  const save = (editor:string, revision:string|null, key=randomUUID()) =>
    db.query<{result:{saved:boolean;revision:string}}>(
      "select public.confirm_profile_changes($1,$2,$3,$4,$5,true) as result",
      [owner, revision, key, editor, {first_name:"Fictional", onboarding_data:{first_name:"Fictional"}}],
    );
  const setAccount = async (role:string, mode:string|null, active:boolean|null) => {
    await db.exec("reset role");
    const updated=await db.query<{editor_revision:string}>(
      "update profiles set role=$1,profile_mode=$2,is_active=$3 where id=$4 returning editor_revision",
      [role,mode,active,owner]);
    await db.exec("set role authenticated");
    return updated.rows[0].editor_revision;
  };
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema private;
      create schema auth;
      grant usage on schema auth, private to authenticated;
      create function auth.uid() returns uuid language sql as $$select '${owner}'::uuid$$;
      create table profiles(id uuid primary key,role text,profile_mode text,is_active boolean,
        first_name text,onboarding_data jsonb);
      insert into profiles (id,role,is_active) values ('${owner}','scholar',true);
      alter table profiles enable row level security;
      create policy own_profile on profiles to authenticated using(id=auth.uid());
      grant select,update(first_name,onboarding_data) on profiles to authenticated;
    `);
    await db.exec(migration("20261214230000_confirm_profile_changes.sql"));
    await db.exec(migration("20261216001100_advanced_profile_role_resolution.sql"));
    await db.exec(migration("20261226051000_active_profile_edits.sql"));
    await db.exec("set role authenticated");
    const key=randomUUID();
    const first=(await save("role",null,key)).rows[0].result;
    expect(first.saved).toBe(true);
    expect((await save("role",null,key)).rows[0].result).toEqual(first);
    for(const [role,mode,active] of [
      ["scholar",null,false],["scholar-athlete",null,null],["founder","scholar",true],
      ["admin","scholar",true],["unknown",null,true],["mentor","admin",true],
    ] as const){
      const revision=await setAccount(role,mode,active);
      for(const editor of ["role","advanced"]){
        await expect(save(editor,revision)).rejects.toMatchObject({code:"42501"});
      }
      await expect(save("role",null,key)).rejects.toMatchObject({code:"42501"});
      expect((await db.query("select request_id from private.profile_edit_receipts")).rows).toEqual([{request_id:key}]);
    }
    for(const role of [...PUBLIC_ONBOARDING_ROLES,...Object.keys(ROLE_ALIASES)]){
      const revision=await setAccount(role,null,true);
      expect((await save("role",revision)).rows[0].result.saved).toBe(true);
    }
    const mentor=await setAccount("mentor",null,true);
    await expect(save("advanced",mentor)).rejects.toMatchObject({code:"42501"});
    const athlete=await setAccount("scholar_athlete",null,true);
    expect((await save("advanced",athlete)).rows[0].result.saved).toBe(true);
    await db.exec("reset role; set role anon");
    await expect(save("role",athlete)).rejects.toMatchObject({code:"42501"});
  } finally { await db.close(); }
},30000);
