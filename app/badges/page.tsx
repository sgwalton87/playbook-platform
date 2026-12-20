"use client";

import { loadCourseCredentialRecords } from "@/lib/scholar/course-credential-records";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PlaybookCard, PlaybookGrid, PlaybookHero, PlaybookMetric, PlaybookMetrics, PlaybookPage, PlaybookPill } from "@/components/ui";
import { supabase } from "@/lib/supabaseClient";

type Badge = { standing?: "active" | "withdrawn"; id: string; badge_key: string; badge_name: string; description: string; source_type: string; source_id: string; awarded_at: string };

export default function BadgesPage() {
  const router = useRouter();
  const [collectionQuery, setCollectionQuery] = useState("");
  const [badges, setBadges] = useState<Badge[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) { router.replace("/login?next=/badges"); return; }
      const result = await supabase.from("achievement_badges").select("id,badge_key,badge_name,description,source_type,source_id,awarded_at").eq("user_id", auth.user.id).order("awarded_at", { ascending: false });
      if (result.error) throw result.error;
      const history = (result.data || []) as Badge[];
      const courses = history.some(badge => badge.source_type === "course")
        ? await loadCourseCredentialRecords(supabase, auth.user.id, { fields: "course" }).catch(() => [])
        : [];
      const bySlug = new Map(courses.map(row => [row.course_slug, row.standing]));
      if (active) setBadges(history.map(badge => badge.source_type === "course"
        ? { ...badge, standing: bySlug.get(badge.source_id) } : badge));
    })().catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Badges could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [router]);

  const courseBadges = badges.filter((badge) => badge.source_type === "course");

  const term = collectionQuery.trim().toLowerCase();
  const visibleEntries = term ? badges.filter((row) =>
    (row.badge_name ?? '').toLowerCase().includes(term) ||
    (row.description ?? '').toLowerCase().includes(term) ||
    (row.source_type ?? '').toLowerCase().includes(term)
  ) : badges;

  return <PlaybookPage>
    <PlaybookHero eyebrow="Your achievements" title="My badges" subtitle="Finish a course to earn a badge. Your badges appear here automatically." />
    <PlaybookMetrics><PlaybookMetric label="Badges earned" value={loading ? "…" : String(badges.length)} /><PlaybookMetric label="Course badges" value={loading ? "…" : String(courseBadges.length)} /></PlaybookMetrics>
    {error && <div role="alert" style={alert}>{error}</div>}
    {badges.length > 0 && (
        <section aria-label="Filter earned badges" style={{ maxWidth: 1180, margin: "16px auto", padding: 16, borderRadius: 16, background: "#fff", color: "#0f172a" }}>
          <label style={{ display: "block", fontWeight: 700 }}>
            Search Badges
            <input type="search" value={collectionQuery} onChange={(e) => setCollectionQuery(e.target.value)}
              placeholder="Enter badge name or description" style={{ display: "block", boxSizing: "border-box", width: "100%", margin: "8px 0", padding: 12, fontSize: 16, borderRadius: 10, border: "1px solid #64748b", color: "#0f172a", background: "#fff" }} />
          </label>
          <span role="status">{visibleEntries.length ? visibleEntries.length + " of " + badges.length + " earned badges" : "No matching earned badges. Try another search."}</span>
          {collectionQuery && <button type="button" onClick={() => setCollectionQuery("")} style={{ marginLeft: 12, padding: 10, cursor: "pointer", borderRadius: 8, background: "#17365d", color: "#fff" }}>Clear search</button>}
        </section>
      )}
    {loading ? <div style={state}>Loading your badges…</div> : badges.length === 0 ? <PlaybookCard eyebrow="Get started" title="No badges yet"><p style={copy}>Choose a course you like and complete its required lessons. Then come back here to see your first badge.</p><Link href="/courses" style={primaryLink}>Go to Courses →</Link></PlaybookCard> : <PlaybookGrid min={290}>{visibleEntries.map((badge) => <PlaybookCard key={badge.id} eyebrow={badge.source_type} title={badge.badge_name}><div style={seal}>★</div><PlaybookPill>{badge.source_type === "course" ? "Course completed" : "Earned"}</PlaybookPill><p style={copy}>{badge.description}</p>{badge.source_type === "course" && <p style={copy}><strong>{badge.standing === "withdrawn" ? "Certificate withdrawn." :
        badge.standing === "active" ? "Certificate active at load." : "Certificate status unavailable."}</strong>{" "}
        This badge records a past completion. Check <Link href="/certificates">My certificates</Link> for current certificate status.</p>}<p style={meta}>Awarded {new Date(badge.awarded_at).toLocaleDateString()}</p>{badge.source_type === "course" && <Link href={`/courses/${badge.source_id}`} style={secondaryLink}>View course</Link>}</PlaybookCard>)}</PlaybookGrid>}
  </PlaybookPage>;
}

const alert: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 15px", padding: 13, borderRadius: 12, background: "#FEF2F2", border: "1px solid #FCA5A5", color: "#991B1B" };
const state: React.CSSProperties = { maxWidth: 1180, margin: "0 auto", padding: 28, background: "#FFFFFF", borderRadius: 18, color: "#64748B" };
const copy: React.CSSProperties = { color: "#64748B", lineHeight: 1.6 };
const meta: React.CSSProperties = { color: "#94A3B8", fontSize: 12, lineHeight: 1.5 };
const seal: React.CSSProperties = { width: 72, height: 72, display: "grid", placeItems: "center", borderRadius: 24, margin: "8px 0 14px", fontSize: 34, color: "#F97316", background: "linear-gradient(135deg,#07172D,#102A4A)" };
const primaryLink: React.CSSProperties = { display: "inline-block", width: "fit-content", padding: "10px 14px", borderRadius: 999, background: "#F97316", color: "#FFFFFF", fontWeight: 900, textDecoration: "none" };
const secondaryLink: React.CSSProperties = { ...primaryLink, background: "#FFFFFF", color: "#0F172A", border: "1px solid #CBD5E1" };
