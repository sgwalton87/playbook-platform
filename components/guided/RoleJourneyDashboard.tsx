"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";

import { guided } from "@/lib/tutorial";

export default function RoleJourneyDashboard({role}:{role:PlaybookRole}) {
  return <JourneySteps key={role} role={role} />;
}

function JourneySteps({role}:{role:PlaybookRole}) {
  const storageKey = "playbook-journey-screen:" + role;
  const [selection,setSelection] = useState<number | null>(null);
  const index = selection ?? 0;
  const [showTip,setShowTip] = useState(true);
  const tipId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterMove = useRef(false);
  useEffect(() => {
    if (!focusAfterMove.current) return;
    focusAfterMove.current = false;
    heading.current?.focus({preventScroll:true});
    heading.current?.scrollIntoView?.({block:"nearest"});
  }, [index]);

  useEffect(() => {
    try {
      const saved = Number(window.sessionStorage.getItem(storageKey));
      if (Number.isInteger(saved) && saved >= 0 && saved < guided[role].length) {
        // Never replace a step the user selected while the page was opening.
        const timer = window.setTimeout(() => setSelection(current => current ?? saved), 0);
        return () => window.clearTimeout(timer);
      }
    } catch { /* Browsers may disable session storage. */ }
  }, [role,storageKey]);

  // Save only explicit preview navigation. Completion is verified separately.
  function preview(next: number) {
    setSelection(next);
    setShowTip(true);
    try { window.sessionStorage.setItem(storageKey, String(next)); }
    catch { /* Journey remains usable without storage. */ }
  }
  function move(next: number) {
    focusAfterMove.current = true;
    preview(next);
  }
  const item = guided[role][index];
  const [showTools,setShowTools] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const focusAfterToggle = useRef(false);
  function toggleTools() {
    focusAfterToggle.current = true;
    setShowTools(current => !current);
  }
  useEffect(() => {
    if (!focusAfterToggle.current) return;
    focusAfterToggle.current = false;
    toggle.current?.focus({preventScroll:true});
    toggle.current?.scrollIntoView?.({block:"nearest"});
  }, [showTools]);

  // The shell already renders the guarded role workspace immediately below this tour.
  if (showTools) return (
    <button type="button" ref={toggle} onClick={toggleTools}
      style={{minHeight:44,margin:"12px 16px",scrollMarginBlock:96}}>
      Return to step {index+1}
    </button>
  );
  const actionStyle = {background:"#B94008",color:"white",padding:"14px 20px",borderRadius:12,fontWeight:800,textDecoration:"none",scrollMarginBlock:96};
  return <section data-testid="role-guided-journey" aria-label="Your five next plays" style={{background:"#fff",color:"#0F172A",borderRadius:22,padding:"clamp(16px,4vw,32px)",margin:"18px clamp(12px,3vw,28px)",maxWidth:1050,boxSizing:"border-box"}}>
    <p style={{fontWeight:900,color:"#B45309",letterSpacing:".12em",textTransform:"uppercase"}}>{PLAYBOOK_ROLES[role].label} · Your next play</p>
    <p style={{fontSize:"clamp(30px,7vw,56px)",fontWeight:950,margin:"12px 0"}}>STEP {index+1} <span style={{fontSize:17,color:"#64748B"}}>of 5</span></p>
    <div style={{display:"flex",gap:3,flexWrap:"wrap"}} aria-label="Choose a journey screen">{guided[role].map((item,n)=><button type="button" key={n} onClick={()=>preview(n)} aria-current={n===index?"step":undefined} aria-label={`Step ${n+1}: ${item.title}`} style={{height:44,flex:"1 0 44px",padding:0,border:0,background:"transparent",cursor:"pointer"}}>
      <span aria-hidden="true" style={{display:"block",height:14,borderRadius:20,background:n===index?"#EA580C":"#DCE4EE"}} />
    </button>)}</div>
    <h2 ref={heading} tabIndex={-1} style={{scrollMarginBlock:96,overflowWrap:"anywhere",fontSize:"clamp(26px,5vw,40px)",lineHeight:1.15,marginBottom:12}}>{item.title}</h2>
    <p style={{fontSize:18,lineHeight:1.5}}>{item.subtitle}</p>
    <div style={{display:"flex",flexWrap:"wrap",gap:12,alignItems:"flex-start",background:"#EAF1FB",padding:15,borderRadius:16}}>
      <aside id={tipId} hidden={!showTip} aria-label="Coach guidance" style={{flex:"1 1 160px",minWidth:0,overflowWrap:"anywhere"}}>
        <div style={{display:"flex",gap:12}}>
          <span aria-hidden="true" style={{fontSize:30}}>🏀</span>
          <div style={{flex:1,minWidth:0}}>
            <strong>Coach&apos;s tip</strong>
            <p style={{margin:"6px 0",lineHeight:1.5}}>{item.tip}</p>
          </div>
        </div>
      </aside>
      <button type="button" aria-controls={tipId} aria-expanded={showTip}
        aria-label={showTip ? "Hide tip" : "Show tip"} onClick={()=>setShowTip(current=>!current)}
        style={{minHeight:44,minWidth:44}}>
        {showTip ? "×" : "Show tip"}
      </button>
    </div>
    <div style={{display:"flex",flexWrap:"wrap",gap:12,alignItems:"center",marginTop:20}}>
      {item.href === PLAYBOOK_ROLES[role].osRoute
        ? <button type="button" ref={toggle} onClick={toggleTools} style={{...actionStyle,border:0}}>{item.action} →</button>
        : <Link href={item.href} style={actionStyle}>{item.action} →</Link>}
      {index>0&&<button type="button" style={{minHeight:44}} onClick={()=>move(index-1)}>Previous play</button>}{index<4&&<button type="button" style={{minHeight:44}} onClick={()=>move(index+1)}>Preview next play →</button>}</div>
    <p style={{fontSize:12,color:"#64748B",marginTop:16}}>Exploring steps does not mark tasks complete. Completion requires verified saved progress.</p>
    <Link href="/tutorial" style={{display:"inline-block",paddingBlock:12,fontWeight:800}}>Open my dashboard tour →</Link>
  </section>;
}
