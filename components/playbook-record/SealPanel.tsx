"use client";
import { useEffect, useRef, useState } from "react";
import styles from "./RecordStart.module.css";
import type { Entry } from "@/lib/playbook-record/supervisor-proof";
type Item = {
  entry: Entry;
  id: string;
  signer: string;
  status: string;
  digest?: string;
};
const labels: Record<string, string> = {
  ready: "Needs verification",
  verified: "✓ Verified",
  confirmed: "Signature on file. This entry cannot be sealed yet.",
  pending: "Waiting for signature",
  corrections: "Changes requested",
  declined: "Declined",
};
export function EntryCard({ entry: e }: { entry: Entry }) {
  return (
    <div>
      <strong>{e.title}</strong>
      <p>
        {[
          e.organization,
          e.dates,
          e.hours === null ? "" : e.hours + " hours",
          e.details,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
    </div>
  );
}
class LearnerAccessError extends Error {}

export async function requestSeal(body: object) {
  const response = await fetch("/api/record/seal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (response.status === 403 && "owner" in body) throw new LearnerAccessError();
  if (!response.ok)
    throw new Error(
      response.status === 401
        ? "Sign in with the invited account and reopen your email link."
        : await response.text(),
    );
  return response.json();
}
export default function SealPanel({ owner }: { owner: string }) {
  const [sources, setSources] = useState<
    Pick<Entry, "title" | "organization" | "id" | "kind">[]
  >([]);
  const [items, setItems] = useState<Item[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef<object | null>(null);
  useEffect(() => {
    function leave() {
      inFlight.current = null;
      setBusy(false);
      setItems([]);
      setSources([]);
      setMessage("Choose Check signatures to reload without sending an email.");
    }
    function visibility() {
      if (document.hidden) leave();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) leave();
    }
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", restore);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      inFlight.current = null;
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", restore);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);
  async function refresh(input?: object) {
    if (inFlight.current || document.hidden) return;
    const request = {};
    inFlight.current = request;
    // Discard old digests and form consent before requesting current status.
    setItems([]);
    setSources([]);
    setBusy(true);
    setMessage("");
    let confirmation = "";
    try {
      if (input) {
        const matching = "action" in input;
        const result = await requestSeal({ owner, action: "invite", ...input });
        if (inFlight.current !== request) return;
        if (matching ? result?.matched !== true : result?.sent !== true)
          throw new Error();
        confirmation = matching ? "Match found." : "Request sent.";
      }
      const { items: next, unassigned } = await requestSeal({
        owner,
        action: "list",
      });
      if (inFlight.current !== request) return;
      if (
        !Array.isArray(next) ||
        !Array.isArray(unassigned) ||
        next.some((row) =>
          !row?.id ||
          typeof row.entry?.title !== "string" ||
          !Object.hasOwn(labels, row.status) ||
          (row.status === "verified" && !/^[a-f0-9]{64}$/.test(row.digest))
        ) ||
        unassigned.some((row) => !row?.id || typeof row.title !== "string")
      ) throw new Error();
      const digests = next.filter(row => row.status === "verified").map(row => row.digest);
      if (new Set(digests).size !== digests.length) throw new Error();
      setItems(next);
      setSources(unassigned);
      setMessage(
        input && "action" in input
          ? "Match found. Review your entry below before sending."
          : input
            ? "Request sent. Check back for their decision."
            : next.length || unassigned.length
              ? ""
              : "Add an activity or accomplishment first.",
      );
    } catch (error) {
      if (inFlight.current !== request) return;
      const detail = error instanceof Error ? error.message : "";
      const recovery = "Choose Check signatures to reload without sending an email.";
      if (error instanceof LearnerAccessError) {
        const account = "Open your Record with your active learner account to check signatures.";
        setMessage(confirmation ? confirmation + " " + account : account);
      } else if (confirmation) {
        setMessage(confirmation + " Status could not be refreshed. " + recovery);
      } else if (detail.startsWith("Sign in with the invited account")) {
        setMessage("Sign in again and return to your Digital Scholar Record.");
      } else if (detail.startsWith("Official seals are off")) {
        setMessage("Official seals are off here. Save an unofficial DSR or use Get help with verification.");
      } else if (detail.startsWith("No current match")) {
        setMessage("No match found. Check the school and supervisor or use Get help with verification.");
      } else if (detail.startsWith("Email could not be sent")) {
        setMessage("Email could not be sent. " + recovery);
      } else if (detail.startsWith("Check the entry and supervisor")) {
        setMessage("Check your entry and supervisor details. " + recovery);
      } else {
        const reason = input
          ? "We couldn’t confirm your request. "
          : "Status unavailable. ";
        setMessage(reason + recovery);
      }
    } finally {
      if (inFlight.current === request) {
        inFlight.current = null;
        setBusy(false);
      }
    }
  }
  const verified = items.filter((x) => x.status === "verified");
  return (
    <details
      id="dsr-seal"
      className={styles.review}
      onToggle={(e) => {
        if (e.currentTarget.open) void refresh();
      }}
    >
      <summary>Request a Playbook seal</summary>
      <div className={styles.seal}>
        <p>
          Ask your supervisor to sign each entry. Playbook checks the signatures
          and seals only verified entries. You can send an unofficial copy
          anytime.
        </p>
        <p role="status">{busy ? "Checking…" : message}</p>
        {sources.length > 0 && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const selected = form.get("source");
              const source = typeof selected === "string" && /^\d+$/.test(selected)
                ? sources[Number(selected)] : undefined;
              if (!source) {
                setMessage("Choose an entry before checking your supervisor.");
                return;
              }
              if (!e.currentTarget.reportValidity()) return;
              void refresh({
                action: "match",
                kind: source.kind,
                id: source.id,
                signer: form.get("signer"),
                organization: form.get("organization"),
                email: form.get("email"),
              });
            }}
          >
            <strong>Find your supervisor</strong>
            <p>
              Choose a connected coach, educator or counselor at your school.
              For a community supervisor, use Get help below.
            </p>
            <label>
              Entry
              <select name="source" required defaultValue="">
                <option value="">Choose an entry</option>
                {sources.map((s, i) => (
                  <option key={s.kind + s.id} value={i}>
                    {s.title} · {s.kind}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Supervisor name
              <input required name="signer" />
            </label>
            <label>
              Organization
              <input required name="organization" />
            </label>
            <label>
              School email
              <input required type="email" name="email" />
            </label>
            <button disabled={busy}>Check supervisor</button>
          </form>
        )}
        {items.map((item) => (
          <section key={item.id}>
            <b>{labels[item.status]}</b>
            <EntryCard entry={item.entry} />
            {["ready", "corrections"].includes(item.status) && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  if (!form.has("consent")) {
                    setMessage("Review this entry and confirm sharing before you request a signature.");
                    return;
                  }
                  if (!e.currentTarget.reportValidity()) return;
                  void refresh({
                    id: item.id,
                    entry: item.entry,
                    signer: form.get("signer"),
                    organization: form.get("organization"),
                    email: String(form.get("email")).trim().toLowerCase(),
                    consent: form.has("consent"),
                  });
                }}
              >
                <label>
                  Supervisor name
                  <input name="signer" required defaultValue={item.signer} />
                </label>
                <label>
                  Organization
                  <input
                    name="organization"
                    required
                    defaultValue={item.entry.organization}
                  />
                </label>
                <label>
                  Supervisor email
                  <input type="email" name="email" required />
                </label>
                <label>
                  <input name="consent" type="checkbox" required /> Share my
                  name and this entry with this supervisor for review.
                </label>
                <button disabled={busy}>Request signature</button>
              </form>
            )}
          </section>
        ))}
        <button disabled={busy} type="button" onClick={() => void refresh()}>
          Check signatures
        </button>
        {verified.length > 0 && (
          <form method="post" action="/api/record/seal">
            <input type="hidden" name="owner" value={owner} />
            <input type="hidden" name="action" value="seal" />
            {verified.map((x) => (
              <input key={x.id} type="hidden" name="include" value={x.digest} />
            ))}
            <p>
              Includes all {verified.length} verified entries. On iPhone, choose
              Share → Save to Files or Mail in the PDF.
            </p>
            <button disabled={busy}>Seal and open my DSR</button>
          </form>
        )}
      </div>
    </details>
  );
}
