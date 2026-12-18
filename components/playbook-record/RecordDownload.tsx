"use client";

import {previewFile,studentNote} from "@/lib/playbook-record/preview";
import {useEffect, useRef, useState} from "react";

const sections = ["achievements", "activities", "requirements", "credentials", "badges"];
type Options={owner:string;learning?:boolean};

export default function RecordDownload({owner,learning=false}:Options) {
  return <OwnerDownload key={owner+String(learning)} owner={owner} learning={learning} />;
}

function OwnerDownload({owner,learning=false}:Options) {
  const [status,setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  const close=useRef<(()=>void)|null>(null);
  const active = useRef<AbortController | null>(null);


  function release() {
    active.current?.abort();
    active.current = null;
    close.current?.();close.current=null;
  }
  useEffect(()=>{
    function clear() {
      release();

      setBusy(false);
      setStatus("");
    }
    window.addEventListener("pagehide", clear);
    document.addEventListener("visibilitychange", clear);
    return ()=>{
      window.removeEventListener("pagehide", clear);
      document.removeEventListener("visibilitychange", clear);
      release();
    };
  },[]);

  async function download() {
    if (active.current) return;
    release();
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);

    setStatus("Preparing your saved Record…");
    try {
      const response = await fetch(learning?"/api/record/learning":"/api/record/export", {
        cache:"no-store", signal:controller.signal, headers:{"x-record-owner":owner},
      });
      if (controller.signal.aborted) return;
      if (response.status===401 || response.status===403) {
        setStatus("Check your sign-in and learner access, then try again.");
        return;
      }
      if (response.status===409) {
        setStatus("Your Record changed while preparing the file. Try again for a fresh copy.");
        return;
      }
      if (!response.ok || !response.headers.get("content-type")?.startsWith("application/json") ||
          response.headers.get("content-disposition") !== (learning?'attachment; filename="playbook-learning.json"':'attachment; filename="playbook-record.json"')) throw new Error();
      const data = await response.json();
      if (controller.signal.aborted) return;
      const keys=learning?sections.slice(2):sections;
      if (data?.version !== 1 || !keys.every(key=>Array.isArray(data[key])) ||
          (!learning && (typeof data.exportedAt !== "string" || !(data.summary===null || typeof data.summary==="string")))) throw new Error();
      const {makePdf,scholarSections}=await import("@/lib/playbook-record/print");
      const title=learning?"My learning record":"My Scholar Record";
      const content=scholarSections(learning?{exportedAt:data.exportedAt,requirements:data.requirements,credentials:data.credentials,badges:data.badges}:data);
      const blob=await makePdf(title,content,studentNote);
      if(controller.signal.aborted)return;
      close.current=previewFile(blob,learning?"playbook-learning.pdf":"playbook-scholar-record.pdf",{title,sections:content,note:studentNote});
      setStatus("");
    } catch {
      if (!controller.signal.aborted) setStatus("Couldn’t prepare your complete Record. Check your connection and try again.");
    } finally {
      if (active.current === controller) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  return <>
    <button type="button" disabled={busy} onClick={download}
      style={{background:"var(--pb-navy)",color:"white",fontWeight:750,padding:"13px 18px",borderRadius:10}}>
      {busy ? "Preparing…" : learning?"Preview A–G progress, credentials and badges (PDF)":"Preview my Scholar Record (PDF)"}
    </button>
    <p role="status">{status}</p>

  </>;
}
