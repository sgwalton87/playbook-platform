"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { boundedSetup } from "@/lib/onboarding/finishOutcome";
import { INVITATION_INBOX } from "@/lib/invite-auth";


const INVITABLE_RELATIONSHIPS = [
  { value: "parent_guardian", label: "Parent / Guardian" },
  { value: "mentor", label: "Mentor (requires validation)" },
  { value: "educator", label: "Educator / Teacher" },
  { value: "counselor", label: "High School Counselor" },
  { value: "coach", label: "High School Coach" },
  { value: "college_recruiter", label: "College Coach / Recruiter" },
  { value: "college_admissions", label: "College Admissions" },
  { value: "district_admin", label: "District / School Administrator" },
  { value: "community_partner", label: "Community Partner" },
  { value: "brand_partner", label: "Brand Partner (verification required)" },
  { value: "employer_partner", label: "Employer / Workforce Partner" },
] as const;

type ManagedInvitation = { id: string; invitee_name: string; invitee_email: string; relationship: string; status: string; invite_code?: string | null };
type Draft = { inviteeName: string; inviteeEmail: string; relationship: string };
type Action = { kind: "send"; draft: Draft } | { kind: "withdraw"; id: string };
type Receipt = { id: string; name: string; link: string; sent: boolean };

function isInvitation(value: unknown): value is ManagedInvitation {
  const row = value as Partial<ManagedInvitation> | null;
  return typeof row?.id === "string" && !!row.id && typeof row.invitee_name === "string" &&
    typeof row.invitee_email === "string" && typeof row.relationship === "string" &&
    typeof row.status === "string" && (row.invite_code == null || typeof row.invite_code === "string");
}

async function readInvitations(signal: AbortSignal): Promise<ManagedInvitation[] | "recipient" | null> {
  const response = await fetch("/api/invitations/manage", { cache: "no-store", signal });
  if (response.status === 401) return null;
  if (response.status === 403) {
    const denied = await response.json().catch(() => null);
    return denied?.authorized === false && denied.recipientOnly === true ? "recipient" : null;
  }
  const payload = await response.json();
  if (!response.ok || payload?.authorized !== true || !Array.isArray(payload.invitations) ||
      !payload.invitations.every(isInvitation)) throw new Error("Incomplete list");
  return payload.invitations;
}

async function saveInvitation(action: Action, signal: AbortSignal): Promise<Receipt | null> {
  const sending = action.kind === "send";
  const response = await fetch(sending ? "/api/invitations/send" : "/api/invitations/manage", {
    method: "POST", headers: { "Content-Type": "application/json" }, signal, cache: "no-store",
    body: JSON.stringify(sending ? action.draft : { action: "withdraw", invitationId: action.id }),
  });
  const payload = await response.json();
  if (!response.ok || payload?.ok !== true) throw new Error("Missing receipt");
  if (!sending) return null;
  const row = payload.invitation;
  if (typeof row?.id !== "string" || !row.id || row.status !== "pending" ||
      row.inviteeEmail !== action.draft.inviteeEmail || row.inviteeName !== action.draft.inviteeName ||
      row.relationship !== action.draft.relationship) throw new Error("Unexpected invitation");
  const link = new URL(payload.email?.url);
  if (link.origin !== window.location.origin || !/^\/invite\/[0-9a-f]{64}$/.test(link.pathname)) {
    throw new Error("Unexpected link");
  }
  return { id: row.id, name: row.inviteeName, link: link.pathname, sent: payload.deliveryStatus === "sent" };
}

export default function InvitationCenter() {
  const [access, setAccess] = useState<"sender" | "recipient" | "denied" | null>(null);
  const authorized = access === "sender";
  const [name, setName] = useState("");
  const [relationship, setRelationship] = useState<string>("parent_guardian");
  const [email, setEmail] = useState("");
  const [operation, setOperation] = useState<"read" | "send" | "withdraw" | null>("read");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [result, setResult] = useState<Receipt | null>(null);
  const [invitations, setInvitations] = useState<ManagedInvitation[]>([]);
  const current = useRef<AbortController | null>(null);
  const withdrawn = useRef(new Set<string>());
  const busy = operation !== null || !!error;

  function start(action?: Action) {
    if (current.current) return;
    setOperation(action?.kind ?? "read");
    setResult(null);
    setError("");
    setNotice("");
    setInvitations([]);
    void refresh(action);
  }

  async function refresh(action?: Action) {
    const request = new AbortController();
    current.current = request;
    try {
      const receipt = action ? await boundedSetup(request, signal => saveInvitation(action, signal)) : null;
      if (current.current !== request) return;
      if (action?.kind === "withdraw") withdrawn.current.add(action.id);
      const rows = await boundedSetup(request, readInvitations);
      if (current.current !== request) return;
      if (!Array.isArray(rows)) {
        setAccess(rows === "recipient" ? "recipient" : "denied");
        setEmail("");
        setName("");
        return;
      }
      setAccess("sender");
      if (rows.some(row => withdrawn.current.has(row.id) && row.status === "pending")) {
        throw new Error("Stale invitation history");
      }
      if (action?.kind === "withdraw") {
        setNotice("Withdrawal confirmed.");
      }
      if (action?.kind === "send" && receipt) {
        const match = rows.find(row => row.id === receipt.id);
        if (!match || match.invitee_email !== action.draft.inviteeEmail ||
            match.relationship !== action.draft.relationship) throw new Error("Invitation not confirmed");
        if (match.status === "pending") setResult(receipt);
      }
      setInvitations(rows);
    } catch {
      if (current.current !== request) return;
      setError(action ? "We couldn't confirm the latest status. Check your invitations before trying again."
        : "We couldn't load your invitations. Check your connection and try again.");
    } finally {
      if (current.current === request) {
        current.current = null;
        setOperation(null);
      }
    }
  }

  useLayoutEffect(() => {
    // Reconnect with a read only. An interrupted POST may already have committed.
    void refresh();
    return () => {
      current.current?.abort();
      current.current = null;
      // Activity retains component state. Retire private values on disconnect.
      setAccess(null);
      setResult(null);
      setInvitations([]);
      setNotice("");
      setError("");
      setName("");
      setEmail("");
      setOperation("read");
    };
  }, []);

  function withdrawInvitation(id: string) {
    if (authorized && !busy && window.confirm("Withdraw this pending invitation? To select a different role, send a new one.")) {
      start({ kind: "withdraw", id });
    }
  }

  function sendInvitation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (authorized && !busy) start({ kind: "send", draft: {
      inviteeName: name.trim(), inviteeEmail: email.trim().toLowerCase(), relationship,
    } });
  }

  return (
    <main style={{ overflowWrap: "anywhere", minHeight: "100vh", padding: "clamp(20px,4vw,52px)  clamp(20px,4vw,52px) calc(180px + env(safe-area-inset-bottom))", background: "#07182D", color: "#fff" }}>
      <section style={{ maxWidth: 720, margin: "0 auto", padding: "clamp(24px,4vw,42px)", background: "#102540", border: "1px solid #36506E", borderRadius: 24 }}>
        <p style={{ color: "#FF9A6C", fontWeight: 800, letterSpacing: 2, fontSize: 12 }}>SCHOLAR SUPPORT NETWORK</p>
        <h1 style={{ fontSize: "clamp(30px,4vw,48px)", lineHeight: 1.12 }}>{authorized ? "Invite someone to your Support Network" : "Support Network invitations"}</h1>
        {(authorized || access === "recipient") && <div>
          <Link style={touchLink} prefetch={false} href={INVITATION_INBOX}>Review invitations I received</Link>
          <p>Use the invited email or the account selected in the recruiting directory. You can enter a code on the next page. Reviewing an invitation grants no access to a scholar’s records.</p>
        </div>}
        {authorized && <p style={{ lineHeight: 1.6, color: "#D2DEEF" }}>You decide who can support your journey. An invitation does not transfer ownership of your record. Select a role and send the invitation to the exact email the supporter will use. Each support relationship follows its own verification requirements.</p>}
        {operation === "read" && <p role="status">Checking invitations…</p>}
        {access === "denied" && <p role="alert">Your account cannot currently send invitations. Sign in with the Scholar, Scholar-Athlete, or Transition Youth account that owns this record.</p>}
        {authorized && <Link style={touchLink} href="/invitations?view=pending">View pending invitations</Link>}
        {authorized && (
          <form onSubmit={sendInvitation} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 16, marginTop: 24 }}>
            <label htmlFor="support-role">Proposed supporter account type</label>
            <select disabled={busy} id="support-role" aria-describedby="selected-support-role" value={relationship} onChange={(event) => setRelationship(event.target.value)} style={field}>
              {INVITABLE_RELATIONSHIPS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
            <p id="selected-support-role" style={{ margin: 0 }}>Selected role: {INVITABLE_RELATIONSHIPS.find(option => option.value === relationship)?.label}</p>
            <p style={{ color: "#D2DEEF", margin: 0 }}>The invited person must use exactly this email to accept. The proposed relationship type cannot be changed after sending. To choose a different type, revoke the pending invitation and send a new one. Existing account roles are not automatically changed.</p>
            <label htmlFor="guardian-name">Invitee name</label>
            <input disabled={busy} id="guardian-name" required value={name} onChange={event => setName(event.target.value)} autoComplete="name" style={field} />
            <label htmlFor="guardian-email">Invitee email</label>
            <input disabled={busy} id="guardian-email" required type="email" value={email} onChange={event => setEmail(event.target.value)} autoComplete="email" style={field} />
            <button disabled={busy} type="submit" style={button}>{operation === "send" ? "Creating invitation…" : "Send Support Network invitation"}</button>
          </form>
        )}
        {authorized && <section style={{ marginTop: 26 }}>
          <h2 style={{ fontSize: 23 }}>Your invitations</h2>
          <p>Pending invitations are tied to the email and relationship you selected. Withdraw a pending request and resend to change its proposed type.</p>
          {invitations.map((invitation) => (
            <div key={invitation.id} style={{ padding: 14, border: "1px solid #36506E", borderRadius: 12, marginTop: 10 }}>
              <strong>{invitation.invitee_name}</strong>
              <p style={{ overflowWrap: "anywhere" }}>{invitation.invitee_email} · {invitation.relationship.replaceAll("_", " ")} · {invitation.status}</p>
              {invitation.status === "pending" && invitation.invite_code && <p>Private invite code: <strong style={{ fontFamily: "monospace", letterSpacing: 2 }}>{invitation.invite_code}</strong> · Give only to the intended recipient. Their signed-in email must match.</p>}
              {invitation.status === "pending" && <button type="button" style={button} disabled={busy} onClick={() => withdrawInvitation(invitation.id)}>Withdraw pending request</button>}
            </div>
          ))}
        </section>}
        {operation === "withdraw" && <p role="status">Checking withdrawal…</p>}
        {notice && <p role="status">{notice}</p>}
        {error && <>
          <p role="alert" style={{ color: "#FFC1AD" }}>{error}</p>
          <button type="button" style={button} onClick={() => start()}>Check invitations</button>
        </>}
        {authorized && result && <div role="status" style={{ marginTop: 24, padding: 18, borderRadius: 14, background: "#1C3551" }}>
          <strong>Invitation created for {result.name}.</strong>
          <p>{result.sent ? "The invitation email was sent." : "Email delivery was not confirmed. Share the invitation privately with the intended recipient."}</p>
          <p><a style={touchLink} href={result.link}>Open invitation link</a></p>
        </div>}
        <p style={{ marginTop: 22, fontSize: 13, color: "#ABBED2" }}>The Family relationship grants only progress, deadlines and support-task permissions. Access can be revoked.</p>
      </section>
    </main>
  );
}
const touchLink: React.CSSProperties = { display: "inline-flex", alignItems: "center", maxWidth: "100%", minHeight: 44, color: "#FFC28C" };
const field: React.CSSProperties = { minHeight: 44, minWidth: 0, width: "100%", boxSizing: "border-box", borderRadius: 10, background: "#fff", color: "#07182D", padding: 13, border: "1px solid #A3B3C8", fontSize: 16 };
const button: React.CSSProperties = { minHeight: 44, maxWidth: "100%", whiteSpace: "normal", background: "#F97338", color: "#fff", padding: 14, borderRadius: 12, fontWeight: 800, border: "none", cursor: "pointer" };
