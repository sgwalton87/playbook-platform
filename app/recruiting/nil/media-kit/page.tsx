"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  PlaybookButton,
  PlaybookHero,
  PlaybookMetric,
  PlaybookMetrics,
  PlaybookPage,
  PlaybookPill,
} from "@/components/ui/PlaybookPage";
import { exportRows } from "@/lib/scholar/exportRows";
import { supabase } from "@/lib/supabaseClient";

type ShareStatus = "draft" | "active" | "expired" | "revoked" | "revoking" | "unconfirmed";

type ShareRow = {
  share_id: string;
  target_use: string;
  packet: Record<string, boolean>;
  status: ShareStatus;
  expires_at: string | null;
  created_at: string;
  expiredByTime: boolean;
  viewable: boolean;
};

type SourceSnapshot = {
  displayName: string;
  bio: boolean;
  profileMedia: number;
  socialProfiles: number;
  brandInterests: number;
  sport: string | null;
  position: string | null;
  graduationYear: number | null;
  highlightFilm: boolean;
};

const defaultPacket: Record<string, boolean> = {
  include_bio: true,
  include_profile_media: true,
  include_social_links: true,
  include_brand_interests: true,
  include_athlete_profile: true,
  include_highlight_film: true,
  include_media_summary: true,
};

const sections = [
  ["include_bio", "Bio", "Current profile bio"],
  ["include_profile_media", "Profile media", "Current profile photo and cover links"],
  ["include_social_links", "Social links", "Only social profiles already saved to Playbook"],
  ["include_brand_interests", "Brand interests", "NIL partnership interests already in your profile"],
  ["include_athlete_profile", "Athlete basics", "Sport, position, secondary position, graduation year"],
  ["include_highlight_film", "Highlight film", "Current Athlete Profile highlight link"],
  ["include_media_summary", "Media library summary", "Count of profile media items; private media files stay private"],
] as const;

// A single capped response can hide links the owner still needs to revoke.
// Page on the unique identifier, then restore newest-first display order.
async function readLinks(userId: string) {
  const rows = await exportRows(async cursor => {
    let query = supabase.from("portfolio_shares")
      .select("share_id,target_use,packet,status,expires_at,created_at", { count: "exact" })
      .eq("scholar_id", userId).eq("target_use", "nil")
      .order("share_id").limit(100);
    if (cursor) query = query.gt("share_id", cursor);
    const { data, count, error } = await query;
    return { data: data?.map(row => ({ ...row, id: row.share_id })), count, error };
  });
  const links = rows as Array<Omit<ShareRow, "expiredByTime" | "viewable">>;
  return links.sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at));
}

export default function NILMediaKitPage() {
  const router = useRouter();
  const [ownerId, setOwnerId] = useState("");
  const [shares, setShares] = useState<ShareRow[]>([]);
  const [source, setSource] = useState<SourceSnapshot | null>(null);
  const [packet, setPacket] = useState<Record<string, boolean>>(defaultPacket);
  const [expiry, setExpiry] = useState("30");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [feedbackAt,setFeedbackAt] = useState("compose");
  const [message, setMessage] = useState("");

  const [pending, setPending] = useState<{id: string | null} | null>(null);
  const [newLink, setNewLink] = useState("");

  async function loadWorkspace(userId: string, pin?: string, isCurrent = () => true) {
    const [sharesResult, profileResult, athleteResult, mediaResult] = await Promise.all([
      readLinks(userId),
      supabase
        .from("profiles")
        .select("full_name,username,bio,avatar_url,cover_url,instagram,tiktok,twitter,nil_instagram,nil_tiktok,nil_twitter,nil_brand_interests")
        .eq("id", userId)
        .maybeSingle(),
      supabase
        .from("athlete_profiles")
        .select("sport,position,graduation_year,highlight_url")
        .eq("scholar_id", userId)
        .maybeSingle(),
      supabase
        .from("album_media")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId),
    ]);

    if (!isCurrent()) return [];
    if (profileResult.error || athleteResult.error || mediaResult.error) {
      setError("Some profile details couldn’t load. Check your profile before sharing.");
    }
    const profile = profileResult.data;
    const athlete = athleteResult.data;
    const socials = [profile?.nil_instagram || profile?.instagram, profile?.nil_tiktok || profile?.tiktok, profile?.nil_twitter || profile?.twitter].filter(Boolean);
    const now = Date.now();
    const classifiedShares = sharesResult.map((share) => {
      const expiredByTime = share.expires_at !== null && !(Date.parse(share.expires_at) > now);
      return { ...share, expiredByTime, viewable: share.status === "active" && !expiredByTime };
    });

    const index = classifiedShares.findIndex(row => row.share_id === pin);
    if (index > 0) classifiedShares.unshift(...classifiedShares.splice(index, 1));

    // A delayed list response cannot reopen a link the owner already revoked.
    setShares(current => {
      const local = new Map(current.filter(row => ["revoked", "revoking", "unconfirmed"].includes(row.status)).map(row => [row.share_id, row] as const));
      return classifiedShares.map(row => local.get(row.share_id) ?? row);
    });
    setSource({
      displayName: profile?.full_name?.trim() || profile?.username?.trim() || "Scholar",
      bio: Boolean(profile?.bio?.trim()),
      profileMedia: [profile?.avatar_url, profile?.cover_url].filter(Boolean).length,
      socialProfiles: socials.length,
      brandInterests: Array.isArray(profile?.nil_brand_interests) ? profile.nil_brand_interests.length : 0,
      sport: athlete?.sport || null,
      position: athlete?.position || null,
      graduationYear: athlete?.graduation_year || null,
      highlightFilm: Boolean(athlete?.highlight_url),
    });
    return classifiedShares;
  }

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (!active) return;
        if (authError || !auth.user) {
          router.replace("/login?next=/recruiting/nil/media-kit");
          return;
        }
        await loadWorkspace(auth.user.id, undefined, () => active);
        if (active) setOwnerId(auth.user.id);
      } catch {
        if (active) setError("We couldn’t load your saved links. Try again before creating a new link.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [router, loadAttempt]);

  useEffect(() => {
    const next = shares.reduce((time, row) => row.viewable && row.expires_at
      ? Math.min(time, Date.parse(row.expires_at)) : time, Infinity);
    if (!Number.isFinite(next)) return;
    let timer: number;
    function refreshExpiry() {
      window.clearTimeout(timer);
      const now = Date.now();
      if (now < next) {
        // Long share lifetimes exceed the browser's signed 32-bit timeout.
        timer = window.setTimeout(refreshExpiry, Math.min(next - now, 86400000));
        return;
      }
      setShares(current => current.map(row =>
        row.viewable && row.expires_at && Date.parse(row.expires_at) <= now
          ? { ...row, expiredByTime: true, viewable: false } : row));
      if (shares.some(row => row.share_id === newLink && row.expires_at && Date.parse(row.expires_at) <= now)) {
        setNewLink("");
        setMessage("");
      }
    }
    refreshExpiry();
    document.addEventListener("visibilitychange", refreshExpiry);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refreshExpiry);
    };
  }, [shares, newLink]);

  async function checkSavedLinks(id: string | null) {
    setFeedbackAt("compose");
    setSaving(true);
    setError("");
    setMessage("");
    try {
      const session = await supabase.auth.getUser();
      if (session.error || session.data.user?.id !== ownerId) {
        setError("Your sign-in changed. Reload this page before sharing.");
        return;
      }
      const rows = await loadWorkspace(ownerId, id ?? undefined);
      const match = rows.find(row => row.share_id === id && row.target_use === "nil");
      if (id && !match) {
        setError("Your new link hasn’t appeared yet. Check saved links again before sharing.");
        return;
      }
      setPending(null);
      if (!match) {
        setMessage("Check the saved links below before creating another. We couldn’t identify a new link.");
      } else if (!match.viewable || shares.some(row => row.share_id === id && !row.viewable)) {
        setError("This link is no longer active. Review your saved links below.");
      } else {
        setNewLink(match.share_id);
        setMessage("Your link is ready. Preview it below, then choose Copy link.");
      }
    } catch {
      setError("We couldn’t refresh your links. Check saved links again without creating another.");
    } finally {
      setSaving(false);
    }
  }

  async function createShare() {
    if (!ownerId || saving || pending) return;
    setFeedbackAt("compose");
    setMessage("");
    if (!Object.values(packet).some(Boolean)) {
      setError("Choose at least one section to include.");
      return;
    }
    setSaving(true);
    setError("");
    setNewLink("");
    let submitted = false;
    try {
      const session = await supabase.auth.getUser();
      if (session.error || session.data.user?.id !== ownerId) {
        setError("Your sign-in changed. Reload this page before sharing.");
        return;
      }
      const expiresAt = expiry === "never" ? null : new Date(Date.now()+Number(expiry)*86400000).toISOString();
      submitted = true;
      const response = await fetch("/api/portfolio/shares", {
        method: "POST", cache: "no-store", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scholarId: ownerId, targetUse: "nil", packet, expiresAt }),
      });
      if (response.status === 401 || response.status === 403) {
        setPending({id:null});
        setError("Open your active learner account and check saved links before sharing again.");
        return;
      }
      if (response.status !== 201) throw new Error();
      const result = await response.json();
      const id = result?.share?.share_id;
      if (result?.ok !== true || typeof id !== "string" || !/^[0-9a-f]{64}$/.test(id) ||
          result.share.status !== "active" || result.shareUrl !== "/portfolio/" + id) throw new Error();
      setPending({id});
      await checkSavedLinks(id);
    } catch {
      if (submitted) setPending({id:null});
      setError(submitted ? "We couldn’t confirm creation. Check saved links before creating another." :
        "We couldn’t check your sign-in. Try again.");
    } finally {
      setSaving(false);
    }
  }

  async function revokeShare(shareId: string) {
    setFeedbackAt("links");
    function mark(status: "revoking" | "unconfirmed" | "revoked") {
      setShares(current => current.map(share =>
        share.share_id === shareId ? { ...share, status, viewable: false } : share
      ));
    }
    setSaving(true);
    setError("");
    setMessage("");
    mark("revoking");
    try {
      const result = await supabase.rpc("revoke_portfolio_share", { requested_share_id: shareId });
      const confirmed: unknown = result.data;
      if (result.error || confirmed !== true) throw new Error("Unconfirmed revocation");
      mark("revoked");
      try {
        await loadWorkspace(ownerId);
        setMessage("Share revoked. The link no longer opens your media kit.");
      } catch {
        setError("Share revoked. Reload to refresh your other links.");
      }
    } catch {
      mark("unconfirmed");
      setError("We couldn’t confirm revocation. This link may still work. Reload to check its status and try again if it’s active.");
    } finally {
      setSaving(false);
    }
  }

  async function copyShare({share_id: shareId, expires_at}: ShareRow, clickedAt: number) {
    setFeedbackAt("links");
    setError("");
    setMessage("");
    try {
      if (expires_at !== null && !(Date.parse(expires_at) > clickedAt)) {
        setError("This link expired. Create a new link to share your kit.");
        return;
      }
      await navigator.clipboard.writeText(`${window.location.origin}/portfolio/${shareId}`);
      setMessage("Link copied.");
    } catch {
      setError("The browser could not copy the share URL. Open the share and copy the address from your browser.");
    }
  }

  if (loading) return <PlaybookPage><div style={loadingState}>Connecting your NIL media-kit workspace…</div></PlaybookPage>;

  if (!ownerId) return (
    <PlaybookPage>
      <section style={panel}>
        <h1 style={sectionTitle}>NIL Media Kit</h1>
        <p role="alert" style={errorState}>{error || "Sign in to manage your links."}</p>
        <button type="button" style={primaryButton} onClick={() => {
          setError("");
          setLoading(true);
          setLoadAttempt(attempt => attempt + 1);
        }}>Retry loading links</button>
      </section>
    </PlaybookPage>
  );

  const feedback = error ? <div role="alert" style={errorState}>{error}</div> : message ? <div role="status" style={successState}>{message}</div> : null;
  const uncertain = Boolean(pending) || shares.some(share => share.status === "unconfirmed" || share.status === "revoking");
  const activeShares = shares.filter((share) => share.viewable);

  return (
    <PlaybookPage>
      <div data-testid="nil-media-kit" data-visual-canon="PGNM-001">
        <PlaybookHero
          eyebrow="NIL Media Kit"
          title="Share your story without sharing your whole record."
          subtitle="Choose what to show a brand partner, set an expiration date and create a link."
        >
          <div style={heroActions}>
            <PlaybookButton href="/recruiting/nil/preparation">NIL Preparation</PlaybookButton>
            <PlaybookButton href="/recruiting/nil" variant="secondary">NIL Deals</PlaybookButton>
            <PlaybookButton href="/profile" variant="secondary">Edit Source Profile</PlaybookButton>
          </div>
        </PlaybookHero>

        <PlaybookMetrics>
          <PlaybookMetric label="Active shares" value={uncertain ? "—" : String(activeShares.length)} />
          <PlaybookMetric label="Social profiles" value={String(source?.socialProfiles || 0)} />
          <PlaybookMetric label="Brand interests" value={String(source?.brandInterests || 0)} />
          <PlaybookMetric label="Highlight film" value={source?.highlightFilm ? "Connected" : "Not connected"} />
        </PlaybookMetrics>

        <section style={trustPanel}>
          <PlaybookPill>Private by default · explicit publication</PlaybookPill>
          <h2 style={trustTitle}>Anyone with your link can open it.</h2>
          <p style={trustCopy}>Your name and selected sections are visible. Your DSR, private files and payment details stay private. You can turn off the link at any time.</p>
        </section>

        <div style={workspaceGrid}>
          <section style={panel} aria-labelledby="compose-heading">
            <PlaybookPill>Compose</PlaybookPill>
            <h2 id="compose-heading" style={sectionTitle}>Choose what the partner can see</h2>
            <p style={muted}>Updates to the selected sections will appear automatically.</p>

            <div style={sourceCard}>
              <strong>{source?.displayName || "Scholar"}</strong>
              <span>{source?.sport || "Sport not recorded"}{source?.position ? ` · ${source.position}` : ""}{source?.graduationYear ? ` · Class of ${source.graduationYear}` : ""}</span>
              <span>{source?.bio ? "Bio ready" : "Bio not recorded"} · {source?.profileMedia || 0}/2 profile media basics · {source?.socialProfiles || 0} social links</span>
            </div>

            <div style={sectionList}>
              {sections.map(([key, label, copy]) => (
                <label key={key} style={sectionToggle}>
                  <input type="checkbox" checked={Boolean(packet[key])} onChange={(event) => setPacket((current) => ({ ...current, [key]: event.target.checked }))} />
                  <span style={{display:"grid",gap:4}}><strong>{label}</strong><small>{copy}</small></span>
                </label>
              ))}
            </div>

            <label style={field}>Share lifetime
              <select value={expiry} onChange={(event) => setExpiry(event.target.value)} style={input}>
                <option value="7">7 days</option>
                <option value="30">30 days</option>
                <option value="90">90 days</option>
                <option value="never">No scheduled expiry</option>
              </select>
            </label>

            <p id="link-audience" style={muted}>Anyone with this link can open it without signing in. Blocking an account leaves the link active. Choose Revoke to stop access through that link.</p>
            <button type="button" aria-describedby="link-audience" disabled={saving} onClick={() => void (pending ? checkSavedLinks(pending.id) : createShare())} style={primaryButton}>{pending ? (saving ? "Checking links…" : "Check saved links") : saving ? "Saving…" : "Create NIL media kit share"}</button>
            {feedbackAt==="compose" && feedback}
          </section>

          <section style={panel} aria-labelledby="shares-heading">
            {feedbackAt==="links" && feedback}
            <h2 id="shares-heading" style={sectionTitle}>Your media kit links</h2>
            {pending && !shares.length ? <p role="status">Checking whether your link was saved.</p> : shares.length === 0 ? (
              <div style={emptyState}><strong>No media-kit shares yet.</strong><p style={muted}>Create a link above to preview or send your kit.</p></div>
            ) : (
              <div style={shareList}>{shares.map((share) => (
                <article key={share.share_id} style={shareCard}>
                  {share.share_id === newLink && share.viewable && <strong>New link</strong>}
                  <div style={shareHeader}><span style={statusBadge(share.viewable ? "active" : share.status)}>{share.viewable ? "Active" : share.expiredByTime && share.status === "active" ? "Expired" : formatLabel(share.status)}</span><small>{formatDate(share.created_at)}</small></div>
                  <p style={shareId}>…{share.share_id.slice(-12)}</p>
                  <p style={muted}>{share.expires_at ? `Expires ${formatDate(share.expires_at)}` : "No scheduled expiry"}</p>
                  <div style={shareActions}>
                    {share.viewable ? <button type="button" onClick={() => void copyShare(share, Date.now())} style={secondaryButton}>Copy link</button> : null}
                    {share.viewable ? <a href={`/portfolio/${share.share_id}`} target="_blank" rel="noreferrer" style={secondaryLink}>Preview</a> : null}
                    {share.viewable ? <button type="button" disabled={saving} onClick={() => void revokeShare(share.share_id)} style={dangerButton}>Revoke</button> : null}
                  </div>
                </article>
              ))}</div>
            )}
          </section>
        </div>
      </div>
    </PlaybookPage>
  );
}

function formatLabel(value: string) { return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase()); }
function formatDate(value: string) { const date = new Date(value); return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(); }
function statusBadge(status: string): React.CSSProperties { return { ...badge, background: status === "active" ? "#ECFDF5" : status === "revoked" ? "#FEF2F2" : "#F1F5F9", color: status === "active" ? "#047857" : status === "revoked" ? "#B91C1C" : "#475569" }; }

const loadingState: React.CSSProperties = { minHeight: 360, display: "grid", placeItems: "center", color: "#52657B", fontWeight: 800 };
const heroActions: React.CSSProperties = { display: "flex", flexWrap: "wrap", gap: 10, marginTop: 24 };
const errorState: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 18px", padding: 15, borderRadius: 14, background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B" };
const successState: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 18px", padding: 15, borderRadius: 14, background: "#F0FDF4", border: "1px solid #BBF7D0", color: "#166534", fontWeight: 800 };
const trustPanel: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 18px", padding: "clamp(22px,4vw,34px)", borderRadius: "8px 28px 8px 28px", background: "#081D34", color: "#FFFFFF" };
const trustTitle: React.CSSProperties = { margin: "12px 0 8px", fontSize: "clamp(26px,4vw,40px)" };
const trustCopy: React.CSSProperties = { margin: 0, maxWidth: 900, color: "#C9D8E8", lineHeight: 1.65 };
const workspaceGrid: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 30px", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,390px),1fr))", gap: 18, alignItems: "start" };
const panel: React.CSSProperties = { padding: "clamp(20px,3vw,30px)", borderRadius: 24, background: "#FFFFFF", border: "1px solid #DDE6EF", boxShadow: "0 14px 44px rgba(15,23,42,.05)" };
const sectionTitle: React.CSSProperties = { margin: "12px 0 8px", color: "#102238", fontSize: "clamp(27px,4vw,38px)" };
const muted: React.CSSProperties = { color: "#61748A", lineHeight: 1.6 };
const sourceCard: React.CSSProperties = { display: "grid", gap: 6, margin: "18px 0", padding: 16, borderRadius: 16, background: "#F4F8FB", color: "#334E68", fontSize: 13 };
const sectionList: React.CSSProperties = { display: "grid", gap: 10, margin: "18px 0" };
const sectionToggle: React.CSSProperties = { display: "grid", gridTemplateColumns: "22px 1fr", gap: 10, alignItems: "start", padding: 13, border: "1px solid #E2E8F0", borderRadius: 13, color: "#20364E" };
const field: React.CSSProperties = { display: "grid", gap: 7, color: "#20364E", fontSize: 12, fontWeight: 900 };
const input: React.CSSProperties = { minHeight: 44, borderRadius: 12, border: "1px solid #CBD5E1", padding: "0 12px", background: "#FBFCFE", color: "#102238", font: "inherit" };
const primaryButton: React.CSSProperties = { width: "100%", minHeight: 48, marginTop: 14, border: 0, borderRadius: 999, background: "#F97316", color: "white", fontWeight: 950, cursor: "pointer" };
const emptyState: React.CSSProperties = { marginTop: 18, padding: 20, borderRadius: 16, background: "#F4F8FB", border: "1px dashed #B8C9D8", color: "#20364E" };
const shareList: React.CSSProperties = { display: "grid", gap: 12, marginTop: 18 };
const shareCard: React.CSSProperties = { padding: 16, borderRadius: 16, border: "1px solid #E2E8F0", background: "#FBFCFE" };
const shareHeader: React.CSSProperties = { display: "flex", justifyContent: "space-between", gap: 10, color: "#718399" };
const badge: React.CSSProperties = { padding: "5px 8px", borderRadius: 999, fontSize: 10, fontWeight: 950, textTransform: "uppercase", letterSpacing: ".06em" };
const shareId: React.CSSProperties = { margin: "12px 0 4px", color: "#102238", fontFamily: "monospace", fontWeight: 850 };
const shareActions: React.CSSProperties = { display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 };
const secondaryButton: React.CSSProperties = { minHeight: 38, borderRadius: 999, border: "1px solid #CBD5E1", padding: "0 12px", background: "#FFFFFF", color: "#20364E", fontWeight: 850, cursor: "pointer" };
const secondaryLink: React.CSSProperties = { ...secondaryButton, display: "inline-flex", alignItems: "center", textDecoration: "none" };
const dangerButton: React.CSSProperties = { ...secondaryButton, borderColor: "#FECACA", color: "#B91C1C" };
