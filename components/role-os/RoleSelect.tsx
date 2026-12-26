"use client";

import { supabase } from "@/lib/supabaseClient";
import { roleOptions } from "@/lib/role-os/roleRoutes";
import { hasVerifiedEmail } from "@/lib/auth/emailVerification";
import { boundedSetup } from "@/lib/onboarding/finishOutcome";
import { getOnboardingDestination, PLAYBOOK_ROLES, PUBLIC_ONBOARDING_ROLES, requirePlaybookRole, type PlaybookRole } from "@/lib/roles/registry";
import PlaybookLogo from "@/components/brand/PlaybookLogo";
import CanonicalPublicFooter from "@/components/public/CanonicalPublicFooter";
import { PLAYBOOK_HERO_VISUALS } from "@/lib/brand-story";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";

type Change = { owner: string; previous: PlaybookRole; next: PlaybookRole };

async function readPathway(owner: string) {
  const { data, error } = await supabase.from("profiles")
    .select("id,is_active,is_admin,role,profile_mode,onboarding_completed")
    .eq("id", owner).maybeSingle();
  if (error || !data || data.id !== owner || data.is_active !== true || data.is_admin !== false ||
      typeof data.onboarding_completed !== "boolean") throw new Error("Profile not confirmed");
  // A public mode must never hide a privileged or unsupported account role.
  if (data.role != null) requirePlaybookRole(data.role);
  const role = requirePlaybookRole(data.profile_mode ?? data.role);
  if (!PUBLIC_ONBOARDING_ROLES.includes(role)) throw new Error("Unsupported pathway");
  return { role, completed: data.onboarding_completed };
}

export default function RoleSelect() {
  const router = useRouter();
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");

  const [change, setChange] = useState<Change | null>(null);
  const [locked, setLocked] = useState<PlaybookRole | null>(null);
  const pending = useRef<AbortController | null>(null);
  const owner = useRef<string | null>(null);
  const notice = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      const id = session?.user.id;
      if (event === "SIGNED_OUT" || (owner.current && id !== owner.current)) {
        pending.current?.abort();
        pending.current = null;
        setChange(null);
        setLocked(null);
        setSaving("");
        setError("Your account changed. Check your account before choosing a pathway.");
      }
      owner.current = id ?? null;
    });
    return () => {
      active = false;
      pending.current?.abort();
      pending.current = null;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (change || error) notice.current?.focus();
  }, [change, error]);

  async function choose(role: PlaybookRole, confirmation?: Change) {
    if (pending.current) return;
    const request = new AbortController();
    pending.current = request;
    setSaving(role);
    setLocked(null);
    setChange(null);
    setError("");
    let submitted = false;
    try {
      await boundedSetup(request, async signal => {
        const { data, error: authError } = await supabase.auth.getUser();
        if (signal.aborted) return;
        const user = data?.user;
        if (!user && !owner.current && !confirmation && (!authError || authError.name === "AuthSessionMissingError")) {
          router.push("/login?mode=signup&role=" + encodeURIComponent(role));
          return;
        }
        if (authError || !user?.id || !hasVerifiedEmail(user) || (owner.current && owner.current !== user.id)) {
          throw new Error("Account not confirmed");
        }
        owner.current = user.id;
        const saved = await readPathway(user.id);
        if (signal.aborted) return;
        if (confirmation && (user.id !== confirmation.owner || saved.role !== confirmation.previous ||
            saved.completed || role !== confirmation.next)) {
          setError("Your account or saved pathway changed. Check your selection again.");
          return;
        }
        if (saved.role === role) {
          router.push(saved.completed ? PLAYBOOK_ROLES[role].osRoute : getOnboardingDestination(role));
          return;
        }
        if (saved.completed) {
          setLocked(saved.role);
          setError("You already finished setup for " + PLAYBOOK_ROLES[saved.role].label + ". Your pathway is locked.");
          return;
        }
        if (!confirmation) {
          setChange({ owner: user.id, previous: saved.role, next: role });
          return;
        }

        submitted = true;
        const result = await supabase.rpc("select_playbook_role", { desired_role: role });
        if (signal.aborted) return;
        if (result.error || result.data !== role) throw new Error("Selection not confirmed");
        const latest = await readPathway(user.id);
        if (signal.aborted) return;
        if (latest.role !== role || latest.completed) throw new Error("Unexpected saved pathway");
        router.push(getOnboardingDestination(role));
      });
    } catch {
      if (pending.current !== request) return;
      setError(submitted
        ? "We couldn’t confirm the change. Choose the pathway again to check what was saved before making another change."
        : "We couldn’t verify your account and saved pathway. Check your connection or sign in again.");
    } finally {
      if (pending.current === request) {
        pending.current = null;
        setSaving("");
      }
    }
  }

  return (
    <main style={page} data-visual-canon="PGDS-001">
      <section style={hero}>
        <div style={heroCopy}>
          <PlaybookLogo size={118} priority />
          <p style={eyebrow}>Choose your Playbook</p>
          <h1 style={title}>One platform. A purpose-built OS for every role.</h1>
          <p style={lead}>
            Choose your pathway to sign up or continue with your saved profile. Some tools need separate approval.
          </p>
        </div>
        <div style={imageWrap}>
          <Image
            src={PLAYBOOK_HERO_VISUALS.signup.image}
            alt={PLAYBOOK_HERO_VISUALS.signup.alt}
            fill
            sizes="(max-width: 720px) 100vw, 46vw"
            style={image}
          />
        </div>
      </section>

      <section style={intro}>
        <div>
          <p style={eyebrow}>Start with your role</p>
          <h2 style={sectionTitle}>Your role shapes what you see, what you can do, and who you can support.</h2>
        </div>
        <span style={count}>{roleOptions.length} pathways</span>
      </section>

      {error && <div role="alert" tabIndex={-1} ref={notice} style={errorBanner}>
        {error} {locked
          ? <a style={{ color:"inherit" }} href={PLAYBOOK_ROLES[locked].osRoute}>Open my workspace</a>
          : <a style={{ color:"inherit" }} href="/login">Sign in again</a>}
      </div>}
      {change && <div ref={notice} tabIndex={-1} role="group" aria-labelledby="change-title" style={errorBanner}>
        <h3 id="change-title">Change from {PLAYBOOK_ROLES[change.previous].label} to {PLAYBOOK_ROLES[change.next].label}?</h3>
        <p>This will reset your role verification. Only change your pathway if your current role is incorrect.</p>
        <div style={{ display:"flex", flexWrap:"wrap", gap:12 }}>
          <button type="button" style={choiceButton} onClick={() => setChange(null)}>Keep my pathway</button>
          <button type="button" style={choiceButton} onClick={() => choose(change.next, change)}>Change pathway</button>
        </div>
      </div>}

      <section style={grid}>
        {roleOptions.map((option, index) => (
          <button
            key={option.role}
            onClick={() => choose(option.role)}
            disabled={Boolean(saving || change)}
            style={roleCard}
          >
            <span style={number}>{String(index + 1).padStart(2, "0")}</span>
            <p style={cardEyebrow}>{option.role === "mentor" ? "Scholar invitation required" : "Pathway"}</p>
            <h3 style={cardTitle}>{option.label}</h3>
            <p style={cardBody}>{option.description}</p>
            <strong style={action}>{saving === option.role ? "Preparing your pathway…" : "Build my Playbook →"}</strong>
          </button>
        ))}
      </section>
      <CanonicalPublicFooter />
    </main>
  );
}

const page: React.CSSProperties = { minHeight: "100vh", background: "radial-gradient(circle at 78% 12%,rgba(255,91,31,.2),transparent 28%),linear-gradient(135deg,#06172D,#081D38 56%,#031023)", padding: "clamp(18px,4vw,44px)", fontFamily: "'Hanken Grotesk', system-ui, sans-serif", color: "#FFFFFF" };
const hero: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 32px", minHeight: 410, display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,320px),1fr))", overflow: "hidden", borderRadius: "28px 8px 28px 8px", border:"1px solid rgba(255,255,255,.16)", background: "#07182F", boxShadow: "0 36px 100px rgba(0,0,0,.38)" };
const heroCopy: React.CSSProperties = { padding: "clamp(30px,5vw,64px)", display: "flex", flexDirection: "column", justifyContent: "center" };
const eyebrow: React.CSSProperties = { margin: "18px 0 8px", fontFamily: "'Space Mono', monospace", fontSize: 10, letterSpacing: ".18em", textTransform: "uppercase", fontWeight: 800, color: "#F97316" };
const title: React.CSSProperties = { margin: 0, maxWidth: 680, color: "#F8F7F4", fontFamily: "'Anton', sans-serif", fontWeight: 400, fontSize: "clamp(38px,5.5vw,72px)", lineHeight: .98, textTransform: "uppercase" };
const lead: React.CSSProperties = { maxWidth: 650, color: "rgba(248,247,244,.7)", fontSize: 16, lineHeight: 1.7, margin: "20px 0 0" };
const imageWrap: React.CSSProperties = { minHeight: 360, position: "relative", background: "#1E293B" };
const image: React.CSSProperties = { width: "100%", height: "100%", objectFit: "cover", display: "block" };
const intro: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 18px", display: "flex", flexWrap: "wrap", alignItems: "end", justifyContent: "space-between", gap: 24 };
const sectionTitle: React.CSSProperties = { maxWidth: 760, margin: 0, fontSize: "clamp(24px,3vw,38px)", lineHeight: 1.08 };
const count: React.CSSProperties = { whiteSpace: "nowrap", border: "1px solid rgba(255,108,49,.5)", background: "rgba(255,91,31,.14)", color: "#FF9A6C", borderRadius: 999, padding: "8px 12px", fontFamily: "'Space Mono', monospace", fontSize: 10, fontWeight: 800, textTransform: "uppercase" };
const grid: React.CSSProperties = { maxWidth: 1180, margin: "0 auto", display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(250px,100%),1fr))", gap: 16 };
const choiceButton: React.CSSProperties = { minHeight:44, padding:"10px 16px", borderRadius:12, background:"#07182F", color:"#FFFFFF", fontWeight:800, cursor:"pointer" };
const roleCard: React.CSSProperties = { overflowWrap:"anywhere", minHeight: 270, position: "relative", textAlign: "left", background: "rgba(255,255,255,.06)", color: "#FFFFFF", border: "1px solid rgba(255,255,255,.16)", borderRadius: "22px 6px 22px 6px", padding: 24, cursor: "pointer", boxShadow: "0 18px 48px rgba(0,0,0,.18)", display: "flex", flexDirection: "column", alignItems: "stretch" };
const number: React.CSSProperties = { position: "absolute", top: 20, right: 20, fontFamily: "'Anton', sans-serif", color: "#E2E8F0", fontSize: 36 };
const cardEyebrow: React.CSSProperties = { ...eyebrow, margin: 0, paddingRight: 48 };
const cardTitle: React.CSSProperties = { margin: "18px 0 10px", fontSize: 27, lineHeight: 1.05 };
const cardBody: React.CSSProperties = { margin: 0, color: "#B8C8DA", fontSize: 14, lineHeight: 1.6 };
const action: React.CSSProperties = { marginTop: "auto", paddingTop: 24, color: "#F97316", fontSize: 13 };
const errorBanner: React.CSSProperties = { maxWidth: 1180, margin: "0 auto 16px", border: "1px solid #FCA5A5", background: "#FEF2F2", color: "#991B1B", borderRadius: 14, padding: "12px 16px", fontWeight: 700 };
