import { expect, it } from "vitest";
import { approvalText, readReport, repo, reviewer } from "@/lib/morning-review/report";
import { getRoleNavigation } from "@/lib/navigation/roleNavigation";

const sha = "a".repeat(40);
const user = {login:"sgwalton87"};
const pull = {user, number:42, state:"open", draft:false, title:"Review", base:{ref:"main"},
  head:{sha, ref:"agent/pbos-queue-currency-and-rewards", repo:{full_name:repo}}};
const runs = ["validate","Dependency security audit","Public browser QA"].map(name=>({
  name, status:"completed", conclusion:"success", head_sha:sha, app:{slug:"github-actions"}
}));
const approve = {user:{login:reviewer}, state:"APPROVED", commit_id:sha};
const comments = [{id:123, user, body:reviewer+" "+sha}];

function fixture(checks=runs, reviews:typeof approve[]=[], pulls=[pull], incomplete="") {
  return readReport(async (url,init)=>{
    const path = String(url);
    expect(path.startsWith("https://api.github.com/repos/"+repo+"/")).toBe(true);
    expect(init?.redirect).toBe("error");
    expect(init?.headers).not.toHaveProperty("Authorization");
    const data = path.includes("/pulls?") ? pulls : path.includes("/check-runs?") ?
      {check_runs:checks,total_count:checks.length} : path.includes("/reviews?") ? reviews : comments;
    return Response.json(data,{headers:incomplete && path.includes(incomplete) ? {link:'<more>; rel="next"'} : {}});
  });
}

it("restricts navigation to operators including active designated admins",()=>{
  const has = (role:string, flag=false)=>getRoleNavigation(null,role,flag).items.some(i=>i.href==="/admin/morning-review");
  expect([has("scholar"),has("mentor"),has("admin"),has("founder"),has("scholar",true)]).toEqual([false,false,true,true,true]);
});
it("omits drafts, foreign authors, other queues and forks",async()=>{
  expect((await fixture([],[],[{...pull,draft:true},{...pull,user:{login:"other"}},
    {...pull,head:{...pull.head,ref:"other"}},{...pull,head:{...pull.head,repo:{full_name:"fork"}}}])).items).toEqual([]);
});
it("links the request and prepares only approval wording tied to this head",async()=>{
  const [item]=(await fixture(runs,[{...approve,commit_id:"old"},{...approve,user}])).items;
  expect(item).toMatchObject({request:123,status:"Ready for review"});
  expect(approvalText(item)).toContain(sha);
  expect(approvalText(item)).toContain("coins");
});
it("suppresses approval when already reviewed or changes requested",async()=>{
  for(const state of ["APPROVED","CHANGES_REQUESTED"]){
    const [item]=(await fixture(runs,[{...approve,state}])).items;
    expect(item.status).toBe(state==="APPROVED"?"Approved":"Changes requested");
    expect(approvalText(item)).toBeNull();
  }
});
it("withholds approval for missing, incorrect, incomplete or unsuccessful checks",async()=>{
  for (const checks of [[],runs.slice(1),...[
    {head_sha:"wrong"},{app:{slug:"other"}},{status:"queued"},{conclusion:"failure"},{conclusion:"skipped"}
  ].map(change=>[{...runs[0],...change},...runs.slice(1)])]){
    const [item]=(await fixture(checks)).items;
    expect(approvalText(item)).toBeNull();
  }
  const head = {...pull.head,ref:"agent/pbos-queue-learning-source-checks"};
  expect((await fixture(runs,[],[{...pull,head}])).items[0].status).toBe("Checks pending");
  expect((await fixture(runs,[],[pull],"/comments")).items[0].status).toBe("Unavailable");
  await expect(fixture(runs,[],[pull],"/pulls?")).rejects.toThrow();
  await expect(readReport(async()=>new Response(null,{status:403}))).rejects.toThrow();
});
