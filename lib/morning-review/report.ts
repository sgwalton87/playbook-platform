export const repo = "sgwalton87/playbook-platform";
export const github = "https://github.com/" + repo;
export const reviewer = "PlaybookNoReply";
const requester = "sgwalton87";
const api = "https://api.github.com/repos/" + repo;

export type Check = { name: string; state: "passed" | "failed" | "running" | "skipped" };
export type Review = {
  number: number; title: string; topic: string; sha: string; checks: Check[]; request: number | null;
  status: "Unavailable" | "Checks pending" | "Fix required" | "Changes requested" | "Approved" | "Ready for review";
};
type QueueRun = {id:number; created_at:string; event:string; conclusion:string|null; status:string};
type Activity = {scheduled:number; manual:number; other:number; failed:number; running:number; latest:number|null};
export type Report = { activity:Activity|null; drafts:number; checkedAt: number; items: Review[]; limited: boolean };
type Pull = { number:number; title:string; state:string; draft:boolean; user:{login:string};
  head:{sha:string;ref:string;repo:{full_name:string}|null}; base:{ref:string} };
type Run = {name:string;status:string;conclusion:string|null;head_sha:string;app:{slug:string}|null};
type ReviewEvent = {user:{login:string}|null;commit_id:string;state:string};
type Comment = {id:number;user:{login:string}|null;body:string};

function checkState(run: Run): Check["state"] {
  if (run.status !== "completed") return "running";
  if (run.conclusion === "success") return "passed";
  if (run.conclusion === "skipped") return "skipped";
  return "failed";
}

export async function readReport(request: typeof fetch = fetch): Promise<Report> {
  async function read<T>(path:string):Promise<T> {
    const res = await request(api + path, {
      headers: {Accept:"application/vnd.github+json", "User-Agent":"Playbook-Morning-Review"},
      redirect:"error", cache:"no-store", signal:AbortSignal.timeout(6500),
    });
    if (!res.ok || res.headers.get("link")?.includes('rel="next"')) throw Error("Incomplete review data");
    return res.json();
  }
  const checkedAt = Date.now();
  async function activity():Promise<Activity|null> {
    const since = checkedAt - 24 * 60 * 60 * 1000;
    const interval = new Date(since).toISOString()+".."+new Date(checkedAt).toISOString();
    const data = await read<{total_count:number;workflow_runs:QueueRun[]}>(
      "/actions/workflows/pbos-queue.yml/runs?per_page=100&created="+encodeURIComponent(interval)
    );
    const runs = data.workflow_runs;
    if (!Array.isArray(runs) || data.total_count!==runs.length ||
        new Set(runs.map(r=>r.id)).size!==runs.length || runs.some(r=>
          !Number.isSafeInteger(r.id) || r.id<1 || !r.event || !r.status ||
          (r.status==="completed" && !r.conclusion) || !Number.isFinite(Date.parse(r.created_at)))) return null;
    const recent = runs.filter(r=>Date.parse(r.created_at)>=since && Date.parse(r.created_at)<=checkedAt)
      .sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at));
    const scheduled = recent.filter(r=>r.event==="schedule").length;
    const manual = recent.filter(r=>r.event==="workflow_dispatch").length;
    return {scheduled,manual,other:recent.length-scheduled-manual,latest:recent[0]?.id ?? null,
      running:recent.filter(r=>r.status!=="completed").length,
      failed:recent.filter(r=>r.status==="completed" && r.conclusion!=="success").length};
  }
  const open = await read<Pull[]>("/pulls?state=open&base=main&per_page=100");
  const queue = open.filter(p=>p.state==="open" && p.base.ref==="main" &&
    p.head.repo?.full_name===repo && p.user.login===requester && p.head.ref.startsWith("agent/pbos-queue-") &&
    Number.isSafeInteger(p.number) && /^[a-f0-9]{40}$/.test(p.head.sha));
  const eligible = queue.filter(p=>p.draft===false);
  const drafts = queue.filter(p=>p.draft===true).length;
  const activityPromise = activity().catch(()=>null);
  const items = await Promise.all(eligible.slice(0,5).map(async (p):Promise<Review>=>{
    const sha=p.head.sha;
    const topic = p.head.ref.slice("agent/pbos-queue-".length);
    const base = {number:p.number,title:p.title,sha,topic};
    try {
      const [result,reviews,comments] = await Promise.all([
        read<{total_count:number;check_runs:Run[]}>("/commits/"+sha+"/check-runs?per_page=100"),
        read<ReviewEvent[]>("/pulls/"+p.number+"/reviews?per_page=100"),
        read<Comment[]>("/issues/"+p.number+"/comments?per_page=100"),
      ]);
      if (result.total_count!==result.check_runs.length || result.check_runs.some(c=>c.head_sha!==sha)) throw Error();
      const checks = result.check_runs.map(c=>({name:c.name,state:checkState(c)}));
      const required = ["validate","Dependency security audit","Public browser QA"];
      if (["permissions-parity","learning-source-checks"].includes(topic)) required.push("isolated-profile-recovery");
      const verified = required.every(name=>{
        const matching = result.check_runs.filter(c=>c.name===name);
        return matching.length===1 && matching[0].app?.slug==="github-actions" && checkState(matching[0])==="passed";
      });
      const decision = reviews.filter(r=>r.user?.login===reviewer && r.commit_id===sha &&
        ["APPROVED","CHANGES_REQUESTED","DISMISSED"].includes(r.state)).at(-1)?.state;
      const comment = comments.find(c=>c.user?.login===requester && c.body.includes(reviewer) && c.body.match(/[a-f0-9]{40,}/gi)?.join()===sha);
      const status = checks.some(c=>c.state==="failed") ? "Fix required" :
        decision==="CHANGES_REQUESTED" ? "Changes requested" :
        !verified || checks.some(c=>c.state==="running") ? "Checks pending" :
        decision==="APPROVED" ? "Approved" : "Ready for review";
      return {...base, checks, status, request:comment?.id ?? null};
    } catch {
      return {...base, checks:[], request:null, status:"Unavailable"};
    }
  }));
  return {items, checkedAt, drafts, activity:await activityPromise, limited:eligible.length>items.length};
}

const checksByTopic = new Map([
  ["permissions-parity","Scholar Record consent, direct writes and revocation during reads"],
  ["learning-source-checks","private course responses and role-based learning source access"],
  ["bill-secret-bindings","operator-only read checks and rejection of Full access before reading credentials"],
  ["currency-and-rewards","separation of dollars, coins and XP during redemption"],
  ["staff-morning-review","operator access and suppression of stale approvals"],
  ["brand-partner-permissions","default denial of brand partner relationship permissions"],
  ["store-coin-counts","coin validation and separation from XP"],
  ["continuation-planner","continuation past pending reviews without conflicting edits"],
  ["m02-campaign-read-parity","campaign read restrictions after withdrawal and restoration"],
  ["m14-store-display-threshold","store display and coin thresholds independent of XP"],
]);

export function approvalText(item:Review) {
  if (item.status !== "Ready for review") return null;
  const scope = checksByTopic.get(item.topic);
  return "I approve merging Playbook Platform #" + item.number + " at commit " + item.sha +
    (scope ? ". This approval covers " + scope : "") +
    ". It excludes spending, live provider access, sending and deployment.";
}
