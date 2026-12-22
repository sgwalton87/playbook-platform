"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { AG_SUBJECT_NAMES, AG_REQUIREMENTS } from "@/lib/agCourses";
import { PlaybookCard, PlaybookHero, PlaybookMetric, PlaybookPage } from "@/components/ui/PlaybookPage";
import styles from "./Transcript.module.css";
import RecordDownload from "@/components/playbook-record/RecordDownload";
import TranscriptUploadCard from "@/components/transcript/TranscriptUploadCard";
import {
  buildScholarRecord,
  type CommunityExperience,
  type ScholarRecord,
} from "@/lib/scholar";

export default function TranscriptPage() {
  const router = useRouter();
  const [owner,setOwner] = useState("");
  const [profile, setProfile] = useState<LegacyValue>(null);
  const [scholarRecord, setScholarRecord] = useState<ScholarRecord | null>(null);
  const [agProgress, setAgProgress] = useState<LegacyValue[]>([]);
  const [certificates, setCertificates] = useState<LegacyValue[]>([]);
  const [loading, setLoading] = useState(true);

  const [failed, setFailed] = useState(false);
  const generation = useRef(0);
  const loadTranscript = useCallback(async () => {
    const attempt = ++generation.current;
    setLoading(true);
    try {
      const { data: u, error } = await supabase.auth.getUser();
      if (attempt !== generation.current) return;
      if (error) throw new Error();
      if (!u.user) { router.replace("/login"); return; }
      const results = await Promise.all([
        supabase.from("profiles").select("*").eq("id", u.user.id).single(),
        supabase.from("ag_progress").select("*").eq("user_id", u.user.id).order("updated_at", { ascending: false }),
        supabase.from("learning_credentials").select("id,course_slug,credential_name,issued_at,evidence").eq("user_id", u.user.id),
        supabase.from("student_activities").select("*").eq("student_id", u.user.id),
      ]);
      if (attempt !== generation.current) return;
      if (results.some(result => result.error || result.data == null)) throw new Error();
      const [{ data: p }, { data: ag }, { data: credentials }, { data: acts }] = results;
      if (!Array.isArray(ag) || !Array.isArray(credentials) || !Array.isArray(acts)) throw new Error();
      const certs = (credentials || []).map((credential: LegacyValue) => ({
        id: credential.id,
        course_slug: credential.course_slug,
        certificate_name: credential.credential_name,
        issued_at: credential.issued_at,
        evidence: credential.evidence,
      }));
      setOwner(u.user.id);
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
  const activities = scholarRecord?.community.activities ?? [];
  const student = profile?.full_name || [profile?.first_name, profile?.last_name].filter(Boolean).join(" ");
  const details = [student, academic?.school, academic?.graduationYear && `Class of ${academic.graduationYear}`];
  const scores = [
    ["Weighted GPA", academic?.weightedGpa ?? academic?.gpa],
    ["Unweighted GPA", academic?.unweightedGpa],
    ["SAT score", academic?.sat.total],
    ["ACT score", academic?.act.composite],
  ] as const;

  return (
    <PlaybookPage>
      <div className={styles.page} data-testid="transcript-journey" data-visual-canon="PGTR-001">
        <PlaybookHero eyebrow="My academic record" title="Transcript" subtitle={details.filter(Boolean).join(" · ")}>
          {!failed && !loading && owner && (
            <details className={styles.actions}>
              <summary>Save or print</summary>
              <form action="/api/record/transcript" method="post">
                <input type="hidden" name="owner" value={owner} />
                <button name="mode" value="inline" type="submit">
                  Open PDF to print or share
                  <small>On iPhone, tap Share, then Save to Files or Print.</small>
                </button>
                <button name="mode" value="attachment" type="submit">
                  Download PDF
                  <small>Save an unofficial copy of your transcript.</small>
                </button>
              </form>
              <RecordDownload owner={owner} learning/>
            </details>
          )}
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
          {certificates.length > 0 && <PlaybookCard title="Playbook Verified Credentials">
            <div className={styles.scroll} role="region" aria-label="Credentials" tabIndex={0}>
              <table><thead><tr><th>Credential</th><th>Issued</th><th>Status</th></tr></thead>
                <tbody>{certificates.map(c => <tr key={c.id}><th scope="row">{c.certificate_name || c.course_slug}</th>
                  <td data-label="Issued">{c.issued_at ? new Date(c.issued_at).toLocaleDateString() : "—"}</td><td data-label="Status">Evidence-backed</td></tr>)}</tbody>
              </table>
            </div>
          </PlaybookCard>}
          {activities.length > 0 && <PlaybookCard title="Activities & Experience">
            <div className={styles.scroll} role="region" aria-label="Activities" tabIndex={0}>
              <table><thead><tr><th>Activity</th><th>Type</th><th>Organization</th><th>Hours</th></tr></thead>
                <tbody>{activities.map((a: CommunityExperience) => <tr key={a.id}><th scope="row">{a.name}</th>
                  <td data-label="Type">{a.type}</td><td data-label="Organization">{a.organization || "—"}</td><td data-label="Hours">{a.hours ?? "—"}</td></tr>)}</tbody>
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
