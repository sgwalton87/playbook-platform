"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { scheduleAuthorizationDeadline } from "@/lib/messages/authorization-deadline";
import { currentGroupChoices, type GroupChoice, type GroupPurpose } from "@/lib/messages/group-choices";

const endpoint = "/api/groups/consent";

async function readChoices(viewerId: string, signal: AbortSignal) {
  const response = await fetch(endpoint, { cache: "no-store", credentials: "same-origin", signal });
  if (!response.ok) throw new Error();
  const data = await response.json();
  const rows = data?.viewerId === viewerId && currentGroupChoices(data.choices);
  if (!rows) throw new Error();
  return rows;
}

// This controller lives above the list. Realtime invalidations can remount the
// list while a save is in flight, but must not cancel a withdrawal or reopen it.
export function useGroupChoiceChange(viewerId: string, revision: number, pause: () => void, resume: () => void) {
  const [state, setState] = useState<"ready"|"saving"|"unknown"|"checking">("ready");
  const [checked, setChecked] = useState<{revision:number; rows:GroupChoice[]} | null>(null);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function run(change?: {caseId:string; purpose:GroupPurpose; allowed:boolean}) {
    if (pending.current || !viewerId) return;
    const controller = new AbortController();
    pending.current = controller;
    setChecked(null);
    if (change) pause();
    setState(change ? "saving" : "checking");
    try {
      if (change) {
        const response = await fetch(endpoint, {
          method:"POST", cache:"no-store", credentials:"same-origin", signal:controller.signal,
          headers:{"Content-Type":"application/json"}, body:JSON.stringify({viewerId,...change}),
        });
        if (!response.ok) throw new Error();
        const receipt = await response.json();
        if (receipt?.ok !== true || receipt.viewerId !== viewerId || receipt.caseId !== change.caseId ||
            receipt.purpose !== change.purpose || receipt.allowed !== change.allowed) throw new Error();
      } else {
        const rows = await readChoices(viewerId, controller.signal);
        // A realtime invalidation advances the revision, invalidating this read too.
        if (!controller.signal.aborted) setChecked({revision, rows});
      }
      if (controller.signal.aborted) return;
      setState("ready");
      resume();
    } catch {
      if (!controller.signal.aborted) setState("unknown");
    } finally {
      pending.current = null;
    }
  }
  return { state, run, checked: checked?.revision === revision ? checked.rows : null };
}

type Change = ReturnType<typeof useGroupChoiceChange>;
export function SupervisedGroupChoices({ viewerId, onChange, change }: {
  viewerId:string; onChange:()=>void; change:Change;
}) {
  const [loaded, setChoices] = useState<GroupChoice[]>([]);
  const choices = change.checked ?? loaded;
  const [error, setError] = useState(false);

  useEffect(() => {
    if (change.checked || change.state !== "ready" || document.hidden || !navigator.onLine) return;
    const request = new AbortController();
    void readChoices(viewerId, request.signal).then(rows => {
      if (!request.signal.aborted) setChoices(rows);
    }).catch(() => {
      if (!request.signal.aborted) setError(true);
    });
    return () => request.abort();
  }, [viewerId, change.state, change.checked]);

  useEffect(() => {
    if (!choices.length) return;
    return scheduleAuthorizationDeadline(
      Math.min(...choices.map(choice => Date.parse(choice.authorized_until))), onChange,
    );
  }, [choices, onChange]);

  if (change.state === "unknown") return <div>
    <p role="alert">We couldn’t confirm your choice. Check your permissions before changing it again.</p>
    <button type="button" style={{minHeight:44}} onClick={() => void change.run()}>Check permissions</button>
  </div>;
  if (change.state !== "ready") return <p role="status">Checking group permissions…</p>;
  if (error) return <div>
    <p role="status">Group permissions are unavailable.</p>
    <button type="button" style={{minHeight:44}} onClick={onChange}>Check permissions</button>
  </div>;
  return <>
    {choices.map(choice => (
      <fieldset key={choice.case_id}>
        <legend>{choice.actor_kind === "guardian" ? "Guardian permissions for supervised group" : "Your supervised group choices"}</legend>
        {(["discovery","contact"] as const).map(purpose => (
          <label key={purpose} style={{display:"flex",alignItems:"center",minHeight:44,gap:8}}>
            <input type="checkbox" checked={choice[purpose]} onChange={event => {
              if (Date.parse(choice.authorized_until) <= Date.now()) return onChange();
              void change.run({caseId:choice.case_id,purpose,allowed:event.currentTarget.checked});
            }}/>
            {purpose === "contact" ? "Allow supervised contact" : "Allow discovery"}
          </label>
        ))}
        {choice.group_name && <p>
          {choice.can_contact
            ? <Link href={`/messages?group=${encodeURIComponent(choice.group_id)}`}>Open {choice.group_name}</Link>
            : choice.group_name}
        </p>}
      </fieldset>
    ))}
  </>;
}
