// Metadata only. No application startup, environment credentials, sockets or fixture writes.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {PLAYBOOK_ROLES, PUBLIC_ONBOARDING_ROLES, requirePlaybookRole} from "../../../lib/roles/registry.ts";
import {rehearseBrowserTarget} from "./browser-target.mjs";
import {buildNormalizationPlan} from "../../pbos/prepare-local-supabase-migrations.mjs";

const sha = data => createHash("sha256").update(data).digest("hex");
const git = (...args) => execFileSync("git", args, {encoding:"utf8"}).trim();
const base = process.argv[2];
if (!/^[a-f0-9]{40}$/.test(base)) throw Error("Full source SHA required");
const roles = Object.keys(PLAYBOOK_ROLES).sort();
if (roles.length !== 15 || roles.join() !== [...PUBLIC_ONBOARDING_ROLES].sort().join() ||
    roles.some(role => requirePlaybookRole(role) !== role)) throw Error("Review changed registry");
let denied = false;
try { requirePlaybookRole("unassigned-fixture"); } catch { denied = true; }
if (!denied) throw Error("Unknown role accepted");

const browser = rehearseBrowserTarget(base);
const files = git("ls-tree","-r","--name-only",base,"supabase/migrations").split("\n").filter(f=>f.endsWith(".sql"));
const names=files.map(f=>f.split("/").pop());
const normalized = new Map(buildNormalizationPlan(names).map(x=>[x.from,x.to]));
const schema=files.map((file,i)=>{
  const bytes=readFileSync(file);
  if(git("hash-object",file)!==git("rev-parse",base+":"+file)) throw Error("Unpinned migration");
  return [names[i],normalized.get(names[i])??names[i],sha(bytes)];
});
if (!schema.length || new Set(schema.map(x=>x[1].split("_")[0])).size!==schema.length) throw Error("Migration collision");
console.log(JSON.stringify({roles,guardNegatives:browser.denied,browser,schema, schemaHash:sha(JSON.stringify(schema)),
  tree:git("rev-parse",base+"^{tree}"),registry:git("rev-parse",base+":lib/roles/registry.ts")}));
