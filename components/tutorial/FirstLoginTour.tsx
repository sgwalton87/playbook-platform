"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";
import { getFirstLoginTutorial, getTutorialProgress, reviewedSteps } from "@/lib/tutorial";
import { PlaybookPage } from "@/components/ui/PlaybookPage";

import { boundedSetup } from "@/lib/onboarding/finishOutcome";

type Tour = { owner: string; role: PlaybookRole; reviewed: string[] };
const endpoint = "/api/guided-tour/progress";

async function load(signal: AbortSignal, update?: Tour & { id: string; checked: boolean }): Promise<Tour> {
  const response = await fetch(endpoint, update ? {
    signal, method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ owner: update.owner, role: update.role, id: update.id, checked: update.checked }),
  } : { signal, cache: "no-store" });
  const data = await response.json();
  if (!response.ok || typeof data?.owner !== "string" || !data.owner.trim() ||
      typeof data.role !== "string" || !Object.hasOwn(PLAYBOOK_ROLES, data.role) ||
      !Array.isArray(data.reviewed) || reviewedSteps(data.role, data.reviewed).length !== data.reviewed.length ||
      (update && (data.owner !== update.owner || data.role !== update.role ||
        data.reviewed.includes(update.id) !== update.checked))) throw new Error();
  return data;
}

export default function FirstLoginTour() {
  const [tour, setTour] = useState<Tour | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const pending = useRef<AbortController | null>(null);

  function refresh(update?: Tour & { id: string; checked: boolean }) {
    if (pending.current) return;
    const request = new AbortController();
    pending.current = request;
    boundedSetup(request, signal => load(signal, update)).then(value => {
      if (pending.current !== request) return;
      pending.current = null;
      setTour(value);
      setSaving(false);
    }, () => {
      if (pending.current !== request) return;
      pending.current = null;
      setTour(null);
      setFailed(true);
      setSaving(false);
    });
  }

  useEffect(() => {
    refresh();
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, []);

  function mark(id: string, checked: boolean) {
    if (!tour || pending.current) return;
    setSaving(true);
    refresh({ ...tour, id, checked });
  }

  // An interrupted save may already have reached the server. Read before offering another change.
  function reload() {
    setFailed(false);
    refresh();
  }

  if (failed) return <PlaybookPage>
    <p role="alert">We couldn’t confirm your tour progress. Reload to see what was saved.</p>
    <button type="button" style={{minHeight:44}} onClick={reload}>Reload my tour</button>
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
              checked={tour.reviewed.includes(step.id)} onChange={event => mark(step.id, event.target.checked)}
              style={{width:22,height:22,accentColor:"#075c58"}}/> Reviewed
          </label>
        </li>)}
      </ol>
    </section>
  </PlaybookPage>;
}
