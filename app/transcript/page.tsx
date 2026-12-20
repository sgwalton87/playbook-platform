"use client";

import { loadCourseCredentialRecords } from "@/lib/scholar/course-credential-records";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { AG_SUBJECT_NAMES, AG_REQUIREMENTS } from "@/lib/agCourses";
import { PlaybookCard, PlaybookHero, PlaybookMetric, PlaybookPage } from "@/components/ui/PlaybookPage";
import styles from "./Transcript.module.css";
import SectionPdf from "@/components/playbook-record/SectionPdf";
import RecordDownload from "@/components/playbook-record/RecordDownload";
import { academicNumber } from "@/lib/scholar/academic-values";
import TranscriptUploadCard from "@/components/transcript/TranscriptUploadCard";
import {
  buildScholarRecord,
  type ScholarRecord,
} from "@/lib/scholar";

export default function TranscriptPage() {
  const router = useRouter();
  const [profile, setProfile] = useState<LegacyValue>(null);
  const [scholarRecord, setScholarRecord] = useState<ScholarRecord | null>(null);
  const [agProgress, setAgProgress] = useState<LegacyValue[]>([]);
  const [certificates, setCertificates] = useState<LegacyValue[]>([]);
  const [recordLoadedAt, setRecordLoadedAt] = useState("");
  const [loading, setLoading] = useState(true);

  const [failed, setFailed] = useState(false);
  const [owner,setOwner]=useState("");
  const generation = useRef(0);
  const loadTranscript = useCallback(async () => {
    const attempt = ++generation.current;
    setLoading(true);
    try {
      const { data: u, error } = await supabase.auth.getUser();
      if (attempt !== generation.current) return;
      if (error) throw new Error();
      if (!u.user) { router.replace("/login"); return; }
      const [profileResult, agResult, credentials, activityResult] = await Promise.all([
        supabase.from("profiles").select("*").eq("id", u.user.id).single(),
        supabase.from("ag_progress").select("*").eq("user_id", u.user.id).order("updated_at", { ascending: false }),
        loadCourseCredentialRecords(supabase, u.user.id, { fields: "evidence" }),
        supabase.from("student_activities").select("*").eq("student_id", u.user.id),
      ]);
      if (attempt !== generation.current) return;
      if ([profileResult, agResult, activityResult].some(result => result.error || result.data == null)) throw new Error();
      const { data: p } = profileResult;
      const { data: ag } = agResult;
      const { data: acts } = activityResult;
      if (!Array.isArray(ag) || !Array.isArray(credentials) || !Array.isArray(acts)) throw new Error();
      const certs = credentials.map((credential) => ({
        id: credential.id,
        course_slug: credential.course_slug,
        certificate_name: credential.credential_name,
        issued_at: credential.issued_at,
        evidence: credential.evidence,
        standing: credential.standing,
      }));
      setProfile(p);
      const record = buildScholarRecord({ profile: p, agProgress: ag || [], certificates: certs, activities: acts || [] });
      setScholarRecord(record);
      setOwner(u.user.id);
      setAgProgress(record.academics.agProgress.map((a)=>({
        subject: a.subject,
        years_completed: a.yearsCompleted,
        years_required: a.yearsRequired,
        in_progress: a.inProgress,
        courses_taken: a.coursesTaken,
        current_course: a.currentCourse,
      })));
      setCertificates(certs);
      setRecordLoadedAt(new Date().toISOString());
      setFailed(false);
    } catch {
      if (attempt === generation.current) setFailed(true);
    } finally {
      if (attempt === generation.current) setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    const requests = generation;
    const hydration = window.setTimeout(() => { void loadTranscript(); }, 0);
    return () => {
      requests.current += 1;
      window.clearTimeout(hydration);
    };
  }, [loadTranscript]);

  const retry = <div role="alert">
    <p>We couldn’t load your complete academic record. Retry to see your latest information.</p>
    <button type="button" disabled={loading} onClick={() => void loadTranscript()}>Retry loading transcript</button>
  </div>;
  if (failed && !scholarRecord) return <PlaybookPage>{retry}</PlaybookPage>;
  if (loading && !scholarRecord) return <PlaybookPage><p role="status">Connecting your private academic record…</p></PlaybookPage>;

  const academic = scholarRecord?.academics;
  const agDone = academic?.agSummary.subjectsMet ?? 0;
  const reported = academic?.agSummary.subjectsReported ?? 0;
  const activities = (scholarRecord?.community.activities ?? []).map(activity => ({
    ...activity,
    reportedHours: academicNumber(activity.raw.total_hours ?? activity.raw.hours ?? activity.raw.volunteer_hours),
  }));
  const student = profile?.full_name || [profile?.first_name, profile?.last_name].filter(Boolean).join(" ");
  const details = [student, academic?.school, academic?.graduationYear && `Class of ${academic.graduationYear}`];
  const scores = [
    ["Weighted GPA", academic?.weightedGpa ?? academic?.gpa],
    ["Unweighted GPA", academic?.unweightedGpa],
    ["SAT score", academic?.sat.total],
    ["ACT score", academic?.act.composite],
  ] as const;

  const transcript=[
    {title:"Student",lines:[details.filter(Boolean).join(" · ")||"Name not recorded"]},
    {title:"Academic overview",lines:scores.map(([name,value])=>name+"   /   "+(value??"Not reported"))},
    {title:"A-G requirements",lines:Object.entries(AG_REQUIREMENTS).map(([key,required])=>{
      const row=agProgress.find(entry=>entry.subject===key);
      return [key+" · "+AG_SUBJECT_NAMES[key],(row?.years_completed??"—")+" of "+required+" years",
        ...(row?.courses_taken??[]),row?.current_course?row.current_course+" (in progress)":""
      ].filter(Boolean).join("   /   ");
    })},
    {title:"Credentials",keepHeadingWithFirstLine:true,lines:certificates.length ? [
      `Record loaded at ${recordLoadedAt} (UTC). Status may change. This PDF does not verify current standing.`,
      ...certificates.map(c=>[c.certificate_name||c.course_slug,c.issued_at?.slice(0,10),c.standing === "withdrawn" ? "Withdrawn at load" : "Active at load"].filter(Boolean).join("   /   ")),
    ] : []},
    {title:"Activities",lines:activities.map(a=>[a.name,a.type,a.organization,a.reportedHours == null ? "Hours not reported" : a.reportedHours + " hours"].filter(Boolean).join("   /   "))}
  ].filter(section=>section.lines.length);
  return (
    <PlaybookPage>
      <div className={styles.page} data-testid="transcript-journey" data-visual-canon="PGTR-001">
        <PlaybookHero eyebrow="My academic record" title="Transcript" subtitle={details.filter(Boolean).join(" · ")}>
          {!failed && !loading && <div className={styles.actions}>
            <SectionPdf label="Preview transcript" transcript={transcript}/>
            {owner && <RecordDownload owner={owner} learning/>}
          </div>}
        </PlaybookHero>
        <div className={styles.content}>
          <div className={styles.upload}>
            <TranscriptUploadCard onParsed={() => void loadTranscript()} />
          </div>
          {loading ? <p role="status">Refreshing academic record…</p> : failed ? retry : <>
          <section aria-label="Academic summary" className={styles.metrics}>
            <PlaybookMetric label="A–G subjects met" value={reported === 7 ? `${agDone} of 7 · ${Math.round(agDone / 7 * 100)}%` : `${agDone} met · ${reported}/7 reported`} />
            {scores.map(([label, value]) => <PlaybookMetric key={label} label={label} value={String(value ?? "—")} />)}
          </section>
          {(academic?.dreamSchool || academic?.intendedMajor) && (
            <PlaybookCard eyebrow="College goal">
              <strong>{academic?.dreamSchool}</strong>
              {academic?.intendedMajor && <p>Intended major · {academic.intendedMajor}</p>}
            </PlaybookCard>
          )}
          <PlaybookCard eyebrow="UC / CSU" title="A–G requirements">
            <p>Compare completed years with the years required for each subject. A dash means no value was reported.</p>
            <div className={styles.scroll} role="region" aria-label="A-G education requirements" tabIndex={0}>
              <table>
                <thead><tr>{["Subject", "Courses", "Completed", "Required", "Status"].map(label => <th scope="col" key={label}>{label}</th>)}</tr></thead>
                <tbody>{Object.entries(AG_REQUIREMENTS).map(([key, required]) => {
                  const progress = agProgress.find(row => row.subject === key);
                  const completed = progress?.years_completed;
                  const done = completed != null && completed >= Number(required);
                  const courses = progress?.courses_taken ?? [];
                  const current = progress?.current_course;
                  return (
                    <tr key={key}>
                      <th scope="row">{key} · {AG_SUBJECT_NAMES[key]}</th>
                      <td data-label="Courses">
                        {courses.map((course: string, index: number) => <div key={index}>{course}</div>)}
                        {current && <div>{current} (in progress)</div>}
                        {!courses.length && !current && "No courses logged yet"}
                      </td>
                      <td data-label="Completed">{completed ?? "—"}</td><td data-label="Required">{String(required)}</td>
                      <td data-label="Status">{done ? <span className={styles.met}>Met</span> : progress?.in_progress ?
                        <span className={styles.ongoing}>In progress</span> : completed == null ? "Not reported" : "Needed"}</td>
                    </tr>
                  );
                })}</tbody>
              </table>
            </div>
          </PlaybookCard>
          {certificates.length > 0 && <PlaybookCard title="Playbook Course Certificates">
            <div className={styles.scroll} role="region" aria-label="Credentials" tabIndex={0}>
              <table><thead><tr><th>Credential</th><th>Issued</th><th>Status</th></tr></thead>
                <tbody>{certificates.map(c => <tr key={c.id}><th scope="row">{c.certificate_name || c.course_slug}</th>
                  <td data-label="Issued">{c.issued_at ? new Date(c.issued_at).toLocaleDateString() : "—"}</td><td data-label="Status">{c.standing === "withdrawn" ? "Withdrawn" : "Active"}</td></tr>)}</tbody>
              </table>
            </div>
          </PlaybookCard>}
          {activities.length > 0 && <PlaybookCard title="Activities & Experience">
            <div className={styles.scroll} role="region" aria-label="Activities" tabIndex={0}>
              <table><thead><tr><th>Activity</th><th>Type</th><th>Organization</th><th>Hours</th></tr></thead>
                <tbody>{activities.map(a => <tr key={a.id}><th scope="row">{a.name}</th>
                  <td data-label="Type">{a.type}</td><td data-label="Organization">{a.organization || "—"}</td><td data-label="Hours">{a.reportedHours ?? "—"}</td></tr>)}</tbody>
              </table>
            </div>
          </PlaybookCard>}
          <footer>Generated by Playbook Series Inc. · {new Date().toLocaleDateString()}</footer>
          </>}
        </div>
      </div>
    </PlaybookPage>
  );
}
