"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import RecordPublicationReviewForm from "@/components/admin/RecordPublicationReviewForm";
import BrandReviewWorkflow from "@/components/brand/BrandReviewWorkflow";
import VerificationCommunicationLog from "@/components/brand/VerificationCommunicationLog";
import BrandVerificationDocumentLibrary from "@/components/brand/BrandVerificationDocumentLibrary";
import { brandReviewDueAt } from "@/lib/brand-verification/documents";
import BrandEvidenceReviewPanel from "@/components/brand/BrandEvidenceReviewPanel";
import CommunityEvidenceReviewPanel from "@/components/community/CommunityEvidenceReviewPanel";
import {
  PlaybookCard,
  PlaybookGrid,
  PlaybookHero,
  PlaybookMetric,
  PlaybookMetrics,
  PlaybookPage,
  PlaybookPill,
} from "@/components/ui";

type ReviewRequest = {
  request_type: string;
  request_id: string;
  subject_user_id: string;
  status: "pending" | "under_review";
  submitted_at: string;
  evidence: Record<string, unknown>;
};

const LABELS: Record<string, string> = {
  coach: "High School Coach",
  educator: "Educator",
  counselor: "High School Counselor",
  district: "District / School Administrator",
  recruiting: "College Coach / Recruiter",
  admissions: "College Admissions",
  employer: "Employer",
  "brand-partner": "Brand Partner",
  "community-partner": "Community Partner",
  "athlete-abroad": "Athlete Abroad",
};

function readable(key: string) {
  return key.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function displayValue(value: unknown) {
  if (Array.isArray(value)) return value.join(", ") || "—";
  if (value && typeof value === "object") return JSON.stringify(value);
  if (value === true) return "Yes";
  if (value === false) return "No";
  return String(value ?? "—");
}

export default function AdminPage() {
  const { replace } = useRouter();
  const revision = useRef(0);
  const reviewer = useRef<string | null>(null);
  const [reviewNotice, setReviewNotice] = useState("");
  const [filter,setFilter]=useState("");
  const [requests, setRequests] = useState<ReviewRequest[]>([]);
  const [access, setAccess] = useState<"loading" | "ready" | "denied" | "unavailable">("loading");
  const [canReviewRecord, setCanReviewRecord] = useState(false);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [reviewedDocuments, setReviewedDocuments] = useState<Record<string, boolean>>({});

  const hideQueue = useCallback((state: "unavailable" | "denied", redirect = false) => {
    revision.current++;
    reviewer.current = null;
    setAccess(state);
    setRequests([]);
    setCanReviewRecord(false);
    setReviewedDocuments({});
    setNotes({});
    setError("");
    setReviewNotice("");
    if (redirect) replace("/login?next=/admin/verification");
  }, [replace]);

  const load = useCallback(async () => {
    const current = ++revision.current;
    setAccess("loading");
    setCanReviewRecord(false);
    setReviewedDocuments({});
    try {
      const { data: userData } = await supabase.auth.getUser();
      if (revision.current !== current) return;
      if (!userData.user) return hideQueue("denied", true);

      if (reviewer.current !== null && reviewer.current !== userData.user.id) {
        return hideQueue("denied");
      }

      const response = await fetch("/api/admin/verification", { cache: "no-store" });
      if (revision.current !== current) return;
      if (response.status === 401 || response.status === 403) {
        return hideQueue("denied", response.status === 401);
      }
      if (!response.ok) return hideQueue("unavailable");
      const body = await response.json();
      if (revision.current !== current) return;
      if (!Array.isArray(body?.requests)) return hideQueue("unavailable");
      const initial = reviewer.current === null;
      reviewer.current = userData.user.id;
      setRequests(body.requests);
      const requested = new URLSearchParams(window.location.search).get("type");
      if (initial && requested && Object.hasOwn(LABELS, requested)) setFilter(requested);
      setAccess("ready");
    } catch {
      if (revision.current === current) hideQueue("unavailable");
      return;
    }

    // Publication is optional on older schemas. Never restore a stale capability.
    try {
      const recordReview = await supabase.rpc("can_review_record_publication");
      if (revision.current === current) {
        const recordAuthority: unknown = recordReview.data;
        setCanReviewRecord(!recordReview.error && recordAuthority === true);
      }
    } catch {
      if (revision.current === current) setCanReviewRecord(false);
    }
  }, [hideQueue]);

  useEffect(() => {
    const generation = revision;
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => {
      window.clearTimeout(timer);
      generation.current++;
    };
  }, [load]);

  useEffect(() => {
    const invalidate = () => setReviewedDocuments({});
    window.addEventListener("brand-verification-documents-changed", invalidate);
    return () => window.removeEventListener("brand-verification-documents-changed", invalidate);
  }, []);

  const counts = useMemo(() => ({
    total: requests.length,
    pending: requests.filter((request) => request.status === "pending").length,
    reviewing: requests.filter((request) => request.status === "under_review").length,
    roles: new Set(requests.map((request) => request.request_type)).size,
  }), [requests]);

  async function review(request: ReviewRequest, decision: "under_review" | "approved" | "rejected") {
    const decisionReason = (notes[request.request_id] || "").trim();
    if ((decision === "approved" || decision === "rejected") && !decisionReason) {
      setError("Record a decision reason before approving or rejecting verification.");
      return;
    }

    setBusyId(request.request_id);
    setError("");

    const current = revision.current;
    try {
      const response = await fetch("/api/admin/verification", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          requestType: request.request_type,
          requestId: request.request_id,
          decision,
          notes: decisionReason || null,
        }),
      });
      if (response.status === 401 || response.status === 403) {
        return hideQueue("denied", response.status === 401);
      }
      if (current !== revision.current) return;
      if (!response.ok) return hideQueue("unavailable");
      setNotes((previous) => ({ ...previous, [request.request_id]: "" }));
      await load();
      window.dispatchEvent(new Event("brand-verification-review-completed"));
    } catch {
      if (current === revision.current) hideQueue("unavailable");
    } finally {
      setBusyId("");
    }
  }

  if (access === "loading" && requests.length === 0) {
    return <PlaybookPage><section style={stateCard} role="status">Loading verification queue…</section></PlaybookPage>;
  }
  if (access === "unavailable") {
    return (
      <PlaybookPage>
        <section style={stateCard}>
          <p role="alert">Verification status unavailable. Reload the queue to check any recent decision before trying again.</p>
          <button type="button" style={secondaryButton} onClick={() => void load()}>Reload queue</button>
        </section>
      </PlaybookPage>
    );
  }

  const visible=filter ? requests.filter(r=>r.request_type===filter) : requests;
  if (access === "denied") {
    return (
      <PlaybookPage>
        <PlaybookHero eyebrow="Governed access" title="Verification Review Center" subtitle="This workspace is restricted to Playbook Founder/Admin verification reviewers." />
        <PlaybookGrid>
          <PlaybookCard eyebrow="Default deny" title="Reviewer authority required">
            <p style={copy}>Verification evidence is not available through a general admin directory. Access is enforced by the database reviewer authority.</p>
          </PlaybookCard>
        </PlaybookGrid>
      </PlaybookPage>
    );
  }

  return (
    <PlaybookPage>
      {access === "loading" && <section style={stateCard} role="status">Refreshing verification queue…</section>}
      {/* Keep keyed drafts mounted only during revalidation. Denial and failure unmount this subtree. */}
      <div hidden={access === "loading"} inert={access === "loading"} style={{display: access === "loading" ? "none" : "contents"}}>
      <PlaybookHero
        eyebrow="Platform governance"
        title="Verification Review Center"
        subtitle="Review role evidence without bypassing Scholar ownership, relationship consent, or downstream scope gates."
      />

      <Link href="/admin/morning-review">Morning review</Link>{" "}
      <Link href="/admin/mission-atlas">Mission atlas</Link>
      {canReviewRecord && (
        <PlaybookCard title="Public Record review">
          <RecordPublicationReviewForm />
        </PlaybookCard>
      )}
      <label>Filter applications{" "}
        <select value={filter} onChange={event=>setFilter(event.target.value)}>
          <option value="">All types</option>
          {Object.entries(LABELS).map(([key,name])=><option key={key} value={key}>{name}</option>)}
        </select>
      </label>

      <PlaybookMetrics>
        <PlaybookMetric label="Open reviews" value={String(counts.total)} />
        <PlaybookMetric label="Pending" value={String(counts.pending)} />
        <PlaybookMetric label="Under review" value={String(counts.reviewing)} />
        <PlaybookMetric label="Role types" value={String(counts.roles)} />
      </PlaybookMetrics>

      {reviewNotice && <p role="status" style={copy}>{reviewNotice}</p>}

      {error ? <div style={errorBox} role="alert">{error}</div> : null}

      {visible.length === 0 ? (
        <section style={stateCard}>
          <PlaybookPill>All clear</PlaybookPill>
          <h2 style={stateTitle}>{filter ? "No matching requests." : "No role verification requests need review."}</h2>
          <p style={copy}>New evidence will appear here only after a user completes the correct role onboarding and submits the role-specific verification request.</p>
        </section>
      ) : (
        <PlaybookGrid min={340}>
          {visible.map((request) => {
            const decisionReason = (notes[request.request_id] || "").trim();
            const finalDecisionDisabled = Boolean(busyId) || !decisionReason;
            const approvalDisabled = finalDecisionDisabled || (["brand-partner", "community-partner"].includes(request.request_type) && !reviewedDocuments[request.request_id]);
            return (
              <PlaybookCard
                key={`${request.request_type}-${request.request_id}`}
                eyebrow={LABELS[request.request_type] || request.request_type}
                title={request.status === "under_review" ? "Review in progress" : "Evidence ready for review"}
              >
                <div style={metaRow}>
                  <PlaybookPill>{request.status.replace("_", " ")}</PlaybookPill>
                  <span style={dateText}>{new Date(request.submitted_at).toLocaleString()}</span>
                </div>

                {request.request_type === "brand-partner" && <p style={copy}>Review target: {brandReviewDueAt(request.submitted_at) ? new Date(brandReviewDueAt(request.submitted_at)!).toLocaleString() : "Submission date unavailable"} (72 hours). Documents remain available after this target.</p>}

                <div style={evidenceGrid}>
                  {Object.entries(request.evidence || {}).map(([key, value]) => (
                    <div key={key} style={evidenceRow}>
                      <span style={evidenceLabel}>{readable(key)}</span>
                      <strong style={evidenceValue}>{displayValue(value)}</strong>
                    </div>
                  ))}
                </div>

                {request.request_type === "community-partner" && <CommunityEvidenceReviewPanel requestId={request.request_id} onReviewed={reviewed => setReviewedDocuments(previous => ({ ...previous, [request.request_id]: reviewed }))} />}

                {request.request_type === "brand-partner" && <BrandEvidenceReviewPanel requestId={request.request_id} onReviewed={reviewed => setReviewedDocuments(previous => ({ ...previous, [request.request_id]: reviewed }))} />}

                {request.request_type === "brand-partner" ? <BrandReviewWorkflow requestId={request.request_id} documentsReviewed={Boolean(reviewedDocuments[request.request_id])} onComplete={message => { setReviewNotice(message); void load(); }} /> : <>
                <label style={notesLabel}>
                  Decision reason
                  <textarea
                    value={notes[request.request_id] || ""}
                    onChange={(event) => setNotes((current) => ({ ...current, [request.request_id]: event.target.value }))}
                    placeholder="Record the evidence considered and the reason for approval or rejection."
                    rows={3}
                    maxLength={4000}
                    style={notesInput}
                    aria-describedby={`review-reason-${request.request_id}`}
                  />
                </label>
                <p id={`review-reason-${request.request_id}`} style={reasonHelp}>
                  Required for approval or rejection. Optional while marking a request under review.
                </p>

                <div style={actions}>
                  <button type="button" disabled={Boolean(busyId)} onClick={() => void review(request, "under_review")} style={secondaryButton}>Mark reviewing</button>
                  <button type="button" disabled={finalDecisionDisabled} onClick={() => void review(request, "rejected")} style={{ ...dangerButton, opacity: finalDecisionDisabled ? 0.55 : 1 }}>Reject</button>
                  <button type="button" disabled={approvalDisabled} onClick={() => void review(request, "approved")} style={{ ...primaryButton, opacity: approvalDisabled ? 0.55 : 1 }}>Approve</button>
                </div>
                </>}
              </PlaybookCard>
            );
          })}
        </PlaybookGrid>
      )}
      <div id="communications"><VerificationCommunicationLog /></div>
      <BrandVerificationDocumentLibrary />
      </div>
    </PlaybookPage>
  );
}

const copy: React.CSSProperties = { color: "#64748B", lineHeight: 1.65 };
const stateCard: React.CSSProperties = { maxWidth: 1180, margin: "0 auto", background: "#fff", border: "1px solid #E2E8F0", borderRadius: "24px 6px 24px 6px", padding: 28 };
const stateTitle: React.CSSProperties = { color: "#0F172A", fontSize: 30, margin: "16px 0 8px" };
const errorBox: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 16px", padding: 14, borderRadius: 10, background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B", fontWeight: 800 };
const metaRow: React.CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 16 };
const dateText: React.CSSProperties = { color: "#94A3B8", fontSize: 12, fontWeight: 700 };
const evidenceGrid: React.CSSProperties = { display: "grid", gap: 8, marginBottom: 18 };
const evidenceRow: React.CSSProperties = { display: "grid", gridTemplateColumns: "minmax(120px,.8fr) 1.2fr", gap: 12, paddingBottom: 8, borderBottom: "1px solid #E2E8F0" };
const evidenceLabel: React.CSSProperties = { color: "#64748B", fontSize: 12, fontWeight: 800 };
const evidenceValue: React.CSSProperties = { color: "#0F172A", fontSize: 12, overflowWrap: "anywhere" };
const notesLabel: React.CSSProperties = { display: "grid", gap: 7, color: "#334155", fontSize: 12, fontWeight: 900 };
const notesInput: React.CSSProperties = { width: "100%", boxSizing: "border-box", resize: "vertical", border: "1px solid #CBD5E1", borderRadius: 10, padding: 12, font: "inherit", color: "#0F172A", background: "#F8FAFC" };
const reasonHelp: React.CSSProperties = { margin: "7px 0 0", color: "#64748B", fontSize: 11, lineHeight: 1.45 };
const actions: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 };
const baseButton: React.CSSProperties = { border: 0, borderRadius: 9, padding: "11px 14px", fontWeight: 950, cursor: "pointer" };
const primaryButton: React.CSSProperties = { ...baseButton, background: "#F97316", color: "#fff" };
const secondaryButton: React.CSSProperties = { ...baseButton, background: "#E2E8F0", color: "#0F172A" };
const dangerButton: React.CSSProperties = { ...baseButton, background: "#FEE2E2", color: "#991B1B" };
