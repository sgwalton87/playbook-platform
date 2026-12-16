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

it("keeps earlier lesson credit but requires the new checkpoint before completing a revised course", async () => {
  const db = new PGlite();
  try {
    await installLearning(db);
    await db.exec(`
      insert into learning_courses (slug, title, description, pillar, certificate_name,
        coins_per_module, xp_per_module, course_coin_bonus, course_xp_bonus)
      values ('practice', 'Practice', 'Fictional course', 'Finance', 'Practice', 0, 0, 0, 0);
      insert into learning_modules (course_slug, module_key, position, title, summary, content) values
        ('practice', 'intro', 1, 'Intro', 'Summary', 'Practice'),
        ('practice', 'budget', 2, 'Budget', 'Summary', 'Practice');
      set role authenticated;
    `);
    const complete = async (key: string) => (await db.query(
      "select module_completed, course_completed from public.complete_learning_module('practice', $1)",
      [key],
    )).rows;
    const progress = async () => (await db.query(
      "select id, module_key, completed_at from learning_module_progress order by module_key",
    )).rows;

    expect(await complete("intro")).toEqual([{ module_completed: true, course_completed: false }]);
    const earlier = await progress();
    expect(earlier).toEqual([expect.objectContaining({ module_key: "intro" })]);

    await db.exec(`
      reset role;
      update learning_modules set required = false where course_slug = 'practice' and module_key = 'intro';
      insert into learning_modules (course_slug, module_key, position, title, summary, content)
        values ('practice', 'saving', 3, 'Saving', 'Summary', 'Practice');
      insert into private.learning_module_checkpoint_answers (course_slug, module_key, correct_index)
        values ('practice', 'saving', 1);
      set role authenticated;
    `);

    // Two progress rows now exist, but only one counts toward the revised course.
    expect(await complete("budget")).toEqual([{ module_completed: true, course_completed: false }]);
    const before = await progress();
    expect(before).toEqual([expect.objectContaining({ module_key: "budget" }), ...earlier]);
    const answer = async (index: number) => (await db.query(
      "select checkpoint_passed from public.submit_learning_module_work('practice', 'saving', null, '{}', $1)",
      [index],
    )).rows;
    expect(await answer(0)).toEqual([{ checkpoint_passed: false }]);
    await expect(complete("saving")).rejects.toMatchObject({
      code: "22023", message: "Pass the knowledge checkpoint before completing this module.",
    });
    expect(await progress()).toEqual(before);
    expect((await db.query("select id from learning_credentials")).rows).toEqual([]);

    expect(await answer(1)).toEqual([{ checkpoint_passed: true }]);
    expect(await complete("saving")).toEqual([{ module_completed: true, course_completed: true }]);
    expect(await progress()).toEqual([...before, expect.objectContaining({ module_key: "saving" })]);
    expect((await db.query("select evidence from learning_credentials")).rows).toEqual([
      { evidence: { completed_modules: 2, required_modules: 2 } },
    ]);
  } finally {
    await db.close();
  }
}, 30_000);
