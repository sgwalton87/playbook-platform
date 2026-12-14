"use client";

import {useState} from "react";
import {decide,type Suggestion} from "@/lib/playbook-record/suggestions";

const actions={Accept:"accept",Defer:"defer",Dismiss:"dismiss"} as const;

export default function RecommendationChoice({title,text,demo=false}:{title:string;text:string;demo?:boolean}) {
  return <Review key={JSON.stringify([title,text])} title={title} text={text} demo={demo}/>;
}

function Review({title,text,demo}:{title:string;text:string;demo:boolean}) {
  const [draft,setDraft]=useState<Suggestion>({sourceId:title,original:text,text,state:"proposed"});
  const [editing,setEditing]=useState(false);
  const choice={proposed:null,accepted:"Accept",deferred:"Defer",dismissed:"Dismiss"}[draft.state];
  const valid=draft.text.trim().length>0 && draft.text.length<=600;
  return <div role="group" aria-label={`Choice for ${title}`} style={{marginTop:12,overflowWrap:"anywhere"}}>
    {editing && <label>Edit suggested action
      <textarea style={{display:"block",width:"100%",boxSizing:"border-box",font:"inherit"}} rows={4}
        maxLength={600} value={draft.text} onChange={e=>setDraft(decide(draft,{edit:e.target.value}))}/>
      {!valid && <small role="alert">Enter an action of up to 600 characters.</small>}
    </label>}
    {!editing && draft.state!=="dismissed" && draft.text!==draft.original && <p>Your wording — {draft.text}</p>}
    <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBlock:8}}>
      <button type="button" style={{minHeight:44}} onClick={()=>{
        setEditing(!editing);
        setDraft({...draft,state:"proposed",text:editing?draft.original:draft.text});
      }}>{editing?"Restore original":"Edit"}</button>
      {(Object.keys(actions) as (keyof typeof actions)[]).map(selected=>(
        <button key={selected} type="button" aria-pressed={choice===selected}
          disabled={selected==="Accept" && !valid}
          onClick={()=>{
            const proposed:Suggestion={...draft,state:"proposed"};
            setDraft(choice===selected ? proposed : decide(proposed,actions[selected]));
            setEditing(false);
          }}
          style={{minHeight:44,borderRadius:12,padding:"8px 12px",cursor:"pointer",
            background:choice===selected?"var(--pb-navy)":"var(--pb-white)",
            color:choice===selected?"var(--pb-white)":"var(--pb-navy)",border:"1px solid var(--pb-navy)"}}>
          {selected}
        </button>
      ))}
    </div>
    <small role="status">{choice ? "Selected: "+choice+". Press again to undo." : "No choice selected."}</small>
    <small style={{display:"block"}}>{demo?"Demo data. ":""}Local only. Leaving this view resets choices. No action is sent or added to your Record.</small>
  </div>;
}
