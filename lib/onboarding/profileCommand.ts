import {supabase} from "@/lib/supabaseClient";
import {stableProfileSnapshot} from "./stableSnapshot";

export type PendingEdit = {signature:string; key:string};
export function prepareEdit(previous: PendingEdit | null, owner:string, revision:string|null,
  editor:"role"|"advanced", patch:Record<string,unknown>) {
  const signature=stableProfileSnapshot({owner,revision,editor,patch});
  const retry=previous?.signature===signature;
  const key=retry ? previous.key : crypto.randomUUID();
  return {pending:{signature,key},retry,submit:async()=>{
    try {
      const {data:result,error,status}=await supabase.rpc("confirm_profile_changes",{
        owner_id:owner,expected_revision:revision,retry_key:key,editor,patch,consent:true,
      });
      const data:unknown=result;
      if (status === 401 || status === 403 || (error && "code" in error && error.code === "42501")) {
        return {data:null,error:{denied:true,message:"Check your profile access."}};
      }
      if (error || !data || typeof data!=="object" || !("saved" in data) || !("revision" in data) || data.saved!==true || !(data.revision===null || typeof data.revision==="string")) {
        return {data:null,error:{message:error?.message==="Profile changed" || error?.message==="Conflicting retry"
          ? "Your profile was updated elsewhere. Reload before saving."
          : "Save could not be confirmed. Retry the same changes or reload."}};
      }
      return {data:{revision:data.revision},error:null};
    } catch {return {data:null,error:{message:"Retry the same changes to confirm your save."}};}
  }};
}
