// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name: string) => readFileSync("supabase/migrations/" + name, "utf8");

async function installLearning(db: PGlite) {
  // One synthetic learner and the external tables used by the learning migrations.
  await db.exec(`
    create role authenticated;
    create role anon;
    create schema auth;
    create schema private;
    grant usage on schema auth, private to authenticated;
    create function auth.uid() returns uuid language sql as $$
      select '00000000-0000-4000-8000-000000000001'::uuid
    $$;
    create table profiles (id uuid primary key, role text, profile_mode text,
      onboarding_completed boolean, coin_balance int, xp int, updated_at timestamptz);
    insert into profiles (id, role, onboarding_completed) values (auth.uid(), 'scholar', true);
    create table coin_ledger (scholar_id uuid, event_type text, source_id text, coins int, xp int, reason text);
    create table reward_events (scholar_id uuid, event_type text, source_id text, payload jsonb, processed boolean);
    create table store_redemptions (scholar_id uuid);
    create table store_products (active boolean);
  `);
  const authority = migration("202608160022_application_workspace_authority_hardening.sql");
  await db.exec(authority.split("-- Parent workspace:")[0]);
  await db.exec(migration("202608160033_canonical_learning_schema.sql"));
  const rewards = migration("202608160035_canonical_learning_authority.sql");
  await db.exec(rewards.split("create or replace function public.complete_learning_module")[0]);
  await db.exec(migration("202608160055_learning_completion_definer_surface_hardening.sql"));
  await db.exec(migration("202608180102_courses_rich_curriculum_convergence.sql"));
}

it("rejects cyclic curricula and enforces explicit, learner-specific prerequisites without rewriting prior credit", async () => {
  const db = new PGlite();
  const slug = "money-in-the-game";
  const validate = (rules: Record<string, string[]>) => db.query(
    "select private.validate_lesson_prerequisites($1, $2::jsonb)", [slug, JSON.stringify(rules)],
  );
  const progress = async () => (await db.query(
    "select id, module_key, completed_at from learning_module_progress where user_id = auth.uid() order by module_key",
  )).rows;
  const complete = async (key: string) => (await db.query(
    "select module_completed from public.complete_learning_module($1,$2,'My synthetic budget reflection')", [slug,key],
  )).rows;
  const work = () => db.query("select * from public.submit_learning_module_work($1,'budget',null,'{}',null)", [slug]);

  try {
    await installLearning(db);
    await db.exec(`
      insert into learning_courses (slug,title,description,pillar,certificate_name,
        coins_per_module,xp_per_module,course_coin_bonus,course_xp_bonus)
        values ('money-in-the-game','Practice','Synthetic','Finance','Practice',0,0,0,0);
      insert into learning_modules (course_slug,module_key,position,title,summary,content) values
        ('money-in-the-game','money-101',1,'Intro','Practice','Practice'),
        ('money-in-the-game','budget',2,'Budget','Practice','Practice'),
        ('money-in-the-game','taxes',3,'Taxes','Practice','Practice');
      set role authenticated;
    `);
    await complete("budget");
    const oldCredit = await progress();
    expect(oldCredit).toHaveLength(1);
    await db.exec("reset role");
    await db.exec(migration("20261216204000_lesson_prerequisites.sql"));
    await expect(validate({ budget: ["budget"] })).rejects.toThrow("cycle");
    await expect(validate({ budget: ["taxes"], taxes: ["money-101"], "money-101": ["budget"] })).rejects.toThrow("cycle");
    await expect(validate({ budget: ["missing"] })).rejects.toThrow("Missing or optional");
    await validate({ taxes: ["budget", "money-101"], budget: ["money-101"] });
    await db.exec("update learning_modules set position=4 where module_key='money-101'; set role authenticated");
    expect(await complete("budget")).toEqual([{ module_completed: false }]);
    expect(await progress()).toEqual(oldCredit);

    await db.exec(`
      reset role;
      create or replace function auth.uid() returns uuid language sql as $$
        select '00000000-0000-4000-8000-000000000002'::uuid
      $$;
      insert into profiles (id, role, onboarding_completed) values (auth.uid(), 'scholar', true);
      set role authenticated;
    `);
    await expect(work()).rejects.toMatchObject({ code: "P0039" });
    await expect(complete("budget")).rejects.toMatchObject({ code: "P0039" });
    expect(await progress()).toEqual([]);
    expect((await db.query("select * from learning_module_responses")).rows).toEqual([]);
    expect(await complete("taxes")).toEqual([{ module_completed: true }]);
    await complete("money-101");
    await work();
    expect(await complete("budget")).toEqual([{ module_completed: true }]);
    expect(await progress()).toHaveLength(3);
  } finally {
    await db.close();
  }
}, 30_000);
