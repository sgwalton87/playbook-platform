"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import styles from "@/components/playbook-record/SavedAchievements.module.css";

const endpoint="/api/record/issuer";
type Assignment={id:string;title:string;achievement:string;issued:boolean;expiresAt:string};
type Queue={owner:string;items:Assignment[]};

export default function IssuerPage(){
  const [queue,setQueue]=useState<Queue|null>(null);
  const [confirm,setConfirm]=useState("");
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [reload,setReload]=useState(0);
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
        if(!data.owner || !Array.isArray(data.items))throw new Error();
        if(!signal.aborted)setQueue(data);
      } catch {
        if(!signal.aborted)setMessage("Could not load assignments. Check your sign-in and refresh.");
      }
    }
    void load();
    window.addEventListener("focus",refresh);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      controller.abort();
      window.removeEventListener("focus",refresh);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[reload]);
  async function decide(item:Assignment){
    if(!queue || busy || confirm!==item.id)return;
    setBusy(true);
    try{
      const response=await fetch(endpoint,{method:"POST",headers:{"Content-Type":"application/json","x-record-owner":queue.owner},
        body:JSON.stringify({id:item.id,approve:!item.issued,confirm:true})});
      if(!response.ok || !(await response.json()).recorded)throw new Error();
      setMessage(item.issued?"Verification withdrawn.":"Verification recorded.");
    }catch{setMessage("Decision could not be confirmed. Check the refreshed assignments.");}
    finally{setBusy(false);refresh();}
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
            <button disabled={busy} onClick={()=>decide(item)}>{item.issued?"Confirm withdrawal":"Confirm verification"}</button>
            <button disabled={busy} onClick={()=>setConfirm("")}>Cancel</button>
          </div>
        </> : <button disabled={busy} onClick={()=>setConfirm(item.id)}>{item.issued?"Withdraw verification":"Review evidence"}</button>}
      </li>)}</ul>
    </section>
  </main>;
}
