"use client";
import { useEffect,useRef,useState } from "react";
import { COMMUNITY_POLICY_VERSION,COMMUNITY_VETTING_MODULES } from "@/lib/trust/communityStandards";
import {readCommunityStatus} from "@/lib/trust/communityReceipt";

const endpoint = "/api/verification/community-consent";
const retryMessage = "We couldn't confirm your agreement. Check status before continuing.";

export default function CommunityVettingJourney({onAccepted}:{onAccepted:()=>void}) {
 const [step,setStep]=useState(0);const [checked,setChecked]=useState(false);const [accepted,setAccepted]=useState(false);const [busy,setBusy]=useState(true);const [error,setError]=useState("");
 const [account,setAccount] = useState("");
 const [check,setCheck] = useState(0);
 const attempt = useRef(0);
 const originalAccount = useRef("");

 useEffect(()=>{
  const ticket = ++attempt.current;
  async function load(){
   try {
    const response = await fetch(endpoint,{cache:"no-store",credentials:"same-origin"});
    const status = response.ok && readCommunityStatus(await response.json());
    if (ticket !== attempt.current) return;
    if (!status) throw new Error();
    if (originalAccount.current && originalAccount.current !== status.accountId) {
     setError("Your account changed. Reopen verification to continue.");
     return;
    }
    originalAccount.current = status.accountId;
    setAccount(status.accountId);
    setAccepted(status.accepted);
    if (status.accepted) onAccepted();
   } catch {
    if (ticket === attempt.current) setError(retryMessage);
   } finally {
    if (ticket === attempt.current) setBusy(false);
   }
  }
  void load();
  function invalidate(){attempt.current++;}
  return invalidate;
 },[check,onAccepted]);

 async function accept(){
  if (!account || !checked || busy || error || step !== COMMUNITY_VETTING_MODULES.length-1) return;
  const ticket = ++attempt.current;
  setBusy(true);
  try {
   const response = await fetch(endpoint,{
    method:"POST",cache:"no-store",credentials:"same-origin",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({accountId:account,version:COMMUNITY_POLICY_VERSION,acknowledged:true}),
   });
   const receipt = response.ok && readCommunityStatus(await response.json());
   if (ticket !== attempt.current) return;
   if (!receipt || !receipt.accepted || receipt.accountId !== account) throw new Error();
   setAccepted(true);
   onAccepted();
  } catch {
   if (ticket === attempt.current) setError(retryMessage);
  } finally {
   if (ticket === attempt.current) setBusy(false);
  }
 }
 if (error) return <section style={panel}>
  <p role="alert">{error}</p>
  <button type="button" style={{minHeight:44}} onClick={()=>{
   setBusy(true);setChecked(false);setStep(0);setAccount("");setError("");setCheck(value=>value+1);
  }}>Check status</button>
 </section>;
 if(accepted)return <section aria-label="Community standards acknowledged" style={panel}><strong>Community standards acknowledged</strong><p>Your verification begins with community trust. Approval remains subject to ongoing safety standards, role permissions and consent.</p><details><summary>Review the vetting process and community standard</summary>{COMMUNITY_VETTING_MODULES.map(module=><section key={module.title}><h3>{module.title}</h3><p>{module.body}</p></section>)}</details></section>;
 const currentModule=COMMUNITY_VETTING_MODULES[step];
 return <section aria-label="Before you submit verification documents" style={panel}>
  <p>Getting to know Playbook · Module {step+1} of {COMMUNITY_VETTING_MODULES.length}</p><h2>{currentModule.title}</h2><p>{currentModule.body}</p>
  <progress aria-label="Vetting introduction progress" max={COMMUNITY_VETTING_MODULES.length} value={step+1}/>
  {step===COMMUNITY_VETTING_MODULES.length-1&&<label style={{display:"block",margin:"16px 0"}}><input type="checkbox" disabled={busy} checked={checked} onChange={e=>setChecked(e.target.checked)}/> I understand why Playbook verifies participants and agree to the community standards, including suspension, removal and revocation of tool access for harmful conduct under the terms.</label>}
  <div style={{display:"flex",flexWrap:"wrap",gap:10,marginTop:16}}><button type="button" disabled={busy||step===0} onClick={()=>setStep(previous=>previous-1)}>Back</button>{step<COMMUNITY_VETTING_MODULES.length-1?<button type="button" disabled={busy} onClick={()=>setStep(previous=>previous+1)}>Continue</button>:<button type="button" disabled={busy||!checked||!account} onClick={()=>void accept()}>{busy?"Saving…":"Agree and continue to verification"}</button>}</div>
  <p><a href="/terms-of-service" target="_blank" rel="noopener noreferrer">Terms of Service</a> · <a href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</a></p>
 </section>;
}
const panel:React.CSSProperties={padding:20,margin:"16px 0",border:"1px solid #CBD5E1",borderRadius:16,background:"white",color:"#15243A",lineHeight:1.65};
