"use client";

import { useState } from "react";
import type { SavedAchievement } from "@/lib/playbook-record/achievement-list";
import styles from "./SavedAchievements.module.css";

export default function ReviseAchievement({owner,item,reload}:{
  owner:string; item:SavedAchievement; reload:()=>void;
}) {
  const [mode,setMode]=useState<"edit"|"remove"|null>(null);
  const [title,setTitle]=useState(item.title);
  const [description,setDescription]=useState(item.description ?? "");
  const [requestId,setRequestId]=useState("");
  const [state,setState]=useState<"ready"|"saving"|"retry"|"stale">("ready");
  if (!item.revision) return null;
  const remove=mode==="remove";
  function start(action:"edit"|"remove") {
    setMode(action);
    setTitle(item.title);
    setDescription(item.description ?? "");
    setRequestId(crypto.randomUUID());
  }
  async function confirm() {
    setState("saving");
    try {
      const response=await fetch("/api/record/achievements",{
        method:"PATCH",headers:{"x-record-owner":owner,"Content-Type":"application/json"},
        body:JSON.stringify({id:item.sourceId,revision:item.revision,consent:true,requestId,
          remove,title:remove ? null : title.trim(),description:remove ? null : description}),
      });
      if (response.status===409) return setState("stale");
      if (!response.ok || (await response.json()).saved!==true) throw new Error();
      reload();
    } catch { setState("retry"); }
  }
  if (!mode) return <div className={styles.bar}>
    <button type="button" onClick={()=>start("edit")}>Edit achievement</button>
    <button type="button" onClick={()=>start("remove")}>Remove achievement</button>
  </div>;
  return <div role="group" aria-label={item.title}>
    {remove ? <p>Remove “{item.title}” from your Record, timeline and future downloads? Stored history is retained.</p> : <>
      <label>Achievement title<input disabled={state!=="ready"} value={title} maxLength={500}
        onChange={e=>setTitle(e.target.value)}/></label>
      <label>Description<textarea disabled={state!=="ready"} value={description} maxLength={20000}
        onChange={e=>setDescription(e.target.value)}/></label>
      <p>Saving changes means any previous verification no longer applies.</p>
    </>}
    {state==="stale" && <p role="alert">This achievement changed. Reload before editing again.</p>}
    {state==="retry" && <p role="alert">We couldn’t confirm the change. Retry safely or reload your list.</p>}
    <div className={styles.bar}>
      {state!=="stale" && <button type="button" disabled={state==="saving" || (!remove &&
        (!title.trim() || (title.trim()===item.title && description===(item.description ?? ""))))}
        onClick={confirm}>{state==="saving" ? "Saving…" : state==="retry" ? "Retry" : remove ? "Confirm removal" : "Confirm edits"}</button>}
      {state==="ready" ? <button type="button" onClick={()=>setMode(null)}>Cancel</button> :
        state!=="saving" && <button type="button" onClick={reload}>Reload list</button>}
    </div>
  </div>;
}
