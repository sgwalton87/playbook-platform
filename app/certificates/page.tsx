"use client";

import { loadCourseCredentialRecords } from "@/lib/scholar/course-credential-records";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PlaybookCard, PlaybookGrid, PlaybookHero, PlaybookMetric, PlaybookMetrics, PlaybookPage, PlaybookPill } from "@/components/ui";
import { supabase } from "@/lib/supabaseClient";

type Credential = Awaited<ReturnType<typeof loadCourseCredentialRecords>>[number];
type Course = { slug: string; title: string; pillar: string; status: string; certificate_name: string };

export default function CertificatesPage() {
  const router = useRouter();
  const [collectionQuery, setCollectionQuery] = useState("");
  const [credentials, setCredentials] = useState<Credential[]>([]);
  const [courses, setCourses] = useState<Course[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) { router.replace("/login?next=/certificates"); return; }
      const [credentialRows, courseResult] = await Promise.all([
        loadCourseCredentialRecords(supabase, auth.user.id, { fields: "evidence" }),
        supabase.from("learning_courses").select("slug,title,pillar,status,certificate_name").in("status", ["published", "coming_soon"]).order("sort_order"),
      ]);
      const failure = courseResult.error;
      if (failure) throw failure;
      if (!active) return;
      setCredentials(credentialRows.sort((a, b) => (b.issued_at ?? "").localeCompare(a.issued_at ?? "")));
      setCourses((courseResult.data || []) as Course[]);
    })().catch(() => { if (active) setError("Certificates could not be loaded. Refresh and try again."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [router]);

  const earned = new Set(credentials.map((credential) => credential.course_slug));
  const locked = courses.filter((course) => !earned.has(course.slug));


  const term = collectionQuery.trim().toLowerCase();
  const visibleEntries = term ? credentials.filter((row) =>
    (row.credential_name ?? '').toLowerCase().includes(term) ||
    (row.course_slug ?? '').toLowerCase().includes(term)
  ) : credentials;

  return <PlaybookPage>
    <PlaybookHero eyebrow="Credential Vault" title="Evidence you earned, not decorations you clicked" subtitle="These are Playbook course-completion certificates, not independently verified academic credentials." />
    <PlaybookMetrics><PlaybookMetric label="Active certificates" value={loading ? "…" : error ? "Unavailable" : String(credentials.filter(row => row.standing === "active").length)} /><PlaybookMetric label="Remaining" value={loading ? "…" : error ? "Unavailable" : String(locked.length)} /><PlaybookMetric label="Credential source" value="Learning" /></PlaybookMetrics>
    {error && <div role="alert" style={alert}>{error}</div>}
    {credentials.length > 0 && (
        <section aria-label="Filter earned certificates" style={{ maxWidth: 1180, margin: "16px auto", padding: 16, borderRadius: 16, background: "#fff", color: "#0f172a" }}>
          <label style={{ display: "block", fontWeight: 700 }}>
            Search Certificates
            <input type="search" value={collectionQuery} onChange={(e) => setCollectionQuery(e.target.value)}
              placeholder="Enter course name or slug" style={{ display: "block", boxSizing: "border-box", width: "100%", margin: "8px 0", padding: 12, fontSize: 16, borderRadius: 10, border: "1px solid #64748b", color: "#0f172a", background: "#fff" }} />
          </label>
          <span role="status">{visibleEntries.length ? visibleEntries.length + " of " + credentials.length + " earned certificates" : "No matching earned certificates. Try another search."}</span>
          {collectionQuery && <button type="button" onClick={() => setCollectionQuery("")} style={{ marginLeft: 12, padding: 10, cursor: "pointer", borderRadius: 8, background: "#17365d", color: "#fff" }}>Clear search</button>}
        </section>
      )}
    {loading ? <div style={state}>Loading credential evidence…</div> : error ? null : credentials.length === 0 ? <PlaybookCard eyebrow="Credential Vault" title="Your first credential is still ahead"><p style={copy}>Complete every required module in a published Playbook course. The credential is issued automatically by the governed learning transaction.</p><Link href="/courses" style={primaryLink}>Go to Courses →</Link></PlaybookCard> : <PlaybookGrid min={300}>{visibleEntries.map((credential) => { const course = courses.find((item) => item.slug === credential.course_slug); return <PlaybookCard key={credential.id} eyebrow={course?.pillar || "Playbook Credential"} title={credential.credential_name ?? "Playbook course completion"}><div style={seal} aria-hidden="true">🎓</div><PlaybookPill>Playbook course completion</PlaybookPill>{credential.standing === "withdrawn" && <PlaybookPill>Withdrawn</PlaybookPill>}<p style={copy}>{credential.issued_at ? "Issued " + new Date(credential.issued_at).toLocaleDateString() + "." : "Issue date not available."} {completionDetail(credential.evidence?.completed_modules)}</p>{credential.course_slug && <Link href={`/courses/${encodeURIComponent(credential.course_slug)}`} style={secondaryLink}>Review evidence</Link>}</PlaybookCard>; })}</PlaybookGrid>}
    {!error && locked.length > 0 && <><section style={sectionHeader}><p style={eyebrow}>Still to earn</p><h2 style={heading}>Locked credentials</h2></section><PlaybookGrid min={280}>{locked.map((course) => <PlaybookCard key={course.slug} eyebrow={course.pillar} title={course.certificate_name}><PlaybookPill>{course.status === "coming_soon" ? "Coming soon" : "Locked"}</PlaybookPill><p style={copy}>{course.status === "coming_soon" ? "Curriculum is not published yet." : "Complete the required course modules to issue this credential."}</p>{course.status === "published" && <Link href={`/courses/${course.slug}`} style={secondaryLink}>Open course</Link>}</PlaybookCard>)}</PlaybookGrid></>}
  </PlaybookPage>;
}

function completionDetail(count: unknown) {
  return typeof count === "number" && Number.isSafeInteger(count) && count > 0
    ? `${count} required module${count === 1 ? "" : "s"} recorded.`
    : "Module count not available.";
}

const alert: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 15px", padding: 13, borderRadius: 12, background: "#FEF2F2", border: "1px solid #FCA5A5", color: "#991B1B" };
const state: React.CSSProperties = { maxWidth: 1180, margin: "0 auto", padding: 28, background: "#FFFFFF", borderRadius: 18, color: "#64748B" };
const copy: React.CSSProperties = { color: "#64748B", lineHeight: 1.6 };
const seal: React.CSSProperties = { width: 76, height: 76, margin: "8px 0 14px", borderRadius: 24, display: "grid", placeItems: "center", fontSize: 38, color: "#FFFFFF", background: "linear-gradient(135deg,#0F172A,#1E3A5F 55%,#F97316)" };
const primaryLink: React.CSSProperties = { display: "inline-block", width: "fit-content", padding: "10px 14px", borderRadius: 999, background: "#F97316", color: "#FFFFFF", fontWeight: 900, textDecoration: "none" };
const secondaryLink: React.CSSProperties = { ...primaryLink, background: "#FFFFFF", color: "#0F172A", border: "1px solid #CBD5E1" };
const sectionHeader: React.CSSProperties = { maxWidth: 1180, margin: "30px auto 16px" };
const eyebrow: React.CSSProperties = { margin: 0, color: "#EA580C", fontSize: 11, fontWeight: 950, letterSpacing: ".14em", textTransform: "uppercase" };
const heading: React.CSSProperties = { margin: "7px 0", color: "#0F172A", fontSize: "clamp(28px,4vw,42px)" };
