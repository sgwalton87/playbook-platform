"use client";

import { useEffect, useRef, useState } from "react";
import { draftLine, evidenceRows, proposal, restoreOrder, type Entry } from "@/lib/playbook-record/resume-draft";
import { previewFile } from "@/lib/playbook-record/preview";

export default function ResumeEvidence({owner}: {owner:string}) {
  const storage = "playbook:resume-order:v1:" + owner;
  const [rows,setRows] = useState<Entry[]>([]);
  const [order,setOrder] = useState<string[]>([]);
  const [accepted,setAccepted] = useState<string[]>([]);
  const [candidate,setCandidate] = useState("");
  const [status,setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  const close = useRef<(() => void) | null>(null);
  const pending = useRef<AbortController | null>(null);

  useEffect(() => {
    function clear() {
      pending.current?.abort();
      close.current?.(); close.current = null;
      setRows([]); setOrder([]); setAccepted([]); setCandidate(""); setBusy(false);
      setStatus("Reload your evidence to continue.");
    }
    window.addEventListener("pagehide",clear);
    document.addEventListener("visibilitychange",clear);
    return () => {
      pending.current?.abort();
      close.current?.(); close.current = null;
      window.removeEventListener("pagehide",clear);
      document.removeEventListener("visibilitychange",clear);
    };
  },[owner]);

  async function refresh(preview:boolean) {
    pending.current?.abort();
    close.current?.(); close.current = null;
    const request = new AbortController();
    pending.current = request;
    setBusy(true); setCandidate(""); setStatus("Checking your Record…");
    let shouldRender = false;
    try {
      const response = await fetch("/api/record/export",{
        headers:{"x-record-owner":owner,"x-record-purpose":"resume"},cache:"no-store",signal:request.signal,
      });
      if (!response.ok) throw new Error();
      const fresh = evidenceRows(await response.json());
      if (request.signal.aborted) return;
      let keys:unknown = order;
      if (!rows.length) {
        try { keys = JSON.parse(sessionStorage.getItem(storage) ?? "[]"); }
        catch { keys = []; }
      }
      const selected = restoreOrder(fresh,keys);
      const current = new Map(fresh.map(row=>[row.key,row]));
      const unchanged = (key:string) => {
        const old = rows.find(row=>row.key===key);
        const latest = current.get(key);
        return old && latest && old.title===latest.title && old.timestamp===latest.timestamp && old.verification===latest.verification && old.issuer===latest.issuer && old.outcome===latest.outcome && old.courseSlug===latest.courseSlug;
      };
      const changed = order.some(key=>!unchanged(key));
      setOrder(selected); setRows(fresh);
      setAccepted(accepted.filter(key=>selected.includes(key) && unchanged(key)));

      setStatus(changed ? "Evidence changed. Review your updated draft before previewing." :
        fresh.length ? "Current Record loaded. Only selected items appear in your draft." : "No current items to include.");
      shouldRender = preview && !changed && selected.length>0;
    } catch {
      if (!request.signal.aborted) {
        setOrder([]); setRows([]); setAccepted([]);
        setStatus("Unable to confirm your Record. Reload before previewing.");
      }
    } finally {
      if (!shouldRender && !request.signal.aborted) setBusy(false);
    }
    if (!shouldRender || request.signal.aborted) return;
    const title = "Résumé";
    const sections = [{title:"My draft",lines:draft.split("\n")}];
    const note = "Personal draft   /   Review before sharing";
    await import("@/lib/playbook-record/print").then(async ({makePdf})=>{
      if (request.signal.aborted) return;
      const blob = await makePdf(title,sections,note);
      if (!request.signal.aborted)
        close.current = previewFile(blob,"playbook-resume.pdf",{title,sections,note},()=>!request.signal.aborted);
    }).catch(()=>{
      if (!request.signal.aborted) setStatus("Your selection is still here. We couldn’t prepare the PDF. Try previewing again.");
    }).finally(()=>{
      if (!request.signal.aborted) setBusy(false);
    });
  }
  function choose(next:string[]) {
    setCandidate(""); setOrder(next);
    setAccepted(accepted.filter(key=>next.includes(key)));
    setStatus("Draft changed. Save your selection to restore it after reload.");
  }
  function move(index:number,delta:number) {
    const next = order.slice();
    next.splice(index+delta,0,...next.splice(index,1));
    choose(next);
  }
  function save(clear:boolean) {
    try {
      if (clear) { sessionStorage.removeItem(storage); choose([]); }
      else sessionStorage.setItem(storage,JSON.stringify(order));
      setStatus(clear ? "Selection cleared." : "Selection and order saved in this tab. Reload evidence to restore.");
    } catch { setStatus("Tab storage unavailable. Changes are temporary."); }
  }
  const lookup = new Map(rows.map(row=>[row.key,row]));
  const selected = order.map(key=>lookup.get(key)).filter((row):row is Entry=>!!row);
  const draft = selected.map(row=>accepted.includes(row.key) ? proposal(row) ?? draftLine(row) : draftLine(row)).join("\n\n");
  return <section aria-labelledby="resume-evidence" style={{background:"white",padding:20,borderRadius:16,marginBlock:20,overflowWrap:"anywhere"}}>
    <h2 id="resume-evidence">Build a résumé from your Record</h2>
    <p>Choose the most relevant work first. Your saved achievements are self-reported. Only courses with current Playbook completion evidence appear. Nothing here publishes or edits your Record.</p>
    <button type="button" disabled={busy} onClick={()=>void refresh(false)}>Load current evidence</button>
    <p role="status">{status}</p>
    {rows.length>0 && !busy && <>
      {rows.map((row,i)=><label key={row.key} style={{display:"block",paddingBlock:10}}>
        <input type="checkbox" checked={order.includes(row.key)}
          onChange={e=>choose(e.target.checked ? [...order,row.key] : order.filter(k=>k!==row.key))}/>
        {" "}{i+1}. {row.title} · {row.origin} {row.date}
        {row.courseSlug && <small> · Verified completion · Course {row.courseSlug}</small>}
      </label>)}
      <p>Save only item IDs and order in this tab. Suggested wording clears on reload.</p>
      <button type="button" onClick={()=>save(false)}>Save selection</button>{" "}
      <button type="button" onClick={()=>save(true)}>Clear selection</button>
      {selected.length>0 && <>
        <h3>Private résumé draft</h3>
        <ol>{selected.map((row,i)=><li key={row.key} style={{marginBottom:16}}>
          <p>{accepted.includes(row.key) ? proposal(row) : draftLine(row)}</p>
          <button type="button" disabled={!i} aria-label={"Move item "+(i+1)+" up"} onClick={()=>move(i,-1)}>Move up</button>{" "}
          <button type="button" disabled={i===selected.length-1} aria-label={"Move item "+(i+1)+" down"} onClick={()=>move(i,1)}>Move down</button>{" "}
          {proposal(row) && (accepted.includes(row.key)
            ? <button type="button" onClick={()=>{setAccepted(accepted.filter(k=>k!==row.key));}}>Restore original</button>
            : candidate===row.key ? <div><p>Suggested wording · {proposal(row)}</p>
              <button type="button" onClick={()=>{setAccepted([...accepted,row.key]);setCandidate("");}}>Use wording</button>{" "}
              <button type="button" onClick={()=>setCandidate("")}>Reject wording</button></div>
            : <button type="button" onClick={()=>setCandidate(row.key)}>Suggest wording</button>)}
        </li>)}</ol>
        <button type="button" onClick={()=>void refresh(true)}>Recheck and preview PDF</button>{" "}
      </>}
    </>}
  </section>;
}
