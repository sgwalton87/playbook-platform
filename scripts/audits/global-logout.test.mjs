// @vitest-environment node
import { test } from "vitest";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { verifyGlobalLogout } from "./global-logout.mjs";

const owner = "00000000-0000-4000-8000-000000000001";
const peer = "00000000-0000-4000-8000-000000000002";
const peerClient = { auth: { getUser: async () => ({ data: { user: { id: peer } } }) } };

test("the observer reads only the fixture pair and requires the application's global scope", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create table auth.users (id uuid primary key);
      create table public.profiles (id uuid primary key);
      create table auth.sessions (user_id uuid);
      insert into auth.users values ('${owner}'), ('${peer}'), (gen_random_uuid());
      insert into public.profiles select id from auth.users;
      insert into auth.sessions select id from auth.users;
      insert into auth.sessions values ('${owner}');`);
    const query = async statement => (await db.query(statement,[],{rowMode:"array"})).rows[0].join("|");
    const client = { auth: { signOut: async options => {
      assert.deepEqual(options, { scope: "global" });
      await db.query("delete from auth.sessions where user_id=$1", [owner]);
      return { error: null };
    } } };
    await verifyGlobalLogout({owner, peer, query, client, peerClient});
  } finally {
    await db.close();
  }
}, 30000);

test.each([
  ["one owner session remains","1|1|2|2"],
  ["peer lost","0|0|2|2"],
  ["identity lost","0|1|1|2"],
  ["profile lost","0|1|2|1"],
  ["missing result",""],
])("rejects %s", async (_, after) => {
  const rows = ["2|1|2|2",after];
  const client = {auth:{signOut:async()=>({error:null})}};
  await assert.rejects(verifyGlobalLogout({owner,peer,client,peerClient,query:()=>rows.shift()}),/preservation/);
});

test("invalid setup stops before logout", async () => {
  const client = {auth:{signOut:()=>assert.fail("unexpected sign-out")}};
  for (const other of [owner, "invalid", peer]) {
    await assert.rejects(verifyGlobalLogout({owner,peer:other,client,peerClient,query:()=>"1|1|2|2"}),/distinct|Missing/);
  }
});
