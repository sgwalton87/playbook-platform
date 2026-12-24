"use client";
import {useState,useEffect,useRef,type FormEvent} from "react";
import {PlaybookPage,PlaybookHero,PlaybookCard} from "@/components/ui";
type Exact={quoteId:string;quoteVersion:number;draftDigest:string};
type QueueEntry=Exact&{requestId:string;requestedAt:string;totalCents:number};
type Detail=Exact&{status:string;requestId:string|null;draft?:Record<string,string|number>;totalCents?:number;templateDigest?:string;candidate?:Record<string,unknown>;authority?:{id:string;[key:string]:unknown};authorityDigest?:string;approvedDigest?:string};
const formatMoney=(n:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
function RecordDisplay({data}:{data:Record<string,unknown>}){return <dl>{Object.entries(data).map(([key,value])=><div key={key} style={{marginBottom:"0.7rem"}}><dt><strong>{key.replace(/_/g," ")}</strong></dt><dd style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",marginLeft:"1rem"}}>{typeof value==="object"&&value!==null?<RecordDisplay data={value as Record<string,unknown>}/>:String(value??"Unavailable")}</dd></div>)}</dl>}
export default function QuoteReview(){
 const [quoteId,setQuoteId]=useState(""),[revision,setRevision]=useState("1"),[queue,setQueue]=useState<QueueEntry[]>([]),[detail,setDetail]=useState<Detail|null>(null),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[status,setStatus]=useState("");
 const generation=useRef(0);
 const clearDetail=()=>{setDetail(null);setConfirmed(false)};
 useEffect(()=>{const clear=()=>{generation.current++;setQuoteId("");setRevision("1");setQueue([]);setDetail(null);setConfirmed(false);setBusy(false);setStatus("")};document.addEventListener("visibilitychange",clear);return()=>{generation.current++;document.removeEventListener("visibilitychange",clear)}},[]);
 async function invoke<T>(body:object):Promise<T>{const r=await fetch("/api/institutional-contracts/quotes/review",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});if(!r.ok)throw Error();return await r.json() as T}
 async function run<T>(body:object,onSuccess:(result:T)=>void,waiting:string){
  if(busy)return;const v=++generation.current;setBusy(true);setStatus(waiting);
  try{const result=await invoke<T>(body);if(generation.current===v&&!document.hidden)onSuccess(result)}
  catch{if(generation.current===v){clearDetail();setQueue([]);setStatus("Unavailable or superseded. Check current authority and reload; no approval is confirmed.")}}
  finally{if(generation.current===v)setBusy(false)}
 }
 function load(e:FormEvent){e.preventDefault();clearDetail();setQueue([]);void run<Detail>({action:"draft",quoteId,quoteVersion:Number(revision)},r=>{setDetail(r);setStatus("Exact authored draft loaded. Proposed authority references are not verification.")},"Loading exact draft…")}
 function loadQueue(){clearDetail();setQueue([]);void run<QueueEntry[]>({action:"list"},r=>{setQueue(r);setStatus(r.length?"Pending independent review requests. Open the exact revision to inspect authority.":"No eligible pending reviews.")},"Checking private review queue…")}
 function pin(d:Exact){return {quoteId:d.quoteId,quoteVersion:d.quoteVersion,draftDigest:d.draftDigest}}
 function request(){if(!detail)return;const d=detail;setConfirmed(false);void run<Detail>({action:"request",...pin(d)},r=>{setDetail({...d,...r});setStatus("Review requested. No quote approval or external action occurred.")},"Submitting exact draft for review…")}
 function inspect(row:QueueEntry){clearDetail();void run<Detail>({action:"inspect",...pin(row),requestId:row.requestId},r=>{setDetail(r);setStatus(r.status==="ready_for_independent_review"?"Review the exact fields and private authority evidence before deciding.":"Authority evidence is not ready. You may return for revision; approval is unavailable.")},"Checking independent authority evidence…")}
 function decide(action:"approve"|"return"){const d=detail;if(!d||!d.requestId)return;
  const body={action,...pin(d),requestId:d.requestId};
  if(action==="approve"&&(!confirmed||d.status!=="ready_for_independent_review"||!d.authority?.id||!d.authorityDigest||!d.approvedDigest))return;
  const payload=action==="approve"?{...body,authorityId:d.authority!.id,authorityDigest:d.authorityDigest!,approvedDigest:d.approvedDigest!}:body;
  void run<Detail>(payload,r=>{clearDetail();setQueue([]);setStatus(r.status==="approved_for_draft"? "Approved for internal counsel-draft preparation only. No signature, invitation, invoice or activation. Receipt: "+r.requestId+" · approved fingerprint "+r.approvedDigest : "Returned for a new draft revision. No approval or external action.")},"Recording exact independent decision…")
 }
 return <PlaybookPage><PlaybookHero eyebrow="Institutional commercial workspace" title="Independent quote review" subtitle="Approval for internal counsel-draft preparation only. No actual agreement, signature, invitation, invoice, or activation."/>
 <p><a href="/admin/institutional-contracts/quotes">Quote draft intake</a> · <a href="/admin/institutional-contracts">Counsel draft register</a></p>
 <PlaybookCard title="Request review of your authored quote"><form onSubmit={load}><fieldset disabled={busy}><label>Exact quote ID <input value={quoteId} required maxLength={64} onChange={e=>{setQuoteId(e.target.value);clearDetail()}}/></label><label>Revision <input type="number" min="1" max="2147483647" step="1" required value={revision} onChange={e=>{setRevision(e.target.value);clearDetail()}}/></label><button>Load my exact draft</button></fieldset></form></PlaybookCard>
 <PlaybookCard title="Independent reviewer queue"><p>Only separate authorized reviewers can list pending requests. At most 100 oldest eligible requests are shown.</p><button type="button" disabled={busy} onClick={loadQueue}>Load pending review queue</button>{queue.length>0&&<ul>{queue.map(row=><li key={row.requestId}><button type="button" disabled={busy} onClick={()=>inspect(row)}>Inspect {row.quoteId} revision {row.quoteVersion} — {formatMoney(row.totalCents)}</button></li>)}</ul>}</PlaybookCard>
 <p role="status" aria-live="polite" style={{overflowWrap:"anywhere"}}>{status}</p>
 {detail&&<PlaybookCard title={"Exact quote "+detail.quoteId+" revision "+detail.quoteVersion}><p style={{overflowWrap:"anywhere"}}>Draft fingerprint: {detail.draftDigest}</p><p style={{overflowWrap:"anywhere"}}>Template fingerprint: {detail.templateDigest}</p>{typeof detail.totalCents==="number"&&<p>Exact total: {formatMoney(detail.totalCents)}</p>}{detail.draft&&<RecordDisplay data={detail.draft}/>}
 {detail.status==="unrequested"&&<button type="button" disabled={busy} onClick={request}>Request independent review of this exact draft</button>}
 {detail.status==="review_requested"&&<p>Pending independent review. Receipt: {detail.requestId}</p>}
 {detail.status==="returned_for_revision"&&<p>Returned for revision. Save a new draft revision in quote intake.</p>}
 {detail.status==="authority_not_ready"&&<><p>Separate verified authority evidence or required merge fields are unavailable. Do not approve or send.</p><button type="button" disabled={busy} onClick={()=>decide("return")}>Return for revision</button></>}
 {detail.status==="ready_for_independent_review"&&<><h3>Exact prepared approval snapshot</h3>{detail.candidate&&<RecordDisplay data={detail.candidate}/>}<h3>Separately provisioned authority record</h3>{detail.authority&&<RecordDisplay data={detail.authority}/>}<p style={{overflowWrap:"anywhere"}}>Authority fingerprint: {detail.authorityDigest}<br/>Approved snapshot fingerprint: {detail.approvedDigest}</p><fieldset disabled={busy}><label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I independently reviewed the exact private evidence, signer and payer authority, and prepared terms. I understand this authorizes internal draft preparation only.</label><div><button type="button" disabled={!confirmed||busy} onClick={()=>decide("approve")}>Approve exact revision for counsel draft only</button><button type="button" disabled={busy} onClick={()=>decide("return")}>Return for revision</button></div></fieldset></>}
 </PlaybookCard>}
 </PlaybookPage>
}
