"use client";

import {useEffect, useRef, useState} from "react";

const sections = ["achievements", "activities", "requirements", "credentials", "badges"];
type Options = {owner:string; learning?:boolean};

export default function RecordDownload({owner, learning=false}: Options) {
  return <OwnerDownload key={JSON.stringify([owner,learning])} owner={owner} learning={learning} />;
}

function OwnerDownload({owner,learning}: Options) {
  const filename = learning ? "playbook-learning.json" : "playbook-record.json";
  const [status,setStatus] = useState("");
  const [busy,setBusy] = useState(false);
  const [url,setUrl] = useState("");
  const active = useRef<AbortController | null>(null);
  const file = useRef("");

  function release() {
    active.current?.abort();
    active.current = null;
    if (file.current) URL.revokeObjectURL(file.current);
    file.current = "";
  }
  useEffect(()=>{
    function clear() {
      release();
      setUrl("");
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
    setUrl("");
    setStatus("Preparing your saved Record…");
    try {
      const response = await fetch(learning ? "/api/record/learning" : "/api/record/export", {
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
          response.headers.get("content-disposition") !== 'attachment; filename="' + filename + '"') throw new Error();
      const data = await response.json();
      if (controller.signal.aborted) return;
      const required = learning ? ["requirements","credentials","badges"] : sections;
      if (data?.version !== 1 || !required.every(key => Array.isArray(data[key]))) throw new Error();
      if (!learning && (typeof data.exportedAt !== "string" ||
          !(data.summary===null || typeof data.summary==="string"))) throw new Error();
      const link = document.createElement("a");
      file.current = URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));
      link.href = file.current;
      link.download = filename;
      setUrl(file.current);
      setStatus("Your file is ready. If the download didn’t start, use the link below.");
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); }
    } catch {
      if (!controller.signal.aborted && !file.current) setStatus("Couldn’t prepare your complete Record. Check your connection and try again.");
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
      {busy ? "Preparing…" : learning ? <>Export data for another app (JSON)<small>A–G progress, credentials and badges.</small></> : "Download my Record (JSON)"}
    </button>
    <p role="status">{status}</p>
    {url && <a href={url} download={filename}>Save prepared file again</a>}
  </>;
}
