"use client";
import {useCallback,useEffect,useRef,useState,type FormEvent,type ReactNode,type CSSProperties} from "react";
import {useSearchParams} from "next/navigation";
import Link from "next/link";
import Image from "next/image";

type Surface="request"|"contributor"|"staff";
type Row=Record<string,unknown>;
type List={entries:Row[];next:string|null};
type Data={staff:boolean;requests?:List;revisions?:List;permissions?:List};
type Submit=(event:FormEvent<HTMLFormElement>)=>void;
const paths={request:"/request-center/account",contributor:"/request-center/contributor",staff:"/admin/correspondence"};
const labels:Record<string,string>={contributor:"Contributor interest",institution:"School & team request",referral:"Contributor referral"};
const roles=["professional athlete","international athlete","college athlete","coach","scout","mentor","school administrator","educator","counselor","community partner","parent / guardian","other"];
const editions=["Volume I","Future volume","Either"];
const organizations=["School","District","Athletic team","AAU program","College","Community organization","Other"];
const scopes=["text-publication","photo-publication","future-reuse","marketing"];
const transitions:Record<string,string[]>={received:["in_review","closed"],in_review:["changes_requested","editorial_reviewed","permissions_pending","closed"],changes_requested:["in_review","closed"],editorial_reviewed:["changes_requested","permissions_pending","closed"],permissions_pending:["changes_requested","closed"]};
const paper:CSSProperties={background:"#fff",border:"1px solid #e7dccd",borderRadius:16,padding:20,marginBottom:16,minWidth:0,color:"#203047"};
const button:CSSProperties={display:"inline-block",background:"#c2410c",color:"#fff",padding:"11px 16px",borderRadius:9,border:0,fontWeight:750,textDecoration:"none",margin:"4px 8px 4px 0",cursor:"pointer"};
const field:CSSProperties={display:"block",width:"100%",padding:10,border:"1px solid #9eacbb",borderRadius:8,background:"#fff",color:"#071a35",marginTop:5,boxSizing:"border-box"};
function text(r:Row,k:string){return String(r[k]??"")}
function status(r:Row){return text(r,"status").replaceAll("_"," ")}
function Card({children}:{children:ReactNode}){return <section style={paper}>{children}</section>}
function Input({name,label,max=150,required=true,value=""}:{name:string;label:string;max?:number;required?:boolean;value?:string}){return <label style={{display:"block",margin:"12px 0"}}>{label}<input name={name} required={required} maxLength={max} defaultValue={value} style={field}/></label>}
function Area({name,label,max,required=false,value=""}:{name:string;label:string;max:number;required?:boolean;value?:string}){return <label style={{display:"block",margin:"12px 0"}}>{label}<textarea name={name} required={required} maxLength={max} defaultValue={value} rows={name==="letter"?12:4} style={field}/></label>}
function Select({name,label,options}:{name:string;label:string;options:string[]}){return <label style={{display:"block",margin:"12px 0"}}>{label}<select name={name} required style={field} defaultValue=""><option value="" disabled>Choose one</option>{options.map(v=><option value={v} key={v}>{v.replaceAll("_"," ")}</option>)}</select></label>}
function Check({name,children,required=true}:{name:string;children:ReactNode;required?:boolean}){return <label style={{display:"flex",alignItems:"start",gap:10,margin:"14px 0"}}><input type="checkbox" name={name} value="yes" required={required}/><span>{children}</span></label>}
function Hidden({name,value}:{name:string;value:string}){return <input type="hidden" name={name} value={value}/>}
function Docs({kind}:{kind:string}){return <Card><h2>Public information guides</h2>{(kind==="institution"?[["program","School & Team Program Overview"],["registration","App Registration & Access Guide"]]:[["contributor","Contributor Guidelines"]]).map(([id,title])=><p key={id}><Link style={button} href={"/request-center/document/"+id}>{title} (PDF)</Link></p>)}<p>No email client is needed.</p>{kind==="institution"&&<Link href="/login?mode=signup" style={button}>Register on The Playbook Platform</Link>}</Card>}
function Header({surface,staff}:{surface:Surface;staff:boolean}){return <header style={{background:"#071a35",color:"#fff",borderBottom:"3px solid #e4ba67",padding:"16px 20px",display:"flex",flexWrap:"wrap",alignItems:"center",gap:18}}><div style={{display:"flex",alignItems:"center",gap:12}}><span style={{background:"#fff",padding:"6px 6px 10px",border:"1px solid #e4ba67",borderRadius:10,display:"block"}}><Image unoptimized src="/brand/playbook-logo.png" alt="The Playbook — RUN IT!" width={54} height={81} style={{display:"block",objectFit:"contain"}}/></span><span><b>THE PLAYBOOK</b><br/><small style={{color:"#e4ba67"}}>MORE THAN A GAME.</small></span></div><nav aria-label="Correspondence navigation" style={{display:"flex",flexWrap:"wrap",gap:12}}><Link href="/request-center/account" style={{color:"#fff"}}>Requests</Link><Link href="/request-center/contributor" style={{color:"#fff"}}>Contributor workspace</Link>{(staff||surface==="staff")&&<Link href="/admin/correspondence" style={{color:"#fff"}}>Staff queue</Link>}<Link href="/request-center" style={{color:"#fff"}}>Public guides</Link></nav></header>}
function Pager({list,label,param,path,query}:{list:List;label:string;param:string;path:string;query:string}){const q=new URLSearchParams(query);const prev=q.has(param);const url=(cursor:string|null)=>{const next=new URLSearchParams(query);if(cursor)next.set(param,cursor);else next.delete(param);return path+(next.size?"?"+next.toString():"")};return <div style={{margin:"10px 0 16px"}}><p>{list.entries.length} records on this page</p>{prev&&<Link href={url(null)} style={button}>Newest {label}</Link>}{list.next&&<Link href={url(list.next)} style={button}>Older {label}</Link>}</div>}
function RequestForm({kind,submit,busy}:{kind:string;submit:Submit;busy:boolean}){return <Card><h2>{labels[kind]}</h2>{kind==="contributor"&&<p><Link href="/request-center/contributor" style={button}>Submit your letter</Link></p>}<form onSubmit={submit}><fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}><Hidden name="kind" value={kind}/><Input name="name" label="Your name" max={100}/>{kind==="contributor"&&<><Select name="role" label="Athletic or professional background" options={roles}/><Select name="edition" label="Edition" options={editions}/></>}{kind==="institution"&&<><Input name="organization" label="School, team or organization"/><Select name="organizationKind" label="Organization type" options={organizations}/><Select name="role" label="Your actual role" options={roles}/><Area name="note" label="Request context (optional)" max={1000}/></>}{kind==="referral"&&<><Input name="referralName" label="Recommended contributor's name" max={100}/><Input name="referralRole" label="Athletic or professional background" max={100}/><Area name="note" label="Public professional context or introduction plan" max={1000}/><Check name="referralPermission">I have permission to share this person’s name and professional context. I will not submit private contact details.</Check></>}<Check name="adult">I am 18 or older and authorized to submit this request.</Check><Check name="requested">I agree that Playbook may record and review this request. This grants no publication or student access rights.</Check><button style={button}>Record request</button></fieldset></form></Card>}
function RevisionForm({submit,busy}:{submit:Submit;busy:boolean}){return <Card><h2>Submit your letter</h2><p>Suggested length: 500–1,000 words. Each submission creates an exact revision for private editorial review.</p><form onSubmit={submit}><fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}><Hidden name="action" value="submit"/><Select name="edition" label="Edition" options={editions}/><Input name="name" label="Preferred credited name" max={100}/><Input name="title" label="Letter title" max={160}/><Area name="letter" label="Your letter" max={20000} required/><Area name="bio" label="Career background (optional)" max={1500}/><Area name="photoNotes" label="Archival photo captions and rights-holder details (optional)" max={2500}/><p>Photo descriptions only. Do not include private file links or another person’s contact details.</p><Check name="photoReview" required={false}>I authorize private review of these photo details, not publication.</Check><Check name="adult">I am 18 or older.</Check><Check name="author">I am submitting my own work for private editorial review, not granting publication rights.</Check><button style={button}>Submit revision</button></fieldset></form></Card>}
function Review({row,type,submit,busy}:{row:Row;type:"request"|"revision";submit:Submit;busy:boolean}){const current=text(row,"status");const options=(transitions[current]??[]).filter(v=>type!=="revision"||v!=="permissions_pending");if(!options.length)return null;return <form onSubmit={submit}><fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}><Hidden name="type" value={type}/><Hidden name="id" value={text(row,"id")}/><Hidden name="expectedStatus" value={current}/><Select name="status" label="Next review status" options={options}/>{type==="request"&&<Input name="contactRef" label="Existing verified contact reference (optional)" max={160} required={false} value={text(row,"contactRef")}/>}<Area name="note" label={type==="request"?"Private staff note":"Editorial feedback visible to author"} max={1000} value={text(row,"staffNote")}/><button style={button}>Record review</button></fieldset></form>}
function PermissionRequest({row,submit,busy}:{row:Row;submit:Submit;busy:boolean}){if(text(row,"status")!=="permissions_pending"||text(row,"authorDecision")!=="approve-text")return null;return <details><summary>Request separate permission</summary><form onSubmit={submit}><fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}><Hidden name="type" value="permission"/><Hidden name="id" value={text(row,"id")}/><Select name="scope" label="Permission scope" options={scopes}/><Input name="termsVersion" label="Approved agreement version" max={100}/><Area name="termsText" label="Exact reviewed agreement" max={12000} required/><Input name="assetReference" label="Exact asset / rights-holder reference (required for photos)" max={500} required={false}/><Input name="reviewReference" label="Editorial/legal review reference" max={200}/><Check name="termsReviewed">I confirm the exact terms and asset references have been reviewed and approved for presentation.</Check><button style={button}>Request decision</button></fieldset></form></details>}
function AuthorDecision({row,submit,busy}:{row:Row;submit:Submit;busy:boolean}){const current=text(row,"status");if(["closed","withdrawn"].includes(current))return null;return <form onSubmit={submit}><fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}><Hidden name="revisionId" value={text(row,"id")}/><Hidden name="hash" value={text(row,"contentHash")}/><Check name="decisionConfirmed">I have reviewed this exact revision. Approval is not a publication license.</Check>{current==="editorial_reviewed"&&<button name="action" value="approve-text" style={button}>Approve exact text</button>}<button name="action" value="request-changes" style={button}>Request changes</button><button name="action" value="withdraw" style={button}>Withdraw</button></fieldset></form>}
function PermissionCard({row,staff,submit,busy}:{row:Row;staff:boolean;submit:Submit;busy:boolean}){const decision=text(row,"decision");return <Card><h3>{text(row,"scope")}</h3><p>Decision: {decision} · Agreement {text(row,"termsVersion")}</p><p>Revision: {text(row,"revisionId")}</p>{text(row,"assetReference")&&<p>Asset: {text(row,"assetReference")}</p>}<details><summary>Read exact proposed agreement</summary><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{text(row,"termsText")}</p><p style={{overflowWrap:"anywhere"}}>Terms fingerprint: {text(row,"termsHash")}</p></details>{!staff&&["pending","accept"].includes(decision)&&<form onSubmit={submit}><fieldset disabled={busy} style={{border:0,padding:0,margin:0,minWidth:0}}><Hidden name="action" value="permission-decision"/><Hidden name="permissionId" value={text(row,"id")}/><Hidden name="termsHash" value={text(row,"termsHash")}/><Check name="termsConfirmed">I have read these exact terms and understand that editorial and rights-holder verification are separate.</Check>{decision==="pending"?<><button name="decision" value="accept" style={button}>Accept exact terms</button><button name="decision" value="decline" style={button}>Decline</button></>:<button name="decision" value="withdraw-request" style={button}>Request withdrawal review</button>}</fieldset></form>}<p>Nothing is published automatically.</p></Card>}
export default function Correspondence({surface}:{surface:Surface}){
 const params=useSearchParams();
 const query=params.toString();
 const kind=Object.hasOwn(labels,params.get("kind")??"")?params.get("kind")!:"contributor";
 const [data,setData]=useState<Data|null>(null),[busy,setBusy]=useState(false),[notice,setNotice]=useState(""),[error,setError]=useState("");
 const active=useRef<AbortController|null>(null);
 const url="/api/book-correspondence/"+surface+(query?"?"+query:"");
 const load=useCallback(async()=>{
  active.current?.abort();const c=new AbortController();active.current=c;
  try{
   const res=await fetch(url,{headers:{"x-playbook-correspondence":"1"},cache:"no-store",signal:c.signal});
   const body=await res.json();
   if(c.signal.aborted)return;
   if(!res.ok)throw Error(typeof body.error==="string"?body.error:"Unable to load.");
   setData(body as Data);setError("");
  }catch(e){if(!c.signal.aborted){setData(null);setError(e instanceof Error?e.message:"Unable to load.");}}
 },[url]);
 useEffect(()=>{
  active.current?.abort();
  const c=new AbortController();active.current=c;
  // Load asynchronously only after the existing SessionGuard mounts this page.
  void fetch(url,{headers:{"x-playbook-correspondence":"1"},cache:"no-store",signal:c.signal})
   .then(async res=>{
    const body=await res.json();
    if(c.signal.aborted)return;
    if(!res.ok)throw Error(typeof body.error==="string"?body.error:"Unable to load.");
    setData(body as Data);setError("");
   }).catch(e=>{
    if(!c.signal.aborted){setData(null);setError(e instanceof Error?e.message:"Unable to load.");}
   });
  return ()=>{c.abort();active.current?.abort();};
 },[url]);
 async function submit(event:FormEvent<HTMLFormElement>){
  event.preventDefault();if(busy)return;
  const form=event.currentTarget;
  const input=new FormData(form);
  const sender=(event.nativeEvent as SubmitEvent).submitter;
  if(sender instanceof HTMLButtonElement&&sender.name)input.append(sender.name,sender.value);
  const body=new URLSearchParams();
  for(const [key,value] of input){if(typeof value!=="string")return;body.append(key,value);}
  active.current?.abort();const c=new AbortController();active.current=c;setBusy(true);setNotice("");setError("");
  try{
   const res=await fetch(url,{method:"POST",headers:{"x-playbook-correspondence":"1"},body,cache:"no-store",signal:c.signal});
   const answer=await res.json();
   if(c.signal.aborted)return;
   if(!res.ok||answer.ok!==true)throw Error(typeof answer.error==="string"?answer.error:"Unable to confirm the action.");
   setNotice("Action recorded."+(typeof answer.receipt?.id==="string"?" Reference: "+answer.receipt.id:"")+" No correspondence email was sent.");
   if(form.isConnected)form.reset();
   await load();
  }catch(e){if(!c.signal.aborted)setError(e instanceof Error?e.message:"Unable to confirm the action.");}
  finally{setBusy(false);}
 }
 const staff=surface==="staff";
 return <div style={{minHeight:"100vh",background:"#fffaf4",color:"#203047"}}>
  <Header surface={surface} staff={data?.staff??false}/>
  <main style={{maxWidth:1120,margin:"auto",padding:"26px 18px 60px"}}>
   <h1 style={{color:"#071a35"}}>{surface==="request"?"Make your next play":surface==="staff"?"Staff correspondence queue":"Your story. Your account."}</h1>
   {error&&<p role="alert" style={paper}>{error} <button onClick={()=>void load()} style={button}>Refresh</button></p>}
   {notice&&<p role="status" style={paper}>{notice}</p>}
   {!data&&!error&&<p role="status">Loading your secure Playbook correspondence…</p>}
   {data&&<>
    {surface==="request"&&<><nav aria-label="Request types">{Object.entries(labels).map(([k,v])=><Link style={button} key={k} href={paths.request+"?kind="+k} aria-current={kind===k?"page":undefined}>{v}</Link>)}</nav><RequestForm key={kind} kind={kind} submit={submit} busy={busy}/><Docs kind={kind}/></>}
    {surface==="contributor"&&<><RevisionForm submit={submit} busy={busy}/><Docs kind="contributor"/></>}
    {data.requests&&<section><h2>{staff?"Incoming requests":"My requests"}</h2><Pager list={data.requests} label="requests" param="requestsBefore" path={paths[surface]} query={query}/>{data.requests.entries.map(r=><Card key={text(r,"id")}><h3>{labels[text(r,"kind")]??"Request"}</h3><p>{status(r)} · {text(r,"name")} · {text(r,"organization")||text(r,"referralName")||text(r,"edition")}</p>{text(r,"referralRole")&&<p>{text(r,"referralRole")}</p>}{text(r,"inquiryNote")&&<p>{text(r,"inquiryNote")}</p>}<p>Reference: {text(r,"id")}</p>{staff&&<><p>{text(r,"email")}</p><Review row={r} type="request" submit={submit} busy={busy}/></>}</Card>)}{!data.requests.entries.length&&<p>No requests on this page.</p>}</section>}
    {data.revisions&&<section><h2>{staff?"Contributor review":"My revisions"}</h2><Pager list={data.revisions} label="revisions" param="revisionsBefore" path={paths[surface]} query={query}/>{data.revisions.entries.map(r=><Card key={text(r,"id")}><h3>{text(r,"title")}</h3><p>{status(r)} · {text(r,"name")} · {text(r,"edition")}</p>{text(r,"staffNote")&&<p>Editorial feedback: {text(r,"staffNote")}</p>}<details><summary>Read exact saved text</summary><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{text(r,"letter")}</p><p>{text(r,"bio")}</p><p>Photo notes: {text(r,"photoNotes")||"None"}</p><p style={{overflowWrap:"anywhere"}}>Text fingerprint: {text(r,"contentHash")}</p></details>{staff?<><Review row={r} type="revision" submit={submit} busy={busy}/><PermissionRequest row={r} submit={submit} busy={busy}/></>:<AuthorDecision row={r} submit={submit} busy={busy}/>}</Card>)}{!data.revisions.entries.length&&<p>No letter revisions on this page.</p>}</section>}
    {data.permissions&&<section><h2>Separate permission requests</h2><Pager list={data.permissions} label="permissions" param="permissionsBefore" path={paths[surface]} query={query}/>{data.permissions.entries.map(r=><PermissionCard row={r} key={text(r,"id")} staff={staff} submit={submit} busy={busy}/>)}{!data.permissions.entries.length&&<p>No permission requests on this page.</p>}</section>}
   </>}
   <p>Private correspondence. No automatic publication or student permissions.</p>
  </main>
  <footer style={{background:"#071a35",color:"#e4ba67",padding:20}}>WRITE THE VISION. STUDY THE PLAYBOOK. RUN YOUR PLAY.</footer>
 </div>;
}
