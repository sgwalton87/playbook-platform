"use client";

import { useEffect, useRef, useState } from "react";
import styles from "./StepHelp.module.css";

type Step = {
  card: { action: string; reason: string; guide: string; office: string; asOf: string } | null;
  review: string;
  staffed: boolean;
  receipt: string | null;
};

export default function StepHelp() {
  const [step, setStep] = useState<Step>();
  const [state, setState] = useState<"loading" | "ready" | "confirm" | "saving" | "error">("loading");
  const reviewButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const previous = useRef(state);
  useEffect(() => {
    if (state === "confirm") confirmButton.current?.focus();
    if (previous.current === "confirm" && state === "ready") reviewButton.current?.focus();
    previous.current = state;
  }, [state]);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/compass-help", { cache: "no-store", signal: controller.signal })
      .then(async result => {
        if (!result.ok) throw new Error();
        const data = await result.json();
        if (!controller.signal.aborted) { setStep(data); setState("ready"); }
      }).catch(() => { if (!controller.signal.aborted) setState("error"); });
    return () => controller.abort();
  }, []);

  async function confirm() {
    if (!step || state !== "confirm") return;
    setState("saving");
    try {
      const result = await fetch("/api/compass-help", {
        method: "POST", headers: { "If-Match": step.review, "Content-Type": "application/json" },
        body: JSON.stringify({ consent: true }),
      });
      const data = await result.json();
      if (!result.ok || !data.receipt) throw new Error();
      setStep(data);
      setState("ready");
    } catch { setStep(undefined); setState("error"); }
  }

  const fallback = "You can ask your school counseling office in person about dual enrollment.";
  const action = step?.card?.action ?? "Ask your counselor to check the current requirements for your school and year.";
  return <section className={styles.panel} aria-labelledby="step-title">
    <small>COMPASS · FICTIONAL PRACTICE ONLY</small>
    <h1 id="step-title">Dual enrollment</h1>
    {state === "loading" && <p role="status">Checking your next step…</p>}
    {state === "error" && <p role="alert">We couldn’t confirm your information or request. {fallback}</p>}
    {step && <>
      {step.card ? <small>Acalanes High School · Class of 2028</small>
        : <strong>School requirements are unverified.</strong>}
      <h2>{action}</h2>
      {step.card && <>
        <p>{step.card.reason}</p>
        <p>Eligibility, prerequisites, costs and deadlines for your class are unverified.</p>
        <small><a href={step.card.guide} rel="noreferrer">DVC dual enrollment</a> · Checked {step.card.asOf}</small>
      </>}
      <details>
        <summary>Ask about this step</summary>
        <p>Automated answers from a fixed guide. AI is off. Keep personal details private.</p>
        <details><summary>What do I do next?</summary><p>{action}</p></details>
        <details><summary>Who can help me?</summary><p>{fallback}</p></details>
      </details>
      <h2>Connect me with someone</h2>
      <p>{fallback} {step.card && <a href={step.card.office} rel="noreferrer">Acalanes counseling and drop-ins</a>}</p>
      {!step.staffed ? <p role="status">No one is staffing a test queue for you. Nothing was sent.</p>
        : step.receipt ? <p role="status">Recorded in the test queue. Awaiting review. Receipt {step.receipt}</p>
        : <>
          <p>Only your test ID and the topic “Dual enrollment” go to the program counselor and backup. No messages or schoolwork. Test response target is one school day. No real person will reply.</p>
          {state === "ready" ? <button ref={reviewButton} onClick={() => setState("confirm")}>Review request</button>
            : <fieldset disabled={state === "saving"}>
              <legend>Share those two details with the test team?</legend>
              <button ref={confirmButton} onClick={confirm}>Confirm and request help</button>
              <button onClick={() => setState("ready")}>Cancel</button>
            </fieldset>}
        </>}
    </>}
  </section>;
}
