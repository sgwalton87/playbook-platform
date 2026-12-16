// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");

it("rechecks access before replaying summary and achievement edits on an archived Record", async () => {
  const db = new PGlite();
  const owner = randomUUID();
  const record = randomUUID();
  const achievement = randomUUID();
  const summaryKey = randomUUID();
  const editKey = randomUUID();
  const revision = "2026-01-01T00:00:00Z";

  const summary = () => db.query<{ id: string }>(
    "select public.correct_record_summary($1, $2, $3, $4, true) as id",
    [record, revision, summaryKey, "Arts project"],
  );
  const edit = () => db.query<{ saved: boolean }>(
    "select public.revise_achievement($1, $2, $3, false, $4, $5, true) as saved",
    [editKey, achievement, revision, "Mural", "Community project"],
  );
  const replayBoth = async () => {
    expect((await summary()).rows).toEqual([{ id: record }]);
    expect((await edit()).rows).toEqual([{ saved: true }]);
  };

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema private;
      grant usage on schema auth, private to authenticated;
      create function auth.uid() returns uuid language sql as $$ select '${owner}'::uuid $$;
      create table profiles(id uuid primary key, role text, profile_mode text, onboarding_completed boolean);
      insert into profiles(id, role, onboarding_completed) values ('${owner}', 'scholar', true);
    `);
    await db.exec(migration("20260701_playbook_graph").replace("create extension if not exists pgcrypto;", ""));
    const authority = migration("202608160022_application_workspace_authority_hardening");
    await db.exec(authority.split("-- Parent workspace:")[0]);
    await db.exec(migration("20261214080000_record_summary_command"));
    await db.exec(migration("20261214220000_revise_achievement"));
    await db.exec(`
      insert into playbook_records(id, profile_id, updated_at) values ('${record}', '${owner}', '${revision}');
      insert into achievements(id, record_id, title, updated_at)
        values ('${achievement}', '${record}', 'Art', '${revision}');
      set role authenticated;
    `);
    await replayBoth();

    // Only the parent Record changes. The actor, request keys and payloads stay the same.
    await db.exec("reset role; update playbook_records set status = 'archived'; set role authenticated;");
    await expect(summary()).rejects.toMatchObject({ code: "42501" });
    await expect(edit()).rejects.toMatchObject({ code: "42501" });

    await db.exec("reset role; update playbook_records set status = 'active';");
    const snapshot = async () => (await db.query(`
      select r.summary, a.title, r.updated_at::text as record_version, a.updated_at::text as edit_version,
        (select count(*)::int from private.record_summary_receipts) as summaries,
        (select count(*)::int from private.achievement_revision_receipts) as edits
      from playbook_records r join achievements a on a.record_id = r.id
    `)).rows;
    const restored = await snapshot();
    expect(restored).toMatchObject([{ summary: "Arts project", title: "Mural", summaries: 1, edits: 1 }]);
    await db.exec("set role authenticated");
    await replayBoth();
    await db.exec("reset role");
    expect(await snapshot()).toEqual(restored);
  } finally {
    await db.close();
  }
}, 30_000);
