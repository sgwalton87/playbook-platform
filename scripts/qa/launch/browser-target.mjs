// T01 metadata rehearsal only. No application client, real key, or network.
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import {stripTypeScriptTypes} from "node:module";
import {runInNewContext} from "node:vm";
import {assertLocalSyntheticAuthTarget} from "../../../tests/acceptance/helpers/assertLocalSyntheticAuthTarget.mjs";

const resolver = "cb54b1e6a671774b285dddf0b2a436d0cad09798";
const helper = "4fd65213849cd0cb2ee25d265926512cf79f50fe";
const git = (...args) => execFileSync("git",args,{encoding:"utf8"}).trim();
const db = "http://127.0.0.1:54321";
const key = "synthetic-inert-browser-fixture";
const fixture = Object.freeze({
  PLAYWRIGHT_BASE_URL:"http://127.0.0.1:3000", NEXT_PUBLIC_SUPABASE_URL:db,
  NEXT_PUBLIC_SUPABASE_ANON_KEY:key, PBOS_ALLOW_SYNTHETIC_AUTH_WRITE:"YES",
  storage:db, auth:db, mail:"http://127.0.0.1:54324", providers:"off",
  egress:"loopback-only", disposable:true,
});

export function rehearseBrowserTarget(base) {
  if (!/^[a-f0-9]{40}$/.test(base)) throw Error("Full source SHA required");
  const guardPath = "tests/acceptance/helpers/assertLocalSyntheticAuthTarget.mjs";
  if (git("rev-parse",base+":lib/supabase/publicConfig.ts") !== resolver ||
      git("rev-parse",base+":"+guardPath) !== helper || git("hash-object",guardPath) !== helper)
    throw Error("Review changed browser resolver or isolation guard");
  // Load only the reviewed pure resolver, including in sparse checkouts.
  const code = stripTypeScriptTypes(git("cat-file","blob",resolver))
    .replace("export function getPlaybookPublicSupabaseConfig", "function getPlaybookPublicSupabaseConfig");
  function dryGuard(candidate) {
    const env = Object.create(null);
    for (const field of ["NEXT_PUBLIC_SUPABASE_URL","NEXT_PUBLIC_SUPABASE_ANON_KEY"])
      if (candidate[field] !== undefined) env[field] = candidate[field];
    const config = runInNewContext(code+"\ngetPlaybookPublicSupabaseConfig()",{process:{env}});
    if (config.usingCanonicalFallback !== false || config.url !== db || config.publishableKey !== key)
      throw Error("Unapproved browser configuration");
    assertLocalSyntheticAuthTarget(candidate);
    if (Object.entries(fixture).some(([field,value])=>candidate[field]!==value))
      throw Error("Unapproved target");
  }
  // Instrument the boundary with an in-memory canary, never a provider client.
  const digest = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");
  const canary = [];
  function attempt(candidate) {
    dryGuard(candidate);
    canary.push("allowed");
  }
  attempt(fixture);
  if (canary.length !== 1) throw Error("Unobserved positive control");
  const checks = {};
  function reject(name, overrides) {
    const before = digest(canary), count = canary.length;
    try { attempt({...fixture,...overrides}); }
    catch (error) {
      if (!["Unapproved browser configuration","Unapproved target",
        "Synthetic auth writes require explicit approval and localhost application/database targets."].includes(error.message))
        throw error;
      const after = digest(canary), writes = canary.length - count;
      if (writes || before !== after || Object.hasOwn(checks,name)) throw Error("Invalid denial");
      checks[name] = {denied:true,writes,before,after,
        proof:digest([base,resolver,helper,name,error.message,before,after,writes])};
      return;
    }
    throw Error("Unexpected target acceptance");
  }
  for (const field of Object.keys(fixture)) {
    reject("missing_"+field,{[field]:undefined});
    reject("foreign_"+field,{[field]:"https://shared.invalid"});
  }
  reject("missing_config",{NEXT_PUBLIC_SUPABASE_URL:"",NEXT_PUBLIC_SUPABASE_ANON_KEY:""});
  reject("empty_key",{NEXT_PUBLIC_SUPABASE_ANON_KEY:""});
  reject("unapproved_target",{NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54322"});
  reject("unexpected_path",{NEXT_PUBLIC_SUPABASE_URL:"http://127.0.0.1:54321/other"});
  const fallback = runInNewContext(code+"\ngetPlaybookPublicSupabaseConfig().url",{process:{env:{}}});
  if (!fallback || fallback === db) throw Error("Missing distinct default target");
  reject("production_identity",{NEXT_PUBLIC_SUPABASE_URL:fallback});
  const denied = Object.keys(checks).length;
  return {resolver,helper,denied,observation:{negative_checks:denied,target_denials:checks,
    unchanged_after_denial:canary.length===1}};
}
