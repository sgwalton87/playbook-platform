"use client";

import { useEffect, useId, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { isRecordPublicationOption, recordPublicationFields, type RecordPublicationOption } from "@/lib/record/publication";

type Publication = {
  eligible: boolean;
  fields: RecordPublicationOption[];
  token: string | null;
};

export default function PublicRecordPreview({ owner }: { owner: string }) {
  const title = useId();
  const [publication, setPublication] = useState<Publication | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [preview, setPreview] = useState<RecordPublicationOption[] | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function requestStatus() {
    const { data: auth } = await supabase.auth.getUser();
    if (auth.user?.id !== owner) throw new Error("Record owner changed.");
    const { data, error } = await supabase.rpc("get_record_publication", { expected_owner: owner });
    if (error) throw error;
    const result: unknown = data;
    if (!result || typeof result !== "object" || !("eligible" in result) || !("fields" in result) || !("token" in result)
      || typeof result.eligible !== "boolean" || !Array.isArray(result.fields) || !result.fields.every(isRecordPublicationOption)
      || (result.token !== null && typeof result.token !== "string")) {
      throw new Error("Invalid public Record options.");
    }
    return { eligible: result.eligible, fields: result.fields, token: result.token };
  }

  // Load private options on demand, avoiding any public write or link creation.
  function resetPreview() {
    setPreview(null);
    setConfirmed(false);
  }
  useEffect(() => {
    const listener = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user.id === owner) return;
      setPublication(null);
      setSelected([]);
      setPreview(null);
      setConfirmed(false);
      setMessage("");
    });
    return () => listener.data.subscription.unsubscribe();
  }, [owner]);

  async function openPreview() {
    setBusy(true);
    setError("");
    setMessage("");
    resetPreview();
    try {
      const current = await requestStatus();
      setPublication(current);
      setPreview(current.fields.filter((field) => selected.includes(field.key)));
    } catch {
      setError("The recipient preview could not be loaded. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function loadOptions() {
    setBusy(true);
    setError("");
    try {
      setPublication(await requestStatus());
    } catch {
      setError("Public Record options could not be loaded. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!confirmed || !preview?.length) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const current = await requestStatus();
      if (!current.eligible) throw new Error("Current publication authority required.");
      const { error } = await supabase.rpc("confirm_record_publication", {
        expected_owner: owner,
        confirmed: Object.fromEntries(preview.map(({ key, value }) => [key, value])),
        consent_version: "record-public-v1",
      });
      if (error) throw error;
      setPublication(await requestStatus());
      resetPreview();
      setMessage("Your public Record link is ready.");
    } catch {
      resetPreview();
      setError("Publishing could not be confirmed. Check the current link and preview the fields again.");
    } finally {
      setBusy(false);
    }
  }

  async function withdraw() {
    setBusy(true);
    setError("");
    setMessage("");
    resetPreview();
    try {
      await requestStatus();
      const { error } = await supabase.rpc("withdraw_record_publication", { expected_owner: owner });
      if (error) throw error;
      setPublication(await requestStatus());
      setMessage("Your public Record link was withdrawn.");
    } catch {
      setError("Withdrawal could not be confirmed. Check the current link and retry.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby={title} style={{ background: "white", padding: 20, borderRadius: 16, marginBlock: 20 }}>
      <h2 id={title}>Public Record preview</h2>
      <p>Choose fields and see what a signed-out recipient can read before deciding whether to publish.</p>
      {!publication && <button type="button" disabled={busy} onClick={() => void loadOptions()}>Choose public Record fields</button>}
      {publication && <>
        <fieldset disabled={busy}>
          <legend>Fields to preview</legend>
          {publication.fields.length === 0 && <p>No Record fields currently qualify for public display.</p>}
          {publication.fields.map(({ key, field, value }) => (
            <label key={key} style={{ display: "block" }}>
              <input type="checkbox" checked={selected.includes(key)} onChange={event => {
                const checked = event.currentTarget.checked;
                setSelected(current => checked ? [...current, key] : current.filter(item => item !== key));
                resetPreview();
              }} /> {recordPublicationFields[field]} · {value}
            </label>
          ))}
        </fieldset>
        <button type="button" disabled={busy || !selected.length} onClick={() => void openPreview()}>Preview selected fields</button>{" "}
        {selected.length > 0 && <button type="button" disabled={busy} onClick={() => {
          setSelected([]);
          resetPreview();
        }}>Cancel preview</button>}
        {publication.token && <p>
          <a href={`/record/shared/${publication.token}`}>Open current public Record link</a>{" "}
          <button type="button" disabled={busy} onClick={() => void withdraw()}>Withdraw public Record link</button>
        </p>}
      </>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {preview && (
        <div>
          <h3>Recipient preview</h3>
          <dl>{preview.map(({ key, field, value }) => <div key={key}>
            <dt>{recordPublicationFields[field]}</dt><dd>{value}</dd>
          </div>)}</dl>
          {preview.length === 0 && <p>The selected fields are no longer eligible. Choose current fields to try again.</p>}
          {preview.length > 0 && (publication?.eligible ? <>
            <label><input type="checkbox" checked={confirmed} disabled={busy} onChange={event => setConfirmed(event.currentTarget.checked)} /> I agree to publish these exact fields. Anyone with the link can view them without signing in.</label>{" "}
            <button type="button" disabled={busy || !confirmed} onClick={() => void publish()}>Publish selected fields</button>
          </> : <p>Public publishing requires current eligibility. Your preview is private.</p>)}
        </div>
      )}
    </section>
  );
}
