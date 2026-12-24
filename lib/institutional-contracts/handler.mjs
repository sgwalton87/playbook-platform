import {prepareDraft} from './draft.mjs';
export function makeDraftPost({getClient,privateResponse,env}){
 const denied=()=>privateResponse({error:'Draft unavailable.'},{status:403});
 return async function POST(req){
  const capability=env.INSTITUTIONAL_CONTRACT_DRAFTS_KEY;
  if(!capability||!/^[a-f0-9]{64}$/.test(capability)||env.INSTITUTIONAL_CONTRACT_DRAFTS!=='enabled'||
    req.headers.get('origin')!==new URL(req.url).origin||req.headers.get('content-type')!=='application/json'||new URL(req.url).search)return denied();
  try{
   const raw=await req.text();if(raw.length>2048)return denied();
   const supabase=await getClient();
   const {data:{user},error}=await supabase.auth.getUser();if(error||!user)return denied();
   return privateResponse(await prepareDraft(JSON.parse(raw),async(op,p)=>{
    const {data,error}=await supabase.rpc('institutional_contract_draft_command',{capability,op,p});
    if(error||!data)throw Error('Draft unavailable');return data;
   }));
  }catch{return denied()}
 }
}
