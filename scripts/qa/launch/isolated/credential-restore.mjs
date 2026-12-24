// T03 local diagnostic only. Never accepts an existing database or a backup path.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const hash = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function migration(filename) {
  return readFileSync(new URL("../../../../supabase/migrations/" + filename, import.meta.url), "utf8");
}
const source = migration("202608160033_canonical_learning_schema.sql");
const boundary = source.indexOf('drop policy if exists "Authenticated can view active store products"');
assert.ok(boundary > source.indexOf('create policy "Users view own achievement badges"'));
const learning = source.slice(0, boundary);
const upgrade = migration("20261222031500_learning_credential_visibility.sql") +
  "\n" + migration("20261222110000_resume_learning_proof.sql");

// Only the learning DDL, policies, withdrawal migration and proof view are under test.
const bootstrap = `
  create role anon;
  create role authenticated;
  create schema auth;
  grant usage on schema auth to authenticated;
  create function auth.uid() returns uuid language sql stable as
    $$ select current_setting('request.jwt.claim.sub',true)::uuid $$;
  create table profiles(id uuid primary key);
  create table store_products(id uuid);
  create table store_redemptions(id uuid);
  create table coin_ledger(id uuid);
  create table reward_events(scholar_id uuid,event_type text,source_id text,processed boolean);
  grant select on reward_events to authenticated;
`;
const id = n => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const seed = `
  insert into profiles values ('${id(1)}'), ('${id(2)}');
  insert into learning_courses(slug,title,description,pillar,certificate_name)
    select slug,slug,'Synthetic','Learning','Completion' from (values ('alpha'),('beta')) as c(slug);
  insert into learning_credentials(id,user_id,course_slug,credential_name,issued_at,evidence)
    select ('00000000-0000-4000-8000-' || lpad(n::text,12,'0'))::uuid,
      case when n=13 then '${id(2)}'::uuid else '${id(1)}'::uuid end,
      case when n=12 then 'beta' else 'alpha' end,'Completion','2026-01-01T00:00:00Z',
      '{"completed_modules":1,"required_modules":1}'::jsonb from generate_series(11,13) n;
  insert into achievement_badges(id,user_id,badge_key,badge_name,description,source_type,source_id,awarded_at)
    select id,user_id,'course-complete','Completion','Synthetic','course',course_slug,issued_at
    from learning_credentials;
  insert into reward_events select user_id,'course.completed',course_slug,true from learning_credentials;
`;
async function snapshot(db) {
  const result = {};
  for (const table of ["learning_credentials", "achievement_badges", "reward_events"]) {
    const {rows} = await db.query("select to_jsonb(t)::text as value from " + table + " t order by 1");
    assert.equal(rows.length, 3);
    result[table] = hash(rows);
  }
  return result;
}
async function check(db, withdrawn) {
  for (const owner of [1,2]) {
    const expected = (owner === 2 ? [13] : withdrawn ? [12] : [11,12]).map(id);
    await db.transaction(async tx => {
      await tx.exec(`set local role authenticated; set local request.jwt.claim.sub='${id(owner)}'`);
      for (const table of ["learning_credentials", "achievement_badges", "resume_learning_proof"]) {
        const {rows} = await tx.query("select id from " + table + " order by id");
        assert.deepEqual(rows.map(r => r.id), expected, table);
      }
    });
  }
}
async function install(legacy) {
  const db = new PGlite();
  try {
    await db.exec(bootstrap + learning);
    if (legacy) await db.exec(seed);
    await db.exec(upgrade);
    if (!legacy) await db.exec(seed);
    await check(db, false);
    const before = await snapshot(db);
    if (!legacy) return {before};
    // Synthetic final disposition only. No application command or external side effects.
    await db.exec(`update learning_credentials set revoked_at='2026-02-01T00:00:00Z' where id='${id(11)}'`);
    await check(db, true);
    const after = await snapshot(db);
    assert.notEqual(before.learning_credentials, after.learning_credentials);
    assert.equal(before.achievement_badges, after.achievement_badges);
    assert.equal(before.reward_events, after.reward_events);
    await db.exec("checkpoint");
    return {before, after, backup: await db.dumpDataDir()};
  } finally {
    await db.close();
  }
}
const fresh = await install(false);
const legacy = await install(true);
assert.deepEqual(legacy.before, fresh.before);
const restored = new PGlite({loadDataDir:legacy.backup});
try {
  assert.deepEqual(await snapshot(restored), legacy.after);
  await check(restored, true);
  console.log(JSON.stringify({gate:"HOLD",scope:"local PGlite credential slice",ownerQueries:24,
    inputs:hash([learning,upgrade]),before:legacy.before,restored:legacy.after}, null, 2));
} finally {
  await restored.close();
}
