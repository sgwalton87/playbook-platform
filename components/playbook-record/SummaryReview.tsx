"use client";

import { useEffect, useState } from "react";

type Snapshot = { id: string; revision: string; summary: string | null };
type Proposal = { requestId: string; summary: string | null };
const endpoint = "/api/record/summary";
const action = "min-h-11 rounded-lg border border-slate-400 bg-white px-4 py-2 font-semibold disabled:opacity-50";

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
    <section className="mb-6 rounded-2xl border bg-white p-6 text-slate-900" aria-labelledby="summary-title">
      <h2 className="text-xl font-bold" id="summary-title">My record summary</h2>
      <p role="status" className="my-2">{message || (record === undefined ? "Loading summary…" : "")}</p>
      {record === null && <p>Create your first achievement below, then reload your record.</p>}
      {record && <>
        <p className="mb-4 whitespace-pre-wrap break-words">{record.summary || "No summary saved."}</p>
        {record.summary && <a className="underline" download="playbook-summary.json"
          href={"data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify({
            version: 1, summary: record.summary, updatedAt: record.revision,
          }, null, 2))}>Export saved summary (JSON)</a>}
        {proposal ? (
          <div className="my-4 rounded-xl bg-amber-50 p-4">
            <h3 className="font-bold">{proposal.summary === null ? "Remove the saved summary?" : "Review your change"}</h3>
            <p className="my-3 whitespace-pre-wrap break-words">{proposal.summary ?? "Your achievements will stay on your record."}</p>
            <p className="mb-3">Confirming updates your record. It does not verify any claims.</p>
            <button className={action} disabled={busy} onClick={save}>{proposal.summary === null ? "Confirm removal" : "Confirm and save"}</button>{" "}
            <button className={action} disabled={busy} onClick={() => { setProposal(undefined); setMessage(""); }}>Edit</button>{" "}
            <button className={action} disabled={busy} onClick={() => {
              setProposal(undefined); setDraft(record.summary ?? ""); setMessage("Change dismissed.");
            }}>Dismiss change</button>
          </div>
        ) : (
          <div className="my-4">
            <label className="block font-semibold" htmlFor="record-summary">Draft a correction</label>
            <textarea id="record-summary" className="my-2 w-full rounded-lg border p-3" rows={3}
              maxLength={600} value={draft} onChange={e => setDraft(e.target.value)} />
            <button className={action} disabled={!draft.trim() || draft.trim() === record.summary}
              onClick={() => setProposal({ requestId: crypto.randomUUID(), summary: draft.trim() })}>Review change</button>{" "}
            {record.summary && <button className={action}
              onClick={() => setProposal({ requestId: crypto.randomUUID(), summary: null })}>Remove summary</button>}
          </div>
        )}
      </>}
      <button className="my-2 underline" disabled={busy} onClick={() => refresh("")}>Reload saved record</button>
      <a className="ml-4 underline" href="/recruiting/nil/media-kit">Manage shared links</a>
    </section>
  );
}
