// Fixed simulation clock. Only fictional, approved fields may be returned.
export const rehearsalDay='2026-12-15';
function date(value){
 return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&
  new Date(value).toISOString().slice(0,10)===value
}
export function permitted(source,user,day){
 const p=source?.policy;
 return !!(p && user?.active===true && user.role==='operations' && user.id && user.tenant &&
  source.tenant===user.tenant && p.tenant===user.tenant && p.audience===user.role &&
  p.source===source.type && p.purpose==='staff-brief' && p.consent==='synthetic-only' &&
  p.revoked===false && p.revision===source.revision && Number.isInteger(p.revision) &&
  date(day)&&date(p.start)&&date(p.expires)&&date(p.deleteBy)&&
  p.start<=day&&day<p.expires&&day<p.deleteBy&&
  Array.isArray(p.fields)&&p.fields.length===1&&p.fields[0]==='safeFact'&&
  source.exists===true&&!source.stale&&!source.conflict&&source.approved===true&&
  Array.isArray(source.allowed)&&source.allowed.includes(user.id))
}
