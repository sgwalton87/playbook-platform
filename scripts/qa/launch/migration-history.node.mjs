import test from "node:test";
import assert from "node:assert/strict";
import {inventory, project, delta} from "./migration-history.mjs";

const files = (...names) => new Map(names.map(n => [n + ".sql", n]));
const base = files("01_root");
test("normalization is deterministic and preserves independent additions", () => {
  const a = files("01_root","02_alpha"), b = files("03_beta","01_root");
  assert.deepEqual(project(base,a,b),project(base,b,a));
  assert.equal(project(base,a,b).rows.length,3);
});
test("byte changes affect fingerprints", () => {
  const changed = new Map(base).set("01_root.sql","changed");
  assert.notEqual(inventory(base).schemaHash, inventory(changed).schemaHash);
  assert.throws(() => project(base,base,changed), /rewritten/);
});
test("reject missing ancestor", () => {
  assert.throws(() => project(base,files("02_new"),base), /Deleted/);
});
test("reject conflicting additions", () => {
  const a = files("01_root","02_new");
  assert.throws(() => project(base,a,new Map(a).set("02_new.sql","other")), /Divergent/);
});
test("reject implicit renumbering", () => {
  assert.throws(() => project(base,files("01_root","02_a"),files("01_root","02_b")), /Renumbered/);
});
test("reject normalized collision with literal version", () => {
  assert.throws(() => inventory(files("20260704_a","20260704_b","20260704000001_c")), /collision/);
});
test("compare normalized versions rather than counts", () => {
  const s = inventory(files("20260704_a","20260704_b"));
  assert.deepEqual(delta(s,["20260704000001","20260705"]), {
    versionMatches:1,sourceOnly:["20260704000002"],metadataOnly:["20260705"]});
});
test("invalid metadata or empty tree fails closed", () => {
  for (const v of [[],["1","1"],["bad"],[1],undefined])
    assert.throws(() => delta(inventory(base),v),/metadata/);
  assert.throws(() => inventory(new Map()), /inventory/);
});
