"use client";

import React, { useEffect, useRef, useState } from "react";
import { playbookTheme } from "@/lib/design-system/tokens";
import { supabase } from "@/lib/supabaseClient";

const defaults = ["Favorites", "Friends", "Classmates", "Teammates", "Clubs & Organizations", "Career Connections", "Study Groups"];
const colors = playbookTheme.colors;
type Snapshot = { labels: string[]; revision: string | null };
type Props = { connectionId: string; ownerId: string; name: string; onSave?: () => void };

function valid(value: unknown): value is Snapshot {
  return !!value && typeof value === "object" && "labels" in value && Array.isArray(value.labels)
    && value.labels.every(label => typeof label === "string")
    && "revision" in value && (value.revision === null || typeof value.revision === "string");
}

export default function CategoryEditor({ connectionId, ownerId, name, onSave }: Props) {
  const [saved, setSaved] = useState<Snapshot | null>(null);
  const [draft, setDraft] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const [state, setState] = useState<"closed" | "loading" | "failed" | "editing" | "saving" | "retry" | "conflict" | "denied" | "saved">("closed");
  const request = useRef("");
  const generation = useRef({ value: 0 });

  useEffect(() => {
    const active = generation.current;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (session && session.user.id !== ownerId)) {
        active.value++;
        setSaved(null);
        setDraft([]);
        setCustom("");
        setState("denied");
      }
    });
    return () => { active.value++; data.subscription.unsubscribe(); };
  }, [ownerId]);

  async function sync(write: boolean) {
    const token = ++generation.current.value;
    setState(write ? "saving" : "loading");
    try {
      if (write && state !== "retry") request.current = crypto.randomUUID();
      const args = { connection_id: connectionId };
      const result = write
        ? await supabase.rpc("save_connection_categories", { ...args, labels: draft, expected_revision: saved?.revision, request_id: request.current })
        : await supabase.rpc("get_connection_categories", args);
      if (token !== generation.current.value) return;
      const error = result.error as { code?: string } | null;
      if (error?.code === "42501" || [401, 403].includes(result.status)) {
        setSaved(null);
        setDraft([]);
        setCustom("");
        setState("denied");
        return;
      }
      if (write && error?.code === "P0001") {
        setState("conflict");
        return;
      }
      const value: unknown = result.data;
      if (error || !valid(value) || (write && (!value.revision || JSON.stringify(value.labels) !== JSON.stringify(draft)))) {
        throw new Error("Unconfirmed category response");
      }
      setSaved(value);
      setDraft(value.labels);
      setState(write ? "saved" : "editing");
      if (write) onSave?.();
    } catch {
      if (token === generation.current.value) setState(write ? "retry" : saved ? "conflict" : "failed");
    }
  }

  if (state === "denied") return <p role="alert">Access changed. Refresh your Network before editing.</p>;
  if (state === "loading") return <p role="status">Loading private categories…</p>;
  if (!saved) return <div>
    {state === "failed" && <p role="alert">Categories unavailable. Try again.</p>}
    <button type="button" className="playbook-button playbook-button--secondary" aria-label={`Edit private categories for ${name}`} onClick={() => void sync(false)}>Edit categories</button>
  </div>;

  const options = [...new Set([...defaults, ...saved.labels, ...draft])];
  const pending = state === "saving" || state === "retry" || state === "conflict";
  const trimmed = custom.trim();
  const duplicate = draft.some(label => label.toLowerCase() === trimmed.toLowerCase());
  const dirty = JSON.stringify(saved.labels) !== JSON.stringify(draft);
  function change(labels: string[]) {
    setDraft(labels);
    setState("editing");
  }
  return <section aria-label={`Private categories for ${name}`} style={{ marginTop: 16, color: colors.ink }}>
    <fieldset disabled={pending} style={{ border: 0, padding: 0, minWidth: 0 }}>
      <legend><strong>My categories</strong></legend>
      <p>Only you can see these. Choose as many as apply.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {options.map(label => {
          const checked = draft.includes(label);
          return <button type="button" key={label} aria-pressed={checked}
            disabled={!checked && (draft.length >= 50 || draft.some(item => item.toLowerCase() === label.toLowerCase()))}
            onClick={() => change(checked ? draft.filter(item => item !== label) : [...draft, label])}
            style={{ borderRadius: 24, padding: "9px 13px", overflowWrap: "anywhere", border: "1px solid " + colors.line,
              background: checked ? colors.ink : colors.card, color: checked ? "white" : colors.ink }}>
            {checked && <span aria-hidden="true">✓ </span>}{label}
          </button>;
        })}
      </div>
      <form style={{ marginBlock: 12 }} onSubmit={event => {
        event.preventDefault();
        if (!pending && trimmed && !duplicate && draft.length < 50) {
          change([...draft, trimmed]);
          setCustom("");
        }
      }}>
        <label>Custom category<input className="playbook-input" maxLength={64} value={custom}
          onChange={event => { setCustom(event.target.value.replace(/\p{Cc}/gu, "")); setState("editing"); }} /></label>
        <button type="submit" disabled={!trimmed || duplicate || draft.length >= 50}>Add</button>
        {duplicate && <span role="status"> Already selected</span>}
      </form>
    </fieldset>
    {state === "conflict" ? <div role="alert">
      <p>Someone saved a newer version. Your selection is still shown above.</p>
      <button type="button" onClick={() => void sync(false)}>Discard draft and reload</button>
    </div> : <>
      {state === "retry" && <p role="alert">Save unconfirmed. Retry the same change.</p>}
      <button type="button" className="playbook-button playbook-button--primary" disabled={!dirty || !!trimmed || state === "saving"}
        onClick={() => void sync(true)}>{state === "retry" ? "Retry save" : "Save categories"}</button>
    </>}
    <span role="status">{state === "saved" ? " Categories saved" : state === "saving" ? " Saving…" : ""}</span>
    {!pending && <button type="button" onClick={() => { setSaved(null); setDraft([]); setCustom(""); setState("closed"); }}>
      {dirty || trimmed ? "Discard draft" : "Close"}
    </button>}
  </section>;
}
