"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import {
  getPlaybookSurvey,
  validatePlaybookSurveyAnswers,
  type PlaybookSurveyDefinition,
} from "../../lib/money-lab/playbook-surveys";

export type OptionalSurveySubmission = Readonly<{
  surveyId: string;
  version: number;
  answers: Readonly<Record<string, string>>;
}>;

type SurveyProps = Readonly<{
  surveyId: string;
  version: number;
  onSubmit: (response: OptionalSurveySubmission) => Promise<void>;
  onSkip: () => void;
}>;

export function OptionalPlaybookSurvey(props: SurveyProps) {
  const definition = getPlaybookSurvey(props.surveyId, props.version);
  if (!definition) return <section aria-label="Optional survey">
    <p role="status">This survey is unavailable. You can still continue.</p>
    <button type="button" onClick={props.onSkip}>Skip survey</button>
  </section>;
  return <SurveyFields key={`${definition.id}:${definition.version}`}
    definition={definition} {...props} />;
}

function SurveyFields({ definition, onSubmit, onSkip }: SurveyProps & { definition: PlaybookSurveyDefinition }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [state, setState] = useState<"ready" | "sending" | "failed" | "sent" | "skipped">("ready");
  const action = useRef<"ready" | "sending" | "finished">("ready");
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const focusTerminal = useRef(false);
  const submitRef = useRef<HTMLButtonElement>(null);
  const restoreRetryFocus = useRef(false);
  useEffect(() => {
    if (state !== "failed") return;
    if (restoreRetryFocus.current && document.activeElement === document.body) submitRef.current?.focus();
    restoreRetryFocus.current = false;
  }, [state]);
  const title = definition.title.split(" | ")[1] ?? definition.title;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.current !== "ready") return;
    const snapshot = Object.fromEntries(Object.entries(answers).map(([key, value]) =>
      [key, value.trim()]).filter(([, value]) => value.length > 0));
    if (!validatePlaybookSurveyAnswers(definition.id, definition.version, snapshot)) {
      setState("failed");
      return;
    }
    restoreRetryFocus.current = formRef.current?.contains(document.activeElement) === true;
    action.current = "sending";
    setState("sending");
    try {
      await onSubmit({ surveyId: definition.id, version: definition.version, answers: snapshot });
      action.current = "finished";
      const active = document.activeElement;
      focusTerminal.current = active === document.body || formRef.current?.contains(active) === true;
      setAnswers({});
      setState("sent");
    } catch {
      action.current = "ready";
      setState("failed");
    }
  }

  function skip() {
    if (action.current !== "ready") return;
    action.current = "finished";
    const active = document.activeElement;
    focusTerminal.current = active === document.body || formRef.current?.contains(active) === true;
    setAnswers({});
    setState("skipped");
    onSkip();
  }

  if (state === "sent" || state === "skipped") {
    return <p role="status" tabIndex={-1} ref={element => {
      if (element && focusTerminal.current) {
        focusTerminal.current = false;
        element.focus();
      }
    }}>{state === "sent" ? "Thanks for sharing your feedback." : "Survey skipped."}</p>;
  }

  return (
    <section aria-labelledby={`${id}-title`}>
      <p>Playbook Series Inc.</p>
      <h2 id={`${id}-title`}>{title}</h2>
      <p id={`${id}-privacy`}>This survey helps Playbook improve its lessons. Every question is optional.
        Skip any question, or skip the survey and continue. Your choice won’t affect your course progress.</p>
      <form ref={formRef} onSubmit={submit} aria-labelledby={`${id}-title`} aria-describedby={`${id}-privacy`}>
        <div role="status">{state === "sending" ? "Submitting your answers…" : ""}</div>
        {state === "failed" && <p role="alert">
          We couldn’t submit your survey. Your answers are still here. Try again or skip to continue.
        </p>}
        <fieldset disabled={state === "sending"}>
          <legend>Optional questions</legend>
          {definition.questions.map(question => {
            const field = `${id}-${question.id}`;
            const value = answers[question.id] ?? "";
            const onChange = (event: React.ChangeEvent<HTMLSelectElement | HTMLTextAreaElement>) => {
              const next = event.currentTarget.value;
              setAnswers(previous => ({ ...previous, [question.id]: next }));
            };
            return <p key={question.id}>
              <label htmlFor={field}>{question.prompt}</label><br />
              {question.kind === "dropdown" ? (
                <select id={field} value={value} onChange={onChange}>
                  <option value="">Choose an option (optional)</option>
                  {question.choices.map(choice => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
                </select>
              ) : (
                <>
                  <small id={`${field}-help`}>Please leave out names, contact information, school IDs,
                    account details, and anything that could identify you or someone else. Up to 1,000 characters.</small><br />
                  <textarea id={field} rows={4} maxLength={1000} value={value}
                    aria-describedby={`${field}-help`} onChange={onChange} />
                </>
              )}
            </p>;
          })}
        </fieldset>
        <button ref={submitRef} type="submit" disabled={state === "sending"}>Submit survey</button>{" "}
        <button type="button" onClick={skip} disabled={state === "sending"}>Skip survey</button>
      </form>
    </section>
  );
}
