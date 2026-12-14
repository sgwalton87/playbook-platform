"use client";

import SummarySuggestion from "./SummarySuggestion";
import styles from "./SummaryReview.module.css";
import { useEffect, useState } from "react";

type Snapshot = { id: string; revision: string; summary: string | null };
type Proposal = { requestId: string; summary: string | null };
const endpoint = "/api/record/summary";
export default function SummaryReview({ owner }: { owner: string }) {
  const [record, setRecord] = useState<Snapshot | null>();
  const [draft, setDraft] = useState("");
  const [proposal, setProposal] = useState<Proposal>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const result = await fetch(endpoint, {
          headers: { "x-record-owner": owner }, cache: "no-store", signal: controller.signal,
        });
        if (!result.ok) throw new Error();
        const { record: next } = await result.json();
        if (!controller.signal.aborted) {
          setRecord(next);
          setDraft(next?.summary ?? "");
        }
      } catch {
        if (!controller.signal.aborted) setMessage("Could not confirm your record. Check your sign-in and reload.");
      }
    }
    void load();
    return () => controller.abort();
  }, [owner, reload]);

  function refresh(note: string) {
    setRecord(undefined);
    setProposal(undefined);
    setMessage(note);
    setReload(n => n + 1);
  }

  async function save() {
    if (!record || !proposal || busy) return;
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-record-owner": owner },
        body: JSON.stringify({ ...proposal, consent: true, id: record.id, revision: record.revision }),
      });
      if (response.status === 409) {
        setProposal(undefined);
        setMessage("This record changed. Copy your draft before reloading the latest summary.");
      } else if (!response.ok) {
        throw new Error();
      } else {
        refresh(proposal.summary === null ? "Summary removed." : "Summary saved.");
      }
    } catch {
      setMessage("Save could not be confirmed. Retry the same change or reload to check.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={styles.panel} aria-labelledby="summary-title">
      <h2 id="summary-title">My record summary</h2>
      <p role="status">{message || (record === undefined ? "Loading summary…" : "")}</p>
      {record === null && <p>Create your first achievement below, then reload your record.</p>}
      {record && <>
        <p>{record.summary || "No summary saved."}</p>
        {record.summary && <a download="playbook-summary.json"
          href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify({
            version: 1, summary: record.summary, updatedAt: record.revision,
          }, null, 2))}>Export saved summary (JSON)</a>}
        {proposal ? (
          <div className={styles.review}>
            <h3>{proposal.summary === null ? "Remove the saved summary?" : "Review your change"}</h3>
            <p>{proposal.summary ?? "Your achievements will stay on your record."}</p>
            <p>Confirming updates your record. It does not verify any claims.</p>
            <button className={styles.primary} disabled={busy} onClick={save}>{proposal.summary === null ? "Confirm removal" : "Confirm and save"}</button>{" "}
            <button disabled={busy} onClick={() => { setProposal(undefined); setMessage(""); }}>Edit</button>{" "}
            <button disabled={busy} onClick={() => {
              setProposal(undefined); setDraft(record.summary ?? ""); setMessage("Change dismissed.");
            }}>Dismiss change</button>
          </div>
        ) : (
          <div className={styles.editor}>
            <SummarySuggestion key={owner} owner={owner} onAccept={setDraft} />
            <label htmlFor="record-summary">Draft a correction</label>
            <textarea id="record-summary" rows={3}
              maxLength={600} value={draft} onChange={e => setDraft(e.target.value)} />
            <button className={styles.primary} disabled={!draft.trim() || draft.trim() === record.summary}
              onClick={() => { setMessage(""); setProposal({ requestId: crypto.randomUUID(), summary: draft.trim() }); }}>Review change</button>{" "}
            {record.summary && <button
              onClick={() => { setMessage(""); setProposal({ requestId: crypto.randomUUID(), summary: null }); }}>Remove summary</button>}
          </div>
        )}
      </>}
      <button className={styles.reload} disabled={busy} onClick={() => refresh("")}>Reload saved record</button>
      <a className={styles.manage} href="/recruiting/nil/media-kit">Manage shared links</a>
    </section>
  );
}
