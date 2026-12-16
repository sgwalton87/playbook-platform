"use client";

import { useEffect, useRef, useState } from "react";
import ProfileAvatar from "@/components/ProfileAvatar";

type SupportContext = {
  relationship_id: string;
  scholar_id: string;
  display_name: string;
  username: string | null;
  avatar_url: string | null;
  relationship: string;
  permissions: string[] | Record<string, unknown>;
};

type ContextResponse = { available?: SupportContext[]; active?: SupportContext | null; error?: string };

export default function ActiveScholarContextSelector({ compact = false }: { compact?: boolean }) {
  const [available, setAvailable] = useState<SupportContext[]>([]);
  const [active, setActive] = useState<SupportContext | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  const generation = useRef(0);

  useEffect(() => {
    async function refresh() {
      const ticket = ++generation.current;
      setActive(null);
      setAvailable([]);
      setBusy(false);
      setError(false);
      if (document.hidden || !navigator.onLine) return;
      try {
        const response = await fetch("/api/support-context", { cache: "no-store" });
        if (!response.ok) return;
        const body = await response.json() as ContextResponse;
        if (ticket !== generation.current) return;
        const options = body.available ?? [];
        setAvailable(options);
        setActive(options.find(item => item.relationship_id === body.active?.relationship_id) ?? null);
      } catch {
        // Keep identities hidden until a fresh authorized response succeeds.
      }
    }
    void refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      generation.current++;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  async function select(relationshipId: string) {
    const ticket = ++generation.current;
    setBusy(true); setError(false);
    try {
      const response = await fetch("/api/support-context", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ relationshipId: relationshipId || null }),
      });
      const body = await response.json() as ContextResponse;
      if (ticket !== generation.current) return;
      if (!response.ok) throw new Error(body.error || "Scholar context could not be updated.");
      setActive(body.active ?? null);
      window.dispatchEvent(new CustomEvent("playbook:active-scholar-context", { detail: body.active ?? null }));
    } catch {
      if (ticket !== generation.current) return;
      setActive(null);
      setAvailable([]);
      setError(true);
    } finally { if (ticket === generation.current) setBusy(false); }
  }

  if (available.length === 0) return error ? <p role="alert" style={errorStyle}>Scholar context unavailable. Refresh to retry.</p> : null;

  if (compact) {
    return <div title={active ? `Working with ${active.display_name}` : "Choose Scholar context"} style={compactWrap}>
      <ProfileAvatar src={active?.avatar_url} name={active?.display_name || "Scholar"} size={34} />
    </div>;
  }

  return (
    <section aria-label="Active Scholar context" style={panel}>
      <div style={heading}>Working with</div>
      <div style={activeRow}>
        <ProfileAvatar src={active?.avatar_url} name={active?.display_name || "Scholar"} size={38} />
        <div style={{ minWidth: 0 }}>
          <strong style={name}>{active?.display_name || "Choose a Scholar"}</strong>
          <div style={meta}>{active ? active.relationship.replaceAll("_", " ") : "Active support relationships only"}</div>
        </div>
      </div>
      <select aria-label="Choose active Scholar" value={active?.relationship_id || ""} disabled={busy}
        onChange={(event) => void select(event.target.value)} style={selectStyle}>
        <option value="">No active Scholar</option>
        {available.map((item) => <option key={item.relationship_id} value={item.relationship_id}>{item.display_name} · {item.relationship.replaceAll("_", " ")}</option>)}
      </select>
    </section>
  );
}

const panel: React.CSSProperties = { margin: "0 8px 14px", padding: 11, borderRadius: 16, background: "rgba(249,115,22,.10)", border: "1px solid rgba(251,146,60,.24)" };
const heading: React.CSSProperties = { color: "rgba(255,255,255,.65)", fontSize: 9, fontWeight: 900, textTransform: "uppercase", letterSpacing: ".12em", marginBottom: 8 };
const activeRow: React.CSSProperties = { display: "flex", gap: 9, alignItems: "center", marginBottom: 9 };
const name: React.CSSProperties = { display: "block", color: "#FFF7ED", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", fontSize: 12 };
const meta: React.CSSProperties = { color: "rgba(255,255,255,.58)", fontSize: 10, textTransform: "capitalize", marginTop: 2 };
const selectStyle: React.CSSProperties = { width: "100%", padding: "8px 9px", borderRadius: 10, border: "1px solid rgba(255,255,255,.14)", background: "#0F172A", color: "#F8FAFC", fontSize: 11 };
const errorStyle: React.CSSProperties = { color: "#FED7AA", fontSize: 10, lineHeight: 1.4, margin: "7px 0 0" };
const compactWrap: React.CSSProperties = { display: "flex", justifyContent: "center", margin: "0 auto 12px" };
