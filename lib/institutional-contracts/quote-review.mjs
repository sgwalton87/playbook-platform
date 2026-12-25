const exact=(x,keys)=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const quoteId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(x);
const version=x=>Number.isInteger(x)&&x>=1&&x<=2147483647;
const digest=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(x);
export function normalizeReviewCommand(input){
 const bad=()=>{throw Error('Quote review unavailable')};
 if(exact(input,['action'])&&input.action==='list')return {op:'list',p:{}};
 if(!quoteId(input?.quoteId)||!version(input?.quoteVersion))return bad();
 const p={quote_id:input.quoteId,quote_version:input.quoteVersion};
 const base=['action','quoteId','quoteVersion'];
 if(['draft','receipt'].includes(input.action)&&exact(input,base))return {op:input.action,p};
 if(!digest(input.draftDigest))return bad();
 p.draft_digest=input.draftDigest;
 if(input.action==='request'&&exact(input,[...base,'draftDigest']))return {op:'request',p};
 if(!uuid(input.requestId))return bad();p.request_id=input.requestId;
 if(['inspect','return'].includes(input.action)&&exact(input,[...base,'draftDigest','requestId']))return {op:input.action,p};
 if(input.action==='approve'&&exact(input,[...base,'draftDigest','requestId','authorityId','authorityDigest','approvedDigest'])
 &&uuid(input.authorityId)&&digest(input.authorityDigest)&&digest(input.approvedDigest)){
  return {op:'approve',p:{...p,authority_id:input.authorityId,authority_digest:input.authorityDigest,approved_digest:input.approvedDigest}};
 }
 return bad();
}
export function makeQuoteReviewPost({getClient,privateResponse,env}){
 const denied=()=>privateResponse({error:'Quote review unavailable.'},{status:403});
 return async req=>{
  const capability=env.INSTITUTIONAL_CONTRACT_DRAFTS_KEY,reviewCapability=env.INSTITUTIONAL_QUOTE_REVIEW_KEY;
  if(env.INSTITUTIONAL_CONTRACT_DRAFTS!=='enabled'||env.INSTITUTIONAL_QUOTE_REVIEW!=='enabled'||!digest(capability)||!digest(reviewCapability)||capability===reviewCapability
  ||req.method!=='POST'||req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('content-type')!=='application/json'||new URL(req.url).search)return denied();
  try{
   const raw=await req.text();if(raw.length>4096)return denied();
   const {op,p}=normalizeReviewCommand(JSON.parse(raw));
   const supabase=await getClient();
   const {data:{user},error}=await supabase.auth.getUser();if(error||!user)return denied();
   const result=await supabase.rpc(op==='receipt'?'institutional_quote_decision_receipt':'institutional_quote_review_command',{capability,review_capability:reviewCapability,op,p});
   if(result.error||!result.data)return denied();
   return privateResponse(result.data);
  }catch{return denied()}
 }
}
