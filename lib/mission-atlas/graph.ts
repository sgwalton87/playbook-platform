export type Mission = {
  id:number; name:string; needs:number[]; owner:string; section:string; group:string;
  status:string; criteria:string; next:string; evidence:string; prs:number[]; receipt:string|null;
};
export type Snapshot = {asOf:string;revision:string;missions:Mission[]};
export const sections=["Foundations","Learning pathways","People & careers","Money & operations"];
const sha = (value:unknown) => typeof value==="string" && /^[0-9a-f]{40}$/.test(value);
const ids = (value:unknown):value is number[] => Array.isArray(value) &&
  value.every(n=>Number.isSafeInteger(n) && n>0) && new Set(value).size===value.length;
const validText = (value:unknown) => typeof value==="string" && value.trim().length>0 && value.length<=1500;

// Never treat incomplete records, cyclic prerequisites or unsupported claims as a valid baseline.
export function parseSnapshot(raw:string): Snapshot|null {
  try {
    if (!raw || raw.length>150000) return null;
    const {asOf,revision,missions}:Snapshot=JSON.parse(raw);
    if (!sha(revision) || typeof asOf!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(asOf) ||
        new Date(asOf).toISOString().slice(0,10)!==asOf || !Array.isArray(missions) || missions.length!==43) return null;
    const seen=new Set<number>();
    const clean=missions.map(({id,name,needs,owner,section,group,status,criteria,next,evidence,prs,receipt})=>{
      if(!Number.isInteger(id)||id<1||id>43||seen.has(id)||!sections.includes(section)||!ids(needs)||!ids(prs)||
        ![name,owner,section,group,status,criteria,next,evidence].every(validText)||
        (status==="Accepted" ? !sha(receipt) : receipt!==null)) throw Error("Invalid mission");
      seen.add(id);
      return {id,name,needs,owner,section,group,status,criteria,next,evidence,prs,receipt};
    });
    const done=new Set<number>();
    while(done.size<clean.length){
      const unlocked=clean.filter(m=>!done.has(m.id)&&m.needs.every(n=>done.has(n)));
      if(!unlocked.length) return null;
      unlocked.forEach(m=>done.add(m.id));
    }
    const accepted=new Set(clean.filter(m=>m.status==="Accepted").map(m=>m.id));
    if(clean.some(m=>accepted.has(m.id)&&m.needs.some(id=>!accepted.has(id)))) return null;
    return {asOf,revision,missions:clean.sort((a,b)=>a.id-b.id)};
  } catch {return null;}
}

export function impact(missions:Mission[], assumed:number[]){
  const accepted=new Set(missions.filter(m=>m.status==="Accepted").map(m=>m.id));
  const picks=new Set(assumed.filter(n=>!accepted.has(n)));
  const closed=new Set([...accepted,...picks]);
  const direct=missions.filter(m=>!closed.has(m.id)&&m.needs.some(n=>picks.has(n)));
  const seen=new Set(picks);
  for(const id of seen) {
    for(const m of missions) if(m.needs.includes(id)) seen.add(m.id);
  }
  const waitingOn=(m:Mission)=>m.needs.filter(id=>!closed.has(id));
  const eligible=(m:Mission)=>waitingOn(m).length===0 && m.status!=="Decision needed";
  return {accepted,closed,direct,downstream:seen.size-picks.size,waitingOn,
    next:direct.filter(eligible),waiting:direct.filter(m=>!eligible(m))};
}
