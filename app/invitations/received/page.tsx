"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { boundedSetup } from "@/lib/onboarding/finishOutcome";
import { PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";

type Pending = { id:string; token:string; scholarName:string | null; relationship:string };
type Inbox = { role:PlaybookRole; invitations:Pending[]; more:boolean };
const button = { minHeight:44, padding:"12px 16px", borderRadius:10, color:"white", fontWeight:800,
  background:"#B94008", border:0, display:"inline-block", textDecoration:"none" };
const codePattern=/^[A-Z0-9_-]{12}$/;

function isPending(value:unknown): value is Pending {
  const item=value as Partial<Pending> | null;
  return !!item && typeof item.id==="string" && !!item.id &&
    typeof item.token==="string" && /^[A-Za-z0-9_-]+$/.test(item.token) &&
    typeof item.relationship==="string" && !!item.relationship &&
    (item.scholarName===null || typeof item.scholarName==="string");
}

async function readInbox(signal:AbortSignal,offset:number):Promise<Inbox> {
  const response=await fetch("/api/invitations/received?offset="+offset,{cache:"no-store",signal});
  const data=await response.json();
  if (!response.ok || typeof data?.role!=="string" || !Object.hasOwn(PLAYBOOK_ROLES,data.role) ||
      typeof data.more!=="boolean" || !Array.isArray(data.invitations) || !data.invitations.every(isPending))
    throw new Error();
  return data;
}

function InvitationCode(){
  const router=useRouter();
  const [code,setCode]=useState("");
  const [error,setError]=useState("");
  const [resolving,setResolving]=useState(false);
  const current=useRef<AbortController | null>(null);
  useEffect(()=>()=>{current.current?.abort();current.current=null;},[]);

  async function resolveCode(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(current.current || !codePattern.test(code)) return;
    const request=new AbortController();
    current.current=request;
    setResolving(true);
    setError("");
    try {
      const url=await boundedSetup(request,async signal=>{
        const response=await fetch("/api/invitations/code",{method:"POST",headers:{"Content-Type":"application/json"},
          body:JSON.stringify({code}),signal,cache:"no-store"});
        const data=await response.json();
        if(!response.ok || typeof data?.url!=="string" || !/^\/invite\/[A-Za-z0-9_-]+$/.test(data.url))
          throw new Error();
        return data.url;
      });
      if(current.current===request) router.push(url);
    } catch {
      if(current.current===request) setError("We couldn’t confirm this invitation. Check the code and the email you signed in with.");
    } finally {
      if(current.current===request){ current.current=null; setResolving(false); }
    }
  }
  return <form onSubmit={resolveCode} style={{background:"#edf3fb",borderRadius:14,padding:18,margin:"18px 0"}}>
    <label htmlFor="invite-code" style={{fontWeight:800}}>Have an invitation code?</label>
    <p id="code-help">Enter all 12 characters, including any dashes or underscores.</p>
    <input id="invite-code" aria-describedby="code-help" value={code} disabled={resolving}
      onChange={e=>{setCode(e.target.value.trim().toUpperCase());setError("");}}
      autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="INVITE CODE"
      style={{boxSizing:"border-box",width:"100%",fontSize:18,padding:12,borderRadius:10,border:"1px solid #64748b"}} />
    <button type="submit" disabled={resolving||!codePattern.test(code)} style={{...button,marginTop:12}}>
      {resolving?"Verifying…":"Find my invitation"}
    </button>
    {code && !codePattern.test(code) && <p role="status">Use 12 letters, numbers, dashes or underscores.</p>}
    {error && <p role="alert">{error}</p>}
  </form>;
}

export default function ReceivedInvitationsPage(){
  const [page,setPage]=useState({offset:0});
  const [inbox,setInbox]=useState<Inbox | null>(null);
  const [failed,setFailed]=useState(false);
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{
    const request=new AbortController();
    let active=true;
    boundedSetup(request,signal=>readInbox(signal,page.offset)).then(
      data=>{if(active)setInbox(data);},
      ()=>{if(active)setFailed(true);}
    );
    return ()=>{active=false;request.abort();};
  },[page]);

  function check(offset:number){
    setInbox(null);
    setFailed(false);
    setPage({offset});
    heading.current?.focus();
  }
  const home=inbox && PLAYBOOK_ROLES[inbox.role];
  return <main style={{minHeight:"100vh",padding:"24px 16px 64px",background:"#f4f7fc",color:"#10233d",overflowWrap:"anywhere"}}>
    <section style={{maxWidth:720,margin:"auto",padding:"clamp(12px,4vw,24px)",borderRadius:20,background:"white"}}>
      <p style={{textTransform:"uppercase",color:"#B94008",fontWeight:800}}>Your Support Network</p>
      <h1>Invitations waiting for me</h1>
      <p>Use the invited email or the account selected in the recruiting directory. Reviewing an invitation does not grant access to a scholar’s records.</p>
      <InvitationCode/>
      <h2 tabIndex={-1} ref={heading}>Pending invitations</h2>
      {failed ? <div>
        <p role="alert">We couldn’t check your invitations. Check your account and try again.</p>
        <button type="button" style={button} onClick={()=>check(page.offset)}>Check again</button>
      </div> : !inbox ? <p role="status">Checking invitations…</p> : <>
        <p role="status">{inbox.invitations.length ? "Page "+(1+page.offset/30) :
          page.offset || inbox.more ? "No matching invitations on this page." : "No pending invitations for this signed-in email."}</p>
        {inbox.invitations.map(item=><article key={item.id} style={{padding:16,border:"1px solid #d8e1ec",borderRadius:14,marginBlock:14}}>
          <h3>Invitation from {item.scholarName||"a scholar"}</h3>
          <p>Proposed relationship: {item.relationship.replaceAll("_"," ")}</p>
          <Link prefetch={false} href={`/invite/${encodeURIComponent(item.token)}`} style={button}>Review invitation →</Link>
        </article>)}
        <div style={{display:"flex",flexWrap:"wrap",gap:12}}>
          {page.offset>0 && <button type="button" style={button} onClick={()=>check(page.offset-30)}>Newer invitations</button>}
          {inbox.more && <button type="button" style={button} onClick={()=>check(page.offset+30)}>Older invitations</button>}
        </div>
      </>}
      <p style={{marginTop:24}}>{home ? <Link href={home.osRoute}>Back to {home.osLabel}</Link> :
        <Link href="/start">Check my account</Link>}</p>
    </section>
  </main>;
}
