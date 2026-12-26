"use client";

import { useState } from "react";
import { generateDemoLearner } from "@/lib/studio/tools";
import { askOracle } from "@/lib/oracle";

export default function OracleConsole() {
  const learner = generateDemoLearner();
  const [question, setQuestion] = useState("What scholarships match this student?");
  const answer = askOracle({ question, courses: learner.courses, trustScore: learner.trustScore });

  return (
    <main style={page}>
      <p style={eyebrow}>Ask Playbook · Demo learner</p>
      <h1 style={pageTitle}>Explore a sample learner record.</h1>
      <p style={body}>This example uses fictional courses and a demo trust score. It does not read your private record. Keep personal information out of the question.</p>

      <section style={card}>
        <label htmlFor="oracle-question">Ask about trust, records, courses or opportunities</label>
        <input autoComplete="off" maxLength={500} id="oracle-question" value={question} onChange={(e) => setQuestion(e.target.value)} style={input} />
        <div style={answerBox} aria-live="polite">
          <strong>{answer.type}</strong>
          <p style={body}>{answer.answer}</p>
          {answer.evidence.length > 0 && <section aria-label="Answer sources">
            <strong>What this example used</strong>
            <ul style={{ ...body, paddingLeft: 20 }}>{answer.evidence.map(item => <li key={item}>{item}</li>)}</ul>
          </section>}
          {answer.type === "records" || answer.type === "trust"
            ? <a style={link} href="/record">Open my own Digital Scholar Record™</a>
            : <div style={chips}>{answer.nextActions.map(action => <span key={action} style={chip}>{action}</span>)}</div>}
        </div>
        <a href="/home" style={link}>Open Ask Playbook for my role</a>
      </section>
    </main>
  );
}

const link: React.CSSProperties = {display:"inline-flex",alignItems:"center",minHeight:44,color:"#1e40af",fontWeight:700};
const page: React.CSSProperties = {padding:"clamp(12px, 4vw, 30px)",overflowWrap:"anywhere",background:"#F8F7F4",minHeight:"100vh"};
const card: React.CSSProperties = {background:"#fff",border:"1px solid #E2E8F0",borderRadius:24,padding:24,boxShadow:"0 16px 40px rgba(15,23,42,.06)"};
const input: React.CSSProperties = {width:"100%",boxSizing:"border-box",border:"1px solid #E2E8F0",borderRadius:16,padding:14,fontSize:16,fontWeight:800,color:"#0F172A"};
const answerBox: React.CSSProperties = {marginTop:16,border:"1px solid #E2E8F0",borderRadius:16,padding:16};
const chips: React.CSSProperties = {display:"flex",gap:8,flexWrap:"wrap",marginTop:12};
const chip: React.CSSProperties = {background:"#FFF7ED",border:"1px solid #FED7AA",color:"#9A3412",borderRadius:999,padding:"7px 10px",fontSize:12,fontWeight:800};
const eyebrow: React.CSSProperties = {fontSize:11,letterSpacing:".14em",textTransform:"uppercase",fontWeight:950,color:"#9A3412",margin:0};
const pageTitle: React.CSSProperties = {fontSize:"clamp(26px, 6vw, 42px)",lineHeight:1,color:"#0F172A",margin:"8px 0 22px"};
const body: React.CSSProperties = {fontSize:14,color:"#64748B",lineHeight:1.6};
