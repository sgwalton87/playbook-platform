"use client";

import { useEffect, useRef, useState } from "react";

type Evidence = {items:{title:string;issuedAt:string}[];more:boolean};
export default function CurrentEvidence({owner,achievement,title,onAccessLost}:{owner:string;achievement:string;title:string;onAccessLost?:()=>void}) {
  const [result,setResult]=useState<Evidence|"loading"|"error">();
  const pending=useRef<AbortController|null>(null);
  useEffect(()=>{
    function clear(){
      pending.current?.abort();
      setResult(undefined);
    }
    window.addEventListener("pagehide",clear);
    document.addEventListener("visibilitychange",clear);
    return ()=>{
      pending.current?.abort();
      window.removeEventListener("pagehide",clear);
      document.removeEventListener("visibilitychange",clear);
    };
  },[owner,achievement]);

  async function check(){
    pending.current?.abort();
    const controller=new AbortController();
    pending.current=controller;
    setResult("loading");
    try{
      const response=await fetch("/api/record/evidence?achievement="+encodeURIComponent(achievement),{
        cache:"no-store",headers:{"x-record-owner":owner},signal:controller.signal,
      });
      if(controller.signal.aborted)return;
      if(onAccessLost && (response.status===401 || response.status===403)){
        onAccessLost();
        return;
      }
      if(!response.ok)throw new Error();
      const current:Evidence=await response.json();
      if(!Array.isArray(current.items))throw new Error();
      if(!controller.signal.aborted)setResult(current);
    }catch{
      if(!controller.signal.aborted)setResult("error");
    }
  }
  return <div>
    <button aria-label={"Check evidence for "+title} onClick={check} disabled={result==="loading"}>Check evidence</button>
    <div role="status">
      {result==="loading" && "Checking current decisions…"}
      {result==="error" && "Could not confirm evidence. Try again."}
      {typeof result==="object" && (result.items.length ? <>
        <p>Verified evidence at last check{result.more?" (latest 10)":""}. Check again for changes.</p>
        {result.items.map((item,index)=><p key={index}>{item.title} · Issued {new Date(item.issuedAt).toLocaleDateString()}</p>)}
      </> : "No current issuer verification for this achievement.")}
    </div>
  </div>;
}
