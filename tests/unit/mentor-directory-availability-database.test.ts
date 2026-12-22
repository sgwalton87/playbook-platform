// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const owner = "00000000-0000-4000-8000-000000000001";
const viewer = "00000000-0000-4000-8000-000000000002";
const unpublished = "00000000-0000-4000-8000-000000000003";

it("limits availability updates to the searchable owner and preserves the visibility boundary", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema private;
      grant usage on schema auth, private to authenticated;
      create function auth.uid() returns uuid language sql as
        $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table private.test_blocks (blocker uuid, blocked uuid);
      create function private.user_block_exists(a uuid, b uuid) returns boolean language sql as
        $$ select exists (select from private.test_blocks where (blocker, blocked) in ((a, b), (b, a))) $$;
    `);
    for (const migration of [
      "20260705_mentor_directory_events.sql",
      "202608160026_support_directory_publication_hardening.sql",
      "20261217185000_mentor_directory_block_authority.sql",
      "20261218025000_mentor_directory_availability.sql",
      "20261218040323_mentor_directory_fit.sql",
    ]) {
      await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
    }
    await db.exec(`
      grant select, update on public.support_directory_profiles to authenticated;
      insert into public.support_directory_profiles (user_id, role, display_name, searchable) values
        ('${owner}', 'mentor', 'River', true),
        ('${unpublished}', 'mentor', 'Ash', false);
    `);

    const actAs = (id: string) => db.exec(`reset role; set test.uid = '${id}'; set role authenticated;`);
    const save = async (status: string | null) => (await db.query(
      "select public.set_mentor_directory_availability($1) as saved", [status],
    )).rows;
    const saveFit = async (goals: string[], modalities: string[]) => (await db.query(
      "select public.set_mentor_directory_fit($1, $2) as saved", [goals, modalities],
    )).rows;
    const publishedFit = async () => (await db.query(
      "select mentor_goals, mentor_modalities from public.support_directory_profiles where searchable",
    )).rows;
    const matches = async () => (await db.query(`
      select display_name, mentor_availability from public.support_directory_profiles
      where searchable and (mentor_availability is null or mentor_availability = 'open')
    `)).rows;

    await db.exec("set role anon;");
    await expect(save("open")).rejects.toThrow();
    await expect(saveFit(["academic_planning"], ["virtual"])).rejects.toThrow();
    await actAs(viewer);
    expect(await matches()).toEqual([{ display_name: "River", mentor_availability: null }]);
    expect(await save("at_capacity")).toEqual([{ saved: false }]);
    expect(await saveFit(["academic_planning"], ["virtual"])).toEqual([{ saved: false }]);
    await actAs(unpublished);
    expect(await save("open")).toEqual([{ saved: false }]);
    expect(await saveFit(["academic_planning"], ["virtual"])).toEqual([{ saved: false }]);

    await actAs(owner);
    await expect(save("invented")).rejects.toThrow();
    await expect(saveFit(["free text"], ["virtual"])).rejects.toThrow();
    expect(await saveFit(["academic_planning", "academic_planning"], ["virtual"])).toEqual([{ saved: true }]);
    await actAs(viewer);
    expect(await publishedFit()).toEqual([{ mentor_goals: ["academic_planning"], mentor_modalities: ["virtual"] }]);
    await actAs(owner);
    expect(await save("at_capacity")).toEqual([{ saved: true }]);
    await actAs(viewer);
    expect(await matches()).toEqual([]);
    await actAs(owner);
    expect(await save("open")).toEqual([{ saved: true }]);
    expect(await matches()).toEqual([{ display_name: "River", mentor_availability: "open" }]);

    await db.exec(`reset role; insert into private.test_blocks values ('${viewer}', '${owner}');`);
    await actAs(viewer);
    expect(await matches()).toEqual([]);
    expect(await publishedFit()).toEqual([]);
    await actAs(owner);
    expect(await save(null)).toEqual([{ saved: true }]);
    expect(await matches()).toEqual([{ display_name: "River", mentor_availability: null }]);
    await db.exec("update public.support_directory_profiles set searchable = false where searchable;");
    await db.exec("reset role");
    expect((await db.query(
      "select mentor_goals, mentor_modalities from public.support_directory_profiles where display_name = 'River'",
    )).rows).toEqual([{ mentor_goals: [], mentor_modalities: [] }]);
  } finally {
    await db.close();
  }
}, 30_000);
