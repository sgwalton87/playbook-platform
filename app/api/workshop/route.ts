import {createClient} from "@supabase/supabase-js";
import {privateResponse} from "@/lib/pbos/private-response";
import {workshopActor} from "@/lib/money-lab/authority";
import {codeDigest,createSession,transition} from "@/lib/money-lab/session.mjs";

const deny=()=>privateResponse({error:"Room unavailable"},{status:403});
async function handle(req: Request){
 try {
  const url=new URL(req.url);
  const write=req.method==="POST";
  if(url.search || (write && (req.headers.get("origin")!==url.protocol+"//"+req.headers.get("host") || req.headers.get("content-type")!=="application/json")))return deny();
  const actor=await workshopActor();
  if(!actor)return deny();
  const cmd=write?await req.json():{op:"read"};
  if(!cmd||typeof cmd.op!=="string"|| (write&&cmd.op==="read"))return deny();
  const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
  const rooms=()=>db.from("money_lab_rooms");
  if(cmd.op==="create"){
   if(!actor.host)return deny();
   const {row,code}=createSession(actor.id);
   const cleanup=await rooms().delete().lt("expires_at",new Date().toISOString());
   if(cleanup.error)return deny();
   if((await rooms().insert(row)).error)return deny();
   return privateResponse({roomId:row.id,code,until:row.join_until});
  }
  const enroll=cmd.op==="enroll";
  const id=req.headers.get("x-workshop");
  if(!enroll&&(!id||!/^[-0-9a-f]{36}$/.test(id)))return deny();
  const field=enroll?"code_digest":"id",value=enroll?codeDigest(cmd.code):id;
  for(let attempt=0;attempt<4;attempt++){
   const {data:row}=await rooms().select("*").eq(field,value).maybeSingle();
   if(!row)return deny();
   const {result,payload}=transition(row,actor.id,actor.host,cmd);
   if(!write)return privateResponse(result);
   const closed=payload.state==="Closed";
   const mutation=closed?rooms().delete():rooms().update({payload,revision:row.revision+1});
   const saved=await mutation.eq("id",row.id).eq("revision",row.revision).gt("expires_at",new Date().toISOString()).select("id").maybeSingle();
   if(saved.error)return deny();
   if(saved.data)return privateResponse(result);
  }
  return privateResponse({error:"Retry your action"},{status:409});
 }catch{return deny()}
}
export const GET=handle;
export const POST=handle;
