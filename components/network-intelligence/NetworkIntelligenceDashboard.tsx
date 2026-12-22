"use client";
import { useEffect, useState } from "react";
import NetworkChoice from "./NetworkChoice";
import Link from "next/link";
import { learnerGuidance, isNetworkCounts, type NetworkCounts } from "@/lib/network-intelligence/learner-guidance";
import styles from "./Network.module.css";

export default function NetworkIntelligenceDashboard({overview=false}:{overview?:boolean}) {
  const [result,setResult]=useState<NetworkCounts | "error" | "offline" | "timeout" | "denied" | null>(null);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    let current:AbortController | undefined;
    let timer:number | undefined;
    function stop(){
      window.clearTimeout(timer);
      current?.abort();
      current=undefined;
    }
    function hide(){
      stop();
      setResult(null);
    }
    function offline(){
      stop();
      setResult("offline");
    }
    async function refresh(){
      if (document.hidden) return hide();
      if (!navigator.onLine) return offline();
      if (current) return;
      const controller=current=new AbortController();
      setResult(null);
      timer=window.setTimeout(()=>{
        if (current!==controller) return;
        stop();
        setResult("timeout");
      },15000);
      try {
        const response=await fetch("/api/support-network/summary",{cache:"no-store",signal:controller.signal});
        const data:unknown=response.ok ? await response.json() : null;
        if (!controller.signal.aborted) setResult(isNetworkCounts(data) ? data :
          [401,403].includes(response.status) ? "denied" : "error");
      } catch { if(!controller.signal.aborted)setResult("error"); }
      finally {
        if(current===controller){
          window.clearTimeout(timer);
          current=undefined;
        }
      }
    }
    function restore(event:PageTransitionEvent){ if(event.persisted) void refresh(); }
    void refresh();
    window.addEventListener("focus",refresh);
    window.addEventListener("online",refresh);
    window.addEventListener("offline",offline);
    window.addEventListener("pagehide",hide);
    window.addEventListener("pageshow",restore);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{
      stop();
      window.removeEventListener("focus",refresh);
      window.removeEventListener("online",refresh);
      window.removeEventListener("offline",offline);
      window.removeEventListener("pagehide",hide);
      window.removeEventListener("pageshow",restore);
      document.removeEventListener("visibilitychange",refresh);
    };
  },[attempt]);
  const suggestions = result && typeof result === "object" ? learnerGuidance(result) : [];
  return <main className={styles.page}>
    <header><h1>{overview?"My support network":"My next network actions"}</h1>
      <p>Based on your active connections and pending invitations.</p>
    </header>
    {!result ? <p role="status">Checking your network…</p> :
      typeof result==="string" ? <p role="alert">{result==="denied" ?
        "Sign in with a learner account and complete onboarding to see this network." :
        result==="offline" ? "You’re offline. We’ll check your network again when you reconnect." :
        result==="timeout" ? "The network check took too long. Select Refresh network to retry." :
        "We couldn’t load your network. Try again."}</p> : <>
      <dl>{([["Active connections",result.active],["Pending invitations",result.pending],["Can help with tasks",result.helpers]] as const)
        .map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {overview ? <Link href="/network-intelligence">See suggested actions</Link> :
        <section><h2>Suggested actions</h2>
          {suggestions.map(item=><article key={item.title}>
            <h3>{item.title}</h3><strong>{item.reason}</strong><p>{item.action}</p>
            <Link className={styles.primary} href={item.href} prefetch={false}>{item.label}</Link>
            <NetworkChoice actionKey={item.key} title={item.title} />
          </article>)}
        </section>}
      {(overview || !suggestions.some(item => item.href === "/support-network")) &&
        <p><Link href="/support-network">Manage connections</Link></p>}
    </>}
    <button type="button" onClick={()=>setAttempt(n=>n+1)} disabled={!result}>Refresh network</button>

  </main>;
}
