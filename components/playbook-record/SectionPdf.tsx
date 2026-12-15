"use client";
import {useEffect,useRef,useState} from "react";
import type {SavedAchievement} from "@/lib/playbook-record/achievement-list";

export default function SectionPdf({items,summary,label}:{items?:SavedAchievement[];summary?:string;label:string}){
  const [status,setStatus]=useState("");
  const current=useRef(0);
  useEffect(()=>{
    const invalidate=()=>{current.current++};
    const cancel=()=>{invalidate();setStatus("")};
    window.addEventListener("pagehide",cancel);
    document.addEventListener("visibilitychange",cancel);
    return ()=>{invalidate();window.removeEventListener("pagehide",cancel);document.removeEventListener("visibilitychange",cancel)};
  },[items,summary]);
  async function save(){
    const ticket=++current.current;
    setStatus("Preparing PDF…");
    try{
      const {makePdf,scholarSections}=await import("@/lib/playbook-record/print");
      const blob=await makePdf(items?"My achievements":"My story",scholarSections({summary,achievements:items?.map(({title,category,description,savedAt})=>({title,category,description,savedAt}))}));
      if(ticket!==current.current)return;
      const link=document.createElement("a");
      const url=URL.createObjectURL(blob);
      link.href=url;link.download=items?"playbook-achievements.pdf":"playbook-summary.pdf";
      document.body.appendChild(link);
      try{link.click()}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
      setStatus("");
    }catch{if(ticket===current.current)setStatus("Could not prepare the PDF. Try again.")}
  }
  return <><button type="button" onClick={save} disabled={status==="Preparing PDF…"} style={{padding:12,color:"white",background:"#102a45",borderRadius:10,fontWeight:700}}>{label} (PDF)</button>{status&&<p role="status">{status}</p>}</>;
}
