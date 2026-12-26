"use client";

import { useEffect, useRef, useState } from "react";
import CommunitySafetyAgreement from "@/components/trust/CommunitySafetyAgreement";
import { safetyChoice, type SafetyChoice } from "@/lib/onboarding/safetyChoice";
import { PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";
import { supabase } from "@/lib/supabaseClient";

type Account = { owner: string; role: PlaybookRole };
const button = {
  borderRadius: 12, padding: "10px 16px", minHeight: 44, fontWeight: 700,
  background: "white", border: "1px solid #334155", color: "#102840",
};

export default function MyAgreements({ owner, role, locked }: Account & { locked: boolean }) {
  const [open, setOpen] = useState(false);
  return <section aria-label="Community safety" style={{
    border: "1px solid #cbd5e1", background: "white", color: "#102840",
    borderRadius: 16, padding: 16, marginBottom: 18, overflowWrap: "anywhere", lineHeight: 1.55,
  }}>
    <button type="button" style={button} aria-expanded={open} disabled={locked}
      onClick={() => setOpen(!open)}>My Agreements</button>
    <p style={{ margin: "8px 0 0" }}>{locked
      ? "Save your profile changes before checking your agreement."
      : "Review the community safety agreement and your latest decision."}</p>
    {open && !locked && <SafetyReceipt owner={owner} role={role} />}
  </section>;
}

function SafetyReceipt({ owner, role }: Account) {
  const [current, setCurrent] = useState<SafetyChoice | null>(null);
  const [failed, setFailed] = useState<false | "read" | "decision">(false);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [withdrawing, setWithdrawing] = useState(false);
  const epoch = useRef<symbol | null>(null);
  const submitting = useRef(false);

  useEffect(() => {
    const ticket = Symbol();
    epoch.current = ticket;
    function expire() {
      if (epoch.current !== ticket) return;
      setFailed(submitting.current ? "decision" : "read");
      epoch.current = null;
      submitting.current = false;
      setCurrent(null);
      setBusy(false);
      setChecked(false);
      setWithdrawing(false);
    }
    function onVisibility() { if (document.hidden) expire(); }
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || event === "USER_UPDATED" || session?.user.id !== owner) expire();
    });
    window.addEventListener("pagehide", expire);
    document.addEventListener("visibilitychange", onVisibility);
    if (document.hidden) expire();
    else {
      void safetyChoice(supabase, owner, role).then(value => {
        if (epoch.current === ticket) setCurrent(value);
      }, () => { if (epoch.current === ticket) expire(); });
    }
    return () => {
      epoch.current = null;
      data.subscription.unsubscribe();
      window.removeEventListener("pagehide", expire);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [owner, role, attempt]);

  // Invalidate the old request before enabling a new read. An outstanding
  // write may still commit, so a timeout must never replay the decision.
  useEffect(() => {
    if (failed || (current && !busy)) return;
    const ticket = epoch.current;
    const timeout = window.setTimeout(() => {
      if (!ticket || ticket !== epoch.current) return;
      epoch.current = null;
      submitting.current = false;
      setFailed(busy ? "decision" : "read");
      setBusy(false);
      setCurrent(null);
      setChecked(false);
      setWithdrawing(false);
    }, 120000);
    return () => window.clearTimeout(timeout);
  }, [owner, role, attempt, current, busy, failed]);

  async function decide(choice: "accept" | "decline") {
    if (!epoch.current || !current || current.decision === choice || submitting.current || document.hidden ||
        (choice === "accept" && !checked) ||
        (choice === "decline" && current.decision === "accept" && !withdrawing)) return;
    const ticket = epoch.current;
    submitting.current = true;
    setBusy(true);
    try {
      const saved = await safetyChoice(supabase, owner, role, choice, current.receipt);
      if (epoch.current !== ticket) return;
      const confirmed = await safetyChoice(supabase, owner, role);
      if (epoch.current !== ticket) return;
      if (confirmed.decision !== choice || confirmed.receipt !== saved.receipt ||
          confirmed.at !== saved.at) throw new Error();
      setCurrent(confirmed);
    } catch {
      if (epoch.current !== ticket) return;
      setCurrent(null);
      setFailed("decision");
    } finally {
      if (epoch.current === ticket) {
        submitting.current = false;
        setChecked(false);
        setWithdrawing(false);
        setBusy(false);
      }
    }
  }

  if (failed) return <div>
    <p role="alert">{failed === "decision"
      ? "Your decision may have been saved. Check again to see the latest receipt without sending another decision."
      : "We couldn’t confirm your current decision. Check your account and try again."}</p>
    <button type="button" style={button} onClick={() => {
      setFailed(false);
      setAttempt(n => n + 1);
    }}>Check again</button>
  </div>;
  if (!current || busy) return <p role="status">{busy ? "Confirming your decision…" : "Checking your agreement…"}</p>;
  return <>
    <h2 style={{ fontSize: 21 }}>Community safety · {PLAYBOOK_ROLES[role].label}</h2>
    <p>This decision covers community safety only. Sharing, guardian consent and role approval are separate.</p>
    <p role="status"><strong>{current.decision === "review" ? "Review required" :
      current.decision === "accept" ? "Accepted" : "Declined"}</strong></p>
    <dl>
      <dt>Current version</dt><dd style={{margin:0}}>{current.version}</dd>
      {current.decision !== "review" && current.at && <>
        <dt>Recorded</dt><dd style={{margin:0}}><time dateTime={current.at}>{new Date(current.at).toLocaleString()}</time></dd>
        <dt>Receipt</dt><dd style={{margin:0}}>{current.receipt}</dd>
      </>}
    </dl>
    <div role="region" aria-label="Safety terms" tabIndex={0} style={{ maxHeight: "35vh", overflowY: "auto", background: "#f1f5f9", padding: 14 }}>
      <CommunitySafetyAgreement />
    </div>
    {current.decision !== "accept" && <>
      <label style={{display:"flex", gap:10, alignItems:"center", minHeight:48}}>
        <input type="checkbox" checked={checked} onChange={event => setChecked(event.target.checked)} />
        I have read and agree to this version.
      </label>
      <button type="button" style={{...button, opacity: checked ? 1 : 0.65}} disabled={!checked}
        onClick={() => void decide("accept")}>Accept this version</button>
    </>}
    {current.decision === "accept" && (withdrawing ? <div>
      <p>This records a new decline for community safety. Your earlier receipt stays on file. It does not change sharing permissions.</p>
      <button type="button" style={button} onClick={() => setWithdrawing(false)}>Keep acceptance</button>
      <button type="button" style={button} onClick={() => void decide("decline")}>Confirm withdrawal</button>
    </div> : <button type="button" style={button} onClick={() => setWithdrawing(true)}>Withdraw acceptance</button>)}
    {current.decision === "review" && <button type="button" style={button}
      onClick={() => void decide("decline")}>Decline this version</button>}
  </>;
}
