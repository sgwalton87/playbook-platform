"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import RecommendationChoice from "@/components/recommendations/RecommendationChoice";
import { learnerGuidance, isNetworkCounts, type NetworkCounts } from "@/lib/network-intelligence/learner-guidance";
import styles from "./Network.module.css";

export default function NetworkIntelligenceDashboard({overview=false}:{overview?:boolean}) {
  const [result,setResult]=useState<NetworkCounts | "error" | "denied" | null>(null);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let current:AbortController | undefined;
    async function refresh(){
      current?.abort();
      const controller=current=new AbortController();
      setResult(null);
      try {
        const response=await fetch("/api/support-network/summary",{cache:"no-store",signal:controller.signal});
        const data:unknown=response.ok ? await response.json() : null;
        if (!controller.signal.aborted) setResult(isNetworkCounts(data) ? data :
          [401,403].includes(response.status) ? "denied" : "error");
      } catch { if(!controller.signal.aborted)setResult("error"); }
    }
    function restore(event:PageTransitionEvent){ if(event.persisted) void refresh(); }
    void refresh();
    window.addEventListener("focus",refresh);
    window.addEventListener("pageshow",restore);
    return ()=>{current?.abort();window.removeEventListener("focus",refresh);window.removeEventListener("pageshow",restore);};
  },[attempt]);
  return <main className={styles.page}>
    <header><h1>{overview?"My support network":"My next network actions"}</h1>
      <p>Based on your active connections and pending invitations.</p>
    </header>
    {!result ? <p role="status">Checking your network…</p> :
      typeof result==="string" ? <p role="alert">{result==="denied" ?
        "Sign in with a learner account and complete onboarding to see this network." :
        "We couldn’t load your network. Try again."}</p> : <>
      <dl>{([["Active connections",result.active],["Pending invitations",result.pending],["Can help with tasks",result.helpers]] as const)
        .map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {overview ? <Link href="/network-intelligence">See suggested actions</Link> :
        <section><h2>Suggested actions</h2>
          {learnerGuidance(result).map(item=><article key={item.title}>
            <h3>{item.title}</h3><strong>{item.reason}</strong><p>{item.action}</p>
            <RecommendationChoice title={item.title} text={item.action}/>
          </article>)}
        </section>}
      <p><Link href="/support-network">Manage connections</Link></p>
    </>}
    <button type="button" onClick={()=>setAttempt(n=>n+1)} disabled={!result}>Refresh network</button>
    <p>Refreshing or returning to this window clears local choices.</p>
  </main>;
}
