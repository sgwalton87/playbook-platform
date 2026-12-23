// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { expect, it } from "vitest";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { getFirstLoginTutorial, getTutorialProgress } from "@/lib/tutorial";

it("persists role-specific reviews across database reopen and separates two fictional owners", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tour-owner-"));
  const owner = "00000000-0000-0000-0000-000000000001";
  const peer = "00000000-0000-0000-0000-000000000002";
  let db = new PGlite(dir);
  const signIn = async (id: string) => {
    await db.exec("reset role; set role authenticated");
    await db.query("select set_config('test.uid',$1,false)", [id]);
  };
  const read = async () => (await db.query<{user_id:string; completed_step_ids:string[]}>(
    "select user_id,completed_step_ids from public.guided_tour_progress"
  )).rows;
  const create = async (id: string, markers: string[]) => db.query(
    "insert into public.guided_tour_progress(user_id,role,completed_step_ids) values ($1,'scholar',$2::jsonb)",
    [id, JSON.stringify(markers)]
  );
  try {
    await db.exec(`create role authenticated; create schema auth;
      grant usage on schema auth to authenticated;
      create function auth.uid() returns uuid language sql as $$
        select nullif(current_setting('test.uid',true),'')::uuid
      $$;`);
    for (const file of ["20260704_store_brand_guided_economy", "202608160028_guided_tour_progress_authority"]) {
      await db.exec(readFileSync("supabase/migrations/" + file + ".sql", "utf8"));
    }
    await signIn(owner);
    const markers = ["dashboard"];
    await create(owner, markers);
    expect(PUBLIC_ONBOARDING_ROLES).toHaveLength(15);
    for (const role of PUBLIC_ONBOARDING_ROLES) {
      expect(getTutorialProgress(role, markers)).toBe(0);
      const before = JSON.stringify(markers);
      markers.push(getFirstLoginTutorial(role)[0].id);
      const save = (value:string) => db.query(
        "update public.guided_tour_progress set completed_step_ids=$1::jsonb where user_id=$2 and completed_step_ids=$3::jsonb returning user_id",
        [value, owner, before]
      );
      expect((await save(JSON.stringify(markers))).rows).toHaveLength(1);
      expect((await save("[]")).rows).toHaveLength(0);
    }
    await signIn(peer);
    expect(await read()).toEqual([]);
    const peerMarkers = getFirstLoginTutorial("scholar").map(s=>s.id);
    await create(peer, peerMarkers);
    await db.close();
    db = new PGlite(dir);
    await signIn(owner);
    expect(await read()).toEqual([{user_id:owner,completed_step_ids:markers}]);
    for (const role of PUBLIC_ONBOARDING_ROLES) expect(getTutorialProgress(role,(await read())[0].completed_step_ids)).toBe(20);
    await signIn(peer);
    expect(await read()).toEqual([{user_id:peer,completed_step_ids:peerMarkers}]);
    expect(getTutorialProgress("scholar",(await read())[0].completed_step_ids)).toBe(100);
  } finally {
    await db.close();
    rmSync(dir,{recursive:true,force:true});
  }
}, 60000);
