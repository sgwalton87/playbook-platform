"use client";
import {useEffect,useRef,useState} from "react";
import { supabase } from "@/lib/supabaseClient";
import Link from "next/link";
import styles from "@/components/playbook-record/SavedAchievements.module.css";

const endpoint="/api/record/issuer";
type Assignment={id:string;title:string;achievement:string;issued:boolean;expiresAt:string};
type Queue={owner:string;items:Assignment[]};

const active = (item:Assignment, now:number) => Date.parse(item.expiresAt) > now;

export default function IssuerPage(){
  const [owner,setOwner]=useState<string|null|undefined>(undefined);
  const [visible,setVisible]=useState(false);
  useEffect(()=>{
    let mounted=true;
    let away=false;
    function visibility(){setVisible(!away && !document.hidden);}
    function leave(){away=true;visibility();}
    function restore(){away=false;visibility();}
    const {data}=supabase.auth.onAuthStateChange((event,session)=>{
      if(mounted)setOwner(event==="SIGNED_OUT" ? null : session?.user.id ?? null);
    });
    visibility();
    window.addEventListener("pagehide",leave);
    window.addEventListener("pageshow",restore);
    document.addEventListener("visibilitychange",visibility);
    return ()=>{
      mounted=false;
      data.subscription.unsubscribe();
      window.removeEventListener("pagehide",leave);
      window.removeEventListener("pageshow",restore);
      document.removeEventListener("visibilitychange",visibility);
    };
  },[]);
  // Unmount the entire decision form on exit or account change. An old response
  // cannot populate the next issuer's queue or revive a prior confirmation.
  if(!owner || !visible)return <main>
    <Link href="/record">Back to My Record</Link>
    <h1>My issuer assignments</h1>
    <p role="status">{owner===null?"Sign in to check your assignments.":"Checking assignments…"}</p>
  </main>;
  return <IssuerQueue key={owner} owner={owner}/>;
}

function IssuerQueue({owner}:{owner:string}){
  const [queue,setQueue]=useState<Queue|null>(null);
  const [confirm,setConfirm]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [reload,setReload]=useState(0);
  const sessionRevision=useRef(0);
  function refresh(){
    setQueue(null);
    setConfirm("");
    setReload(n=>n+1);
  }
  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    async function load(){
      try {
        const response=await fetch(endpoint,{cache:"no-store",signal});
        if(!response.ok)throw new Error();
        const data:Queue=await response.json();
        if(data.owner!==owner || !Array.isArray(data.items) ||
          data.items.some(row=>typeof row?.id!=="string" || !row.id ||
            typeof row.issued!=="boolean" || typeof row.achievement!=="string" ||
            typeof row.title!=="string" || typeof row.expiresAt!=="string") ||
          new Set(data.items.map(row=>row.id)).size!==data.items.length)throw new Error();
        if(!signal.aborted){
          const now=Date.now();
          setQueue({...data,items:data.items.filter(item=>active(item,now))});
        }
      } catch {
        if(!signal.aborted)setMessage("Could not load assignments. Check your sign-in and refresh.");
      }
    }
    void load();
    function recheckAccount(){
      sessionRevision.current++;
      setMessage("");
      refresh();
    }
    window.addEventListener("focus",recheckAccount);
    return ()=>{
      controller.abort();
      window.removeEventListener("focus",recheckAccount);
      sessionRevision.current++;
    };
  },[owner,reload]);
  useEffect(()=>{
    if (!queue?.items.length) return;
    // Browsers cap timeout delays. Recalculate long assignments without polling the server.
    const expires=Math.min(...queue.items.map(item=>Date.parse(item.expiresAt)));
    const timer=window.setTimeout(()=>{
      const now=Date.now();
      const remaining=queue.items.filter(item=>active(item,now));
      setQueue(current=>current===queue ? {...queue,items:remaining} : current);
      if (remaining.length!==queue.items.length) {
        setConfirm(id=>remaining.some(item=>item.id===id) ? id : "");
        setMessage("An assignment expired and was removed from this list.");
      }
    },Math.min(2_147_483_647,Math.max(0,expires-Date.now())));
    return ()=>window.clearTimeout(timer);
  },[queue]);

  async function decide(item:Assignment, now:number){
    if(document.hidden || !queue || queue.owner!==owner || busy || confirm!==item.id)return;
    if(!active(item,now)){
      setMessage("This assignment expired. No decision was sent.");
      refresh();
      return;
    }
    const revision=sessionRevision.current;
    setBusy(true);
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json","x-record-owner":queue.owner},
        body:JSON.stringify({id:item.id,approve:!item.issued,confirm:true})});
      if(!response.ok || (await response.json())?.recorded!==true)throw new Error();
      if(revision!==sessionRevision.current)return;
      setMessage(item.issued?"Verification withdrawn.":"Verification recorded.");
    }catch{
      if(revision===sessionRevision.current)
        setMessage("Decision could not be confirmed. Check the refreshed assignments.");
    }
    finally{
      setBusy(false);
      if(revision===sessionRevision.current)refresh();
    }
  }
  return <main style={{maxWidth:760,margin:"auto",padding:16}}>
    <Link href="/record">Back to My Record</Link>
    <section className={styles.panel}>
      <h1>My issuer assignments</h1>
      <p>Verify only evidence you have independently checked against the assignment reference. If you cannot match it, leave it pending.</p>
      <button disabled={busy} onClick={()=>{setMessage("");refresh();}}>Refresh assignments</button>
      <p role="status">{busy?"Recording decision…":message || (!queue?"Checking assignments…":"")}</p>
      {queue?.items.length===0 && <p>No current assignments.</p>}
      <ul>{queue?.items.map(item=><li key={item.id}>
        <h2>{item.achievement}</h2><p>{item.title}</p>
        <p>Reference {item.id}</p>
        <p>{item.issued?"Verified":"Pending"} · Expires {new Date(item.expiresAt).toLocaleString()}</p>
        {confirm===item.id ? <>
          <p>{item.issued?"Withdrawal ends this assignment and preserves decision history.":"I independently checked this evidence and confirm it applies to this achievement."}</p>
          <div className={styles.bar}>
            <button disabled={busy} onClick={()=>decide(item,Date.now())}>{item.issued?"Confirm withdrawal":"Confirm verification"}</button>
            <button disabled={busy} onClick={()=>setConfirm("")}>Cancel</button>
          </div>
        </> : <button disabled={busy} onClick={()=>setConfirm(item.id)}>{item.issued?"Withdraw verification":"Review evidence"}</button>}
      </li>)}</ul>
    </section>
  </main>;
}
