import {requireUser} from "@/lib/supabase/server";

const headers={"Cache-Control":"private, no-store"};
const reply=(status:number,data:object={})=>Response.json(data,{headers,status});
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export async function GET(request:Request){
  const {user,supabase}=await requireUser();
  if(!user)return reply(401);
  if(new URL(request.url).search)return reply(400);
  try {
    const {data,error}=await supabase.rpc("assigned_record_decisions");
    if(error?.code==="42501")return reply(403);
    if(error || !Array.isArray(data))return reply(503);
    return reply(200,{owner:user.id,items:data.map(row=>({
      id:row.scope_id,achievement:row.achievement_title,title:row.evidence_title,
      expiresAt:row.expires_at,issued:row.issued,
    }))});
  } catch { return reply(503); }
}

export async function POST(request:Request){
  const {user,supabase}=await requireUser();
  if(!user)return reply(401);
  if(request.headers.get("x-record-owner")!==user.id)return reply(403);
  if(new URL(request.url).search)return reply(400);
  if(request.headers.get("content-type")?.split(";")[0]!=="application/json")return reply(415);
  const body=await request.json().catch(()=>null);
  if(!body || Object.keys(body).sort().join()!=="approve,confirm,id" || body.confirm!==true ||
    typeof body.approve!=="boolean" || typeof body.id!=="string" || !uuid.test(body.id))return reply(400);
  try {
    const current=await supabase.rpc("assigned_record_decisions");
    if(current.error?.code==="42501")return reply(403);
    if(current.error || !Array.isArray(current.data))return reply(503);
    if(!current.data.some(row=>row.scope_id===body.id && row.issued===!body.approve))return reply(409);
    const {data,error}=await supabase.rpc("decide_record_evidence",{scope_id:body.id,approve:body.approve});
    if(error?.code==="42501")return reply(403);
    // The decision RPC returns the claim UUID for issuance and withdrawal.
    if(error || typeof data!=="string" || !uuid.test(data))return reply(409);
    return reply(200,{recorded:true});
  } catch { return reply(503); }
}
