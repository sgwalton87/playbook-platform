// Read-only. Only the authenticated coordinator may claim a recommended branch.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const repo = "sgwalton87/playbook-platform";
const prefix = "agent/pbos-queue-";
const ui = "app/admin/morning-review/";
const tests = "tests/unit/morning-review/";
export const backlog = [
  { topic: "morning-review-evidence", files: ["lib/morning-review/report.ts", tests + "report.test.ts"],
    goal: "Withhold review wording for ambiguous checks and stale requests." },
  { topic: "morning-review-accessibility", files: [ui + "MorningReview.tsx", tests + "accessibility.test.tsx"],
    goal: "Distinguish repeated controls and announce clipboard failures." },
  { topic: "morning-review-print", files: [ui + "morning.module.css", tests + "print.test.ts"],
    goal: "Keep long commit references and checks legible on mobile and paper." },
  { topic: "morning-review-runbook", files: ["docs/releases/morning-review-audit.md"],
    goal: "Explain scheduled, manual and pull request evidence in the morning audit." },
];

const hash = /^[0-9a-f]{40}$/;
const normalize = path => path.normalize("NFC").toLowerCase();
export function selectWork(snapshot, tasks = backlog) {
  const { base, enabled, running, open, used } = snapshot;
  assert(hash.test(base) && typeof enabled === "boolean" && Array.isArray(running));
  assert(Array.isArray(used) && used.every(b => typeof b === "string"));
  const claims = new Set(used);
  const paths = new Map();
  const pending = [];
  for (const pr of open) {
    assert(Number.isSafeInteger(pr.number) && hash.test(pr.headRefOid) && typeof pr.headRefName === "string");
    assert(Array.isArray(pr.files) && pr.files.length === pr.changedFiles, "Incomplete open file list");
    claims.add(pr.headRefName);
    for (const f of pr.files) {
      assert(typeof f.path === "string" && f.path.length);
      paths.set(normalize(f.path), pr.number);
      if (f.previous_filename) paths.set(normalize(f.previous_filename), pr.number);
    }
    if (pr.headRefName.startsWith(prefix) && pr.reviewDecision !== "APPROVED") {
      pending.push({ number: pr.number, sha: pr.headRefOid, draft: pr.isDraft,
        decision: pr.reviewDecision || "UNKNOWN" });
    }
  }
  const held = [];
  const ready = [];
  const topics = new Set(tasks.map(t => t.topic));
  assert.equal(topics.size, tasks.length);
  for (const task of tasks) {
    const branch = prefix + task.topic;
    assert(/^[a-z0-9-]+$/.test(task.topic) && task.files.length > 0);
    const overlap = task.files.map(path => paths.get(normalize(path))).filter(Boolean);
    const missing = (task.requires ?? []).filter(topic => !snapshot.verified?.includes(topic));
    if (claims.has(branch)) held.push({branch, reason: "claimed"});
    else if (overlap.length) held.push({branch, reason: "open files", pulls: [...new Set(overlap)]});
    else if (missing.length) held.push({branch, reason: "prerequisite", missing});
    else ready.push({...task, branch});
  }
  const stop = !enabled ? "paused" : running.length ? "worker active" : !ready.length ? "no independent work" : null;
  return { base, pending, running, held, stop, next: stop ? null : ready[0] };
}

function gh(...args) {
  return execFileSync("gh", args, {encoding: "utf8", maxBuffer: 8 * 1024 * 1024}).trim();
}
function api(path, ...args) {
  return gh("api", "repos/" + repo + "/" + path, ...args);
}
function readPages(path, ...args) {
  const lines = gh("api",path,"--paginate","--jq","@base64",...args);
  return lines.split("\n").map(line => JSON.parse(Buffer.from(line,"base64").toString("utf8")));
}
function readSnapshot() {
  const revision = () => api("commits/main", "--jq", ".sha");
  const base = revision();
  const workflows = ["pbos-queue.yml", "genesis-cycle.yml", "pbos-screen.yml"].map(file => ".github/workflows/" + file);
  const used = [
    api("pulls?state=all&per_page=100", "--paginate", "--jq", '.[].head.ref | select(startswith("agent/pbos-queue-"))'),
    api("git/matching-refs/heads/" + prefix, "--paginate", "--jq", '.[].ref | sub("^refs/heads/";"")'),
  ].flatMap(output => output.split("\n").filter(Boolean));
  const query = `query($endCursor: String) {
    repository(owner:"sgwalton87", name:"playbook-platform") {
      pullRequests(states:OPEN, first:50, after:$endCursor) {
        pageInfo {hasNextPage endCursor}
        nodes {number headRefName headRefOid changedFiles isDraft reviewDecision
               files(first:100) {nodes {path changeType}}}
      }
    }
  }`;
  const pages = readPages("graphql","-f","query="+query);
  const open = pages.flatMap(page => page.data.repository.pullRequests.nodes);
  for (const pr of open) {
    pr.files = pr.files.nodes;
    // GraphQL omits the original path on renames. Use the exact PR file list.
    if (pr.files.some(f => f.changeType === "RENAMED") || pr.files.length !== pr.changedFiles) {
      const chunks = readPages("repos/" + repo + "/pulls/" + pr.number + "/files?per_page=100");
      pr.files = chunks.flat().map(f => ({path:f.filename, previous_filename:f.previous_filename}));
    }
  }
  const running = [];
  for (const state of ["requested","pending","waiting","queued","in_progress"]) {
    const pages = readPages("repos/" + repo + "/actions/runs?status=" + state + "&per_page=100");
    const runs = pages.flatMap(page => page.workflow_runs);
    assert.equal(runs.length, pages[0].total_count, "Incomplete execution data");
    for (const run of runs) if (workflows.includes(run.path.split("@")[0])) running.push(run.html_url);
  }
  const enabled = api("actions/workflows/pbos-queue.yml", "--jq",".state") === "active";
  assert.equal(base, revision(), "Base moved during inspection");
  return {base, enabled, running, open, used};
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(selectWork(readSnapshot()), null, 2));
}
