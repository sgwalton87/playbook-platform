"use client";

import { useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabaseClient";

const labels = { undecided:"No decision yet", planned:"In my plan", later:"For later", dismissed:"Dismissed" };
type Choice = { decision:keyof typeof labels; revision:string|null; canUndo:boolean };
type Command = "read" | "planned" | "later" | "dismissed" | "undo";

export default function NetworkChoice({actionKey,title}:{actionKey:string;title:string}) {
  const [saved,setSaved] = useState<Choice>();
  const [state,setState] = useState<"closed"|"busy"|"ready"|"error">("closed");
  const owner = useRef<string|null>(null);
  const generation = useRef(0);
  const busy = useRef(false);

  useEffect(()=>{
    function invalidate() { generation.current++; }
    function reset() {
      invalidate();
      busy.current=false;
      owner.current=null;
      setSaved(undefined);
      setState("closed");
    }
    const {data}=supabase.auth.onAuthStateChange((event,session)=>{
      if (event==="SIGNED_OUT" || (owner.current && session?.user.id!==owner.current)) reset();
    });
    return ()=>{invalidate();data.subscription.unsubscribe();};
  },[]);

  async function choose(command:Command) {
    if (busy.current) return;
    busy.current=true;
    const ticket=++generation.current;
    setState("busy");
    try {
      const {data:auth,error:denied}=await supabase.auth.getUser();
      if (ticket!==generation.current) return;
      if (denied || !auth.user || (command!=="read" && owner.current!==auth.user.id)) throw Error();
      owner.current=auth.user.id;
      const {data,error}=await supabase.rpc("network_action_choice",{
        owner_check:owner.current,target:actionKey,expected:saved?.revision ?? null,command,
      });
      if (ticket!==generation.current) return;
      const choice= data as unknown as Choice;
      if (error || !choice || !Object.hasOwn(labels,choice.decision) || typeof choice.canUndo!=="boolean" ||
          (choice.revision!==null && typeof choice.revision!=="string")) throw Error();
      setSaved(choice);
      setState("ready");
    } catch {
      if (ticket===generation.current) {
        setSaved(undefined);
        setState("error");
      }
    } finally {
      if (ticket===generation.current) busy.current=false;
    }
  }

  return <div role="group" aria-label={"My decision for "+title} style={{marginTop:12}}>
    {state==="busy" ? <p role="status">Checking your decision…</p> :
      state==="ready" && saved ? <>
        <p role="status">{labels[saved.decision]} · Private. No request sent.</p>
        <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
          {(["planned","later","dismissed","undo"] as const).map((key,index)=>
            <button type="button" key={key} disabled={key==="undo" ? !saved.canUndo : saved.decision===key}
              onClick={()=>void choose(key)}>{["Add to plan","Save for later","Dismiss","Undo"][index]}</button>)}
        </div>
      </> : <>
        {state==="error" && <p role="alert">Couldn’t confirm your decision. Reload it before trying again.</p>}
        <button type="button" onClick={()=>void choose("read")}>{state==="error"?"Reload decision":"My decision"}</button>
      </>}
  </div>;
}
