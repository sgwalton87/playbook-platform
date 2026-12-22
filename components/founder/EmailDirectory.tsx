"use client";

import { useState } from "react";
import { routingGroups, staffDirectory, staffRouting } from "@/lib/email/staffRouting";

export default function EmailDirectory() {
  const [query, setQuery] = useState("");
  const terms = query.trim().toLowerCase().split(/\s+/);
  const results = staffDirectory.filter(box => {
    const text = [box.address, box.label, box.purpose, box.usage, ...Object.values(staffRouting[box.key])].join(" ").toLowerCase();
    return terms.every(term => text.includes(term));
  });

  return <section aria-labelledby="email-directory-title" style={{maxWidth:1180, margin:"24px auto", padding:"clamp(16px,3vw,28px)", border:"1px solid #CBD5E1", borderRadius:20, background:"white", color:"#15243A", overflowWrap:"anywhere"}}>
    <h2 id="email-directory-title">Playbook email directory</h2>
    <p>Choose the inbox that owns the next step. Start with hello for an unclear request.
      Use support for sign-in problems and onboarding for document review.</p>
    <aside style={{background:"#eef6f6", padding:16, borderLeft:"4px solid #086454"}}>
      <strong>Before you forward a message</strong>
      <p>Check the recipient and use a case reference. Keep documents and private letters in the app.
        Never share passwords, codes or recovery links. Mailbox access alone grants no app permissions.</p>
      <p>Hostinger hosts the mailboxes. Check the actual Reply-To address on automated mail.
        The app can send an invitation from onboarding even when LOR handles the follow-up.</p>
      <p>Use connect@ for public privacy questions and privacy@ for formal requests.
        Use safety@ for participant welfare and security@ for account compromise.</p>
    </aside>
    <label style={{display:"block", marginTop:20, fontWeight:700}}>Find an inbox or task
      <input type="search" autoComplete="off" placeholder="Try guardian, privacy or sponsor"
        value={query} onChange={event=>setQuery(event.target.value)}
        style={{display:"block", width:"100%", boxSizing:"border-box", padding:12, marginTop:6, fontSize:16, color:"#15243A", background:"white", border:"1px solid #64748b", borderRadius:8}}/>
    </label>
    <p role="status">{results.length ? `${results.length} of ${staffDirectory.length} addresses` : "No match. Try a shorter phrase or clear the search."}</p>
    {query && <button type="button" onClick={()=>setQuery("")}>Clear search</button>}
    {!query.trim() && <nav aria-label="Jump to a team" style={{display:"flex",flexWrap:"wrap",gap:12}}>
      {routingGroups.map((group,index)=><a key={group} style={{padding:"10px 12px",borderRadius:8,background:"#eef4fb",color:"#102a45"}} href={"#mail-group-"+index}>{group}</a>)}
    </nav>}
    {routingGroups.map((group,index)=>{
      const boxes=results.filter(box=>staffRouting[box.key].group===group);
      if (!boxes.length) return null;
      return <section key={group} id={"mail-group-"+index} aria-label={group} style={{scrollMarginTop:100}}>
        <h3>{group}</h3>
        <div style={{display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,280px),1fr))", gap:16}}>
          {boxes.map(box=>{
            const guide=staffRouting[box.key];
            return <article key={box.key} style={{padding:16,border:"1px solid #CBD5E1",borderRadius:12,minWidth:0}}>
              <h4 style={{margin:"0 0 8px",fontSize:18}}>{box.label}</h4>
              {group==="Automated senders" ? <strong>{box.address}</strong> :
                <a href={`mailto:${box.address}`} style={{color:"#075E57"}}>{box.address}</a>}
              <p>{box.purpose}</p>
              <p>{box.usage}</p>
              <details>
                <summary style={{cursor:"pointer",fontWeight:700}}>Practice scenario</summary>
                <p>{guide.example}</p>
                <p><strong>Next step</strong> · {guide.action}</p>
              </details>
            </article>;
          })}
        </div>
      </section>;
    })}
  </section>;
}
