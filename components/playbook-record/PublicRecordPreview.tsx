"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";

const fields = [
  { key: "sport", label: "Sport" },
  { key: "position", label: "Position" },
] as const;
type Field = (typeof fields)[number]["key"];
type Preview = Partial<Record<Field, string>>;

export default function PublicRecordPreview({ owner }: { owner: string }) {
  const title = useId();
  const activeRequest = useRef<AbortController | null>(null);
  const [selected, setSelected] = useState<Field[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => () => activeRequest.current?.abort(), []);

  function cancel() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    setSelected([]);
    setPreview(null);
    setBusy(false);
    setError("");
  }

  async function openPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected.length || activeRequest.current) return;

    const controller = new AbortController();
    activeRequest.current = controller;
    const query = new URLSearchParams();
    selected.forEach(field => query.append("field", field));
    setBusy(true);
    setPreview(null);
    setError("");

    try {
      const response = await fetch(`/api/record/public-preview?${query}`, {
        headers: { "x-record-owner": owner },
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) throw new Error("Preview request failed");
      const result = await response.json() as Preview;
      if (activeRequest.current === controller) setPreview(result);
    } catch {
      if (activeRequest.current === controller) {
        setError("The recipient preview could not be loaded. Try again.");
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <section aria-labelledby={title} style={{ background: "white", padding: 20, borderRadius: 16, marginBlock: 20 }}>
      <h2 id={title}>Preview athletic fields as a recipient</h2>
      <p>Choose each field to preview. This preview creates no public share.</p>
      <form onSubmit={openPreview}>
        <fieldset disabled={busy}>
          <legend>Fields to preview</legend>
          {fields.map(({ key, label }) => (
            <label key={key} style={{ display: "block" }}>
              <input type="checkbox" checked={selected.includes(key)} onChange={event => {
                const checked = event.currentTarget.checked;
                setSelected(current => checked ? [...current, key] : current.filter(field => field !== key));
                setPreview(null);
                setError("");
              }} /> {label}
            </label>
          ))}
        </fieldset>
        <button type="submit" disabled={busy || !selected.length}>{busy ? "Loading preview…" : "Preview selected fields"}</button>{" "}
        {selected.length > 0 && <button type="button" onClick={cancel}>Cancel preview</button>}
      </form>
      {error && <p role="alert">{error}</p>}
      {preview && (
        <div role="status">
          <h3>Recipient preview</h3>
          {fields.map(({ key, label }) => selected.includes(key) && preview[key] && (
            <p key={key}><strong>{label}</strong> {preview[key]}</p>
          ))}
          {selected.every(field => !preview[field]) && <p>No selected fields have an eligible public label.</p>}
        </div>
      )}
    </section>
  );
}
