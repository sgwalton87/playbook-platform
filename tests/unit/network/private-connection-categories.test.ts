// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name: string) => readFileSync("supabase/migrations/" + name + ".sql", "utf8");

it("keeps overlapping categories private, revisioned and bound to a live connection", async () => {
  const db = new PGlite();
  const owner = randomUUID(), peer = randomUUID(), connection = randomUUID();
  const actor = async (id: string) => {
    await db.exec("set role authenticated");
    await db.query("select set_config('test.actor', $1, false)", [id]);
  };
  type Categories = { labels: string[]; revision: string | null };
  const read = async () => (await db.query<{ result: Categories }>(
    "select public.get_connection_categories($1) as result", [connection],
  )).rows[0].result;
  const save = async (revision: string | null, key: string, labels: string[]) =>
    (await db.query<{ result: Categories }>(
      "select public.save_connection_categories($1,$2,$3,$4) as result", [connection, revision, key, labels],
    )).rows[0].result;

  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create schema private;
      grant usage on schema auth, private to authenticated;
      create function auth.uid() returns uuid language sql stable as
        $$ select current_setting('test.actor')::uuid $$;
      create table auth.users (id uuid primary key);
      create table public.user_blocks(blocker_id uuid, blocked_user_id uuid);
    `);
    await db.exec(migration("202608160079_network_connection_lifecycle_authority").split("alter table public.connection_requests")[0]);
    const predicate = migration("202608180100_messaging_block_user_authority")
      .match(/create or replace function private\.user_block_exists\([\s\S]*?\$\$;/);
    if (!predicate) throw new Error("Missing block predicate");
    await db.exec(predicate[0]);
    await db.exec(migration("20261216203000_private_connection_categories"));
    await db.query("insert into auth.users values ($1), ($2)", [owner, peer]);
    await db.query("insert into user_connections (id,user_id,connected_user_id) values ($1,$2,$3)", [connection,owner,peer]);
    await actor(owner);
    await expect(read()).rejects.toMatchObject({ code: "42501" });
    await db.exec("reset role");
    await db.query("insert into user_connections (user_id,connected_user_id) values ($1,$2)", [peer,owner]);
    await actor(owner);
    const a = await read(), b = await read(), key = randomUUID();
    const labels = ["Classmates", "Study Groups", "Robotics"];
    const saved = await save(a.revision, key, labels);
    expect(saved.revision).toBeTruthy();
    expect(await save(a.revision, key, labels)).toEqual(saved);
    await expect(save(a.revision, key, [])).rejects.toThrow("Conflicting category retry");
    await expect(save(b.revision, randomUUID(), [])).rejects.toThrow("Categories changed");
    await expect(save(saved.revision, randomUUID(), ["Friends", "friends"])).rejects.toMatchObject({code:"22023"});
    await actor(peer);
    await expect(read()).rejects.toMatchObject({ code: "42501" });
    await expect(save(null, key, labels)).rejects.toMatchObject({ code: "42501" });
    await expect(db.query("select * from private.connection_categories")).rejects.toMatchObject({ code: "42501" });
    await actor(owner);
    expect(await read()).toEqual(saved);
    const next = ["Classmates", "Robotics team"], second = randomUUID();
    const updated = await save(saved.revision, second, next);
    expect((await read()).labels).toEqual(next);
    await expect(save(null, key, labels)).rejects.toThrow("Conflicting category retry");
    await db.exec("reset role");
    expect((await db.query("select request_id from private.connection_category_receipts")).rows).toHaveLength(2);
    await db.query("insert into user_blocks values ($1,$2)", [peer,owner]);
    await actor(owner);
    await expect(read()).rejects.toMatchObject({ code: "42501" });
    await expect(save(saved.revision, second, next)).rejects.toMatchObject({ code: "42501" });
    await expect(save(updated.revision, randomUUID(), [])).rejects.toMatchObject({ code: "42501" });
    await db.exec("reset role; delete from user_blocks; delete from user_connections");
    expect((await db.query("select * from private.connection_category_receipts")).rows).toEqual([]);
    expect((await db.query("select * from private.connection_categories")).rows).toEqual([]);
    await actor(owner);
    await expect(save(saved.revision, second, next)).rejects.toMatchObject({ code: "42501" });
    await db.exec("set role anon");
    await expect(read()).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.close();
  }
}, 30_000);
