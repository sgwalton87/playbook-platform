"use client";
import { useState } from "react";
import { EntryCard, requestSeal } from "@/components/playbook-record/SealPanel";
import type { Entry } from "@/lib/playbook-record/supervisor-proof";
import styles from "@/components/playbook-record/RecordStart.module.css";
type Review = { entry: Entry; signer: string; digest: string };
export default function Verify() {
  const [review, setReview] = useState<Review>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  async function submit(form?: FormData) {
    setBusy(true);
    setMessage("");
    try {
      const token = new URLSearchParams(location.hash.slice(1)).get("invite");
      if (!form) setReview(await requestSeal({ action: "open", token }));
      else {
        await requestSeal({
          action: "decide",
          token,
          digest: review?.digest,
          signer: form.get("signer"),
          decision: form.get("decision"),
          confirm: form.has("confirm"),
        });
        history.replaceState(null, "", location.pathname);
        setReview(undefined);
        setDone(true);
        setMessage("Your decision has been recorded. You may close this page.");
      }
    } catch (error) {
      setMessage(
        error instanceof Error && error.message.length < 160
          ? error.message
          : "Review unavailable. Reopen your invitation.",
      );
    } finally {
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
