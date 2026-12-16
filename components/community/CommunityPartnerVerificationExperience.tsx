"use client";

import { useEffect, useState } from "react";
import { PlaybookButton, PlaybookCard, PlaybookPage } from "@/components/ui";
import CommunityPartnerEvidenceUpload from "@/components/community/CommunityPartnerEvidenceUpload";

type VerificationRequest = {
  id: string;
  organization_name: string;
  organization_type: string;
  official_email: string;
  organization_website: string | null;
  community_services: string[];
  service_area: string;
  status: "pending" | "under_review" | "approved" | "rejected";
  service_scope_status: "pending" | "approved" | "rejected";
  created_at: string;
  submitted_at: string;
  updated_at: string;
  review_notes: string | null;
};

export default function CommunityPartnerVerificationExperience() {
  const [loading, setLoading] = useState(true);
  const [onboardingCompleted, setOnboardingCompleted] = useState(false);
  const [request, setRequest] = useState<VerificationRequest | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [hasEvidence, setHasEvidence] = useState(false);
  const [notification, setNotification] = useState<{status:string;updatedAt:string}|null>(null);

  async function reload() {
    const response = await fetch("/api/community-partner-verification", { cache: "no-store" });
    const result = await response.json() as { error?: string; onboardingCompleted?: boolean; request?: VerificationRequest | null; notification?: {status:string;updatedAt:string}|null };
    if (!response.ok) { setMessage(result.error ?? "Verification could not be loaded."); return; }
    setOnboardingCompleted(Boolean(result.onboardingCompleted));
    setRequest(result.request ?? null);
    setNotification(result.notification ?? null);
  }

  useEffect(() => {
    let active = true;
    void (async () => {
      const response = await fetch("/api/community-partner-verification", { cache: "no-store" });
      const result = await response.json() as { error?: string; onboardingCompleted?: boolean; request?: VerificationRequest | null; notification?: { status: string; updatedAt: string } | null };
      if (!active) return;
      if (!response.ok) setMessage(result.error ?? "Verification could not be loaded.");
      else { setOnboardingCompleted(Boolean(result.onboardingCompleted)); setRequest(result.request ?? null); setNotification(result.notification ?? null); }
      setLoading(false);
    })();
    return () => { active = false; };
  }, []);

  async function resubmit() {
    if (!request || submitting || !hasEvidence) return;
    setSubmitting(true);
    setMessage(null);
    try {
      const response = await fetch("/api/community-partner-verification", {
        method: "PUT",
        headers: { "x-verification-request": request.id, "x-verification-revision": request.updated_at },
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(result.error || "Please reload and check your request.");
        return;
      }
      await reload();
      setMessage("Documents submitted for another review. Your application is in the verification queue.");
    } catch {
      setMessage("We could not confirm the result. Reload to check your status before trying again.");
    } finally {
      setSubmitting(false);
    }
  }

  async function submit() {
    setSubmitting(true); setMessage(null);
    let result: { error?: string; message?: string; reviewNotification?: string } = {};
    let response: Response;
    try {
      response = await fetch("/api/community-partner-verification", { method: "POST" });
      result = await response.json();
    } catch {
      setSubmitting(false);
      setMessage("We could not confirm the submission response. Your uploaded document is still saved. Please refresh and check status before trying again.");
      return;
    }
    setSubmitting(false);
    if (!response.ok) { setMessage(result.error ?? "Verification could not be submitted."); return; }
    await reload();
    const emailNotice = result.reviewNotification === "sent" ? "The mail server accepted the notification, but inbox delivery is not confirmed." : result.reviewNotification === "delivery_unknown" ? "Email delivery is uncertain. The reviewer queue still contains your request." : result.reviewNotification === "failed" || result.reviewNotification === "queue_unavailable" ? "The reviewer notification could not be delivered. Your request remains saved for review." : "The reviewer queue retains your request; email delivery has not been confirmed.";
    setMessage(`Your organization evidence is recorded and review is pending. ${emailNotice}`);
  }

  if (loading) return <Surface title="Preparing Community Partner verification…" body="Checking your organization and service-area evidence." />;
  if (!onboardingCompleted) return <Surface title="Complete Community Partner onboarding first" body="Finish the Community Partner organization profile before submitting authority evidence."><PlaybookButton href="/start?first=1&role=other">Return to onboarding</PlaybookButton></Surface>;
  if (!request) return <Surface title="Submit Community Partner verification" body="Playbook will submit your organization identity, official email, services, and geographic service area. Submission does not activate access to protected student information or a service relationship." message={message}><CommunityPartnerEvidenceUpload onEvidenceChange={setHasEvidence} /><button onClick={() => void submit()} disabled={submitting || !hasEvidence} style={{...buttonStyle,opacity:hasEvidence?1:0.5}}>{submitting ? "Submitting…" : "Submit verification evidence"}</button><p style={bodyStyle}>Your documents will be reviewed by Playbook verification staff. Review contact: onboarding@playbookseriesinc.org.</p></Surface>;

  const identityApproved = request.status === "approved";
  const scopeApproved = request.service_scope_status === "approved";
  const rejected = request.status === "rejected" || request.service_scope_status === "rejected";
  const resubmitted = Date.parse(request.submitted_at) > Date.parse(request.created_at);
  const canResubmit = rejected && !identityApproved && !scopeApproved && request.status !== "under_review";
  const reviewNote = request.review_notes?.startsWith("No uploaded evidence found")
    ? "We need a document confirming your organization. Upload it below, then select Submit for another review."
    : request.review_notes;
  return <Surface
    title={rejected ? "Community Partner verification needs attention" : identityApproved && scopeApproved ? "Organization and service scope approved" : "Community Partner verification is pending"}
    body={identityApproved && scopeApproved
      ? "Your organization and service scope are approved. Access to an individual student remains governed by a separate authorized relationship or invitation and approved purpose."
      : "You are in the correct Community Partner OS, but student records, support actions, referrals, and service delivery remain locked until organization identity and service scope are approved."}
    message={message ?? (canResubmit ? reviewNote : rejected ? "Contact onboarding@playbookseriesinc.org to review your application status." : null)}
  >
    {canResubmit && <>
      <CommunityPartnerEvidenceUpload onEvidenceChange={setHasEvidence} correction disabled={submitting} />
      <button type="button" onClick={() => void resubmit()} disabled={submitting || !hasEvidence}
        style={{...buttonStyle,opacity:hasEvidence ? 1 : 0.6}}>
        {submitting ? "Submitting…" : "Submit for another review"}
      </button>
      <p style={bodyStyle}>This sends the organization information below and your private documents back to the review team. Access stays locked until approval.</p>
    </>}
    {resubmitted && !identityApproved && !rejected && <p style={bodyStyle}>Your updated documents are in the review queue. You do not need to submit again.</p>}
    {!resubmitted && !identityApproved && !rejected && <><CommunityPartnerEvidenceUpload onEvidenceChange={setHasEvidence} />
      {notification ? <p role="status" style={noticeStyle}>{notification.status === "sent" ? "Submission recorded. SMTP accepted a notification, but inbox delivery is not verified." : notification.status === "failed" ? "Submission recorded. Email delivery failed; the review team must retry the notification." : notification.status === "delivery_unknown" ? "Submission recorded. Email acceptance is uncertain; do not resubmit." : "Submission recorded. Notification status: " + notification.status + "."}</p> : <button type="button" onClick={() => void submit()} disabled={submitting || !hasEvidence} style={{...buttonStyle,opacity:hasEvidence?1:0.5}}>{submitting ? "Updating…" : "Confirm documents and notify verification team"}</button>}
      <p style={bodyStyle}>Your submitted documents remain private. Notification delivery is tracked separately from review approval.</p></>}
    <PlaybookCard eyebrow="Organization information submitted" title={request.organization_name}>
      <p style={bodyStyle}>{request.organization_type} · {request.service_area}</p>
      <p style={{...bodyStyle,overflowWrap:"anywhere"}}>Official email: {request.official_email}</p>
      {request.community_services?.length > 0 && <p style={bodyStyle}>Services: {request.community_services.join(", ")}</p>}
      <p style={metaStyle}>Identity: {request.status.replaceAll("_", " ")} · Service scope: {request.service_scope_status.replaceAll("_", " ")}</p>
    </PlaybookCard>
  </Surface>;
}

function Surface({ title, body, message, children }: { title: string; body: string; message?: string | null; children?: React.ReactNode }) {
  return <PlaybookPage><section style={surfaceStyle} data-testid="community-partner-verification-gate"><p style={eyebrowStyle}>Community Partner OS · Independent verification</p><h1 style={titleStyle}>{title}</h1><p style={bodyStyle}>{body}</p>{message && <div style={noticeStyle} role="status" aria-live="polite">{message}</div>}<div style={{ marginTop: 22 }}>{children}</div></section></PlaybookPage>;
}

const surfaceStyle: React.CSSProperties = { maxWidth: 900, margin: "40px auto", padding: "clamp(28px,5vw,52px)", borderRadius: 28, background: "#F8FAFC", color: "#0F2342", border: "1px solid #D9E3ED" };
const eyebrowStyle: React.CSSProperties = { margin: 0, fontSize: 11, fontWeight: 900, letterSpacing: ".14em", textTransform: "uppercase", color: "#A3440E" };
const titleStyle: React.CSSProperties = { margin: "12px 0", fontSize: "clamp(34px,6vw,62px)", lineHeight: 1 };
const bodyStyle: React.CSSProperties = { color: "#294360", lineHeight: 1.65 };
const metaStyle: React.CSSProperties = { color: "#415875", fontSize: 13 };
const noticeStyle: React.CSSProperties = { marginTop: 18, padding: 14, borderRadius: 14, background: "#FFF4E7", border: "1px solid #E9BC8C", color: "#5D2A0E" };
const buttonStyle: React.CSSProperties = { border: 0, borderRadius: 12, padding: "12px 18px", fontWeight: 800, cursor: "pointer", background: "#A3440E", color: "#FFFFFF" };
