"use client";
import Link from "next/link";
import {useEffect,useRef,useState} from "react";
import {supabase} from "@/lib/supabaseClient";
import {PLAYBOOK_ROLES,ROLE_ALIASES} from "@/lib/roles/registry";
import {sections,findSections,downloadData,type Snapshot} from "@/lib/office/sections";
import {studioGroups} from "@/lib/office/studio";
import s from "./office.module.css";

const actions:Record<string,string>={
 "Verification requests":"/admin/verification","Open reports":"/admin/moderation",
 "Unresolved cases":"/admin?area=support","Profiles":"/admin?area=people","Course enrollments":"/admin?area=courses",
 "Verified attendance":"/admin?area=events"
};
function target(id:string){
 return id==="overview"?"/admin":"/admin?area="+id;
}
type OfficeProps = {area:string;finance:boolean;commit?:string};

function accessDenied({status, error}: {status: number; error: unknown}): boolean {
 return status === 401 || status === 403 ||
   (typeof error === "object" && error !== null && "code" in error && error.code === "42501");
}

export default function Office(props: OfficeProps) {
 const [denied, setDenied] = useState(false);
 // Unmount all record, search and draft state on denial. A full navigation
 // rechecks the server layout without replaying the failed support command.
 if (denied) return <main className={s.office}>
   <h1>Back Office</h1>
   <p role="alert">Records unavailable. Your access could not be verified. Your workspace has been cleared.</p>
   <button type="button" onClick={() => window.location.reload()}>Recheck access</button>
 </main>;
 return <OfficeWorkspace {...props} setDenied={setDenied}/>;
}

function OfficeWorkspace({area,finance,commit,setDenied}:OfficeProps & {setDenied:(denied:boolean)=>void}){
 const section=sections.find(item=>item.id===area)??sections[0];
 const [query,search]=useState("");
 const [term,setTerm]=useState("");
 const [page,setPage]=useState(0);
 const [revision,refresh]=useState(0);
 const [result,setResult]=useState<{key:string;data:Snapshot|null}>();
 const [saving,setSaving]=useState(false);
 const [draft,setDraft]=useState({topic:"Account access",subject:""});
 const pendingCase=useRef<{topic:string;subject:string;requestId:string}|null>(null);
 const [feedback,setFeedback]=useState("");
 const [chosen,choose]=useState("");
 const [role,setRole]=useState("");
 const [paused,setPaused]=useState(false);
 const [rechecking,setRechecking]=useState(false);
 const key=JSON.stringify([section.id,term,page,revision,role]);
 const data=result?.key===key?result.data:undefined;
 const choices=findSections(query);
 const tools=studioGroups.flatMap(group=>group.tools).filter(tool=>query.trim()&&tool.label.toLowerCase().includes(query.trim().toLowerCase()));
 const home=section.id==="overview";
 const load=home||section.records;
 useEffect(()=>{
   if(!load)return;
   let hidden=false;
   function pause(){
     if(hidden)return;
     hidden=true;
     setPaused(true);
     setResult(undefined);
     setRechecking(true);
     // Invalidate even when pagehide and pageshow share a render.
     refresh(n=>n+1);
   }
   function resume(){
     if(!hidden||document.visibilityState!=="visible")return;
     hidden=false;
     setPaused(false);
   }
   function visibility(){
     if(document.visibilityState==="visible")resume();
     else pause();
   }
   document.addEventListener("visibilitychange",visibility);
   window.addEventListener("pagehide",pause);
   window.addEventListener("pageshow",resume);
   visibility();
   return ()=>{
     document.removeEventListener("visibilitychange",visibility);
     window.removeEventListener("pagehide",pause);
     window.removeEventListener("pageshow",resume);
   };
 },[load]);
 useEffect(()=>{
   if(!load||paused||document.visibilityState!=="visible")return;
   let current=true;
   async function fetchData(){
     try{
       const response=await supabase.rpc("office_v1",{section:section.id,term,page_number:page,role_filter:role?[role,...Object.keys(ROLE_ALIASES).filter(alias=>ROLE_ALIASES[alias]===role)]:null});
       if(current && accessDenied(response)) return setDenied(true);
       if(current){
         setResult({key,data:response.error?null:response.data as unknown as Snapshot});
         if(!response.error && response.data)setRechecking(false);
       }
     }catch{if(current)setResult({key,data:null});}
   }
   void fetchData();
   return ()=>{current=false;};
 },[key,section.id,term,page,load,role,setDenied,paused]);
 async function change(command:Record<string,string>){
   if(saving)return false;
   setSaving(true);
   try{
     const response=await supabase.rpc("office_v1",{section:"support",command});
     if(accessDenied(response)){
       setDenied(true);
       return false;
     }
     const receipt:unknown=response.data;
     if(response.error || !receipt || typeof receipt!=="object" || !("saved" in receipt) || receipt.saved!==true)throw Error();
     setFeedback("Case updated. The action was recorded.");
     setPage(0);setTerm("");choose("");refresh(n=>n+1);
     return true;
   }catch{
     setFeedback(command.action==="Create"
       ? "Case creation unconfirmed. Retry here with the same details to avoid a duplicate."
       : "Could not update this case. Refresh and check the assignment and details.");
     return false;
   }
   finally{setSaving(false);}
 }
 // Do not display previous rows, drafts or CSV URLs until the read is authorized.
 // Keep the pending case key in memory. A resume never submits a command.
 if(load && (paused||rechecking))return <main className={s.office}>
   <h1>Back Office</h1>
   {!paused && data===null ? <>
     <p role="alert">Records unavailable. Check your connection and refresh to recheck access.</p>
     <button type="button" onClick={()=>refresh(n=>n+1)}>Refresh</button>
   </> : <p role="status">{paused?"Workspace paused":"Rechecking access…"}</p>}
 </main>;
 const matches=choices.map(item=><Link key={item.id} href={target(item.id)} onClick={()=>search("")}>
   <small>{item.group}</small><strong>{item.title} <span aria-hidden="true">↗</span></strong><span>{item.hint}</span>
 </Link>);
 return <main className={s.office}>
  <div className={s.hero}>
   <div><small>Playbook Series Inc. / {section.group}</small>
   <h1>{section.title}</h1><p>{section.hint}</p></div>
   <label>Find a workspace<input type="search" value={query} placeholder="Try attendance or email" onChange={e=>search(e.target.value)}/></label>
  </div>
  {query.trim()?<section aria-label="Search results" className={s.cards}>{matches}{tools.map(tool=><Link key={tool.href} href={tool.href}><small>Studio</small><strong>{tool.label} ↗</strong></Link>)}{!matches.length&&!tools.length&&<p>No matches. Try another word.</p>}</section>:<>
   <div className={s.tools}>
    {!home&&<Link href="/admin">← Overview</Link>}
    {section.links.map(([name,url])=><Link key={url} href={url}>{name} ↗</Link>)}
    {area==="courses"&&finance&&<Link href="/admin/workshop-finance">Workshop accounts ↗</Link>}
    {load&&<button onClick={()=>refresh(n=>n+1)}>Refresh</button>}
   </div>
   {area==="health"&&<p>Application version · {commit||"Version unavailable"}. See Morning review for the last available evidence.</p>}
   {load&&data===undefined&&<p role="status">Loading current records…</p>}
   {load&&data===null&&<p role="alert">Records unavailable. Check your access or refresh. No totals have been estimated.</p>}
   {data&&Object.keys(data.metrics).length>0&&<>
    <h2>Platform activity</h2>
    <div className={s.metrics}>{Object.entries(data.metrics).map(([label,value])=>{
      const body=<><span>{label}</span><strong>{value.toLocaleString()}</strong></>;
      return actions[label]?<Link key={label} href={actions[label]}>{body}</Link>:<div key={label}>{body}</div>;
    })}</div>
    <p>Updated {new Date(data.asOf).toLocaleString()} · <Link href="/admin?area=reports">View reports</Link></p>
   </>}
   {home&&<>
    <h2>Workspaces</h2>
    <p>New here? Start with Verification center for applications or Support &amp; resolution for an account issue.</p>
    <div className={s.cards}>{matches.slice(1)}</div>
   </>}
   {section.records&&<>
    {area==="support"&&<details className={s.case}><summary>Open a case</summary>
      <form onSubmit={async e=>{
        e.preventDefault();const form=e.currentTarget; const fields=new FormData(form);
        const topic=String(fields.get("topic"));
        const subject=String(fields.get("subject")).trim();
        if(!pendingCase.current || pendingCase.current.topic!==topic || pendingCase.current.subject!==subject){
          pendingCase.current={topic,subject,requestId:crypto.randomUUID()};
        }
        if(await change({action:"Create",...pendingCase.current})){
          pendingCase.current=null;
          setDraft({topic:"Account access",subject:""});
        }
      }}>
      <label>Topic<select disabled={saving} name="topic" value={draft.topic} onChange={e=>setDraft({...draft,topic:e.target.value})}>{["Account access","Program question","Technical problem","Other"].map(t=><option key={t}>{t}</option>)}</select></label>
      <label>Issue and reference<input disabled={saving} required name="subject" value={draft.subject} onChange={e=>setDraft({...draft,subject:e.target.value})} minLength={4} maxLength={160}/></label>
      <button disabled={saving}>Create case</button></form>
    </details>}
    {feedback&&<p role="status">{feedback}</p>}
    <form className={s.tools} key={term} onSubmit={e=>{e.preventDefault();setTerm(String(new FormData(e.currentTarget).get("search")).trim());setPage(0);}}>
      <label>Search records<input type="search" name="search" maxLength={100} defaultValue={term}/></label>
      {area==="people"&&<label>Role<select value={role} onChange={e=>{setPage(0);setRole(e.target.value);}}>
       <option value="">All roles</option>
       {Object.entries(PLAYBOOK_ROLES).map(([id,r])=><option key={id} value={id}>{r.label}</option>)}
       <option value="admin">Administrator</option>
      </select></label>}
      <button>Search</button>
      {(term||role)&&<button type="button" onClick={()=>{setTerm("");setRole("");setPage(0);}}>Clear</button>}
    </form>
    {data&&<>
     {area==="reports"&&<a className={s.download} download="playbook-summary.csv" href={"data:text/csv;charset=utf-8,"+encodeURIComponent(downloadData(data.metrics,data.rows.slice(0,25)))}>Download totals and displayed roles (CSV)</a>}
     {!data.rows.length&&<p>No matching records.</p>}
     {data.rows.slice(0,25).map((r,i)=><article key={r.ref+"-"+i} className={s.row}>
      <div><strong>{r.label||"Unnamed"}</strong><span>{r.kind}</span></div>
      <div><b>{r.status}</b><span>{r.detail}</span></div>
      <div>{r.stamp&&<time>{new Date(r.stamp).toLocaleString()}</time>}
       {r.ref&&<span>Ref · {r.ref.slice(0,8)}</span>}</div>
      {area==="support"&&r.status==="Open"&&<button disabled={saving} onClick={()=>change({action:"Claim",id:r.ref})}>Claim case</button>}
      {area==="support"&&r.status==="In progress"&&r.detail==="Assigned to me"&&
       (chosen!==r.ref?<button onClick={()=>choose(r.ref)}>Resolve</button>:<form onSubmit={async e=>{
         e.preventDefault();
         await change({action:"Resolve",id:r.ref,resolution:String(new FormData(e.currentTarget).get("resolution"))});
       }}><label>Outcome<input required name="resolution" minLength={4} maxLength={200}/></label><button disabled={saving}>Save outcome</button></form>)}
     </article>)}
     <div className={s.tools}>
      <button disabled={!page} onClick={()=>setPage(page-1)}>Previous</button> Page {page+1}
      <button disabled={data.rows.length<=25} onClick={()=>setPage(page+1)}>Next</button>
     </div>
    </>}
   </>}
  </>}
 </main>;
}
