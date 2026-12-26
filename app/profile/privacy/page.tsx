"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PlaybookButton, PlaybookCard, PlaybookGrid, PlaybookHero, PlaybookMetric, PlaybookMetrics, PlaybookPage, PlaybookPill } from "@/components/ui";
import { supabase } from "@/lib/supabaseClient";
import { requirePlaybookRole } from "@/lib/roles/registry";
import { confirmedChange, CONSENT_VERSION, privacyStatus, visibility, type PrivacyStatus } from "@/lib/portfolio/publicProfilePrivacy";

type View =
  | { kind: "checking" | "saving" }
  | { kind: "error"; message: string }
  | { kind: "ready"; status: PrivacyStatus; pathway: string | null; message: string };

// The server still enforces its own role check. Never infer Scholar on a missing role.
async function publicationPathway(owner: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.from("profiles").select("id,role,profile_mode")
      .eq("id", owner).maybeSingle();
    if (error || data?.id !== owner) return null;
    const value = data.profile_mode ?? data.role;
    if (typeof value !== "string") return null;
    const role = requirePlaybookRole(value);
    return ["scholar", "scholar-athlete", "transition-youth"].includes(role) ? role : null;
  } catch {
    return null;
  }
}

export default function ProfilePrivacyPage() {
  const router = useRouter();
  const [view, setView] = useState<View>({ kind: "checking" });
  const [consent, setConsent] = useState(false);
  const owner = useRef<string | null>(null);
  const active = useRef<symbol | null>(null);
  const deadline = useRef<number | undefined>(undefined);

  const clear = useCallback(() => {
    window.clearTimeout(deadline.current);
    active.current = null;
    owner.current = null;
  }, []);

  const fail = useCallback((message: string) => {
    clear();
    setConsent(false);
    setView({ kind: "error", message });
  }, [clear]);

  const check = useCallback(async (change?: { publish: boolean; previous: PrivacyStatus; pathway?: string }) => {
    if (active.current || (change && !owner.current)) return;
    const ticket = Symbol();
    active.current = ticket;
    setConsent(false);
    setView({ kind: change ? "saving" : "checking" });
    const failure = change
      ? "We couldn't confirm the change. It may still take effect. Check again before changing visibility."
      : "We couldn't check who can see your profile. Check again.";
    deadline.current = window.setTimeout(() => {
      if (active.current === ticket) fail(failure);
    }, 120_000);
    try {
      const auth = await supabase.auth.getUser();
      if (active.current !== ticket) return;
      if (!auth.data.user) {
        fail("Sign in to check your profile.");
        router.replace("/login?next=/profile/privacy");
        return;
      }
      if (auth.error || (owner.current && auth.data.user.id !== owner.current)) return fail(failure);
      owner.current = auth.data.user.id;
      if (change?.publish) {
        const current = await publicationPathway(owner.current);
        if (active.current !== ticket) return;
        if (!current || current !== change.pathway) {
          return fail("Your learner profile could not be confirmed. Check your account before publishing.");
        }
      }
      let command: PrivacyStatus | null = null;
      if (change) {
        const result = await supabase.rpc("set_public_profile_visibility", {
          requested_public: change.publish,
          requested_consent_version: change.publish ? CONSENT_VERSION : null,
        });
        if (active.current !== ticket) return;
        command = privacyStatus(result.data);
        if (result.error || !command) return fail(failure);
      }
      const read = await supabase.rpc("get_public_profile_privacy_status");
      if (active.current !== ticket) return;
      const status = privacyStatus(read.data);
      if (read.error || !status || (change && !confirmedChange(change.previous, command, status, change.publish))) {
        return fail(failure);
      }
      // Keep the withdrawal action independent of the extra publication check.
      const pathway = visibility(status) === "Private" ? await publicationPathway(owner.current) : null;
      if (active.current !== ticket) return;
      const verified = await supabase.auth.getUser();
      if (active.current !== ticket) return;
      if (verified.error || verified.data.user?.id !== owner.current) return fail(failure);
      setView({ kind: "ready", status, pathway, message: change
        ? change.publish ? "Publication confirmed." : "Your privacy change was confirmed."
        : "" });
    } catch {
      if (active.current === ticket) fail(failure);
    } finally {
      if (active.current === ticket) {
        window.clearTimeout(deadline.current);
        active.current = null;
      }
    }
  }, [fail, router]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void check(); }, 0);
    function expire() {
      window.clearTimeout(timer);
      fail("Check your account and current visibility before making changes.");
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (owner.current && session?.user.id !== owner.current)) expire();
    });
    window.addEventListener("pagehide", expire);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", expire);
      subscription.unsubscribe();
      clear();
    };
  }, [check, clear, fail]);

  const status = view.kind === "ready" ? view.status : null;
  const pathway = view.kind === "ready" ? view.pathway : null;
  const state = visibility(status);
  const published = state === "Public";
  const busy = view.kind === "checking" || view.kind === "saving";

  return <PlaybookPage>
    <div data-testid="profile-privacy" data-visual-canon="PGPP-PRIVACY-001">
      <PlaybookHero eyebrow="Profile Privacy" title="You control whether your Scholar profile is public." subtitle="Review what others can see. You can make your profile private again at any time.">
        <div style={actions}><PlaybookButton href="/profile">Edit private profile</PlaybookButton><PlaybookButton href="/dashboard" variant="secondary">Dashboard</PlaybookButton></div>
      </PlaybookHero>

      <PlaybookMetrics>
        <PlaybookMetric label="Current visibility" value={busy ? "…" : state} />
        <PlaybookMetric label="Publication consent" value={busy ? "…" : state === "Unknown" ? "Unknown" : published ? "Active" : "Not active"} />
        <PlaybookMetric label="Sensitive fields" value="Owner only" />
        <PlaybookMetric label="Consent version" value={status ? status.consent_version ?? "None" : "—"} />
      </PlaybookMetrics>

      {busy && <p role="status">{view.kind === "saving" ? "Checking your change…" : "Checking visibility…"}</p>}
      {view.kind === "error" && <div role="alert" style={alert}>{view.message}</div>}
      {view.kind === "ready" && view.message && <div role="status" style={success}>{view.message}</div>}
      {!busy && state === "Unknown" && <>
        {status && <p role="alert" style={alert}>Your visibility and consent could not be confirmed together. You can still make your profile private.</p>}
        <button type="button" onClick={() => void check()} style={primaryButton}>Check again</button>
      </>}

      <PlaybookGrid min={360} fitContainer>
        {status && <PlaybookCard eyebrow="Visibility" title={published ? "Your profile is public" :
          state === "Private" ? "Your profile is private" : "Check your profile visibility"}>
          <PlaybookPill>{state === "Unknown" ? "Unconfirmed" : published ? "Explicitly public" : "Private by default"}</PlaybookPill>
          {published && <p style={copy}>Visitors can see the public fields listed here. Making your profile private does not remove earlier posts or separate share links.</p>}
          {state === "Private" && <p style={copy}>Visitors cannot open your public profile. Separate share links have their own settings.</p>}
          {state !== "Private" && <button type="button" onClick={() => void check({ publish: false, previous: status })} style={dangerButton}>Make profile private</button>}
        </PlaybookCard>}

        <PlaybookCard eyebrow="Publication consent" title="What becomes public if you publish">
          <p style={copy}>Public-safe profile fields may include your username/display name, role, avatar/cover image, biography, sport/position, intended major, dream school, highlight link, selected social links, and favorite quote.</p>
          <p style={copy}><strong>Fields kept off your public profile</strong> include GPA, SAT/ACT, grade, graduation year, exact school/location, athletic measurements, coach/team details, recruiting status, desired salary, XP/coins, private documents, support relationships, demographics, or other restricted Scholar Record data.</p>
          {state === "Private" && !pathway && <>
            <p style={copy}>Publishing requires a confirmed Scholar, Scholar-Athlete or Transition-Aged Youth profile.</p>
            <button type="button" style={primaryButton} onClick={() => void check()}>Check again</button>
          </>}
          {status && state === "Private" && pathway ? <>
            <label style={consentRow}><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> I understand the public-safe field list above and explicitly consent to publish my Scholar profile under {CONSENT_VERSION}.</label>
            <button type="button" disabled={!consent} onClick={() => { if (consent) void check({ publish: true, previous: status, pathway }); }} style={primaryButton}>Publish public-safe profile</button>
          </> : null}
        </PlaybookCard>
      </PlaybookGrid>
    </div>
  </PlaybookPage>;
}

const actions: React.CSSProperties = { display: "flex", gap: 10, flexWrap: "wrap" };
const copy: React.CSSProperties = { color: "#475569", lineHeight: 1.65 };
const consentRow: React.CSSProperties = { display: "flex", gap: 10, alignItems: "flex-start", color: "#334155", lineHeight: 1.55, margin: "16px 0" };
const alert: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 16px", padding: 14, borderRadius: 12, background: "#FEF2F2", color: "#991B1B" };
const success: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 16px", padding: 14, borderRadius: 12, background: "#F0FDF4", color: "#166534" };
const primaryButton: React.CSSProperties = { minHeight: 44, border: 0, borderRadius: 999, padding: "0 16px", background: "#F97316", color: "#111827", fontWeight: 900, cursor: "pointer" };
const dangerButton: React.CSSProperties = { ...primaryButton, background: "#B91C1C", color: "#FFF" };
