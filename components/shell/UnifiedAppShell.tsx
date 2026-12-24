"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { LEARNER_ROLES } from "@/lib/auth/learner-authority";
import { usePathname, useRouter } from "next/navigation";
import { shouldUseAppShell } from "@/lib/app-shell";
import { FOUNDER_NAV } from "@/lib/core-journey/navigation";
import { getRoleNavigation, type NavItem } from "@/lib/navigation";
import PlaybookLogo from "@/components/brand/PlaybookLogo";
import ProfileAvatar from "@/components/ProfileAvatar";
import ActiveScholarContextSelector from "@/components/shell/ActiveScholarContextSelector";
import { supabase } from "@/lib/supabaseClient";
import { logout } from "@/lib/auth/logout";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import styles from "./ScholarNavigation.module.css";
import RoleJourneyDashboard from "@/components/guided/RoleJourneyDashboard";
import { requirePlaybookRole, PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";

const AUTH_FULLSCREEN_ROUTES = ["/", "/login", "/check-email", "/start", "/auth/callback", "/pending", "/role-select", "/reset-password"];

type ShellContext = { evidenceCount: number; pendingVerificationCount: number; unreadAttentionCount: number; activeSupportCount: number };
const EMPTY_CONTEXT: ShellContext = { evidenceCount: 0, pendingVerificationCount: 0, unreadAttentionCount: 0, activeSupportCount: 0 };

export default function UnifiedAppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [profile, setProfile] = useState<LegacyValue>(null);
  const [context, setContext] = useState<ShellContext>(EMPTY_CONTEXT);
  const [contextReady, setContextReady] = useState<boolean | null>(null);
  const [open, setOpen] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);

  // Clear the previous identity before rendering a different route.
  const [identityPath, setIdentityPath] = useState(pathname);
  if (identityPath !== pathname) {
    setIdentityPath(pathname);
    setContextReady(null);
    setContext(EMPTY_CONTEXT);
    setProfile(null);
  }

  useEffect(() => {
    let active = true;
    async function loadIdentityAndContext() {
      const { data: u } = await supabase.auth.getUser();
      if (!active) return;
      if (!u.user) return setContextReady(false);
      const [profileResult, contextResult] = await Promise.all([
        supabase.from("profiles").select("id,full_name,first_name,last_name,username,avatar_url,role,profile_mode,is_admin,is_active").eq("id", u.user.id).maybeSingle(),
        fetch("/api/shell/context", { cache: "no-store" }).catch(() => null),
      ]);
      if (!active) return;
      if (profileResult.data?.is_active !== true || profileResult.data.id !== u.user.id) return setContextReady(false);
      setProfile(profileResult.data);
      if (contextResult?.ok) {
        const body = await contextResult.json() as Partial<ShellContext>;
        if (!active) return;
        setContext({ evidenceCount: Number(body.evidenceCount ?? 0), pendingVerificationCount: Number(body.pendingVerificationCount ?? 0), unreadAttentionCount: Number(body.unreadAttentionCount ?? 0), activeSupportCount: Number(body.activeSupportCount ?? 0) });
      }
      setContextReady(contextResult?.ok === true);
    }
    void loadIdentityAndContext().catch(() => { if (active) setContextReady(false); });
    return () => { active = false; };
  }, [pathname]);

  const activeOperator = profile?.is_active === true && (isPlatformOperatorRole(profile?.role) || profile?.is_admin === true);
  const roleNav = useMemo(() => getRoleNavigation(profile?.profile_mode, profile?.is_active === true ? profile.role : undefined, profile?.is_admin === true && profile?.is_active === true), [profile?.profile_mode, profile?.role, profile?.is_admin, profile?.is_active]);
  const founderNav = useMemo(() => {
    if (!activeOperator) return [];
    return isPlatformOperatorRole(profile?.role) ? [] : FOUNDER_NAV.filter(item=>!roleNav.items.some(link=>link.href===item.href));
  }, [profile?.role, activeOperator, roleNav.items]);

  if (!shouldUseAppShell(pathname || "/")) return <>{children}</>;
  if (AUTH_FULLSCREEN_ROUTES.some((route) => pathname === route || pathname.startsWith(route + "/"))) return <>{children}</>;

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true); setSignOutError(null);
    const result = await logout(supabase);
    if (!result.ok) { setSignOutError(result.message); setSigningOut(false); return; }
    window.location.replace("/login");
  }

  const displayName = profile?.full_name || `${profile?.first_name || ""} ${profile?.last_name || ""}`.trim() || profile?.username || "Playbook User";
  const profileItem: NavItem = { label: "Profile", href: "/profile", icon: "👤" };
  const mobileItems = roleNav.primaryItems ?? [...roleNav.items.filter(item => item.href !== "/profile").slice(0, 4), profileItem];
  const primaryPaths = new Set(mobileItems.map(item => item.href));
  const secondaryTools = profile ? roleNav.items.filter(item => !primaryPaths.has(item.href)) : [];
  const attentionTotal = context.unreadAttentionCount + context.pendingVerificationCount;
  let journeyRole: PlaybookRole | null = null;
  try { journeyRole = requirePlaybookRole(profile?.profile_mode ?? profile?.role); } catch { journeyRole = null; }
  const showRoleJourney = journeyRole !== null && pathname === PLAYBOOK_ROLES[journeyRole].osRoute;
  const canInviteSupport = ["scholar", "scholar-athlete", "transition-youth"].includes(String(profile?.profile_mode || profile?.role || "").replaceAll("_", "-"));

  return <div className={`playbook-app-shell${roleNav.primaryItems ? ` ${styles.scholarShell}` : ""}`} data-visual-canon="PGDS-001" data-playbook-surface="authenticated-product-shell" style={{ gridTemplateColumns: open ? "var(--pb-sidebar-width) 1fr" : "var(--pb-sidebar-compact) 1fr" }}>
    <aside className="playbook-sidebar" data-playbook-sidebar="true">
      <button onClick={() => setOpen((v) => !v)} className="playbook-sidebar__toggle" aria-label="Toggle sidebar">{open ? "← Collapse" : "→"}</button>
      <Link href={roleNav.home} className="playbook-brand"><PlaybookLogo size={open ? 64 : 48} priority />{open && <span><strong>Playbook OS</strong><small>{roleNav.label}</small></span>}</Link>
      <Link href="/profile" className="playbook-profile-card"><ProfileAvatar src={profile?.avatar_url} name={displayName} size={open ? 46 : 42} />{open && <span style={{ minWidth: 0 }}><strong className="playbook-profile-name">{displayName}</strong><small className="playbook-role-badge">{roleNav.label}</small></span>}</Link>

      <ActiveScholarContextSelector compact={!open} />

      {open && <section aria-label="Your live Playbook context" style={contextPanel}>
        <div style={contextHeading}><span>Live context</span><span aria-label={contextReady ? "Live context current" : contextReady === null ? "Loading live context" : "Live context unavailable"}>{contextReady ? "●" : contextReady === null ? "…" : "Unavailable"}</span></div>
        {contextReady && <div style={contextGrid}>
          <ContextLink href="/notifications" label="Attention" value={attentionTotal} emphasis={attentionTotal > 0} />
          {journeyRole && (LEARNER_ROLES.some(role=>role===journeyRole)
            ? <ContextLink href="/transcript" label="Evidence" value={context.evidenceCount} />
            : <Link href="/record/issuer" style={contextTile}>Issuer assignments</Link>)}
          <ContextLink href={activeOperator ? "/admin/verification" : "/profile"} label="Pending review" value={context.pendingVerificationCount} emphasis={context.pendingVerificationCount > 0} />
          <ContextLink href="/support-network" label="Support team" value={context.activeSupportCount} />
        </div>}
      </section>}

      <ShellNav items={roleNav.items} pathname={pathname} compact={!open} />
      <button type="button" onClick={handleSignOut} className="playbook-signout" style={{ justifyContent: open ? "flex-start" : "center" }} disabled={signingOut} aria-describedby={signOutError ? "sign-out-error" : undefined}><span aria-hidden="true">↪</span>{open && <span>{signingOut ? "Signing out…" : "Sign out"}</span>}</button>
      {open && founderNav.length > 0 && <div className="playbook-founder-section"><div className="playbook-section-label">Founder Tools</div><ShellNav items={founderNav} pathname={pathname} /></div>}
    </aside>

    <section className="playbook-main">
      <header className="playbook-mobile-header">
        <Link href={roleNav.home} className="playbook-brand" style={{ marginBottom: 0 }}><PlaybookLogo size={48} priority /><span><strong>Playbook</strong><small>{roleNav.label}</small></span></Link>
        <Link href="/notifications" aria-label={contextReady ? `${attentionTotal} items need attention` : "Notifications"} style={mobileAttention}>{!contextReady ? "…" : attentionTotal > 0 ? attentionTotal : "✓"}</Link>
        <ProfileAvatar src={profile?.avatar_url} name={displayName} size={38} />
        {activeOperator && <Link href="/admin/verification" style={{ color: "#fff", fontSize: 12, fontWeight: 800, textDecoration: "underline" }}>Reviews</Link>}
        <button type="button" onClick={handleSignOut} className="playbook-signout" disabled={signingOut} aria-describedby={signOutError ? "sign-out-error" : undefined}>{signingOut ? "Signing out…" : "Sign out"}</button>
      </header>
      {secondaryTools.length > 0 && (
        <details key={pathname} className={styles.scholarTools}>
          <summary>More tools</summary>
          <nav aria-label={roleNav.primaryItems ? "Scholar tools" : "More tools"}>
            {secondaryTools.map(item => <Link key={item.href} href={item.href}>{item.label}</Link>)}
          </nav>
        </details>
      )}
      {signOutError && <p id="sign-out-error" role="alert" aria-live="polite" className="playbook-signout-error">{signOutError}</p>}
      <header className="playbook-topbar">
        <button onClick={() => router.back()} className="playbook-topbar__back">← Back</button>
        <div style={topbarContext}>
          <Link href="/notifications" style={attentionLink} aria-label={contextReady ? `${attentionTotal} items need attention` : "Notifications"}>{!contextReady ? "Notifications" : attentionTotal > 0 ? `${attentionTotal} need attention` : "All caught up"}</Link>
          <span style={topbarFact}>{context.evidenceCount} evidence</span><span style={topbarFact}>{context.activeSupportCount} support</span>
        </div>
        <Link href={roleNav.home} className="playbook-topbar__mode">{roleNav.label}</Link>
      </header>
      {canInviteSupport && <div style={{ padding: "12px 16px", display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", background: "#102540", color: "#FFFFFF" }}><span>Build your support network</span><Link href="/invitations" style={{ background: "#F97316", color: "#0B1F36", borderRadius: 10, padding: "10px 14px", fontWeight: 800, textDecoration: "none" }}>Invite supporter</Link></div>}
      {showRoleJourney && journeyRole && <RoleJourneyDashboard role={journeyRole} />}
      {children}
      <nav className={`playbook-mobile-bottom-nav${roleNav.primaryItems ? ` ${styles.scholarPrimary}` : ""}`} aria-label="Primary mobile navigation">{mobileItems.map((item) => {
        const active = pathname === item.href || pathname?.startsWith(item.href + "/");
        return <Link key={item.href} href={item.href} data-active={active} aria-current={active ? "page" : undefined}><span aria-hidden="true">{item.icon}</span><span>{item.label.replace(" Dashboard", "")}</span></Link>;
      })}</nav>
    </section>
  </div>;
}

function ContextLink({ href, label, value, emphasis = false }: { href: string; label: string; value: number; emphasis?: boolean }) {
  return <Link href={href} style={{ ...contextTile, ...(emphasis ? contextTileAttention : {}) }}><strong>{value}</strong><span>{label}</span></Link>;
}
function ShellNav({ items, pathname, compact = false }: { items: NavItem[]; pathname: string | null; compact?: boolean }) {
  return <nav>{items.map((item) => { const active = pathname === item.href || pathname?.startsWith(item.href + "/"); return <Link key={item.href} href={item.href} className={`playbook-nav-item${active ? " playbook-nav-item--active" : ""}`} style={{ justifyContent: compact ? "center" : "flex-start" }} title={compact ? item.label : undefined}><span aria-hidden="true">{item.icon}</span>{!compact && <span>{item.label}</span>}</Link>; })}</nav>;
}

const contextPanel: React.CSSProperties = { margin: "0 8px 16px", padding: 12, borderRadius: 18, background: "rgba(255,255,255,.055)", border: "1px solid rgba(255,255,255,.08)" };
const contextHeading: React.CSSProperties = { display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 9, color: "rgba(255,255,255,.68)", fontSize: 10, fontWeight: 900, textTransform: "uppercase", letterSpacing: ".12em" };
const contextGrid: React.CSSProperties = { display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: 7 };
const contextTile: React.CSSProperties = { display: "flex", flexDirection: "column", gap: 2, padding: "9px 8px", borderRadius: 12, background: "rgba(255,255,255,.05)", color: "#F8FAFC", textDecoration: "none", border: "1px solid transparent" };
const contextTileAttention: React.CSSProperties = { background: "rgba(249,115,22,.14)", borderColor: "rgba(251,146,60,.34)" };
const topbarContext: React.CSSProperties = { marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" };
const attentionLink: React.CSSProperties = { borderRadius: 999, padding: "7px 10px", background: "#FFF7ED", border: "1px solid #FDBA74", color: "#9A3412", textDecoration: "none", fontSize: 12, fontWeight: 900 };
const topbarFact: React.CSSProperties = { color: "#64748B", fontSize: 12, fontWeight: 700 };
const mobileAttention: React.CSSProperties = { minWidth: 32, height: 32, padding: "0 8px", borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "#F97316", color: "white", textDecoration: "none", fontWeight: 900, fontSize: 12 };
