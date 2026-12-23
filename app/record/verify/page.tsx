"use client";
import { useEffect, useRef, useState } from "react";
import { EntryCard, requestSeal } from "@/components/playbook-record/SealPanel";
import type { Entry } from "@/lib/playbook-record/supervisor-proof";
import styles from "@/components/playbook-record/RecordStart.module.css";
type Review = { entry: Entry; signer: string; digest: string };
function currentInvitation() {
  const values = new URLSearchParams(location.hash.slice(1)).getAll("invite");
  return values.length === 1 ? values[0] : null;
}

function validReview(value: Review | null): value is Review {
  if (!value?.entry || typeof value.digest !== "string" ||
      !/^[a-f0-9]{64}$/.test(value.digest)) return false;
  const { name, title, organization, dates, details, hours } = value.entry;
  return [value.signer, title, organization].every(
    (field) => typeof field === "string" && field.trim().length > 0,
  ) && [name, dates, details].every((field) => field == null || typeof field === "string") &&
    (hours === null || Number.isFinite(hours));
}

export default function Verify() {
  const [review, setReview] = useState<Review>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const pending = useRef(false);
  const invitation = useRef<string | null>(null);
  useEffect(() => {
    function reset() {
      invitation.current = null;
      setReview(undefined);
      setDone(false);
      setMessage("Invitation changed. Review the new entry before signing.");
    }
    window.addEventListener("hashchange", reset);
    return () => window.removeEventListener("hashchange", reset);
  }, []);

  async function submit(form?: FormData) {
    if (pending.current || done) return;
    const token = currentInvitation();
    if (!token || !/^[\w-]{43}$/.test(token) ||
        (form && (!review || invitation.current !== token))) {
      setReview(undefined);
      setMessage("Open the invitation from your email and review the entry first.");
      return;
    }
    if (form && (!form.has("confirm") || form.get("signer") !== review?.signer ||
        !["confirmed", "declined", "corrections"].includes(String(form.get("decision"))))) {
      setMessage("Choose a decision, type your name exactly as shown and confirm your authorization.");
      return;
    }
    pending.current = true;
    invitation.current = token;
    setBusy(true);
    setMessage("");
    try {
      if (!form) {
        const result = await requestSeal({ action: "open", token });
        if (!validReview(result)) throw new Error();
        if (invitation.current === token && currentInvitation() === token) setReview(result);
        return;
      }
      const result = await requestSeal({
        action: "decide",
        token,
        digest: review?.digest,
        signer: form.get("signer"),
        decision: form.get("decision"),
        confirm: form.has("confirm"),
      });
      if (result?.recorded !== true) throw new Error();
      if (invitation.current !== token || currentInvitation() !== token) return;
      setReview(undefined);
      setDone(true);
      setMessage("Your decision has been recorded. You may close this page.");
      try {
        history.replaceState(null, "", location.pathname);
      } catch {
        // A browser restriction cannot undo the service's acknowledgment.
        setMessage("Your decision has been recorded. Close this page to clear the invitation.");
      }
    } catch (error) {
      if (invitation.current !== token || currentInvitation() !== token) return;
      setReview(undefined);
      const detail = error instanceof Error ? error.message : "";
      if (/^(Sign in with|Check the invited account)/.test(detail)) {
        setMessage("Sign in with your invited account, then reopen the email link.");
      } else if (detail.startsWith("Official seals are off")) {
        setMessage("Official signatures are unavailable on this site.");
      } else {
        setMessage(form
          ? "We couldn’t confirm your decision. Check with the scholar before signing again."
          : "Review unavailable. Reopen your invitation or ask the scholar to check its status.");
      }
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return (
    <main className={styles.page}>
      <div className={styles.review}>
        <div className={styles.seal}>
          <h1>Digital Scholar Record™</h1>
          <p role="status">{message}</p>
          {!review && !done && (
            <>
              <p>
                Use your invited account. Opening the entry does not sign it.
              </p>
              <a href="/login">Sign in, then reopen your invitation</a>
              <button disabled={busy} onClick={() => void submit()}>
                Review entry
              </button>
            </>
          )}
          {review && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submit(new FormData(e.currentTarget));
              }}
            >
              <h2>{review.entry.name}</h2>
              <EntryCard entry={review.entry} />
              <label>
                Decision
                <select required defaultValue="" name="decision">
                  <option value="">Choose one</option>
                  <option value="confirmed">
                    I supervised this and confirm it is accurate
                  </option>
                  <option value="corrections">Request corrections</option>
                  <option value="declined">Decline</option>
                </select>
              </label>
              <label>
                Sign by typing {review.signer}
                <input required name="signer" />
              </label>
              <label>
                <input type="checkbox" name="confirm" required /> I authorize
                Playbook to record my signed decision for this entry.
              </label>
              <button disabled={busy}>Submit signed decision</button>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
