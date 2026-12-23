"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";
import { getFirstLoginTutorial, getTutorialProgress } from "@/lib/tutorial";
import { PlaybookPage } from "@/components/ui/PlaybookPage";

type Tour = { owner: string; role: PlaybookRole; reviewed: string[] };
const endpoint = "/api/guided-tour/progress";

async function load(update?: Tour & { id: string; checked: boolean }): Promise<Tour> {
  const response = await fetch(endpoint, update ? {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owner: update.owner, role: update.role, id: update.id, checked: update.checked }),
  } : { cache: "no-store" });
  const data = await response.json();
  if (!response.ok || !data?.owner || !Object.hasOwn(PLAYBOOK_ROLES, data.role) ||
      !Array.isArray(data.reviewed) || (update && (data.owner !== update.owner || data.role !== update.role ||
        data.reviewed.includes(update.id) !== update.checked))) throw new Error();
  return data;
}

export default function FirstLoginTour() {
  const [tour, setTour] = useState<Tour | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    load().then(value => { if (active) setTour(value); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []);

  async function mark(id: string, checked: boolean) {
    if (!tour || saving) return;
    setSaving(true);
    try { setTour(await load({ ...tour, id, checked })); }
    catch { setFailed(true); }
    finally { setSaving(false); }
  }

  if (failed) return <PlaybookPage>
    <p role="alert">We couldn’t confirm your tour progress. Check your sign-in and reload.</p>
    <button type="button" onClick={() => window.location.reload()}>Reload my tour</button>
    <Link href="/start">Check my account</Link>
  </PlaybookPage>;
  if (!tour) return <PlaybookPage><p role="status">Loading your saved tour…</p></PlaybookPage>;
  const role = PLAYBOOK_ROLES[tour.role];
  const steps = getFirstLoginTutorial(tour.role);
  const percent = getTutorialProgress(tour.role, tour.reviewed);
  const next = steps.find(step => !tour.reviewed.includes(step.id));
  return <PlaybookPage>
    <section style={{maxWidth:720,margin:"0 auto",paddingBottom:120,overflowWrap:"anywhere"}}>
      <header style={{background:"#0b213c",color:"white",padding:22,borderRadius:20}}>
        <span style={{color:"#ffbb80",fontWeight:800}}>{role.label}</span>
        <h1 style={{color:"white",fontSize:"clamp(24px,5vw,38px)"}}>Your dashboard tour</h1>
        <p>Check off each tip you’ve read. Your tasks and approvals stay separate.</p>
        <progress aria-label="Tour reviewed" value={percent} max={100} style={{width:"100%",accentColor:"#ff881b"}}/>
        <p role="status">{saving ? "Saving…" : next ? percent + "% reviewed · Next up — " + next.title : "100% reviewed · Tour complete"}</p>
        <Link style={{color:"#ffcf9b",fontWeight:800}} href={role.osRoute}>Return to {role.osLabel} →</Link>
      </header>
      <ol style={{padding:0,listStyle:"none"}}>
        {steps.map((step, index) => <li key={step.id} style={{marginBlock:12,padding:18,background:"white",color:"#102840",borderRadius:16,border:next===step?"2px solid #b94008":"1px solid #dce4ee"}}>
          <h2 style={{fontSize:21,margin:0}}>{index + 1}. {step.title}</h2>
          <p>{step.subtitle} {step.tip}</p>
          <Link href={step.href} style={{display:"inline-block",paddingBlock:12,fontWeight:800,color:"#075c58"}}>{step.action} →</Link>
          <label style={{display:"flex",alignItems:"center",minHeight:44,gap:10,fontWeight:700}}>
            <input type="checkbox" aria-label={"Reviewed — " + step.title} disabled={saving}
              checked={tour.reviewed.includes(step.id)} onChange={event => void mark(step.id, event.target.checked)}
              style={{width:22,height:22,accentColor:"#075c58"}}/> Reviewed
          </label>
        </li>)}
      </ol>
    </section>
  </PlaybookPage>;
}
