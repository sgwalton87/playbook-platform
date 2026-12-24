"use client";
import {useState,useEffect,useRef,type FormEvent} from "react";
import {PlaybookPage,PlaybookHero,PlaybookCard} from "@/components/ui";
type Draft={document:string;digest:string;quoteId:string;quoteVersion:number;invitation:{id:string;state:string;recipient:string};sendAllowed:false};
export default function DraftRegister(){
 const [draft,setDraft]=useState<Draft|null>(null),[status,setStatus]=useState(""),[busy,setBusy]=useState(false);
 const generation=useRef(0);
 useEffect(()=>{const clear=()=>{generation.current++;setDraft(null)};document.addEventListener("visibilitychange",clear);return()=>{generation.current++;document.removeEventListener("visibilitychange",clear)}},[]);
 async function download(){
  if(busy||!draft)return;setBusy(true);const version=++generation.current;
  try{const r=await fetch("/api/institutional-contracts/pdf",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({quoteId:draft.quoteId,quoteVersion:draft.quoteVersion,draftId:draft.invitation.id,digest:draft.digest})});
   if(!r.ok||r.headers.get("content-type")!=="application/pdf")throw Error();const blob=await r.blob();
   if(!document.hidden&&version===generation.current){const uri=URL.createObjectURL(blob);try{const a=document.createElement("a");a.href=uri;a.download="institutional-draft.pdf";a.click();setStatus("Internal draft downloaded. Nothing sent.");}finally{setTimeout(()=>URL.revokeObjectURL(uri),1000)}}
  }catch{if(version===generation.current){setDraft(null);setStatus("PDF unavailable. Reload the approved quote and verify current access.");}}finally{setBusy(false)}
 }
 async function prepare(e:FormEvent<HTMLFormElement>){
  e.preventDefault();if(busy)return;setDraft(null);setBusy(true);setStatus("Checking approved quote and signer…");
  const f=new FormData(e.currentTarget),version=++generation.current;
  try{const r=await fetch("/api/institutional-contracts",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({quoteId:f.get("quoteId"),quoteVersion:Number(f.get("quoteVersion"))})});
   if(!r.ok)throw Error();const d=await r.json() as Draft;
   if(!document.hidden&&generation.current===version)setDraft(d);setStatus("Draft only. Counsel review required; nothing sent.");
  }catch{setStatus("Unavailable. Confirm quote revision and authorized access.");}finally{setBusy(false)}
 }
 return <PlaybookPage><PlaybookHero eyebrow="Institutional commercial workspace" title="Contract review" subtitle="Internal draft only. No signing, emailing, invoicing or activation."/><p><a href="/admin/institutional-contracts/quotes">Open internal quote draft intake</a></p><PlaybookCard title="Prepare approved quote revision"><form onSubmit={prepare}><fieldset disabled={busy}><label>Quote ID <input name="quoteId" required maxLength={160}/></label><label>Quote revision <input name="quoteVersion" type="number" min="1" step="1" required/></label><button>Prepare draft</button></fieldset></form><p role="status">{status}</p></PlaybookCard>{draft&&<PlaybookCard title="Counsel review packet"><p>{draft.quoteId} revision {draft.quoteVersion} · signer invitation draft only: {draft.invitation.recipient}</p><p>Document fingerprint: {draft.digest}</p><button type="button" disabled={busy} onClick={()=>void download()}>Download internal draft PDF</button><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{draft.document}</pre></PlaybookCard>}</PlaybookPage>
}
