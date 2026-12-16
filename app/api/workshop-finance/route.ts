import {verifyConnection} from "@/lib/workshop-finance/bill.mjs";
import {billConfiguration,canProbeBill} from "@/lib/workshop-finance/bill-bindings.mjs";
import {createServerSupabaseClient} from "@/lib/supabase/server";
import {privateResponse} from "@/lib/pbos/private-response";
import {sendPlaybookEmail} from "@/lib/email/emailService";
import {dispatch,guestId,isId,origin} from "@/lib/workshop-finance/mail.mjs";
import {cents} from "@/lib/workshop-finance/pricing.mjs";
import {reconcile} from "@/lib/workshop-finance/reconcile.mjs";

export const runtime="nodejs";
const denied=()=>privateResponse({error:"Unavailable. Check permission, current status and submitted information."},{status:403});
const actions=new Set(["list","partner","invite","note","approved","declined","sign","complete","suppress"]);
const clean=(s:unknown)=>typeof s==="string"&&s.trim()&&!/[\u0000-\u001f\u007f]/.test(s);
export async function POST(req:Request){
 const capability=process.env.WORKSHOP_FINANCE_KEY;
 if(process.env.WORKSHOP_FINANCE!=="enabled"||!capability||!/^[a-f0-9]{64}$/.test(capability)||
   req.headers.get("origin")!==origin||new URL(req.url).origin!==origin||
   req.headers.get("content-type")!=="application/json"||new URL(req.url).search)return denied();
 try{
  const raw=await req.text();
  if(raw.length>8192)return denied();
  const input=JSON.parse(raw);
  const action=input.action;
  const supabase=await createServerSupabaseClient();
  async function command(op:string,p:object){
   const {data,error}=await supabase.rpc("workshop_finance_command",{capability,op,p});
   if(error||!data)throw Error("Unavailable");
   return data;
  }
  let changed;
  if(action==="guest"||action==="offer"){
   const id=guestId(input.token,capability);
   if(action==="guest")return privateResponse(await command("guest",{id}));
   if(typeof input.amount!=="string"||!["rate","honorarium"].includes(input.kind))return denied();
   changed=await command("offer",{id,kind:input.kind,cents:cents(input.amount)});
  }else{
   const {data:{user},error}=await supabase.auth.getUser();
   if(error||!user)return denied();
   if(action==="check-bill"){
    if(Object.keys(input).length!==1||!canProbeBill(process.env))return denied();
    await command("authorize",{});
    const result=await verifyConnection(process.env);
    await command("authorize",{});
    return privateResponse({...result,checkedAt:new Date().toISOString()});
   }
   if(action==="issue"||action==="sync"){
    if(!isId(input.id))return denied();
    await reconcile(input,command,process.env);
    return privateResponse({ok:true})
   }
   if(action==="send"){
    await command("authorize",{});
    return privateResponse({mail:await dispatch(input,command,process.env,sendPlaybookEmail)})
   }
   if(!actions.has(action))return denied();
   if(action==="partner"&&(!clean(input.name)||!clean(input.email)||input.confirmed!=="on"))return denied();
   if(action==="invite"&&(!clean(input.title)||input.confirmed!=="on"||!Number.isSafeInteger(input.quantity)))return denied();
   if(action==="sign"&&(!clean(input.agreement)||!clean(input.po)||input.confirmed!=="on"))return denied();
   const {read,write}=billConfiguration(process.env);
   if(action==="list")return privateResponse({partners:await command("list",{}),
    mail:!!(process.env.WORKSHOP_MAIL==="enabled"&&process.env.SMTP_HOST&&process.env.SMTP_USER&&process.env.SMTP_PASS),
    probe:canProbeBill(process.env),read,write});
   changed=await command(action,input);
  }
  // A committed decision stays final even if transport is unavailable.
  if(changed.event){
   const mail=await dispatch(changed,command,process.env,sendPlaybookEmail).catch(()=>"check queue");
   if(action!=="offer")return privateResponse({mail})
  }
  return privateResponse({ok:true})
 }catch{return denied()}
}
