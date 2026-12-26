"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { getLoginDestination, requireActivePublicPathway } from "@/lib/auth/login";
import { logout } from "@/lib/auth/logout";
import { PLAYBOOK_ROLES, type PlaybookRole } from "@/lib/roles/registry";

type Status =
  | { kind: "loading" | "error" }
  | { kind: "ready"; role: PlaybookRole; firstName: string; rejected: boolean; daysLeft: number | null };

const verificationContact = "mailto:onboarding@playbookseriesinc.org";

const T = {
  navy: "#0F172A",
  surface: "#FFFFFF",
  ink: "#0F172A",
  muted: "#64748B",
  line: "#E2E8F0",
  orange: "#F97316",
  orangeL: "#FFF7ED",
  green: "#10B981",
  mono: "'Space Mono', monospace",
  sans: "'Hanken Grotesk', system-ui, sans-serif",
  anton: "'Anton', sans-serif",
};

export default function PendingPage() {
  const router = useRouter();
  const [status, setStatus] = useState<Status>({kind:"loading"});
  const [attempt, setAttempt] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const leaving = useRef(false);
  const owner = useRef<string | undefined>(undefined);

  useEffect(() => {
    let active = true;
    function leave(path: string) {
      if (!active || leaving.current) return;
      leaving.current = true;
      setStatus({kind:"loading"});
      router.replace(path);
    }
    const {data:{subscription}} = supabase.auth.onAuthStateChange((event, session) => {
      if (!active || leaving.current) return;
      if (event === "SIGNED_OUT" || (owner.current && session?.user.id !== owner.current)) {
        leave("/login");
        return;
      }
      owner.current = session?.user.id;
    });
    async function checkStatus() {
      const {data, error:authError} = await supabase.auth.getUser();
      if (!active || leaving.current) return;
      if (authError || !data.user || (owner.current && owner.current !== data.user.id)) return leave("/login");
      const id = data.user.id;
      owner.current = id;
      const {data:profile, error} = await supabase.from("profiles")
        .select("id,role,profile_mode,is_active,onboarding_completed,verification_status,verification_expires_at,first_name")
        .eq("id",id).single();
      if (!active || leaving.current) return;
      if (error || !profile) return setStatus({kind:"error"});
      if (profile.id !== id) return leave("/login?error=role_mismatch");
      let role: PlaybookRole;
      try {
        role = requireActivePublicPathway(profile);
      } catch {
        return leave("/login?error=role_mismatch");
      }
      if (profile.verification_status === "approved") return leave(getLoginDestination(profile));
      const expiry = Date.parse(profile.verification_expires_at ?? "");
      setStatus({
        kind:"ready", role, rejected:profile.verification_status === "rejected",
        firstName:typeof profile.first_name === "string" ? profile.first_name : "",
        daysLeft:Number.isFinite(expiry) ? Math.max(0,Math.ceil((expiry-Date.now())/86400000)) : null,
      });
    }
    void checkStatus().catch(()=>{
      if (active && !leaving.current) setStatus({kind:"error"});
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, [router,attempt]);

  function refresh() {
    setLogoutError("");
    setStatus({kind:"loading"});
    setAttempt(value=>value+1);
  }

  async function signOut() {
    if (signingOut || leaving.current) return;
    setSigningOut(true);
    setLogoutError("");
    try {
      const result = await logout(supabase);
      if (!result.ok) setLogoutError(result.message);
      else if (!leaving.current) {
        leaving.current = true;
        setStatus({kind:"loading"});
        router.replace("/login");
      }
    } catch {
      setLogoutError("We couldn't sign you out. Check your connection and try again.");
    } finally {
      setSigningOut(false);
    }
  }

  if (status.kind !== "ready") {
    return (
      <div
        data-visual-canon="PGDS-001"
        style={{
          minHeight: "100vh",
          background: "#06172D",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontFamily: T.mono,
          fontSize: 12,
          color: "#C7D5E5",
        }}
      >
        {status.kind === "error" ? <div style={{textAlign:"center",padding:20}}>
          <p role="alert">We couldn’t check your verification status.</p>
          <button type="button" onClick={refresh} style={{marginTop:16,padding:14}}>Try again</button>
        </div> : <span role="status">Checking your account…</span>}
      </div>
    );
  }

  const roleDefinition = PLAYBOOK_ROLES[status.role];
  const {daysLeft} = status;
  return (
    <div
      data-visual-canon="PGDS-001"
      style={{
        minHeight: "100vh",
        background:
          "radial-gradient(circle at 78% 12%,rgba(255,91,31,.2),transparent 28%),linear-gradient(135deg,#06172D,#081D38 56%,#031023)",
        fontFamily: T.sans,
        color: "#fff",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: "40px 20px",
      }}
    >
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Anton&family=Hanken+Grotesk:wght@400;500;600;700;800&family=Space+Mono:wght@400;700&display=swap');*{box-sizing:border-box;margin:0;padding:0;}`}</style>
      <div style={{ width: "100%", maxWidth: 520 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            marginBottom: 28,
            justifyContent: "center",
          }}
        >
          <div
            style={{
              width: 36,
              height: 36,
              borderRadius: 9,
              background: T.orange,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <span style={{ fontFamily: T.anton, fontSize: 20, color: "#fff" }}>P</span>
          </div>
          <div>
            <div style={{ fontFamily: T.anton, fontSize: 18, color: "#F8F7F4" }}>PLAYBOOK</div>
            <div style={{ fontFamily: T.mono, fontSize: 7, letterSpacing: "0.3em", color: T.orange }}>
              SERIES INC.
            </div>
          </div>
        </div>

        {status.rejected ? (
          <div
            style={{
              background: T.surface,
              border: "1px solid #FCA5A5",
              borderRadius: 20,
              padding: "32px 28px",
              textAlign: "center",
            }}
          >
            <div style={{ fontSize: 48, marginBottom: 16 }}>❌</div>
            <h1
              style={{
                fontFamily: T.anton,
                fontWeight: 400,
                fontSize: 28,
                textTransform: "uppercase",
                color: T.ink,
                marginBottom: 12,
                lineHeight: 1,
              }}
            >
              Verification denied
            </h1>
            <p style={{ fontSize: 14, color: T.muted, lineHeight: 1.65, marginBottom: 24 }}>
              Your {roleDefinition.label} verification was not approved. Contact verification if you believe this is an error.
            </p>
            <a
              href={verificationContact}
              style={{
                display: "inline-block",
                fontFamily: T.mono,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: "0.05em",
                textTransform: "uppercase",
                background: T.orange,
                color: "#fff",
                borderRadius: 999,
                padding: "12px 22px",
                textDecoration: "none",
              }}
            >
              Contact verification
            </a>
          </div>
        ) : (
          <div>
            <div
              style={{
                background: T.navy,
                borderRadius: 20,
                padding: 28,
                marginBottom: 14,
                position: "relative",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: -30,
                  right: -30,
                  width: 120,
                  height: 120,
                  borderRadius: "50%",
                  background: T.orange,
                  opacity: 0.08,
                }}
              />
              <div
                style={{
                  fontFamily: T.mono,
                  fontSize: 10,
                  letterSpacing: "0.18em",
                  textTransform: "uppercase",
                  color: T.orange,
                  marginBottom: 12,
                }}
              >
                {roleDefinition.label} verification pending
              </div>
              <h1
                style={{
                  fontFamily: T.anton,
                  fontWeight: 400,
                  fontSize: "clamp(24px,4vw,36px)",
                  textTransform: "uppercase",
                  color: "#F8F7F4",
                  lineHeight: 1,
                  marginBottom: 12,
                }}
              >
                Almost there{status.firstName ? `, ${status.firstName}` : ""}!
              </h1>
              <p style={{ fontSize: 14, color: "rgba(248,247,244,.6)", lineHeight: 1.65, marginBottom: 20 }}>
                Your <strong style={{ color: "#F8F7F4" }}>{roleDefinition.label}</strong> account is waiting for verification. After approval, finish any remaining setup to open <strong style={{ color: "#F8F7F4" }}>{roleDefinition.osLabel}</strong>.
              </p>

              {daysLeft !== null && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    background: "rgba(255,255,255,.06)",
                    borderRadius: 12,
                    padding: "14px 16px",
                  }}
                >
                  <div
                    style={{
                      fontFamily: T.anton,
                      fontSize: 36,
                      color: daysLeft < 3 ? T.orange : T.green,
                      lineHeight: 1,
                    }}
                  >
                    {daysLeft}
                  </div>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 700, color: "#F8F7F4" }}>{daysLeft === 1 ? "day" : "days"} remaining</div>
                    <div style={{ fontSize: 12, color: "rgba(248,247,244,.5)" }}>{daysLeft === 0 ? "Contact verification for next steps." : "Until your request expires"}</div>
                  </div>
                </div>
              )}
            </div>

            <div
              style={{
                background: T.surface,
                border: `1px solid ${T.line}`,
                borderRadius: 16,
                padding: "20px 22px",
                marginBottom: 14,
              }}
            >
              <p
                style={{
                  fontFamily: T.mono,
                  fontSize: 10,
                  letterSpacing: "0.14em",
                  textTransform: "uppercase",
                  color: T.muted,
                  marginBottom: 14,
                }}
              >
                While you wait you can
              </p>
              {[
                { icon: "📚", label: "Browse courses", path: "/courses", desc: "View course catalog (read-only)" },
                { icon: "👤", label: "Complete your profile", path: "/profile", desc: "Finish setting up your profile" },
                { icon: "🔔", label: "View notifications", path: "/notifications", desc: "See platform updates" },
              ].map(({ icon, label, path, desc }) => (
                <a
                  key={label}
                  href={path}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 12,
                    padding: "12px 0",
                    textDecoration: "none",
                    borderBottom: `1px solid ${T.line}`,
                    cursor: "pointer",
                  }}
                >
                  <div style={{ fontSize: 22, flexShrink: 0 }}>{icon}</div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: T.ink }}>{label}</div>
                    <div style={{ fontSize: 12, color: T.muted }}>{desc}</div>
                  </div>
                  <span style={{ color: T.orange }}>→</span>
                </a>
              ))}
            </div>

            <div
              style={{
                background: T.orangeL,
                border: `1px solid ${T.orange}22`,
                borderRadius: 12,
                padding: "14px 16px",
                marginBottom: 14,
              }}
            >
              <p
                style={{
                  fontFamily: T.mono,
                  fontSize: 10,
                  letterSpacing: "0.1em",
                  textTransform: "uppercase",
                  color: T.orange,
                  marginBottom: 8,
                }}
              >
                Restricted until verified
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {["Posting to feed", "Direct messages", "Adding connections", roleDefinition.osLabel].map((restriction) => (
                  <span
                    key={restriction}
                    style={{
                      fontSize: 12,
                      color: T.muted,
                      background: T.surface,
                      border: `1px solid ${T.line}`,
                      borderRadius: 999,
                      padding: "4px 10px",
                    }}
                  >
                    🔒 {restriction}
                  </span>
                ))}
              </div>
            </div>

            <div style={{ display: "flex", gap: 10 }}>
              <a
                href={verificationContact}
                style={{
                  flex: 1,
                  fontFamily: T.mono,
                  fontSize: 11,
                  fontWeight: 700,
                  letterSpacing: "0.05em",
                  textTransform: "uppercase",
                  background: T.orange,
                  color: "#fff",
                  borderRadius: 12,
                  padding: 13,
                  textDecoration: "none",
                  textAlign: "center",
                  display: "block",
                }}
              >
                Contact verification
              </a>
            </div>
          </div>
        )}
        <div style={{display:"flex",flexWrap:"wrap",gap:12,marginTop:14}}>
          <button type="button" onClick={refresh} disabled={signingOut}
            style={{flex:1,minHeight:48,background:T.surface,color:T.navy,border:0,borderRadius:12,fontWeight:700,cursor:"pointer"}}>
            Check status
          </button>
          <button type="button" onClick={signOut} disabled={signingOut}
            style={{padding:"12px 20px",minHeight:48,color:"#fff",background:"transparent",border:"1px solid #C7D5E5",borderRadius:12,cursor:"pointer"}}>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
        {logoutError && <p role="alert" style={{marginTop:12}}>{logoutError}</p>}
      </div>
    </div>
  );
}
