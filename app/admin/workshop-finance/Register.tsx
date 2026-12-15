"use client";
import {useEffect,useState,type FormEvent} from "react";
import {PlaybookPage,PlaybookHero,PlaybookCard} from "@/components/ui";
import {usd} from "@/lib/workshop-finance/pricing.mjs";
import styles from "./register.module.css";

type Booking={
 id:string;title:string;day:string;quantity:number;state:string;kind:string;unit_cents:number;total_cents:number;
 signed_ref:string;po_ref:string;invoice:string;paid_cents:number|null;scheduled_cents:number;completed_at:string;last_sync:string;sync_hold:boolean;
 customer:string;issue_day:string;due_day:string;decided_at:string;offered_at:string;
 mail:{event:string;state:string}[];payments:{payment_id:string;cents:number;paid_day:string}[]|null;
};
type Partner={id:string;name:string;email:string;enabled:boolean;bookings:Booking[]|null;notes:{id:string;created_at:string;author:string;body:string}[]|null};
type RegisterData={partners:Partner[];mail:boolean;probe:boolean;read:boolean;write:boolean};
async function request(body:object){
 const response=await fetch("/api/workshop-finance",{method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
 if(!response.ok)throw Error();
 return response.json()
}
const time=(v:string)=>new Date(v).toLocaleString();
export default function Register(){
 const [data,setData]=useState<RegisterData|null>(null),[selected,select]=useState("");
 const [busy,setBusy]=useState(false),[notice,show]=useState("Checking account access…");
 useEffect(()=>{
  let version=0;
  function refresh(){
   const current=++version;
   if(document.hidden){setData(null);return}
   request({action:"list"}).then(x=>{if(current===version){setData(x);show("")}})
    .catch(()=>{if(current===version){setData(null);show("Sign in with an authorized finance account to continue.")}})
  }
  refresh();document.addEventListener("visibilitychange",refresh);
  return ()=>{version++;document.removeEventListener("visibilitychange",refresh)}
 },[]);
 async function act(action:string,fields:object={},form?:HTMLFormElement){
  if(busy)return;
  setBusy(true);show("Checking…");
  try{
   const result=await request({...fields,action});
   const fresh=await request({action:"list"});
   if(!document.hidden)setData(fresh);
   form?.reset();
   if(action==="check-bill"){
    if(!result.organizationMatched||!result.invoiceRead||!result.checkedAt)throw Error();
    show("BILL confirmed Playbook Series Inc. and invoice access at "+time(result.checkedAt)+". No invoices were saved or changed.");
    return;
   }
   show(result.mail?"Email status · "+result.mail:"Register updated.");
  }catch{
   show("Action unconfirmed. Check the latest status before trying again.");
   try{const fresh=await request({action:"list"});setData(document.hidden?null:fresh)}catch{setData(null)}
  }finally{setBusy(false)}
 }
 function submit(action:string,meta:object={}){
  return (e:FormEvent<HTMLFormElement>)=>{
   e.preventDefault();
   const form=e.currentTarget,values=Object.fromEntries(new FormData(form));
   void act(action,{...values,...meta,...(values.quantity?{quantity:Number(values.quantity)}:{})},form)
  }
 }
 const row=data?.partners.find(x=>x.id===selected)??data?.partners[0];
 const meta={partner:row?.id};
 return <PlaybookPage>
  <PlaybookHero eyebrow="Playbook Series Inc." title="Workshop accounts" subtitle="See what a partner proposed, what both parties signed and what BILL has applied to the invoice."/>
  <p role="status">{notice}</p>
  {data&&<fieldset disabled={busy} className={styles.register}>
   <PlaybookCard title="Partners">
    <p>Email {data.mail?"enabled":"on hold"} · BILL reads {data.read?"enabled":"off"} · Invoice creation {data.write?"enabled":"off"}</p>
    {data.probe&&<button type="button" onClick={()=>{
     if(confirm("Verify Playbook Series Inc. and read up to one invoice from BILL? No invoice details will be saved."))void act("check-bill")
    }}>Check BILL connection</button>}
    <p>Refresh each invoice to read BILL. Payment amounts reflect invoice allocations. Verify bank deposits separately.</p>
    <details><summary>Add a partner</summary><form onSubmit={submit("partner")}>
     <label>Legal organization name<input name="name" maxLength={180} required/></label>
     <label>Authorized workshop contact<input type="email" name="email" required/></label>
     <label><input type="checkbox" name="confirmed" required/> I verified this contact and permission to communicate.</label>
     <button>Add partner</button>
    </form></details>
    {row&&<label>Review account<select value={row.id} onChange={e=>select(e.target.value)}>{data.partners.map(p=><option key={p.id} value={p.id}>{p.name} · {p.email}</option>)}</select></label>}
    <button type="button" onClick={()=>act("list")}>Refresh register</button>
   </PlaybookCard>
   {row&&<div key={row.id}>
    <PlaybookCard title={row.name}>
     <p>{row.email}</p>
     {row.enabled?<><details><summary>Invite this partner</summary><form onSubmit={submit("invite",meta)}>
      <label>Workshop title<input name="title" required maxLength={180}/></label>
      <label>First date<input name="day" type="date" required/></label>
      <label>Sessions<input name="quantity" type="number" min="1" required/></label>
      <label><input name="confirmed" type="checkbox" required/> Contact permission and workshop details are current.</label>
      <button>{data.mail?"Send invitation":"Queue invitation"}</button>
     </form></details>
     <button type="button" onClick={()=>{if(confirm("Stop outreach and invalidate all open links for this partner?"))void act("suppress",meta)}}>Stop outreach</button></>:<p>Outreach stopped</p>}
     <form onSubmit={submit("note",meta)}>
      <label>Staff handoff · Include the next action and owner<textarea name="body" maxLength={2000} required/></label>
      <button>Save internal note</button>
     </form>
     {row.notes?.map(n=><article key={n.id}><small>{time(n.created_at)} · Staff {n.author}</small><p>{n.body}</p></article>)}
    </PlaybookCard>
    {row.bookings?.map(b=>{
     const ref={id:b.id,total:b.total_cents};
     return <PlaybookCard key={b.id} title={b.title}>
      <p>{b.day} · {b.quantity} session(s) · <strong>{b.state}</strong></p>
      {b.total_cents!=null&&<p>{b.kind==="rate"?usd(b.unit_cents)+" per session":"Series honorarium"} · Total {usd(b.total_cents)} · Offered {time(b.offered_at)}</p>}
      {b.decided_at&&<p>Decision recorded {time(b.decided_at)}</p>}
      {b.state==="pending"&&["approved","declined"].map(choice=><button key={choice} type="button" onClick={()=>{if(confirm("Mark this "+usd(b.total_cents)+" offer "+choice+" and queue the decision email?"))void act(choice,ref)}}>{choice==="approved"?"Approve":"Decline"}</button>)}
      {b.state==="approved"&&<form onSubmit={submit("sign",ref)}>
       <label>Signed agreement and revision<input name="agreement" required/></label>
       <label>Purchase order or approved exemption reference<input name="po" required/></label>
       <label>Verified BILL customer ID<input name="customer" pattern="0cu[a-zA-Z0-9]+" required/></label>
       <label>Invoice date<input name="issued" type="date" required/></label>
       <label>Due date<input name="due" type="date" required/></label>
       <label><input type="checkbox" name="confirmed" required/> I verified the signed scope, authority, untaxed USD total of {usd(b.total_cents)}, dates, payer and purchase order.</label>
       <button>Record signed terms</button>
      </form>}
      {b.signed_ref&&<>
       <p>Agreement {b.signed_ref} · PO {b.po_ref} · {b.customer} · Invoice {b.issue_day} · Due {b.due_day}</p>
       {b.completed_at?<p>Completed {time(b.completed_at)}</p>:<button type="button" onClick={()=>{if(confirm("Confirm all sessions took place and queue a thank-you?"))void act("complete",ref)}}>Confirm completion</button>}
      </>}
      {b.state==="signed"&&<button disabled={!data.read||!data.write} onClick={()=>{if(confirm("Create one real BILL invoice for "+usd(b.total_cents)+" without sending it?"))void act("issue",ref)}}>Create unsent BILL invoice</button>}
      {b.sync_hold&&<p role="alert">Reconciliation required. Amounts below may be stale.</p>}
      {b.state==="issuing"&&<form onSubmit={submit("sync",ref)}>
       <p>Check BILL for PB-{b.id} before taking further action. Creation cannot be repeated.</p>
       <label>Existing invoice ID<input required name="invoice" pattern="00e[a-zA-Z0-9]+"/></label><button disabled={!data.read}>Verify against signed terms</button>
      </form>}
      {b.invoice&&b.paid_cents!==null&&<>
       <p>BILL {b.invoice} · Last checked {time(b.last_sync)}</p>
       <p>Applied {usd(b.paid_cents)} · Balance {usd(b.total_cents-b.paid_cents)}</p>
       {b.scheduled_cents>0&&<p>Pending clearance {usd(b.scheduled_cents)} · BILL amount due {usd(b.total_cents-b.paid_cents-b.scheduled_cents)}. The balance includes pending funds.</p>}
       {b.payments?.map(p=><p key={p.payment_id}>{p.paid_day} · {p.payment_id} · {usd(p.cents)}</p>)}
       <button disabled={!data.read} onClick={()=>act("sync",ref)}>Refresh from BILL</button>
      </>}
      {b.mail.map(m=><div key={m.event}>Email · {m.event} · {m.state}
       {m.state==="queued"&&row.enabled&&data.mail&&<button onClick={()=>act("send",{id:b.id,event:m.event})}>Send queued email</button>}
      </div>)}
     </PlaybookCard>
    })}
   </div>}
  </fieldset>}
 </PlaybookPage>
}
