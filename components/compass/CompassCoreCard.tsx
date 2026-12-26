"use client";

import type { AcademicCourse } from "@/lib/academic-intelligence/types";
import { buildCompassReport } from "@/lib/compass";
import CompassDeferral from "./CompassDeferral";
import CompassRecommendationDetails from "./CompassRecommendationDetails";
import { useMemo } from "react";

export default function CompassCoreCard({ courses = [], trustScore, dataState = "ready", owner, generatedAt }: { courses?: AcademicCourse[]; trustScore?: number; owner?: string; generatedAt?: string; dataState?: "loading" | "ready" | "error" }) {
  const report = useMemo(() => buildCompassReport({ courses, trustScore }), [courses, trustScore]);

  return (
    <section style={{background:"#fff",border:"1px solid #E2E8F0",borderRadius:24,padding:24}}>
      <p style={{fontSize:11,letterSpacing:"0.14em",textTransform:"uppercase",color:"#64748B",fontWeight:800}}>
        Compass guidance
      </p>

      {dataState === "loading" && <p role="status">Checking your course progress…</p>}
      {dataState === "error" && <p role="alert">Compass couldn’t load your course progress. Select Refresh Record to try again.</p>}
      {dataState === "ready" && courses.length === 0 && (
        <p role="status" style={{color:"#475569",lineHeight:1.6}}>
          No usable A–G progress is available yet. Review your academic information in your Record.
        </p>
      )}

      {dataState === "ready" && courses.length > 0 && <div style={{display:"flex",flexWrap:"wrap",justifyContent:"space-between",gap:20,alignItems:"flex-start"}}>
        <div>
          <h1 style={{fontSize:36,lineHeight:1,color:"#0F172A",margin:"8px 0"}}>
            {report.headline}
          </h1>
          <p style={{fontSize:14,color:"#64748B",lineHeight:1.6}}>
            {report.summary}
          </p>
        </div>

        <div style={{fontSize:report.provisional ? 16 : 46,fontWeight:900,color:"#F97316"}}>
          {report.provisional ? "Provisional" : `${report.score}%`}
        </div>
      </div>}

      {dataState === "ready" && courses.length > 0 && <div style={{display:"grid",gap:12,marginTop:22}}>
        {report.recommendations.map(rec => {
          const instructions = <>
            <p>{rec.explanation}</p>
            {owner && <CompassRecommendationDetails recommendation={rec} missingInputs={report.missingInputs}
              generatedAt={generatedAt} />}
            <ul>{rec.nextSteps.slice(0,3).map(step => <li key={step}>{step}</li>)}</ul>
          </>;
          return (
          <div key={rec.id} style={{border:"1px solid #E2E8F0",borderRadius:18,padding:16}}>
            <div style={{fontSize:11,fontWeight:900,color:"#F97316",textTransform:"uppercase"}}>
              {rec.priority} priority
            </div>
            <h3 style={{fontSize:18,color:"#0F172A",margin:"4px 0"}}>
              {rec.title}
            </h3>
            {owner ? <CompassDeferral owner={owner} action={rec.id} title={rec.title}>{instructions}</CompassDeferral> : instructions}
          </div>
          );
        })}
      </div>}
    </section>
  );
}
