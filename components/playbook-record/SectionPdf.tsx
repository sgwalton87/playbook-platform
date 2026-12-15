"use client";
import {useEffect,useRef,useState} from "react";
import {previewFile,studentNote} from "@/lib/playbook-record/preview";
import type {Section} from "@/lib/playbook-record/print";
import type {SavedAchievement} from "@/lib/playbook-record/achievement-list";

export default function SectionPdf({items,summary,label,draftTitle,disabled,transcript}:{transcript?:Section[];draftTitle?:string;disabled?:boolean;items?:SavedAchievement[];summary?:string;label:string}){
  const [status,setStatus]=useState("");
  const close=useRef<(()=>void)|null>(null);
  const current=useRef(0);
  useEffect(()=>{
    const invalidate=()=>{current.current++;close.current?.();close.current=null};
    const cancel=()=>{invalidate();setStatus("")};
    window.addEventListener("pagehide",cancel);
    document.addEventListener("visibilitychange",cancel);
    return ()=>{invalidate();window.removeEventListener("pagehide",cancel);document.removeEventListener("visibilitychange",cancel)};
  },[items,summary,draftTitle,transcript]);
  async function save(){
    const ticket=++current.current;
    setStatus("Preparing PDF…");
    try{
      const {makePdf,scholarSections}=await import("@/lib/playbook-record/print");
      const title=transcript?"My academic transcript":draftTitle??(items?"My achievements":"My story");
      const note=draftTitle?"Personal draft   /   Review before sharing":studentNote;
      const sections=transcript??(draftTitle?[{title:"My draft",lines:(summary??"").split("\n")}]:scholarSections({summary,achievements:items?.map(({title,category,description,savedAt})=>({title,category,description,savedAt}))}));
      const blob=await makePdf(title,sections,note);
      if(ticket!==current.current)return;
      close.current=previewFile(blob,transcript?"playbook-transcript.pdf":draftTitle?"playbook-draft.pdf":items?"playbook-achievements.pdf":"playbook-summary.pdf",{title,sections,note});
      setStatus("");
    }catch{if(ticket===current.current)setStatus("Could not prepare the PDF. Try again.")}
    finally{if(ticket!==current.current)setStatus(s=>s==="Preparing PDF…"?"":s)}
  }
  return <><button type="button" onClick={save} disabled={disabled||status==="Preparing PDF…"} style={{padding:12,color:"white",background:"#102a45",borderRadius:10,fontWeight:700}}>{status==="Preparing PDF…"?status:label.replace(/^Download /,"Preview ")+" (PDF)"}</button>{status&&<p role="status">{status}</p>}</>;
}
