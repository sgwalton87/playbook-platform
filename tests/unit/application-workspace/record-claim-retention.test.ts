// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");

it("clears orphaned and newly deleted identities without losing claim withdrawals", async () => {
  const db = new PGlite();
  const [owner, actor, verifier, record, achievement, former] =
    [1,2,3,4,5,6].map(n => "00000000-0000-0000-0000-00000000000" + n);
  const history = async () => (await db.query(
    "select actor,reported_verifier,event_kind from private.record_claim_events order by event_id"
  )).rows;
  try {
    await db.exec(`create role anon; create role authenticated; create schema auth; create schema private;
      create function auth.uid() returns uuid language sql as $$ select current_setting('test.uid')::uuid $$;
      create table public.profiles(id uuid primary key);
      insert into profiles values ('${owner}'),('${actor}'),('${verifier}'),('${former}');`);
    await db.exec(migration("20260701_playbook_graph").replace("create extension if not exists pgcrypto;", ""));
    await db.exec(migration("20261214080000_record_summary_command"));
    await db.exec(`insert into playbook_records(id,profile_id) values ('${record}','${owner}');
      insert into achievements(id,record_id,title) values ('${achievement}','${record}','Sample');
      set test.uid='${former}';
      insert into verifications(achievement_id,status,verified_by,verified_at)
        values ('${achievement}','verified','${former}',now());
      delete from profiles where id='${former}';`);
    expect(JSON.stringify(await history())).toContain(former);
    await db.exec("begin;\n" + migration("20261214160000_record_claim_profile_retention") + "\ncommit;");
    const cleared = ["reported","withdrawn","reported"].map(event_kind => ({
      actor:null, reported_verifier:null, event_kind,
    }));
    expect(await history()).toEqual(cleared);
    await db.exec(`set test.uid='${actor}';
      insert into verifications(achievement_id,status,verified_by,verified_at)
        values ('${achievement}','verified','${verifier}',now());`);
    expect((await history()).at(-1)).toEqual({actor,reported_verifier:verifier,event_kind:"reported"});
    await db.exec(`delete from profiles where id='${verifier}'`);
    expect((await history()).slice(3)).toEqual(cleared.map(row => ({...row,actor})));
    await db.exec(`delete from profiles where id='${actor}'`);
    expect(await history()).toEqual([...cleared,...cleared]);
    await db.exec("delete from achievements");
    expect(await history()).toEqual([]);
  } finally {
    await db.close();
  }
}, 30000);
