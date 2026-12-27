// Synthetic in-memory catalog only. Exercise the real projection and an ACL drift.
import { PGlite } from "@electric-sql/pglite";
import { execFileSync } from "node:child_process";
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";

const file = join(import.meta.dirname, "catalog_delta.py");
const query = execFileSync("python3", [file], { encoding:"utf8" });
const full = readFileSync(join(import.meta.dirname,"record-relationship-ownership.sql"),"utf8");
const dir = mkdtempSync(join(tmpdir(), "catalog-"));
const db = new PGlite();
try {
  await db.exec("create table public.synthetic_only(id integer); create role synthetic_reader;");
  const original = async () => (await db.query(full)).rows[0].encode;
  const save = async (name) => {
    const rows = (await db.query(query,[],{rowMode:"array"})).rows;
    const path = join(dir,name);
    writeFileSync(path, rows.map(row => row.join("|")).join("\n"));
    return path;
  };
  const a = await save("source");
  const before = await original();
  const diff = (b) => execFileSync("python3",[file,a,b],{encoding:"utf8",stdio:["ignore","pipe","pipe"]});
  assert.doesNotMatch(diff(a), /key=/);
  await db.exec("grant select on public.synthetic_only to synthetic_reader");
  assert.notEqual(await original(),before);
  const b = await save("target");
  const output = diff(b);
  assert.match(output,/source relation key=/);
  assert.match(output,/target relation key=/);
  assert.doesNotMatch(output,/synthetic_|GRANT|SELECT/i);
  writeFileSync(b,"relation|invalid|raw");
  assert.throws(()=>diff(b));
  console.log("PASS equal catalog, ACL drift, output redaction and malformed input refusal");
} finally {
  await db.close();
  rmSync(dir,{recursive:true,force:true});
}
