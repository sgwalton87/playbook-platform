"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { AG_SUBJECT_NAMES, AG_REQUIREMENTS } from "@/lib/agCourses";
import { PlaybookStoryBanner } from "@/components/brand-story";
import { PLAYBOOK_QUOTES, PLAYBOOK_STORY_IMAGES } from "@/lib/brand-story";
import TranscriptUploadCard from "@/components/transcript/TranscriptUploadCard";
import {
  buildScholarRecord,
  type CommunityExperience,
  type ScholarRecord,
} from "@/lib/scholar";

const T={navy:"#0F172A",cream:"#F8F7F4",surface:"#FFFFFF",surface2:"#F1F5F9",ink:"#0F172A",muted:"#64748B",faint:"#94A3B8",line:"#E2E8F0",orange:"#F97316",orangeL:"#FFF7ED",green:"#10B981",greenL:"#ECFDF5",amber:"#F59E0B",red:"#E24B4A",blue:"#3B82F6",purple:"#8B5CF6",mono:"'Space Mono',monospace",sans:"'Hanken Grotesk',system-ui,sans-serif",anton:"'Anton',sans-serif"};

export default function TranscriptPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<LegacyValue>(null);
  const [scholarRecord, setScholarRecord] = useState<ScholarRecord | null>(null);
  const [agProgress, setAgProgress] = useState<LegacyValue[]>([]);
  const [certificates, setCertificates] = useState<LegacyValue[]>([]);
  const [loading, setLoading] = useState(true);

  const loadTranscript = useCallback(async () => {
    const { data: u } = await supabase.auth.getUser();
    if (!u.user) { router.replace("/login"); return; }
    const [{ data: p }, { data: ag }, { data: credentials }, { data: acts }] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", u.user.id).single(),
      supabase.from("ag_progress").select("*").eq("user_id", u.user.id).order("updated_at", { ascending: false }),
      supabase.from("learning_credentials").select("id,course_slug,credential_name,issued_at,evidence").eq("user_id", u.user.id),
      supabase.from("student_activities").select("*").eq("student_id", u.user.id),
    ]);
    const certs = (credentials || []).map((credential: LegacyValue) => ({
      id: credential.id,
      course_slug: credential.course_slug,
      certificate_name: credential.credential_name,
      issued_at: credential.issued_at,
      evidence: credential.evidence,
    }));
    setProfile(p);
    const record = buildScholarRecord({ profile: p, agProgress: ag || [], certificates: certs, activities: acts || [] });
    setScholarRecord(record);
    setAgProgress(record.academics.agProgress.map((a)=>({
      subject: a.subject,
      years_completed: a.yearsCompleted,
      years_required: a.yearsRequired,
      in_progress: a.inProgress,
      courses_taken: a.coursesTaken,
      current_course: a.currentCourse,
    })));
    setCertificates(certs);
    setLoading(false);
  }, [router]);

  useEffect(() => {
    const hydration = window.setTimeout(() => { void loadTranscript(); }, 0);
    return () => window.clearTimeout(hydration);
  }, [loadTranscript]);

  if (loading) return <main data-testid="transcript-journey" data-visual-canon="PGTR-001" style={{minHeight:"100vh",padding:"28px 32px",background:"linear-gradient(135deg,#EEF4FA,#F7F3F7)",fontFamily:T.mono,fontSize:12,color:T.muted}}>Connecting your private academic record…</main>;

  const academic = scholarRecord?.academics;
  const agDone = academic?.agSummary.subjectsMet ?? 0;
  const reported = academic?.agSummary.subjectsReported ?? 0;

  const communityActivities = scholarRecord?.community.activities ?? [];

  return (
    <main data-testid="transcript-journey" data-visual-canon="PGTR-001" style={{minHeight:"100vh",padding:"24px clamp(16px,3vw,36px) 48px",background:"radial-gradient(circle at 90% 0%,rgba(249,115,22,.10),transparent 28rem),linear-gradient(135deg,#EEF4FA,#F7F3F7)"}}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Anton&family=Hanken+Grotesk:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap');*,*::before,*::after{box-sizing:border-box;}@media print{.no-print{display:none!important;}}@media(max-width:900px){.transcript-layout{flex-direction:column!important;}.transcript-sidebar{position:static!important;width:100%!important;display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;}.transcript-main{width:100%!important;}.transcript-title-row,.transcript-record-heading,.transcript-footer{align-items:flex-start!important;flex-direction:column!important;gap:12px!important;}.transcript-record-heading>div:last-child{text-align:left!important;}.transcript-meta-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;}.transcript-table-scroll{max-width:100%;overflow-x:auto!important;-webkit-overflow-scrolling:touch;}.transcript-table{min-width:720px;}}@media(max-width:520px){.transcript-sidebar,.transcript-meta-grid{grid-template-columns:1fr!important;}.transcript-title-row h1{margin-bottom:0!important;}.transcript-table{min-width:660px;}}`}</style>
      <div style={{marginBottom:24}}>
        <PlaybookStoryBanner
          eyebrow="The Playbook Transcript"
          title="Your record is the map."
          body={PLAYBOOK_QUOTES.transcript}
          imageSrc={PLAYBOOK_STORY_IMAGES.academic}
          imageAlt="Scholars preparing for college and opportunity"
        />
      </div>

      <div className="transcript-layout" style={{display:"flex",gap:24,alignItems:"flex-start",width:"100%"}}>
        <div className="no-print transcript-sidebar" style={{width:260,flexShrink:0,display:"flex",flexDirection:"column",gap:14,position:"sticky",top:28}}>
          {academic?.dreamSchool&&(
            <div style={{background:T.navy,borderRadius:14,padding:"16px"}}>
              <div style={{fontFamily:T.mono,fontSize:9,letterSpacing:"0.14em",textTransform:"uppercase",color:"rgba(248,247,244,.4)",marginBottom:8}}>Dream school</div>
              <div style={{fontSize:14,fontWeight:700,color:"#F8F7F4",marginBottom:4}}>🎓 {academic?.dreamSchool}</div>
              {academic?.intendedMajor&&<div style={{fontSize:12,color:"rgba(248,247,244,.5)"}}>Intended major: {academic?.intendedMajor}</div>}
            </div>
          )}
          <div style={{background:T.navy,borderRadius:16,padding:"18px 16px",color:"#F8F7F4"}}>
            <div style={{fontFamily:T.mono,fontSize:9,letterSpacing:"0.14em",textTransform:"uppercase",color:"rgba(248,247,244,.72)",marginBottom:10}}>College readiness</div>
            <div style={{fontFamily:T.anton,fontSize:52,color:agDone===7?T.green:T.orange,lineHeight:1,marginBottom:4}}>{reported===7 ? Math.round((agDone/7)*100)+"%" : "—"}</div>
            <div style={{fontSize:12,color:"rgba(248,247,244,.5)",marginBottom:12}}>{agDone} subjects met · {reported}/7 reported</div>
            <div style={{background:"rgba(255,255,255,.1)",borderRadius:999,height:6,overflow:"hidden"}}><div style={{background:agDone===7?T.green:T.orange,height:"100%",width:`${reported===7 ? Math.round((agDone/7)*100)+"%" : "—"}`,borderRadius:999}}/></div>
          </div>
          <div style={{background:T.surface,border:`0.5px solid ${T.line}`,borderRadius:14,padding:"16px"}}>
            <div style={{fontFamily:T.mono,fontSize:9,letterSpacing:"0.14em",textTransform:"uppercase",color:T.muted,marginBottom:12}}>Academic stats</div>
            {[{label:"Weighted GPA",val:academic?.weightedGpa||academic?.gpa||"—",color:T.green},{label:"Unweighted GPA",val:academic?.unweightedGpa||"—",color:T.blue},{label:"SAT Score",val:academic?.sat.total||"—",color:T.purple},{label:"ACT Score",val:academic?.act.composite||"—",color:T.amber},{label:"Grad year",val:academic?.graduationYear||"—",color:T.orange}].map(({label,val,color})=>(
              <div key={label} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 0",borderBottom:`0.5px solid ${T.line}`}}><span style={{fontSize:12,color:T.muted}}>{label}</span><span style={{fontFamily:T.mono,fontSize:13,fontWeight:700,color}}>{val}</span></div>
            ))}
          </div>
          <div style={{background:T.surface,border:`0.5px solid ${T.line}`,borderRadius:14,padding:"16px"}}>
            <div style={{fontFamily:T.mono,fontSize:9,letterSpacing:"0.14em",textTransform:"uppercase",color:T.muted,marginBottom:12}}>UC/CSU A-G Requirements</div>
            {Object.entries(AG_REQUIREMENTS).map(([letter,req])=>{
              const years=agProgress.find(a=>a.subject===letter)?.years_completed; const done=years!=null && Number(years)>=Number(req); const pct=years==null?0:Math.min((Number(years)/Number(req))*100,100);
              return <div key={letter} style={{marginBottom:8}}><div style={{display:"flex",justifyContent:"space-between",marginBottom:3}}><span style={{fontSize:11,color:T.ink}}><strong style={{color:done?T.green:T.orange}}>{letter}</strong> — {AG_SUBJECT_NAMES[letter]}</span><span style={{fontFamily:T.mono,fontSize:10,color:done?T.green:T.muted}}>{years==null?"Not reported":years+"/"+String(req)+"yr"}</span></div><div style={{background:T.line,borderRadius:999,height:4,overflow:"hidden"}}><div style={{background:done?T.green:T.orange,height:"100%",width:`${pct}%`,borderRadius:999}}/></div></div>;
            })}
          </div>
        </div>

        <div className="transcript-main" style={{flex:1,minWidth:0}}>
          <p className="no-print"><a style={{color:T.navy,fontWeight:700}} href="/api/record/learning" download>Download A–G progress, credentials and badges (JSON)</a></p>
          <TranscriptUploadCard onParsed={() => void loadTranscript()} />
          <div className="no-print transcript-title-row" style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:24}}><h1 style={{fontFamily:T.anton,fontWeight:400,fontSize:28,textTransform:"uppercase",color:T.ink}}>Academic Transcript</h1><button onClick={()=>window.print()} style={{fontFamily:T.mono,fontSize:11,fontWeight:700,letterSpacing:"0.06em",textTransform:"uppercase",background:T.navy,color:"#fff",border:"none",borderRadius:12,padding:"10px 20px",cursor:"pointer"}}>🖨 Print / Save PDF</button></div>
          <div style={{background:T.navy,borderRadius:16,padding:"24px 28px",marginBottom:20,color:"#F8F7F4"}}>
            <div className="transcript-record-heading" style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}><div><div style={{fontFamily:T.mono,fontSize:10,letterSpacing:"0.18em",textTransform:"uppercase",color:T.orange,marginBottom:6}}>Official Academic Record</div><h2 style={{fontFamily:T.anton,fontWeight:400,fontSize:32,textTransform:"uppercase",lineHeight:.95,marginBottom:4}}>{profile?.full_name||`${profile?.first_name||""} ${profile?.last_name||""}`.trim()||"Student"}</h2><div style={{fontSize:13,color:"rgba(248,247,244,.6)"}}>{academic?.school||"School not set"} · Class of {academic?.graduationYear||"—"}</div></div><div style={{textAlign:"right"}}><div style={{fontSize:12,color:"rgba(248,247,244,.5)",marginBottom:4}}>Cumulative GPA</div><div style={{fontFamily:T.anton,fontSize:36,color:T.orange,lineHeight:1}}>{academic?.weightedGpa||academic?.gpa||"—"}</div><div style={{fontSize:11,color:"rgba(248,247,244,.72)"}}>Weighted</div></div></div>
          </div>
          <div style={{marginBottom:24}}>
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14}}><div style={{flex:1,height:1,background:T.line}}/><span style={{fontFamily:T.mono,fontSize:10,letterSpacing:"0.16em",textTransform:"uppercase",color:T.muted,padding:"0 12px"}}>A-G Education Requirements</span><div style={{flex:1,height:1,background:T.line}}/></div>
            <div className="transcript-table-scroll" role="region" aria-label="A-G education requirements" tabIndex={0} style={{border:`0.5px solid ${T.line}`,borderRadius:12,overflow:"hidden"}}><table className="transcript-table" style={{width:"100%",borderCollapse:"collapse",fontSize:13}}><thead><tr style={{background:T.navy,color:"#F8F7F4"}}>{["A-G","Subject","Courses","Completed","Required","Status"].map(h=><th key={h} style={{padding:"10px 14px",textAlign:h==="Completed"||h==="Required"||h==="Status"?"center":"left",fontFamily:T.mono,fontSize:10,letterSpacing:"0.1em",textTransform:"uppercase",fontWeight:700}}>{h}</th>)}</tr></thead><tbody>
              {Object.entries(AG_REQUIREMENTS).map(([key,required],i)=>{const prog=agProgress.find(a=>a.subject===key);const completed=prog?.years_completed;const done=completed!=null && completed>=Number(required);const inProg=prog?.in_progress&&!done;const courses=prog?.courses_taken||[];const currentCourse=prog?.current_course;return <tr key={key} style={{borderBottom:`0.5px solid ${T.line}`,background:i%2===0?T.surface:T.surface2}}><td style={{padding:"12px 14px",fontFamily:T.mono,fontWeight:700,fontSize:15,color:done?T.green:inProg?T.amber:T.muted}}>{key}</td><td style={{padding:"12px 14px",fontWeight:600,color:T.ink}}>{AG_SUBJECT_NAMES[key]}</td><td style={{padding:"12px 14px",color:T.muted,fontSize:12}}>{courses.length>0?<div style={{display:"flex",flexWrap:"wrap",gap:4}}>{courses.map((c:string)=><span key={c} style={{background:T.navy,color:"#F8F7F4",borderRadius:999,padding:"2px 8px",fontSize:11,fontWeight:500}}>{c}</span>)}{currentCourse&&<span style={{background:T.orangeL,color:T.orange,borderRadius:999,padding:"2px 8px",fontSize:11,fontWeight:500}}>{currentCourse} (in progress)</span>}</div>:<span style={{color:"#475569",fontStyle:"italic"}}>{inProg&&currentCourse?currentCourse+" (in progress)":"No courses logged yet"}</span>}</td><td style={{padding:"12px 14px",textAlign:"center",fontFamily:T.mono,fontWeight:700,fontSize:14,color:done?T.green:inProg?T.amber:T.ink}}>{completed??"—"}</td><td style={{padding:"12px 14px",textAlign:"center",fontFamily:T.mono,fontSize:13,color:T.muted}}>{String(required)}</td><td style={{padding:"12px 14px",textAlign:"center"}}>{done?<span style={{background:T.greenL,color:"#047857",borderRadius:999,padding:"3px 10px",fontSize:11,fontWeight:700,fontFamily:T.mono}}>✓ Met</span>:inProg?<span style={{background:T.orangeL,color:"#92400E",borderRadius:999,padding:"3px 10px",fontSize:11,fontWeight:700,fontFamily:T.mono}}>In progress</span>:<span style={{background:T.surface2,color:"#475569",borderRadius:999,padding:"3px 10px",fontSize:11,fontWeight:700,fontFamily:T.mono}}>{completed==null?"Not reported":"Needed"}</span>}</td></tr>;})}
            </tbody></table></div>
          </div>
          {certificates.length>0&&<div style={{marginBottom:24}}><div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14}}><div style={{flex:1,height:1,background:T.line}}/><span style={{fontFamily:T.mono,fontSize:10,letterSpacing:"0.16em",textTransform:"uppercase",color:T.muted,padding:"0 12px"}}>Playbook Verified Credentials</span><div style={{flex:1,height:1,background:T.line}}/></div><div style={{border:`0.5px solid ${T.line}`,borderRadius:12,overflow:"hidden"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}><thead><tr style={{background:T.navy,color:"#F8F7F4"}}><th style={{padding:"10px 14px",textAlign:"left"}}>Credential</th><th style={{padding:"10px 14px",textAlign:"left"}}>Issued</th><th style={{padding:"10px 14px",textAlign:"center"}}>Status</th></tr></thead><tbody>{certificates.map((c:LegacyValue,i:number)=><tr key={c.id} style={{borderBottom:`0.5px solid ${T.line}`,background:i%2===0?T.surface:T.surface2}}><td style={{padding:"12px 14px",fontWeight:600,color:T.ink}}>{c.certificate_name||c.course_slug}</td><td style={{padding:"12px 14px",color:T.muted,fontFamily:T.mono,fontSize:12}}>{c.issued_at?new Date(c.issued_at).toLocaleDateString():"—"}</td><td style={{padding:"12px 14px",textAlign:"center"}}><span style={{background:T.greenL,color:T.green,borderRadius:999,padding:"3px 10px",fontSize:11,fontWeight:700}}>✓ Evidence-backed</span></td></tr>)}</tbody></table></div></div>}
          {communityActivities.length>0&&<div style={{marginBottom:24}}><div style={{display:"flex",alignItems:"center",gap:10,marginBottom:14}}><div style={{flex:1,height:1,background:T.line}}/><span style={{fontFamily:T.mono,fontSize:10,letterSpacing:"0.16em",textTransform:"uppercase",color:T.muted,padding:"0 12px"}}>Activities & Experience</span><div style={{flex:1,height:1,background:T.line}}/></div><div style={{border:`0.5px solid ${T.line}`,borderRadius:12,overflow:"hidden"}}><table style={{width:"100%",borderCollapse:"collapse",fontSize:13}}><tbody>{communityActivities.map((a:CommunityExperience,i:number)=><tr key={a.id} style={{borderBottom:`0.5px solid ${T.line}`,background:i%2===0?T.surface:T.surface2}}><td style={{padding:"12px 14px",fontWeight:600,color:T.ink}}>{a.name}</td><td style={{padding:"12px 14px",color:T.muted}}>{a.type}</td><td style={{padding:"12px 14px",color:T.muted}}>{a.organization||"—"}</td><td style={{padding:"12px 14px",textAlign:"center",fontFamily:T.mono,fontWeight:700,color:T.ink}}>{a.hours||"—"}</td></tr>)}</tbody></table></div></div>}
          <div className="transcript-footer" style={{borderTop:`0.5px solid ${T.line}`,paddingTop:16,display:"flex",justifyContent:"space-between",alignItems:"center"}}><div style={{fontFamily:T.mono,fontSize:10,color:"#475569"}}>Generated by Playbook Series Inc.</div><div style={{fontFamily:T.mono,fontSize:10,color:"#475569"}}>{new Date().toLocaleDateString()}</div></div>
        </div>
      </div>
    </main>
  );
}
