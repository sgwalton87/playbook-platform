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
export type Report = { checkedAt: number; items: Review[]; limited: boolean };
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
  const open = await read<Pull[]>("/pulls?state=open&base=main&per_page=100");
  const eligible = open.filter(p=>p.state==="open" && p.draft===false && p.base.ref==="main" &&
    p.head.repo?.full_name===repo && p.user.login===requester && p.head.ref.startsWith("agent/pbos-queue-") &&
    Number.isSafeInteger(p.number) && /^[a-f0-9]{40}$/.test(p.head.sha));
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
      const verified = required.every(name=>result.check_runs.some(c=>c.app?.slug==="github-actions" &&
        c.name===name && checkState(c)==="passed"));
      const decision = reviews.filter(r=>r.user?.login===reviewer && r.commit_id===sha &&
        ["APPROVED","CHANGES_REQUESTED","DISMISSED"].includes(r.state)).at(-1)?.state;
      const comment = comments.find(c=>c.user?.login===requester && c.body.includes(reviewer) && c.body.includes(sha));
      const status = checks.some(c=>c.state==="failed") ? "Fix required" :
        decision==="CHANGES_REQUESTED" ? "Changes requested" :
        !verified || checks.some(c=>c.state==="running") ? "Checks pending" :
        decision==="APPROVED" ? "Approved" : "Ready for review";
      return {...base, checks, status, request:comment?.id ?? null};
    } catch {
      return {...base, checks:[], request:null, status:"Unavailable"};
    }
  }));
  return {items, checkedAt:Date.now(), limited:eligible.length>items.length};
}

const checksByTopic = new Map([
  ["permissions-parity", "I verified Scholar Record access for owners, other learners and mentors, including consent, replay, blocked direct updates and revocation during reads."],
  ["learning-source-checks", "I verified private course responses and learning source access across roles, including denial and error paths."],
  ["bill-secret-bindings", "I verified operator restrictions, pinned secret versions, rejection of Full access before reading credentials and the read-only connection check. No cloud grants are authorized."],
  ["currency-and-rewards", "I verified separation of dollars, coins and XP, redemption rules, unavailable balances and pending payments."],
  ["staff-morning-review", "I verified active operator access, commit-specific checks, stale and unavailable states, and the separation of automated requests from independent approvals."],
]);

export function approvalText(item:Review) {
  if (item.status !== "Ready for review") return null;
  const reviewed = checksByTopic.get(item.topic) ?? "I checked the changes and their test results.";
  return "I independently reviewed commit " + item.sha + " for Playbook Platform #" + item.number +
    ". " + reviewed + " I approve this code only. This excludes live provider access, sending and deployment.";
}
