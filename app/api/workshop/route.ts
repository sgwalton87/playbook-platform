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
  const capability=process.env.MONEY_LAB_ROOM_SECRET;
  if(!capability||!/^[a-f0-9]{64}$/.test(capability))return deny();
  const store=async(operation:string,item:object)=>{
   const {data,error}=await actor.supabase.rpc("money_lab_store",{operation,item,capability});
   if(error)throw Error("Room unavailable");
   return data;
  };
  if(cmd.op==="create"){
   if(!actor.host)return deny();
   const {row,code}=createSession(actor.id);
   if(!await store("create",row))return deny();
   return privateResponse({roomId:row.id,code,until:row.join_until});
  }
  const enroll=cmd.op==="enroll";
  const id=req.headers.get("x-workshop");
  if(!enroll&&(!id||!/^[-0-9a-f]{36}$/.test(id)))return deny();
  const field=enroll?"code_digest":"id",value=enroll?codeDigest(cmd.code):id;
  for(let attempt=0;attempt<4;attempt++){
   const row=await store("read",{[field]:value});
   if(!row)return deny();
   const {result,payload}=transition(row,actor.id,actor.host,cmd);
   if(!write)return privateResponse(result);
   const closed=payload.state==="Closed";
   const saved=await store(closed?"close":"save",{id:row.id,revision:row.revision,payload,...(enroll?{enroll:true}:{})});
   if(saved)return privateResponse(result);
  }
  return privateResponse({error:"Retry your action"},{status:409});
 }catch{return deny()}
}
export const GET=handle;
export const POST=handle;
