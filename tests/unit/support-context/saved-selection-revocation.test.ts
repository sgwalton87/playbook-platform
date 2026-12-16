// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("rechecks a saved Scholar selection on the first read after revocation", async () => {
  const db = new PGlite();
  const supporter = randomUUID();
  const scholar = randomUUID();
  const otherScholar = randomUUID();
  const selected = randomUUID();
  const remaining = randomUUID();
  const actAs = async (id: string) => {
    await db.query("select set_config('test.actor', $1, false)", [id]);
  };
  const selectRelationship = (id: string) =>
    db.query("select public.set_active_support_scholar_context($1)", [id]);
  const readSelection = async () =>
    (await db.query("select * from public.get_active_support_scholar_context()")).rows;

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema private;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as
        $$ select current_setting('test.actor')::uuid $$;
      grant usage on schema auth to authenticated;
      create table profiles (
        id uuid primary key, full_name text, first_name text, last_name text,
        username text, avatar_url text
      );
      create table support_relationships (
        id uuid primary key, scholar_id uuid, supporter_id uuid, relationship text,
        status text, permissions jsonb, created_at timestamptz default now(),
        ended_at timestamptz, ended_by uuid, end_reason text
      );
    `);
    for (const migration of [
      "202608160039_active_support_scholar_context.sql",
      "202608160053_active_support_scholar_context_definer_surface_hardening.sql",
      "20261021032706_support_relationship_revocation_command.sql",
    ]) {
      await db.exec(readFileSync(`supabase/migrations/${migration}`, "utf8"));
    }

    await db.query("insert into profiles (id) values ($1), ($2), ($3)", [
      supporter, scholar, otherScholar,
    ]);
    await db.query(`
      insert into support_relationships
        (id, scholar_id, supporter_id, relationship, status, permissions)
      values ($1, $2, $3, 'mentor', 'active', '["support_tasks"]'),
             ($4, $5, $3, 'mentor', 'active', '["support_tasks"]')
    `, [selected, scholar, supporter, remaining, otherScholar]);

    await db.exec("set role authenticated");
    await actAs(supporter);
    await selectRelationship(selected);
    expect(await readSelection()).toMatchObject([
      { relationship_id: selected, scholar_id: scholar, permissions: ["support_tasks"] },
    ]);

    await actAs(scholar);
    await db.query("select * from public.revoke_support_relationship($1)", [selected]);

    await actAs(supporter);
    // The saved pointer still exists. It cannot authorize a projection on its own.
    expect((await db.query("select relationship_id from active_support_scholar_contexts")).rows)
      .toEqual([{ relationship_id: selected }]);
    expect(await readSelection()).toEqual([]);
    const available = await db.query("select * from public.get_available_support_scholar_contexts()");
    expect(available.rows).toMatchObject([{ relationship_id: remaining, scholar_id: otherScholar }]);
    await expect(selectRelationship(selected)).rejects.toMatchObject({ code: "42501" });
    await selectRelationship(remaining);
    expect(await readSelection()).toMatchObject([{ scholar_id: otherScholar }]);
  } finally {
    await db.close();
  }
}, 20_000);
