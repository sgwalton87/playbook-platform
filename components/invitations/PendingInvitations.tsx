"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import styles from "@/components/network-intelligence/Network.module.css";

type Invitation = {
  id: string; invitee_name: string; invitee_email: string; relationship: string; created_at: string;
};
type Page = { invitations: Invitation[]; more: boolean };

function Reminder({ email }: { email: string }) {
  const [notice, setNotice] = useState("");
  const text = "Hi! I invited you to join my support network on Playbook. Please sign in with the email I invited and review the invitation here:\nhttps://app.playbookseriesinc.org/invitations/received";
  const valid = /^[^\s@,;:?<>]+@[^\s@,;:?<>]+\.[^\s@,;:?<>]+$/.test(email);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setNotice("Reminder copied. Paste it in a private message to this person.");
    } catch {
      setNotice("Select and copy the message above to share it privately.");
    }
  }
  return <div className={styles.preview}>
    <strong>Reminder for {email}</strong>
    <p>{text}</p>
    <p>You can edit and send this in your email app. Playbook won’t send a second invitation.</p>
    <div className={styles.actions}>
      {valid && <a className={styles.primary} href={`mailto:${encodeURIComponent(email).replace("%40","@")}?subject=My%20Playbook%20invitation&body=${encodeURIComponent(text)}`}>Open email draft</a>}
      <button type="button" onClick={copy}>Copy reminder</button>
    </div>
    <p role="status">{notice}</p>
  </div>;
}

export default function PendingInvitations() {
  const [offset, setOffset] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState<Page | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [selection, setSelection] = useState<{id:string; mode:"remind"|"withdraw"} | null>(null);

  function refresh(next = offset) {
    setPage(null);
    setSelection(null);
    setOffset(next);
    setAttempt(n => n + 1);
  }

  useEffect(() => {
    let current: AbortController | undefined;
    function clear() {
      current?.abort();
      setSelection(null);
      setPage(null);
    }
    async function load() {
      clear();
      setError("");
      if (document.hidden) return;
      const controller = current = new AbortController();
      try {
        const response = await fetch("/api/invitations/manage?view=pending&offset=" + offset,
          { cache: "no-store", signal: controller.signal });
        if (controller.signal.aborted) return;
        if ([401,403].includes(response.status)) {
          setError("Sign in with the learner account that sent the invitations.");
          return;
        }
        if (!response.ok) throw Error();
        const data: Page = await response.json();
        if (!Array.isArray(data.invitations)) throw Error();
        if (!controller.signal.aborted) setPage(data);
      } catch {
        if (!controller.signal.aborted) setError("We couldn’t load your invitations. Try again.");
      }
    }
    void load();
    document.addEventListener("visibilitychange", load);
    return () => {
      current?.abort();
      document.removeEventListener("visibilitychange", load);
    };
  }, [offset, attempt]);

  async function withdraw(id: string) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const response = await fetch("/api/invitations/manage", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "withdraw", invitationId: id }),
      });
      if (response.status === 409) setNotice("This invitation is no longer pending. Check your connections.");
      else if (response.ok && (await response.json()).ok === true) setNotice("Invitation withdrawn. The old invitation can no longer be accepted.");
      else throw Error();
    } catch {
      setNotice("Withdrawal could not be confirmed. Check the refreshed list before trying again.");
    } finally {
      setBusy(false);
      refresh(0);
    }
  }

  return <main className={styles.page}>
    <Link href="/network-intelligence">← Back to network actions</Link>
    <h1>Pending invitations</h1>
    <p>These people haven’t accepted yet. They can review the invitation by signing in with the email shown.</p>
    {notice && <p role="status">{notice}</p>}
    {error ? <p role="alert">{error}</p> : !page ? <p role="status">Checking invitations…</p> :
      !page.invitations.length ? <p role="status">{offset ? "No more pending invitations." : "You have no pending invitations."}</p> :
      page.invitations.map(item => <article key={item.id}>
        <h2>{item.invitee_name || item.invitee_email}</h2>
        <p>{item.invitee_email} · {item.relationship.replaceAll("_"," ")}<br/>
          Invited <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleDateString()}</time></p>
        <div className={styles.actions}>
          <button className={styles.primary} disabled={busy} aria-expanded={selection?.id===item.id && selection.mode==="remind"}
            onClick={()=>setSelection(selection?.id===item.id && selection.mode==="remind" ? null : {id:item.id,mode:"remind"})}>Draft reminder</button>
          <button disabled={busy} onClick={()=>setSelection({id:item.id,mode:"withdraw"})}>Withdraw invitation</button>
        </div>
        {selection?.id===item.id && (selection.mode==="remind" ? <Reminder email={item.invitee_email}/> :
          <div className={styles.preview}>
            <p>Withdraw the invitation to <strong>{item.invitee_email}</strong>? They won’t be able to accept it. You can invite them again later.</p>
            <div className={styles.actions}>
              <button disabled={busy} onClick={()=>setSelection(null)}>Keep invitation</button>
              <button className={styles.warning} disabled={busy} onClick={()=>void withdraw(item.id)}>{busy?"Withdrawing…":"Confirm withdrawal"}</button>
            </div>
          </div>)}
      </article>)}
    <div className={styles.actions}>
      {offset>0 && <button disabled={busy} onClick={()=>refresh(offset-20)}>Previous</button>}
      {page?.more && <button disabled={busy} onClick={()=>refresh(offset+20)}>Next</button>}
      <button disabled={busy} onClick={()=>refresh()}>Refresh invitations</button>
      <Link href="/invitations">Invite someone else</Link>
      <Link href="/support-network">View connections</Link>
    </div>
  </main>;
}
