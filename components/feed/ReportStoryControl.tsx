"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";

const REASONS = ["Safety concern", "Harassment", "Spam", "Misleading content", "Other"] as const;

type Props = { postId: string; viewerId?: string };
const REPORT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const UNCERTAIN = "We couldn’t confirm your report. Your details are still here. Check with Playbook Support before sending again.";
const NOT_SENT = "We couldn’t check your sign-in. Your report was not sent. Please try again.";

export function ReportStoryControl(props: Props) {
  return <StoryReport key={JSON.stringify([props.postId, props.viewerId])} {...props} />;
}

function StoryReport({ postId, viewerId }: Props) {
  const router = useRouter();
  const [reporter, setReporter] = useState<string | null>(null);
  const [reason, setReason] = useState<(typeof REASONS)[number]>("Safety concern");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => {
    active.current?.abort();
    active.current = null;
  }, []);

  function discard() {
    setReporter(null);
    setDetail("");
    setReason("Safety concern");
    setError("");
  }

  async function proceed() {
    if (active.current || message) return;
    setError("");
    // Feed supplies its bound viewer. The public story page has no viewer
    // until we check, so establish one before accepting private text.
    if (!reporter && viewerId) {
      setReporter(viewerId);
      return;
    }
    const request = new AbortController();
    active.current = request;
    setBusy(true);
    let dispatched = false;
    const deadline = window.setTimeout(() => {
      request.abort();
      active.current = null;
      setError(dispatched ? UNCERTAIN : NOT_SENT);
      setBusy(false);
    }, 15000);
    request.signal.addEventListener("abort", () => window.clearTimeout(deadline), { once: true });
    try {
      const { data, error: authError } = await supabase.auth.getUser();
      if (request.signal.aborted) return;
      if (!data.user) {
        discard();
        router.push(`/login?next=/story/${encodeURIComponent(postId)}`);
        return;
      }
      if (authError || !data.user.id) throw new Error();
      if (!reporter) {
        setReporter(data.user.id);
        return;
      }
      if (reporter !== data.user.id) {
        discard();
        setError("Your account changed. Reopen the story before reporting.");
        return;
      }
      dispatched = true;
      const response = await fetch("/api/trust/report", {
        method: "POST",
        signal: request.signal,
        headers: { "content-type": "application/json", "x-feed-viewer": reporter },
        body: JSON.stringify({ targetType: "post", targetId: postId, reason, detail }),
      });
      if (request.signal.aborted) return;
      if (response.status === 404) {
        setError("This story is no longer available to report.");
        return;
      }
      if (response.status === 401 || response.status === 403) {
        discard();
        setError("Check your sign-in and reopen this story before reporting.");
        return;
      }
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (request.signal.aborted) return;
      if (result?.ok !== true || result.report?.targetId !== postId ||
          typeof result.report.id !== "string" || !REPORT_ID.test(result.report.id)) throw new Error();
      discard();
      setMessage("Report submitted to Playbook Trust & Safety.");
    } catch {
      if (!request.signal.aborted) setError(dispatched ? UNCERTAIN : NOT_SENT);
    } finally {
      window.clearTimeout(deadline);
      if (active.current === request) {
        active.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <section style={shell} aria-label="Report this Playbook story">
      {message ? null : !reporter ? (
        <button type="button" disabled={busy} onClick={() => void proceed()} style={linkButton}>
          {busy ? "Checking sign-in…" : "Report story"}
        </button>
      ) : (
        <div style={panel}>
          <strong style={title}>Report this story</strong>
          <p style={copy}>Send this story to Playbook Trust & Safety for human review.</p>
          <label style={label}>Reason
            <select value={reason} disabled={busy} onChange={(event) => setReason(event.target.value as (typeof REASONS)[number])} style={input}>
              {REASONS.map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label style={label}>Additional detail (optional)
            <textarea disabled={busy} value={detail} onChange={(event) => setDetail(event.target.value)} maxLength={2000} style={textarea} />
          </label>
          <div style={actions}>
            <button type="button" onClick={() => void proceed()} disabled={busy} style={primary}>{busy ? "Submitting…" : "Submit report"}</button>
            <button type="button" onClick={discard} disabled={busy} style={secondary}>Cancel</button>
          </div>
        </div>
      )}
      {message && <p role="status" style={success}>{message}</p>}
      {error && <p role="alert" style={failure}>{error}</p>}
    </section>
  );
}

const shell: React.CSSProperties = { marginTop: 18 };
const linkButton: React.CSSProperties = { border: 0, padding: 0, background: "transparent", color: "#B45309", fontWeight: 850, cursor: "pointer" };
const panel: React.CSSProperties = { padding: 16, border: "1px solid #E2E8F0", borderRadius: 16, background: "#F8FAFC" };
const title: React.CSSProperties = { color: "#0F172A" };
const copy: React.CSSProperties = { color: "#64748B", lineHeight: 1.5 };
const label: React.CSSProperties = { display: "grid", gap: 6, marginTop: 12, color: "#334155", fontWeight: 800 };
const input: React.CSSProperties = { padding: 10, border: "1px solid #CBD5E1", borderRadius: 10, background: "#FFFFFF" };
const textarea: React.CSSProperties = { minHeight: 90, padding: 10, border: "1px solid #CBD5E1", borderRadius: 10, resize: "vertical" };
const actions: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 };
const primary: React.CSSProperties = { border: 0, borderRadius: 999, padding: "10px 14px", background: "#0F172A", color: "#FFFFFF", fontWeight: 900, cursor: "pointer" };
const secondary: React.CSSProperties = { ...primary, background: "#E2E8F0", color: "#0F172A" };
const success: React.CSSProperties = { color: "#166534", fontWeight: 800 };
const failure: React.CSSProperties = { color: "#991B1B", fontWeight: 800 };
