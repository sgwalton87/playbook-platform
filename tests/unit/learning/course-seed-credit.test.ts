// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name: string) => readFileSync("supabase/migrations/" + name, "utf8");

it("preserves the original budget completion when the finance curriculum is updated and reapplied", async () => {
  const db = new PGlite();
  try {
    // Supply only the external tables and roles referenced by the two migrations.
    await db.exec(`
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql as $$ select null::uuid $$;
      create table profiles (id uuid primary key default gen_random_uuid());
      create table coin_ledger (id uuid);
      create table store_redemptions (scholar_id uuid);
      create table store_products (
        product_key text primary key, name text, category text, coin_price int,
        inventory int, requires_approval boolean, active boolean
      );
    `);
    await db.exec(migration("202608160033_canonical_learning_schema.sql"));
    await db.exec(`
      insert into profiles default values;
      insert into learning_courses (slug, title, description, pillar, certificate_name)
        values ('money-in-the-game', 'Earlier course', 'Budgeting', 'Finance', 'Finance');
      insert into learning_modules (course_slug, module_key, position, title, summary, content)
        values ('money-in-the-game', 'budget', 9, 'Earlier budget lesson', 'Summary', 'Practice');
      insert into learning_module_progress (user_id, course_slug, module_key, reflection, completed_at)
        select id, 'money-in-the-game', 'budget', 'My fictional budget', '2026-01-05 12:00Z' from profiles;
    `);

    const completions = async () => (await db.query(`
      select id, user_id, course_slug, module_key, reflection, completed_at
      from learning_module_progress
    `)).rows;
    const original = await completions();
    expect(original).toHaveLength(1);

    const seed = migration("202608160034_canonical_learning_seed.sql");
    for (const update of ["first update", "retry"]) {
      await db.exec(seed);
      const { rows } = await db.query(`
        select module_key, position, title from learning_modules
        where course_slug = 'money-in-the-game' and module_key in ('money-101', 'budget')
        order by position
      `);
      expect(rows, update).toEqual([
        expect.objectContaining({ module_key: "money-101", position: 1 }),
        expect.objectContaining({ module_key: "budget", position: 2, title: expect.not.stringMatching(/^Earlier/) }),
      ]);
      expect(await completions(), update).toEqual(original);
    }
  } finally {
    await db.close();
  }
}, 30_000);
