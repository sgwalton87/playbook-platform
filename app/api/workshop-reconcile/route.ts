import {timingSafeEqual} from "node:crypto";
import {createClient} from "@supabase/supabase-js";
import {getPlaybookPublicSupabaseConfig} from "@/lib/supabase/publicConfig";
import {privateResponse} from "@/lib/pbos/private-response";
import {refreshNext} from "@/lib/workshop-finance/reconcile.mjs";

export async function POST(request:Request){
 const key=process.env.WORKSHOP_SYNC_TOKEN,capability=process.env.WORKSHOP_FINANCE_KEY;
 const token=request.headers.get("authorization")??"";
 if(process.env.WORKSHOP_FINANCE!=="enabled"||!key||!capability||key===capability||
    !/^[a-f0-9]{64}$/.test(key)||!/^Bearer [a-f0-9]{64}$/.test(token)||
    !timingSafeEqual(Buffer.from(token.slice(7)),Buffer.from(key)))return privateResponse({error:"Unavailable"},{status:403});
 try{
  const {url,publishableKey}=getPlaybookPublicSupabaseConfig();
  const db=createClient(url,publishableKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const status=await refreshNext(async(op:string,p:object)=>{
   const {data,error}=await db.rpc("workshop_finance_command",{capability,op,p});
   if(error||!data)throw Error("Held");
   return data
  },process.env);
  return privateResponse({status})
 }catch{return privateResponse({status:"held"},{status:503})}
}
