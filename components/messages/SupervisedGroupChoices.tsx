"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { scheduleAuthorizationDeadline } from "@/lib/messages/authorization-deadline";

type Purpose = "discovery" | "contact";
type Choice = {
  case_id: string; group_id: string; actor_kind: "scholar" | "guardian";
  discovery: boolean; contact: boolean; group_name: string | null; can_contact: boolean; authorized_until: string;
};

async function readChoices(signal?: AbortSignal): Promise<Choice[]> {
  const response = await fetch("/api/groups/consent", { cache: "no-store", signal });
  if (!response.ok) throw new Error("Group permissions are unavailable.");
  const data = await response.json() as { choices?: Choice[] };
  return data.choices ?? [];
}

export function SupervisedGroupChoices({ onChange }: { onChange: () => void }) {
  const [choices, setChoices] = useState<Choice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (document.hidden || !navigator.onLine) return;
    const request = new AbortController();
    void readChoices(request.signal).then(rows => {
      if (!request.signal.aborted) {
        setChoices(rows.filter(row => Date.parse(row.authorized_until) > Date.now()));
      }
    }).catch(() => {
      if (!request.signal.aborted) setError(true);
    });
    return () => request.abort();
  }, []);

  useEffect(() => {
    if (!choices.length) return;
    return scheduleAuthorizationDeadline(
      Math.min(...choices.map(choice => Date.parse(choice.authorized_until))),
      onChange,
    );
  }, [choices, onChange]);

  async function update(choice: Choice, purpose: Purpose, allowed: boolean) {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch("/api/groups/consent", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ caseId: choice.case_id, purpose, allowed }),
      });
      if (!response.ok) throw new Error("Group permissions are unavailable.");
      onChange();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return <>
    {error && <p role="status">Group permissions are unavailable.</p>}
    {choices.map(choice => (
      <fieldset disabled={busy} key={choice.case_id}>
        <legend>{choice.actor_kind === "guardian" ? "Guardian permissions for supervised group" : "Your supervised group choices"}</legend>
        <label><input type="checkbox" checked={choice.discovery}
          onChange={event => void update(choice, "discovery", event.currentTarget.checked)} /> Allow discovery</label>
        <label><input type="checkbox" checked={choice.contact}
          onChange={event => void update(choice, "contact", event.currentTarget.checked)} /> Allow supervised contact</label>
        {choice.group_name && <p>
          {choice.can_contact
            ? <Link href={`/messages?group=${encodeURIComponent(choice.group_id)}`}>Open {choice.group_name}</Link>
            : choice.group_name}
        </p>}
      </fieldset>
    ))}
  </>;
}
