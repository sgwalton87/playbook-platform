"use client";

import { useState } from "react";

export type WageRelease = Readonly<{
  career: string;
  region: string;
  asOf: string;
  reviewedUntil: string;
  source: string;
  annualMedianDollars: number;
  reviewed: boolean;
}>;

// Only curated releases belong here. No live queries or user-supplied source URLs.
const releases: readonly WageRelease[] = [];

function day(value: string) {
  const ms = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10) === value ? ms : NaN;
}

export function wageFor(career: string, records: readonly WageRelease[], now: number) {
  return records.find(record => {
    const start = day(record.asOf);
    const end = day(record.reviewedUntil);
    if (!career.trim() || record.career.toLowerCase() !== career.trim().toLowerCase()
      || record.reviewed !== true || !record.region.trim() || !(start <= now && now < end)
      || !Number.isSafeInteger(record.annualMedianDollars) || record.annualMedianDollars <= 0) return false;
    try {
      const url = new URL(record.source);
      return url.origin === "https://www.bls.gov" && url.pathname.startsWith("/oes/")
        && !url.username && !url.password && !url.search && !url.hash;
    } catch { return false; }
  });
}

export function CareerPay({career}: {career:string}) {
  if (!career.trim()) return null;
  return <PayDetails career={career} />;
}

function PayDetails({career}: {career:string}) {
  const [checked, setChecked] = useState<number | null>(null);
  const data = checked === null ? undefined : wageFor(career, releases, checked);
  return <details onToggle={event => setChecked(event.currentTarget.open ? Date.now() : null)}>
    <summary>What does this work pay?</summary>
    {data ? <p>Median annual pay in {data.region} · ${data.annualMedianDollars.toLocaleString("en-US")} USD
      {" · "}<time dateTime={data.asOf}>{data.asOf}</time>{" · "}
      <a href={data.source} rel="noreferrer">Bureau of Labor Statistics</a></p>
      : <p>No current, reviewed pay figure is available here. When comparing jobs, check the occupation, region, year and whether pay is hourly or annual.</p>}
  </details>;
}

export default function PlanningPractice() {
  const [hours, setHours] = useState(20);
  const [cost, setCost] = useState(200);
  const pay = hours * 15;
  const balance = pay - cost;
  return <details style={{marginBlock:16,padding:16,borderRadius:12,background:"white"}}>
    <summary>Practice with a fictional weekly budget</summary>
    <p>This example uses a made-up $15 hourly rate. It excludes taxes and benefits.
      It does not estimate pay for either career. Try different values without entering personal information.</p>
    <label style={{display:"block"}}>Weekly hours · {hours}
      <input style={{width:"100%"}} type="range" min={0} max={40} value={hours} onChange={e=>setHours(e.target.valueAsNumber)} />
    </label>
    <label style={{display:"block"}}>Weekly expenses · ${cost}
      <input style={{width:"100%"}} type="range" min={0} max={600} step={10} value={cost} onChange={e=>setCost(e.target.valueAsNumber)} />
    </label>
    <p><output aria-live="polite">Gross pay ${pay} · {balance < 0 ? "Shortfall" : "Remaining"} ${Math.abs(balance)}</output></p>
    <button type="button" onClick={()=>{setHours(20);setCost(200);}}>Reset example</button>
    <p>For learning only. These choices stay on this page and are excluded from your plan and export.</p>
  </details>;
}
