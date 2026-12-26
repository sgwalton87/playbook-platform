"use client";

import {useEffect, useRef, useState} from "react";
import {supabase} from "@/lib/supabaseClient";
import SealPanel from "./SealPanel";
import SaveMenu from "./SaveMenu";
import styles from "./RecordStart.module.css";

const contact = "support@playbookseriesinc.org";
const draft = "mailto:"+contact+"?subject="+encodeURIComponent("Digital Scholar Record seal review")+
  "&body="+encodeURIComponent("Please help me request a seal review for my Digital Scholar Record. How can I provide supervisor details securely?");

export default function RecordStart({owner}:{owner:string}) {
  const [status,setStatus]=useState<"idle"|"busy"|"ready"|"pending"|"closed"|"uncertain"|"unavailable">("idle");
  const [reference,setReference]=useState("");
  const header = useRef<HTMLElement>(null);
  useEffect(() => {
    // Auth may resolve after the browser attempts its initial fragment scroll.
    function openMenu() {
      const hash = window.location.hash;
      if (hash !== "#dsr-unofficial" && hash !== "#dsr-seal" && hash !== "#dsr-help") return;
      const menu = header.current?.querySelector<HTMLDetailsElement>(hash);
      if (!menu) return;
      menu.open = true;
      menu.querySelector("summary")?.focus();
      menu.scrollIntoView?.({block:"nearest"});
    }
    openMenu();
    window.addEventListener("hashchange", openMenu);
    return () => window.removeEventListener("hashchange", openMenu);
  }, []);

  // A lost reply does not tell us whether support received the request.
  const active = useRef<(() => void) | null>(null);
  useEffect(() => () => active.current?.(), []);

  async function review(submit:boolean) {
    if (active.current || status==="busy") return;
    if (submit && status!=="ready" && status!=="closed") return;
    const mayHaveRequest = submit || status==="pending" || status==="uncertain";
    const fallback = mayHaveRequest ? "uncertain" : "unavailable";
    setStatus("busy");
    const timer = window.setTimeout(() => {
      cancel();
      setStatus(fallback);
    }, 120_000);
    function cancel() {
      window.clearTimeout(timer);
      active.current = null;
    }
    active.current = cancel;
    try {
      const {data:result,error}=await supabase.rpc("dsr_review",{expected_owner:owner,submit_request:submit});
      if (active.current !== cancel) return;
      const data:unknown=result;
      if(error || !data || typeof data!=="object" || !("state" in data) || !("reference" in data)) throw new Error();
      if (!submit && data.state===null && data.reference===null) { setStatus("ready"); return; }
      if (typeof data.state!=="string" || typeof data.reference!=="string" || !["Open","In progress","Resolved"].includes(data.state) || !/^[0-9a-f]{8}$/.test(data.reference)) throw new Error();
      if (submit && data.state==="Resolved") throw new Error();
      setReference(data.reference);
      setStatus(data.state==="Resolved"?"closed":"pending");
    } catch {
      if (active.current === cancel) setStatus(fallback);
    } finally {
      if (active.current === cancel) cancel();
    }
  }
  return <header ref={header} className={styles.start}>
    <div className={styles.banner}>
      <span>MY DSR</span>
      <h1>Digital Scholar Record™</h1>
      <p>Keep your achievements, activities and learning in one place.</p>
    </div>
    <div className={styles.options}>
      <SaveMenu owner={owner}/>
      <SealPanel key={owner} owner={owner}/>
      <details id="dsr-help" className={styles.review} onToggle={event=>{
        if(event.currentTarget.open && status==="idle") void review(false);
      }}>
        <summary>Get help with verification</summary>
        <div>
          <p>Only entries confirmed by a supervisor can go on a sealed DSR. Playbook must review and sign the final record.</p>
          <p>Missing an entry or supervisor? Ask Playbook to check your assignment.</p>
          <div role="status">
            {status==="busy" && "Checking your request…"}
            {status==="pending" && "Review requested · "+reference+". Your record is still unofficial."}
            {status==="closed" && "Review case "+reference+" closed. This does not issue a seal."}
            {status==="uncertain" && <p>We couldn’t confirm the latest update. Your request may already be with Support. Check its status before sending another request.</p>}
            {status==="unavailable" && <p>We can’t confirm an in-app request. Email Playbook from your account address. Leave out private files and contact details.</p>}
          </div>
          {(status==="ready" || status==="closed") && <>
            <p>Send your account reference to Playbook Support. No files will be attached.</p>
            <button type="button" onClick={()=>void review(true)}>Send review request</button>
          </>}
          {status==="unavailable" && <>
            <a href={draft}>Open email draft</a>
            <p>Tap Send in your email app or write to {contact}.</p>
          </>}
          {(status==="unavailable" || status==="pending" || status==="uncertain") &&
            <button type="button" onClick={()=>void review(false)}>Check request status</button>}
        </div>
      </details>
      <a className={styles.kit} href="/recruiting/nil/media-kit">Create or manage a NIL media kit →</a>
    </div>
  </header>;
}
