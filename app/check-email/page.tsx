"use client";

import { wantsInvitationInbox, withInviteReturn } from "@/lib/invite-auth";
import { Suspense, useEffect, useRef, useState } from "react";
import HCaptcha from "@hcaptcha/react-hcaptcha";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import CanonicalAuthShell from "@/components/auth/CanonicalAuthShell";
import {
  buildEmailVerificationCallbackUrl,
  EMAIL_VERIFICATION_INVALID_LINK_MESSAGE,
  EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS,
  EMAIL_VERIFICATION_RESEND_ERROR_MESSAGE,
  isResendableEmail,
  USER_PATHWAYS,
} from "@/lib/auth";

export default function CheckEmailPage() {
  return (
    <Suspense fallback={<div style={{ minHeight:"100vh",display:"grid",placeItems:"center",background:"#06172d",color:"white" }}>Preparing your Playbook…</div>}>
      <CheckEmailPathway />
    </Suspense>
  );
}

function CheckEmailPathway() {
  const params = useSearchParams();
  const invited = wantsInvitationInbox(params);
  const invalid = params.get("status") === "invalid";
  const role = params.get("role");
  const resend = params.get("resend") === "1";
  // A callback can arrive without signup context. Never select a default role
  // or take a resend destination from a URL, including older signup links.
  return <CheckEmailContent key={JSON.stringify([role, invalid, resend, invited])} invited={invited} role={role} invalid={invalid} resend={resend} />;
}

function CheckEmailContent({ role, invalid, resend, invited }: { invited: boolean; role: string | null; invalid: boolean; resend: boolean }) {
  const pathway = USER_PATHWAYS.find(item => item.role === role);
  const [requesting, setRequesting] = useState(invalid || resend);
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState(invalid ? EMAIL_VERIFICATION_INVALID_LINK_MESSAGE : "");
  const [secondsRemaining, setSecondsRemaining] = useState(0);
  const coolingDown = secondsRemaining > 0;
  const [sending, setSending] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const siteKey = process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY
    || (process.env.NODE_ENV === "development" ? "10000000-ffff-ffff-ffff-000000000001" : undefined);
  const pending = useRef<number | null>(null);
  const ready = !sending && !secondsRemaining && siteKey && captchaToken && isResendableEmail(email.trim());

  useEffect(() => () => {
    if (pending.current !== null) window.clearTimeout(pending.current);
    pending.current = null;
  }, []);

  useEffect(() => {
    if (!coolingDown) return;
    const until = Date.now() + EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS * 1000;
    const timer = window.setInterval(() => {
      setSecondsRemaining(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [coolingDown]);

  async function resendConfirmation(event: React.FormEvent) {
    event.preventDefault();
    if (!ready || !captchaToken || pending.current !== null) return;
    setSending(true);
    setCaptchaToken(null);
    setStatus("Requesting a verification link…");

    // The provider may still process an unanswered request. Ignore its late
    // response and require another explicit choice after the cooldown.
    function settle(message: string) {
      if (pending.current !== timer) return;
      window.clearTimeout(timer);
      pending.current = null;
      setSending(false);
      setSecondsRemaining(EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS);
      setStatus(message);
    }
    const timer = window.setTimeout(() => {
      settle("We couldn’t confirm the request. Check your inbox and spam folder before trying again.");
    }, 120_000);
    pending.current = timer;
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: {
          captchaToken,
          emailRedirectTo: withInviteReturn(buildEmailVerificationCallbackUrl(window.location.origin), invited),
        },
      });
      if (pending.current !== timer) return;
      if (!error) setEmail("");
      settle(error ? EMAIL_VERIFICATION_RESEND_ERROR_MESSAGE
        : "If your address needs verification, check your inbox and spam folder for a new link.");
    } catch {
      settle(EMAIL_VERIFICATION_RESEND_ERROR_MESSAGE);
    }
  }

  return (
    <CanonicalAuthShell eyebrow="Confirm your account" title="Check your inbox." description="Use the link in your email to confirm your account.">
      <section style={{ overflowWrap: "anywhere" }}>
        <p style={eyebrow}>Confirm your email</p>
        <h2 style={{ ...title, fontSize: "clamp(32px,5vw,58px)" }}>
          {invalid ? "Link unavailable" : requesting ? "Request a new link" : "Find your link"}
        </h2>
        <p style={lead}>
          Open the latest verification link sent to your signup email. If you can’t find it, check your spam folder or request a new link.
        </p>

        {pathway && <div style={selectedCard}>
          <div style={smallEyebrowDark}>Selected pathway</div>
          <h2 style={pathwayTitle}>{pathway.label}</h2>
          <p style={cardText}>{pathway.full}</p>
          <p style={nextStep}>{pathway.nextStep}</p>
        </div>}

        {requesting ? <form onSubmit={resendConfirmation} style={{ marginTop: 24 }}>
          <label style={{ fontWeight: 800 }}>
            Signup email
            <input type="email" autoComplete="email" required maxLength={254}
              disabled={sending || secondsRemaining > 0} value={email}
              onChange={event => setEmail(event.target.value)}
              style={{ display: "block", width: "100%", minWidth: 0, boxSizing: "border-box", margin: "10px 0 16px",
                padding: 12, fontSize: 16, color: "#0F172A", background: "white", borderRadius: 10 }} />
          </label>
          {!siteKey ? <p style={helperText}>The security check is unavailable. Try again later.</p>
            : !sending && !secondsRemaining && <HCaptcha sitekey={siteKey} size="compact"
              onVerify={token => { setCaptchaToken(token); setStatus(""); }}
              onExpire={() => { setCaptchaToken(null); setStatus("The security check expired. Complete it again."); }}
              onError={() => { setCaptchaToken(null); setStatus("The security check didn’t load. Refresh this page and try again."); }} />}
          <button type="submit" disabled={!ready}
            style={{ ...primary, maxWidth: "100%", marginTop: 16, opacity: ready ? 1 : 0.7 }}>
            {sending ? "Sending…" : secondsRemaining > 0
              ? `Resend available in ${secondsRemaining}s` : "Resend verification email"}
          </button>
        </form> : <button type="button" style={primary} onClick={() => setRequesting(true)}>Request a new link</button>}
        <div style={actions}>
          <a href={withInviteReturn("/login", invited)} style={secondary}>Back to Login</a>
          <Link href="/" style={secondary}>Return Home</Link>
        </div>
        <p role="status" aria-live="polite" style={statusText}>{status}</p>
      </section>

      <section style={{...rolesPanel,padding:"34px 0 0"}}>
        <div style={smallEyebrowLight}>All Playbook pathways</div>
        <h2 style={panelTitle}>Every role supports the scholar journey.</h2>

        <div style={roleGrid}>
          {USER_PATHWAYS.map((item) => (
            <article
              key={item.role}
              style={{
                ...roleCard,
                borderColor: item.role === pathway?.role ? "#FF6C31" : "rgba(255,255,255,.16)",
                background: item.role === pathway?.role ? "rgba(255,91,31,.16)" : "rgba(255,255,255,.05)",
              }}
            >
              <strong>{item.label}</strong>
              <p>{item.short}</p>
            </article>
          ))}
        </div>
      </section>
    </CanonicalAuthShell>
  );
}

const eyebrow: React.CSSProperties = {
  marginTop: 24,
  fontFamily: "'Space Mono', monospace",
  fontSize: 11,
  fontWeight: 900,
  letterSpacing: ".18em",
  textTransform: "uppercase",
  color: "#F97316",
};

const title: React.CSSProperties = {
  fontFamily: "'Anton', sans-serif",
  fontSize: "clamp(54px,8vw,96px)",
  lineHeight: .9,
  textTransform: "uppercase",
  margin: "10px 0 18px",
};

const lead: React.CSSProperties = {
  fontSize: 22,
  lineHeight: 1.5,
  color: "#C7D5E5",
  maxWidth: 720,
};

const selectedCard: React.CSSProperties = {
  marginTop: 26,
  background: "rgba(255,255,255,.08)",
  border: "1px solid rgba(255,255,255,.12)",
  borderRadius: 24,
  padding: 24,
  maxWidth: 720,
};

const smallEyebrowBase: React.CSSProperties = {
  fontFamily: "'Space Mono', monospace",
  fontSize: 10,
  fontWeight: 900,
  letterSpacing: ".16em",
  textTransform: "uppercase",
  marginBottom: 10,
};

const smallEyebrowDark: React.CSSProperties = {
  ...smallEyebrowBase,
  color: "#FB923C",
};

const smallEyebrowLight: React.CSSProperties = {
  ...smallEyebrowBase,
  color: "#FF8A50",
};

const pathwayTitle: React.CSSProperties = {
  fontSize: 30,
  margin: "0 0 10px",
};

const cardText: React.CSSProperties = {
  color: "rgba(248,247,244,.72)",
  lineHeight: 1.6,
  fontSize: 16,
};

const nextStep: React.CSSProperties = {
  color: "#F8F7F4",
  fontWeight: 900,
  lineHeight: 1.5,
};

const actions: React.CSSProperties = {
  display: "flex",
  gap: 12,
  flexWrap: "wrap",
  marginTop: 26,
};

const primary: React.CSSProperties = {
  background: "#C2410C",
  color: "#fff",
  padding: "15px 22px",
  borderRadius: 999,
  textDecoration: "none",
  fontWeight: 950,
  border: 0,
  cursor: "pointer",
};

const helperText: React.CSSProperties = {
  color: "rgba(248,247,244,.72)",
  lineHeight: 1.5,
  margin: "16px 0 0",
};

const statusText: React.CSSProperties = {
  color: "#FDBA74",
  fontWeight: 800,
  lineHeight: 1.5,
  minHeight: 24,
  margin: "16px 0 0",
};

const secondary: React.CSSProperties = {
  background: "#FFFFFF",
  color: "#0F172A",
  padding: "15px 22px",
  borderRadius: 999,
  textDecoration: "none",
  fontWeight: 950,
};

const rolesPanel: React.CSSProperties = {
  padding: "clamp(34px,6vw,76px)",
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
};

const panelTitle: React.CSSProperties = {
  fontSize: "clamp(34px,5vw,58px)",
  lineHeight: 1,
  margin: "0 0 24px",
};

const roleGrid: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit,minmax(min(180px,100%),1fr))",
  gap: 12,
};

const roleCard: React.CSSProperties = {
  border: "1.5px solid rgba(255,255,255,.16)",
  borderRadius: 18,
  padding: 16,
  background: "rgba(255,255,255,.05)",
  color: "#D9E4F0",
  lineHeight: 1.45,
};
