"use client";

import { useState } from "react";
import { generateDemoLearner, inspectLearnerIntelligence } from "@/lib/studio/tools";

export default function IntelligenceInspector() {
  const learner = generateDemoLearner();
  const [sample, setSample] = useState(true);
  const stages = sample ? inspectLearnerIntelligence(learner.courses, learner.trustScore) : inspectLearnerIntelligence([]);

  return (
    <main style={page}>
      <p style={eyebrow}>Intelligence Inspector</p>
      <h1 style={pageTitle}>How coursework shapes guidance</h1>
      <p style={body}>Compare a fictional learner’s courses with an empty record. These examples do not check eligibility or access a real account.</p>
      <div role="group" aria-label="Course example" style={controls}>
        <button type="button" style={choice(sample)} aria-pressed={sample} onClick={() => setSample(true)}>Sample courses</button>
        <button type="button" style={choice(!sample)} aria-pressed={!sample} onClick={() => setSample(false)}>No courses</button>
      </div>
      <p role="status" style={body}>{sample ? learner.courses.map(course => course.name).join(" • ") : "Showing the empty record"}</p>
      <section style={flow} aria-label="Guidance stages">
        {stages.map((stage, i) => (
          <article key={stage.stage} style={card}>
            <div style={number}>{i + 1}</div>
            <div>
              <p style={eyebrow}>{stage.status}</p>
              <h2 style={title}>{stage.stage}</h2>
              <p style={body}>{stage.output}</p>
              {stage.stage === "Oracle" && <a href="/studio/oracle" style={link}>Open the Oracle sample and sources</a>}
            </div>
          </article>
        ))}
      </section>
    </main>
  );
}

const controls: React.CSSProperties = {display:"flex",flexWrap:"wrap",gap:8};
const choice = (selected: boolean): React.CSSProperties => ({
  minHeight:44, padding:"8px 14px", border:"1px solid #0F172A", borderRadius:999,
  color:selected ? "#fff" : "#0F172A", background:selected ? "#0F172A" : "#fff", fontWeight:700,
});
const link: React.CSSProperties = {display:"inline-flex",alignItems:"center",minHeight:44,color:"#1e40af",fontWeight:700};
const page: React.CSSProperties = {padding:"clamp(12px, 4vw, 30px)",overflowWrap:"anywhere",background:"#F8F7F4",minHeight:"100vh"};
const flow: React.CSSProperties = {display:"grid",gap:14};
const card: React.CSSProperties = {display:"flex",gap:14,background:"#fff",border:"1px solid #E2E8F0",borderRadius:20,padding:18,boxShadow:"0 16px 40px rgba(15,23,42,.06)"};
const number: React.CSSProperties = {width:34,height:34,borderRadius:999,background:"#0F172A",color:"#fff",display:"grid",placeItems:"center",fontWeight:950,flex:"0 0 auto"};
const eyebrow: React.CSSProperties = {fontSize:11,letterSpacing:".14em",textTransform:"uppercase",fontWeight:950,color:"#9A3412",margin:0};
const pageTitle: React.CSSProperties = {fontSize:"clamp(26px, 6vw, 42px)",lineHeight:1,color:"#0F172A",margin:"8px 0 22px"};
const title: React.CSSProperties = {fontSize:22,color:"#0F172A",margin:"6px 0"};
const body: React.CSSProperties = {fontSize:14,color:"#64748B",lineHeight:1.55};
