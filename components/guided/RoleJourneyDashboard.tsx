"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";

import { guided } from "@/lib/tutorial";

export default function RoleJourneyDashboard({role}:{role:PlaybookRole}) {
  const [index,setIndex] = useState(0);
  const [showTip,setShowTip] = useState(true);
  useEffect(() => {
    try {
      const saved = Number(window.sessionStorage.getItem("playbook-journey-screen:" + role));
      if (Number.isInteger(saved) && saved >= 0 && saved < 5) {
        const timer = window.setTimeout(() => setIndex(saved), 0);
        return () => window.clearTimeout(timer);
      }
    } catch { /* Browsers may disable session storage. */ }
  }, [role]);
  useEffect(() => {
    try { window.sessionStorage.setItem("playbook-journey-screen:" + role, String(index)); }
    catch { /* Journey remains usable without storage. */ }
  }, [role,index]);
  const item = guided[role][index];
  return <section data-testid="role-guided-journey" aria-label="Your five next plays" style={{background:"#fff",color:"#0F172A",borderRadius:22,padding:"clamp(16px,4vw,32px)",margin:"18px clamp(12px,3vw,28px)",maxWidth:1050,boxSizing:"border-box"}}>
    <p style={{fontWeight:900,color:"#B45309",letterSpacing:".12em",textTransform:"uppercase"}}>{PLAYBOOK_ROLES[role].label} · Your next play</p>
    <p style={{fontSize:"clamp(30px,7vw,56px)",fontWeight:950,margin:"12px 0"}}>STEP {index+1} <span style={{fontSize:17,color:"#64748B"}}>of 5</span></p>
    <div style={{display:"flex",gap:6}} aria-label="Choose a journey screen">{guided[role].map((item,n)=><button type="button" key={n} onClick={()=>{setIndex(n);setShowTip(true);}} aria-current={n===index?"step":undefined} aria-label={`Step ${n+1}: ${item.title}`} style={{height:14,flex:1,border:0,borderRadius:20,background:n===index?"#EA580C":"#DCE4EE"}} />)}</div>
    <h2 style={{fontSize:"clamp(26px,5vw,40px)",lineHeight:1.15,marginBottom:12}}>{item.title}</h2>
    <p style={{fontSize:18,lineHeight:1.5}}>{item.subtitle}</p>
    {showTip&&<aside aria-label="Coach guidance" style={{display:"flex",gap:12,alignItems:"flex-start",background:"#EAF1FB",padding:15,borderRadius:16}}><span aria-hidden="true" style={{fontSize:30}}>🏀</span><div style={{flex:1}}><strong>Coach&apos;s tip</strong><p style={{margin:"6px 0",lineHeight:1.5}}>{item.tip}</p></div><button onClick={()=>setShowTip(false)} aria-label="Hide tip" type="button">×</button></aside>}
    <div style={{display:"flex",flexWrap:"wrap",gap:12,alignItems:"center",marginTop:20}}><Link href={item.href} style={{background:"#B94008",color:"white",padding:"14px 20px",borderRadius:12,fontWeight:800,textDecoration:"none"}}>{item.action} →</Link>{index>0&&<button type="button" onClick={()=>{setIndex(index-1);setShowTip(true);}}>Previous play</button>}{index<4&&<button type="button" onClick={()=>{setIndex(index+1);setShowTip(true);}}>Preview next play →</button>}</div>
    <p style={{fontSize:12,color:"#64748B",marginTop:16}}>Exploring steps does not mark tasks complete. Completion requires verified saved progress.</p>
    <Link href="/tutorial" style={{display:"inline-block",paddingBlock:12,fontWeight:800}}>Open my dashboard tour →</Link>
  </section>;
}
