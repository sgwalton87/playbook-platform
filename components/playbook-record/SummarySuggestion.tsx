"use client";

import { useEffect, useRef, useState } from "react";
import { decide, suggestSummary, type Suggestion } from "@/lib/playbook-record/suggestions";
import type { AchievementPage } from "@/lib/playbook-record/achievement-list";
import styles from "./SummaryReview.module.css";

type Entry = {sourceId:string; title:string};
type Props = {owner:string; onAccept:(text:string)=>void};

export default function SummarySuggestion({owner,onAccept}:Props) {
  const [suggestion,setSuggestion]=useState<Suggestion>();
  const [entries,setEntries]=useState<Entry[]>([]);
  const [note,setNote]=useState("");
  const [loading,setLoading]=useState(false);
  const [next,setNext]=useState<string|null>(null);
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{
    function resetSuggestion() {
      pending.current?.abort();
      pending.current=null;
      setSuggestion(undefined);
      setEntries([]);
      setNext(null);
      setLoading(false);
      setNote("Check your saved achievements again before using a suggestion.");
    }
    function restorePage(event:PageTransitionEvent) {
      if(event.persisted)resetSuggestion();
    }
    window.addEventListener("offline",resetSuggestion);
    window.addEventListener("online",resetSuggestion);
    window.addEventListener("pageshow",restorePage);
    return ()=>{
      pending.current?.abort();
      window.removeEventListener("offline",resetSuggestion);
      window.removeEventListener("online",resetSuggestion);
      window.removeEventListener("pageshow",restorePage);
    };
  },[]);

  async function read(after:string|null) {
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;
    setLoading(true);
    setNote("");
    try {
      const response=await fetch("/api/record/achievements"+(after?"?after="+encodeURIComponent(after):""),{
        cache:"no-store",headers:{"x-record-owner":owner},signal:controller.signal,
      });
      if (!response.ok) throw new Error();
      const page:AchievementPage=await response.json();
      if(controller.signal.aborted)return;
      const options=page.items.map(({sourceId,title})=>({sourceId,title}));
      setEntries(options);
      setNext(page.next);
      if(!options.length)setNote("Save an achievement first to get a suggestion.");
    } catch {
      if(!controller.signal.aborted){
        setEntries([]);setNext(null);setNote("Could not load achievements. Check your sign-in and try again.");
      }
    } finally {
      if(!controller.signal.aborted)setLoading(false);
    }
  }

  if(suggestion?.state==="deferred")return <>
    <p>Deferred until you leave or reload this page.</p>
    <button onClick={()=>setSuggestion(decide(suggestion,"resume"))}>Resume suggestion</button>
  </>;
  if(suggestion?.state==="proposed")return <div className={styles.review}>
    <h3>Suggested wording</h3>
    <p>Based on your saved achievement. You can edit this suggestion. It has no verification status.</p>
    <label htmlFor="suggestion-text">Edit suggestion</label>
    <textarea rows={4} id="suggestion-text" value={suggestion.text} maxLength={600}
      onChange={e=>setSuggestion(decide(suggestion,{edit:e.target.value}))}/>
    <p>Using this text replaces the draft below. Your saved summary stays unchanged until you review and confirm.</p>
    <button disabled={!suggestion.text.trim() || suggestion.text.length>600} onClick={()=>{
      const accepted=decide(suggestion,"accept");
      if(accepted.state==="accepted"){
        setSuggestion(accepted);setNote("");onAccept(accepted.text);
      }
    }}>Use in draft</button>
    <button onClick={()=>setSuggestion(decide(suggestion,"defer"))}>Decide later</button>
    <button onClick={()=>{setSuggestion(decide(suggestion,"dismiss"));setNote("Suggestion dismissed. Your draft is unchanged.");}}>Dismiss suggestion</button>
  </div>;
  return <>
    {entries.length>0 ? <div>
      <label htmlFor="suggestion-source">Pick a saved achievement</label>
      <select style={{maxWidth:"100%",minHeight:44}} id="suggestion-source" disabled={loading} value="" onChange={e=>{
        const entry=entries.find(item=>item.sourceId===e.target.value);
        if(entry){setSuggestion(suggestSummary(entry));setEntries([]);setNote("");}
      }}>
        <option value="">Choose an achievement</option>
        {entries.map(entry=><option key={entry.sourceId} value={entry.sourceId}>{entry.title}</option>)}
      </select>
      {next && <button disabled={loading} onClick={()=>read(next)}>Next achievements</button>}
      <button disabled={loading} onClick={()=>setEntries([])}>Cancel</button>
    </div> : <button disabled={loading} onClick={()=>read(null)}>Suggest wording from an achievement</button>}
    <p role="status">{loading?"Loading saved achievements…":note}</p>
  </>;
}
