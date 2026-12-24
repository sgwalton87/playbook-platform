// @vitest-environment node
import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

const workflow = readFileSync(".github/workflows/database-certification.yml","utf8");
const files = readdirSync("supabase/migrations").filter(name => name.endsWith(".sql")).sort();
const session = "20261217015500_private_feed_session_revocation.sql";
const boundary = "20261223170500_record_session_boundary.sql";
const projection = "20261223171000_record_summary_read.sql";

function assertOrder(plan) {
  for (const item of [session,boundary,projection]) {
    expect(plan.filter(file => file === item)).toHaveLength(1);
  }
  expect(plan.indexOf(session)).toBeLessThan(plan.indexOf(boundary));
  expect(plan.indexOf(boundary)).toBeLessThan(plan.indexOf(projection));
}

it("keeps the session helper before Record permissions and summary on fresh installs",()=>{
  assertOrder(files);
});

it("defers Record changes until the legacy session helper has been installed",()=>{
  const staging = workflow.split("- name: Stage the legacy upgrade")[1].split("- name: Normalize legacy")[0];
  expect(staging).toContain("inputs.legacy_activities == true");
  const moves = [...staging.matchAll(/mv supabase\/migrations\/(\S+\.sql) "\$RUNNER_TEMP\/([^"]+)"/g)];
  const initial = files.filter(name=>!moves.some(m=>m[1]===name));
  const batch = target => moves.filter(m=>m[2]===target).map(m=>m[1]).sort();
  const records = batch("record-upgrade/");
  expect(records.every(name=>files.includes(name))).toBe(true);
  assertOrder([...initial,...batch("upgrade/"),...records]);
  const replay = workflow.split("- name: Replay record and media migrations")[1].split("- name: Confirm record dependencies")[0];
  expect(replay).toContain("inputs.legacy_activities == true");
  expect(replay).toContain('test "${#files[@]}" -eq ' + records.length);
  const expected = replay.split("expected=(")[1].split(")")[0].trim().split(/\s+/);
  expect(records).toEqual(expected);
  expect(workflow.indexOf('files=("$RUNNER_TEMP"/upgrade/*.sql)')).toBeGreaterThan(0);
  expect(workflow.indexOf('files=("$RUNNER_TEMP"/upgrade/*.sql)')).toBeLessThan(workflow.indexOf(replay));
  expect(replay).toContain('psql "$LOCAL_DATABASE_URL" -X -1 -v ON_ERROR_STOP=1');
});
