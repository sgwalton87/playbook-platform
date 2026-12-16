import {expect,it} from "vitest";
import {impact,parseSnapshot,type Mission} from "@/lib/mission-atlas/graph";
import {getRoleNavigation} from "@/lib/navigation/roleNavigation";

const revision="a".repeat(40);
const missions:Mission[]=Array.from({length:43},(_,i)=>({
  id:i+1,name:"Example "+i,section:"Foundations",group:"Example",owner:"Staff",
  needs:[],status:"Open",evidence:"Pending",criteria:"Check",next:"Review",prs:[],receipt:null,
}));
const parse=(rows:Mission[])=>parseSnapshot(JSON.stringify({asOf:"2026-12-15",revision,missions:rows}));

it("checks the whole graph, membership, dates, provenance and acceptance",()=>{
  expect(parse(missions)?.missions).toHaveLength(43);
  expect(parse(missions.slice(1))).toBeNull();
  expect(parseSnapshot("invalid")).toBeNull();
  for(const change of [{needs:[2,2]},{needs:[44]},{id:3},{needs:[1]},{status:"Accepted"},{prs:[-1]}]){
    expect(parse([{...missions[0],...change},...missions.slice(1)])).toBeNull();
  }
  expect(parse([{...missions[0],needs:[2]},{...missions[1],needs:[1]},...missions.slice(2)])).toBeNull();
  expect(parse([{...missions[0],status:"Accepted",receipt:revision,needs:[3]},...missions.slice(1)])).toBeNull();
});

it("counts shared descendants once and keeps other dependencies and decisions open",()=>{
  const rows=structuredClone(missions);
  rows[2].needs=[1,2];
  rows[3].needs=[2,3];
  rows[4].needs=[1];
  rows[4].status="Decision needed";
  expect(impact(rows,[]).downstream).toBe(0);
  expect(impact(rows,[1]).next).toHaveLength(0);
  const scenario=impact(rows,[1,2]);
  expect(scenario.downstream).toBe(3);
  expect(scenario.next.map(m=>m.id)).toEqual([3]);
  expect(scenario.waiting.map(m=>m.id)).toEqual([4,5]);
  expect(impact(rows,[]).accepted.size).toBe(0);
});

it("shows operator navigation only for trusted roles or designated admins",()=>{
  const allowed=(role:string,admin=false)=>getRoleNavigation("founder",role,admin).items.some(i=>i.href==="/admin/mission-atlas");
  expect(["scholar","mentor","admin","founder"].map(r=>allowed(r))).toEqual([false,false,true,true]);
  expect(allowed("scholar",true)).toBe(true);
});
