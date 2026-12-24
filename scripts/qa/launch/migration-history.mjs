// T03 offline comparison only. No DB client, checkout, registry writes or gate decisions.
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";
import {buildNormalizationPlan} from "../../pbos/prepare-local-supabase-migrations.mjs";

const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const git = (...args) => execFileSync("git", args, {maxBuffer: 64 * 1024 * 1024});
const pin = /^[a-f0-9]{40}$/;
const normalizer = "scripts/pbos/prepare-local-supabase-migrations.mjs";
const migration = /^(\d+)_[-a-zA-Z0-9_.]+\.sql$/;

export function inventory(files) {
  const names = [...files.keys()].sort();
  if (!names.length || names.some(n => !migration.test(n))) throw Error("Invalid migration inventory");
  const plan = new Map(buildNormalizationPlan(names).map(x => [x.from, x.to]));
  const rows = names.map(n => [n, plan.get(n) ?? n, files.get(n)]);
  const versions = rows.map(([,n]) => n.split("_")[0]);
  if (new Set(versions).size !== rows.length) throw Error("Normalized version collision");
  return {rows, versions, schemaHash: hash(JSON.stringify(rows))};
}

export function project(base, left, right) {
  for (const [name, digest] of base) {
    if (left.get(name) !== digest || right.get(name) !== digest)
      throw Error("Deleted or rewritten ancestor migration " + name);
  }
  const union = new Map(left);
  for (const [name, digest] of right) {
    if (union.has(name) && union.get(name) !== digest) throw Error("Divergent SQL " + name);
    union.set(name, digest);
  }
  const combined = inventory(union);
  const normalized = new Map(combined.rows.map(([n,v]) => [n,v]));
  for (const history of [base, left, right]) {
    for (const [n,v] of inventory(history).rows) {
      if (normalized.get(n) !== v) throw Error("Renumbered migration " + n);
    }
  }
  return combined;
}

export function delta(snapshot, hosted) {
  if (!Array.isArray(hosted) || !hosted.length ||
      hosted.some(v => typeof v !== "string" || !/^\d+$/.test(v)) ||
      new Set(hosted).size !== hosted.length) throw Error("Invalid version metadata");
  const source = new Set(snapshot.versions), observed = new Set(hosted);
  return {versionMatches: hosted.filter(v => source.has(v)).length,
    sourceOnly: snapshot.versions.filter(v => !observed.has(v)),
    metadataOnly: hosted.filter(v => !source.has(v))};
}

function readTree(rev) {
  if (!pin.test(rev) || git("rev-parse", rev + "^{commit}").toString().trim() !== rev)
    throw Error("Expected exact commit");
  if (!git("show", rev + ":" + normalizer).equals(readFileSync(new URL("../../pbos/prepare-local-supabase-migrations.mjs", import.meta.url))))
    throw Error("Normalization logic differs from tooling");
  const entries = git("ls-tree", "-r", rev, "supabase/migrations/").toString().trim().split("\n");
  const files = new Map(), blobs = [];
  for (const entry of entries) {
    const match = /^100644 blob ([a-f0-9]{40})\tsupabase\/migrations\/(.+)$/.exec(entry);
    if (!match || !migration.test(match[2])) throw Error("Unexpected tree entry " + entry);
    blobs.push([match[1], match[2]]);
  }
  const data = execFileSync("git", ["cat-file", "--batch"], {
    input: blobs.map(([id]) => id + "\n").join(""), maxBuffer: 64 * 1024 * 1024});
  let offset = 0;
  for (const [id, name] of blobs) {
    const start = data.indexOf(10, offset) + 1;
    const header = data.toString("ascii", offset, start - 1).split(" ");
    if (!start || header[0] !== id || header[1] !== "blob" || !/^\d+$/.test(header[2]))
      throw Error("Invalid blob header");
    const end = start + Number(header[2]);
    if (data[end] !== 10) throw Error("Truncated SQL");
    files.set(name, hash(data.subarray(start, end)));
    offset = end + 1;
  }
  if (offset !== data.length) throw Error("Unexpected blob data");
  return files;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [left, right, metadata] = process.argv.slice(2);
  if (![left,right].every(x => pin.test(x))) throw Error("Provide two full commit IDs");
  const base = git("merge-base", "--all", left, right).toString().trim();
  const a = readTree(left), b = readTree(right);
  const combined = project(readTree(base), a, b);
  const observation = readFileSync(metadata);
  const {hosted_versions: versions, sha} = JSON.parse(observation);
  if (!pin.test(sha)) throw Error("Missing metadata source revision");
  const summarize = s => ({count: s.rows.length, schemaHash: s.schemaHash, ...delta(s,versions)});
  console.log(JSON.stringify({caseId:"T03", status:"PARITY-UNPROVEN", base, left, right,
    metadataSource:sha, observationHash:hash(observation), metadataCount:versions.length,
    leftOnly:[...a.keys()].filter(n => !b.has(n)), rightOnly:[...b.keys()].filter(n => !a.has(n)),
    leftInventory:summarize(inventory(a)), rightInventory:summarize(inventory(b)),
    projectionOnly:summarize(combined)}, null, 2));
}
