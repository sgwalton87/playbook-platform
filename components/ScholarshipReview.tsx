"use client";

import { useState } from "react";

import { assess, criteria, reviewListing, type Answer, type Listing } from "@/lib/scholar/scholarship-review";

export default function ScholarshipReview({item, now, children}: {item: Listing; now: number; children: React.ReactNode}) {
  const rules = criteria(item);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [interest, setInterest] = useState("");
  const info = reviewListing(item, now);
  const fit = interest.trim().toLowerCase();
  const matches = fit && Array.isArray(item.tags) && item.tags.some(tag => typeof tag === "string" && tag.toLowerCase().includes(fit));
  return <section aria-label={"Review " + item.title} style={{overflowWrap:"anywhere"}}>
    <strong>{info.readiness.label}</strong><p>{info.status}</p>
    <p>Published {info.publication ?? "date unavailable"} · Deadline {info.deadline ?? "unconfirmed"}</p>
    <p>Check the sponsor’s cutoff and time zone. A date alone cannot tell us the closing hour.</p>
    <p>Award · {item.compensation_summary?.trim() || "Ask the sponsor"}<br/>
      Renewal · {item.renewal?.trim() || "Unconfirmed"}</p>
    {info.stale && <p>This listing is at least 90 days old. Check for changes.</p>}
    {!!info.missing.length && <p>Confirm {info.missing.join(", ")}.</p>}
    {info.source && <a href={info.source} target="_blank" rel="noopener noreferrer">Official listing ↗</a>}
    <details style={{marginBlock:16}}>
      <summary>Check eligibility</summary>
      <p>Your answers stay on this page and clear on reload.</p>
      {rules.map((rule, i) => <label key={rule} style={{display:"grid",gap:6,marginBlock:12}}>
        {rule}
        <select value={answers[i] ?? "unknown"} style={{minHeight:44,font:"inherit"}}
          onChange={event => {
            const next = answers.slice();
            next[i] = event.target.value as Answer;
            setAnswers(next);
          }}>
          <option value="unknown">I need to check</option>
          <option value="yes">I meet this condition</option>
          <option value="no">I do not meet this condition</option>
        </select>
      </label>)}
      <label>Optional interest<input value={interest} autoComplete="off" maxLength={80}
        onChange={e => setInterest(e.target.value)} style={{display:"block",width:"100%",minHeight:44}}/></label>
      {fit && <p>{matches ? "Related topic found" : "No related topic found"}. Topic matches do not change eligibility.</p>}
    </details>
    <p role="status">{assess(rules, answers)}</p>
    {info.readiness.canStart && !info.stale && children}
  </section>;
}
