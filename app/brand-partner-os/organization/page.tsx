"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import BrandPartnerVerificationGate from "@/components/brand/BrandPartnerVerificationGate";
import { PlaybookButton, PlaybookCard, PlaybookHero, PlaybookMetric, PlaybookMetrics, PlaybookPage, PlaybookPill } from "@/components/ui";
import { playbookTheme } from "@/lib/design-system/tokens";
import { supabase } from "@/lib/supabaseClient";

type Partner = {
  id: string;
  partner_key: string;
  name: string;
  category: string;
  active: boolean;
  summary: string | null;
  website_url: string | null;
  logo_url: string | null;
  location: string | null;
  partnership_focus: string[];
  updated_at: string;
};

function firstPartner(value: unknown): Partner | null {
  const row = Array.isArray(value) ? value[0] : value;
  if (!row || typeof row !== "object") return null;
  return row as Partner;
}

export default function BrandOrganizationPage() {
  return <BrandPartnerVerificationGate><OrganizationWorkspace /></BrandPartnerVerificationGate>;
}

function OrganizationWorkspace() {
  const [partner, setPartner] = useState<Partner | null>(null);
  const [summary, setSummary] = useState("");
  const [website, setWebsite] = useState("");
  const [logo, setLogo] = useState("");
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [location, setLocation] = useState("");
  const [focus, setFocus] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [draftMode, setDraftMode] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const result = await supabase.rpc("ensure_brand_partner_organization");
    if (result.error) {
      // Organization authority is deliberately restricted. An owner may still
      // maintain a private draft without materializing a verified organization.
      setDraftMode(true);
      setPartner(null);
      try {
        const response = await fetch("/api/brand-partner-profile-draft", { cache: "no-store" });
        if (!response.ok) throw new Error("Private draft could not be loaded.");
        const payload = await response.json() as { draft: { summary: string; website: string; logo: string; location: string; focus: string; contactName: string; contactEmail: string; contactPhone: string }; savedAt: string | null };
        setSummary(payload.draft.summary); setWebsite(payload.draft.website);
        setLogo(payload.draft.logo); setLocation(payload.draft.location);
        setFocus(payload.draft.focus); setContactName(payload.draft.contactName); setContactEmail(payload.draft.contactEmail); setContactPhone(payload.draft.contactPhone); setSavedAt(payload.savedAt);
      } catch (error) { setError(error instanceof Error ? error.message : "Private draft could not be loaded."); }
      setLoading(false); return;
    }
    setDraftMode(false);
    const row = firstPartner(result.data);
    if (!row) { setError("Verified organization could not be resolved."); setLoading(false); return; }
    setPartner(row);
    setSummary(row.summary || "");
    setWebsite(row.website_url || "");
    setLogo(row.logo_url || "");
    setLocation(row.location || "");
    setFocus(Array.isArray(row.partnership_focus) ? row.partnership_focus.join("\n") : "");
    // Approved organizations retain a private owner-scoped primary contact record.
    // Do not overwrite verification evidence or privileged organization identity.
    try {
      const response = await fetch("/api/brand-partner-profile-draft", { cache: "no-store" });
      if (response.ok) {
        const payload = await response.json() as { draft: { contactName: string; contactEmail: string; contactPhone: string }; savedAt: string | null };
        setContactName(payload.draft.contactName || "");
        setContactEmail(payload.draft.contactEmail || "");
        setContactPhone(payload.draft.contactPhone || "");
      }
    } catch { /* Profile details remain visible when optional contact read fails. */ }
    setLoading(false);
  }, []);

  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);

  async function uploadLogo(file?: File) {
    if (!file) return;
    setError(""); setMessage("");
    if (file.size > 3 * 1024 * 1024 || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setError("Choose a JPG, PNG, or WEBP logo smaller than 3 MB."); return;
    }
    setUploadingLogo(true);
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Log in to upload your organization logo.");
      const extension = file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg";
      const path = `${user.id}/logo-${crypto.randomUUID()}.${extension}`;
      const result = await supabase.storage.from("brand-organization-logos").upload(path, file, { contentType: file.type, upsert: false });
      if (result.error) throw new Error(result.error.message);
      const uploaded = supabase.storage.from("brand-organization-logos").getPublicUrl(path).data.publicUrl;
      if (!uploaded) throw new Error("The logo URL could not be resolved.");
      // The logo must be stored with the organization draft/record before saying saved.
      setLogo(uploaded);
      if (draftMode) {
        const response = await fetch("/api/brand-partner-profile-draft", {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ summary, website, logo: uploaded, location, focus, contactName, contactEmail, contactPhone }),
        });
        const saved = await response.json() as { saved?: boolean; savedAt?: string; error?: string };
        if (!response.ok || !saved.saved || !saved.savedAt) throw new Error(saved.error || "Logo uploaded but profile save could not be confirmed.");
        setSavedAt(saved.savedAt);
      } else {
        const result = await supabase.rpc("update_brand_partner_organization", {
          requested_summary: summary.trim() || null,
          requested_website_url: website.trim() || null,
          requested_logo_url: uploaded,
          requested_location: location.trim() || null,
          requested_partnership_focus: focus.split("\n").map(value => value.trim()).filter(Boolean).slice(0, 20),
        });
        if (result.error) throw new Error("Logo uploaded but organization update failed: " + result.error.message);
        setSavedAt(new Date().toISOString());
      }
      setMessage("Logo uploaded and saved to your organization profile.");
    } catch (error) { setError(error instanceof Error ? error.message : "Logo upload failed."); }
    finally { setUploadingLogo(false); }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(""); setMessage("");
    if (draftMode) {
      try {
        const response = await fetch("/api/brand-partner-profile-draft", {
          method: "PUT", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ summary, website, logo, location, focus, contactName, contactEmail, contactPhone }),
        });
        const result = await response.json() as { error?: string; saved?: boolean; savedAt?: string };
        if (!response.ok || !result.saved || !result.savedAt) throw new Error(result.error || "Save was not confirmed.");
        setSavedAt(result.savedAt);
        setMessage("Private draft saved and confirmed. Your verified organization record is unchanged.");
      } catch (error) { setError(error instanceof Error ? error.message : "Your draft could not be saved."); }
      finally { setSaving(false); }
      return;
    }
    const partnershipFocus = focus.split("\n").map((item) => item.trim()).filter(Boolean).slice(0, 20);
    const result = await supabase.rpc("update_brand_partner_organization", {
      requested_summary: summary.trim() || null,
      requested_website_url: website.trim() || null,
      requested_logo_url: logo.trim() || null,
      requested_location: location.trim() || null,
      requested_partnership_focus: partnershipFocus,
    });
    if (result.error) { setError(result.error.message); setSaving(false); return; }
    // Save primary contact via the owner-scoped draft boundary, not the
    // authority-controlled organization RPC which has no contact columns.
    try {
      const response = await fetch("/api/brand-partner-profile-draft", {
        method: "PUT", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ summary, website, logo, location, focus, contactName, contactEmail, contactPhone }),
      });
      const data = await response.json() as { saved?: boolean; savedAt?: string; error?: string };
      if (!response.ok || !data.saved) throw new Error(data.error || "Primary contact was not saved.");
    } catch (error) {
      setError("Organization updated, but contact confirmation failed: " + (error instanceof Error ? error.message : "Unknown error"));
      setSaving(false); return;
    }
    setMessage("Organization Profile and primary contact saved. Verification authority was not changed.");
    setSavedAt(new Date().toISOString());
    await load();
    setSaving(false);
  }

  if (loading) return <PlaybookPage><div style={state}>Connecting your verified Organization Profile…</div></PlaybookPage>;

  return (
    <PlaybookPage>
      <div data-testid="brand-organization-profile" data-visual-canon="PGBP-ORG-001" style={{ overflowWrap: "anywhere" }}>
        <PlaybookHero eyebrow="Brand Partner Marketplace" title="Organization Profile" subtitle="Maintain the operational organization profile that Marketplace campaigns reference. Verification evidence stays preserved separately and cannot be rewritten here.">
          <div style={actions}><PlaybookButton href="/brand-partner-os">Brand Partner OS</PlaybookButton><PlaybookButton href="/brand-partner-os/campaigns" variant="secondary">Campaign Builder</PlaybookButton></div>
        </PlaybookHero>
        {error ? <div role="alert" style={alert}>{error}</div> : null}
        {draftMode && <div role="status" style={status}><strong>Private organization draft</strong> — you can save this profile now. Marketplace publishing and campaign permissions remain locked until verification is approved.</div>}
        {message ? <div role="status" aria-live="polite" style={status}>{message}</div> : null}
        {savedAt && <p role="status" style={{ ...muted, maxWidth: 1180, margin: "0 auto 14px", color: "#14532D", fontWeight: 800 }}>Last saved: {new Date(savedAt).toLocaleString()}</p>}

        <PlaybookMetrics>
          <PlaybookMetric label="Organization" value={partner?.name || "Not resolved"} />
          <PlaybookMetric label="Category" value={partner?.category || "Not set"} />
          <PlaybookMetric label="Marketplace status" value={partner?.active ? "Active" : "Inactive"} />
          <PlaybookMetric label="Profile key" value={partner?.partner_key || "—"} />
        </PlaybookMetrics>

        <section style={trustPanel}><PlaybookPill>Canonical ownership</PlaybookPill><h2 style={trustTitle}>Profile edits do not rewrite verification.</h2><p style={trustCopy}>Organization identity is materialized only after independent Brand Partner verification approves both campaign and compliance scope. This screen extends the operational organization record with marketplace-facing context.</p></section>

        <section style={profileGrid}>
          <PlaybookCard eyebrow="Verified identity" title={partner?.name || "Bulletproof Group LLC · unverified draft"}>
            <p style={copy}>Category: <strong>{partner?.category || "Not set"}</strong></p>
            <p style={copy}>Status: <strong>{partner?.active ? "Active" : "Inactive"}</strong></p>
            <p style={muted}>Name/category originate from approved verification evidence and are refreshed by the governed organization bootstrap.</p>
          </PlaybookCard>

          <PlaybookCard eyebrow="Marketplace profile" title="Tell scholars what your organization supports">
            <form onSubmit={save} style={form}>
              <label style={field}>Organization summary<textarea maxLength={2000} value={summary} onChange={(e) => setSummary(e.target.value)} style={textarea} placeholder="Mission, community focus, and how you support scholars…" /></label>
              <label style={field}>Website URL<input type="url" value={website} onChange={(e) => setWebsite(e.target.value)} style={input} placeholder="https://…" /></label>
              <label style={field}>Company logo
                <input aria-label="Upload company logo" type="file" accept=".png,.jpg,.jpeg,.webp" disabled={uploadingLogo || saving} onChange={event => void uploadLogo(event.target.files?.[0])} style={input} />
                <span style={muted}>Upload a JPG, PNG or WEBP image, maximum 3 MB. No logo URL required.</span>
                {uploadingLogo && <span role="status">Uploading your logo…</span>}
              </label>
              {logo && <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12 }}><img alt="Current organization logo" src={logo} style={{ height: 72, width: 72, objectFit: "contain", borderRadius: 12, background: "#FFF", border: "1px solid #CBD5E1" }} /><span style={muted}>Current uploaded logo</span></div>}
              <label style={field}>Location<input maxLength={240} value={location} onChange={(e) => setLocation(e.target.value)} style={input} placeholder="Oakland, CA or Remote" /></label>
              <fieldset style={{ ...fit, margin: 0, border: "1px solid #CBD5E1", borderRadius: 12, padding: 14, display: "grid", gap: 12 }}>
                <legend style={{ maxWidth: "100%", fontWeight: 900 }}>Main point of contact</legend>
                <label style={field}>Full name<input aria-label="Main contact full name" required maxLength={160} value={contactName} onChange={e => setContactName(e.target.value)} style={input} /></label>
                <label style={field}>Email address<input aria-label="Main contact email" required type="email" maxLength={254} value={contactEmail} onChange={e => setContactEmail(e.target.value)} style={input} /></label>
                <label style={field}>Telephone number<input aria-label="Main contact telephone" required type="tel" maxLength={40} value={contactPhone} onChange={e => setContactPhone(e.target.value)} style={input} /></label>
              </fieldset>
              <label style={field}>Partnership focus <span style={muted}>One focus area per line.</span><textarea value={focus} onChange={(e) => setFocus(e.target.value)} style={textarea} placeholder={"Internships\nFinancial literacy\nScholar-athlete development"} /></label>
              <button type="submit" disabled={saving || uploadingLogo} style={primaryButton}>{saving ? "Saving…" : draftMode ? "Save Private Draft" : "Save Organization Profile"}</button>
            </form>
          </PlaybookCard>
        </section>
      </div>
    </PlaybookPage>
  );
}

const state: React.CSSProperties = { maxWidth: 1180, minHeight: 320, margin: "30px auto", display: "grid", placeItems: "center", color: "#64748B" };
const actions: React.CSSProperties = { display: "flex", gap: 10, flexWrap: "wrap" };
const alert: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 16px", padding: 14, borderRadius: 12, background: "#FEF2F2", color: "#991B1B" };
const status: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 16px", padding: 14, borderRadius: 12, background: "#F0FDF4", color: "#166534" };
const trustPanel: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 20px", padding: "clamp(20px,4vw,32px)", borderRadius: "8px 28px 8px 28px", background: "#081D34", color: "#FFF" };
const trustTitle: React.CSSProperties = { margin: "10px 0 8px", fontSize: "clamp(24px,4vw,34px)" };
const trustCopy: React.CSSProperties = { color: "#C9D8E8", lineHeight: 1.65 };
const copy: React.CSSProperties = { color: "#475569", lineHeight: 1.65 };
const muted: React.CSSProperties = { color: "#64748B", fontSize: 12, lineHeight: 1.5 };
const profileGrid: React.CSSProperties = {
  display: "grid", gap: 16, maxWidth: playbookTheme.layout.max, margin: "0 auto",
  gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))",
};
const fit: React.CSSProperties = { minWidth: 0, width: "100%", boxSizing: "border-box" };
const form: React.CSSProperties = { ...fit, display: "grid", gap: 12 };
const field: React.CSSProperties = { ...fit, display: "grid", gap: 6, color: "#334155", fontWeight: 850 };
const input: React.CSSProperties = { ...fit, minHeight: 44, border: "1px solid #CBD5E1", borderRadius: 10, padding: "0 12px", font: "inherit" };
const textarea: React.CSSProperties = { ...input, minHeight: 100, padding: 12, resize: "vertical" };
const primaryButton: React.CSSProperties = { ...fit, minHeight: 44, border: 0, borderRadius: 999, padding: "0 16px", background: "#F97316", color: "#FFF", fontWeight: 900, cursor: "pointer" };
