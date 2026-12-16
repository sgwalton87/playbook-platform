"use client";
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const BUCKET = "community-verification-evidence";
type Entry = { name: string };
export default function CommunityPartnerEvidenceUpload({onEvidenceChange, correction=false, disabled=false}:{onEvidenceChange:(available:boolean)=>void; correction?:boolean; disabled?:boolean}) {
 const [files,setFiles]=useState<Entry[]>([]);
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState("");
 const refresh=useCallback(async()=>{
  const {data,error}=await supabase.rpc("get_own_community_verification_documents");
  if(error){setNotice("Could not verify saved documents. Submission remains disabled.");onEvidenceChange(false);return false;}
  const list=(data ?? []) as Entry[];
  setFiles(list);onEvidenceChange(list.length>0);return list.length>0;
 },[onEvidenceChange]);
 useEffect(()=>{
  if(window.location.hash==="#organization-documents"){
   document.getElementById("organization-documents")?.scrollIntoView({block:"start"});
  }
 },[]);
 useEffect(()=>{const t=setTimeout(()=>void refresh(),0);return()=>clearTimeout(t)},[refresh]);
 async function upload(file?:File){
  if(!file)return;
  if(!file.size || file.size>5*1024*1024 || !["application/pdf","image/png","image/jpeg","image/webp"].includes(file.type)){setNotice("Choose a PDF, PNG, JPEG or WebP file no larger than 5 MB.");return;}
  setBusy(true);onEvidenceChange(false);setNotice("");
  try{
   const {data:{user}}=await supabase.auth.getUser();if(!user)throw Error("Sign in required.");
   const ext=file.type==="application/pdf"?"pdf":file.type==="image/png"?"png":file.type==="image/webp"?"webp":"jpg";
   const res=await supabase.storage.from(BUCKET).upload(`${user.id}/organization-${crypto.randomUUID()}.${ext}`,file,{contentType:file.type,upsert:false});
   if(res.error)throw Error(res.error.message);
   if(await refresh())setNotice(correction ? "Document uploaded. Select Submit for another review below." : "Document uploaded and saved privately.");else setNotice("We could not confirm your document. Refresh before trying again.");
  }catch{setNotice("Upload could not finish. Check your connection and try again.");}
  finally{setBusy(false);}
 }
 return <section id="organization-documents" aria-label="Community Partner business documents" style={{scrollMarginTop:120, padding:16,overflowWrap:"anywhere",background:"#FFFFFF",border:"1px solid #CBD5E1",borderRadius:18,color:"#172439",marginBlock:18}}>
  <h2 style={{marginTop:0}}>Upload verification documents</h2>
  <p>{correction ? "Add a new document after your last review." : "Add at least one official document."} Use organization letterhead, registration evidence or another official document.</p>
  <p>PDF, PNG, JPEG or WebP · Up to 5 MB per file. Choose one file at a time. Upload starts when you select it.</p>
  <label style={{display:"block",fontWeight:700}}>Choose a supporting document
  <input type="file" aria-label="Upload Community Partner verification evidence" accept=".pdf,.png,.jpg,.jpeg,.webp" disabled={busy || disabled} style={{display:"block",maxWidth:"100%",marginTop:8}} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";void upload(file);}}/></label>
  {busy && <p role="status">Uploading document…</p>}
  {files.length>0?<p role="status">{files.length} {files.length===1?"document":"documents"} saved privately.</p>:<p>No documents have been uploaded.</p>}
  {notice&&<p role="status">{notice}</p>}
  <small>Documents must be reviewed by an authorized Playbook verification reviewer. Review contact: onboarding@playbookseriesinc.org.</small>
 </section>;
}
