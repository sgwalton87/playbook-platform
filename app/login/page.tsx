"use client";

import { afterInviteAuth, wantsInvitationInbox, withInviteReturn } from "@/lib/invite-auth";
import { PUBLIC_ONBOARDING_ROLES } from "@/lib/roles/registry";
import { screenNewPassword } from "@/lib/auth/screenNewPassword";

import Image from "next/image";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import PlaybookLogo from "@/components/brand/PlaybookLogo";
import { supabase } from "@/lib/supabaseClient";
import {
  buildSignupMetadata,
  buildGoogleCallbackUrl,
  GOOGLE_LOGIN_ERROR_MESSAGE,
  getSignupErrorMessage,
  SIGNUP_PASSWORD_MIN_LENGTH,
  USER_PATHWAYS,
} from "@/lib/auth";
import { PLAYBOOK_HERO_VISUALS } from "@/lib/brand-story";
import { getLoginDestination, getLoginErrorMessage, type LoginProfile } from "@/lib/auth/login";
import { getRememberMePreference, setRememberMePreference } from "@/lib/auth/rememberMe";
import { SESSION_TIMEOUT_MESSAGE, startSignedInActivity } from "@/lib/auth/sessionTimeout";
import HCaptcha from "@hcaptcha/react-hcaptcha";
import "./login.css";

const HCAPTCHA_DEVELOPMENT_SITE_KEY = "10000000-ffff-ffff-ffff-000000000001";

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="playbook-auth-loading">Preparing your Playbook…</div>}>
      <LoginEntry />
    </Suspense>
  );
}

function LoginEntry() {
  const params = useSearchParams();
  const initialMode = params.get("mode") === "signup" ? "signup" : "login";
  const requested = params.getAll("role");
  const choice = initialMode === "signup" && requested.length === 1
    ? PUBLIC_ONBOARDING_ROLES.find(role => role === requested[0]) : undefined;
  return <LoginContent key={JSON.stringify([initialMode, requested, wantsInvitationInbox(params)])} initialMode={initialMode} initialRole={choice ?? ""} />;
}

function LoginContent({ initialMode, initialRole }: { initialMode: "login" | "signup"; initialRole: string }) {
  const router = useRouter();
  const params = useSearchParams();

  const [mode, setMode] = useState<"login" | "signup">(initialMode);
  const [email, setEmail] = useState("");
  const [rememberMe, setRememberMe] = useState(false);
  const [password, setPassword] = useState("");
  const [role, setRole] = useState(initialRole);
  const [status, setStatus] = useState(() => {
    if (params.get("reason") === "session-timeout") return SESSION_TIMEOUT_MESSAGE;
    if (params.get("error") === "profile_unavailable") return "We couldn’t confirm your profile access. Check your account before trying again.";
    if (params.get("error") === "session_unconfirmed") return "We couldn’t confirm sign-out. Keep this device with you and check the signed-in account.";
    return params.get("error") ? GOOGLE_LOGIN_ERROR_MESSAGE : "";
  });
  const [loading, setLoading] = useState(false);
  const [interrupted, setInterrupted] = useState(false);
  const currentAttempt = useRef(true);
  useEffect(() => {
    currentAttempt.current = true;
    return () => { currentAttempt.current = false; };
  }, []);
  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => {
      currentAttempt.current = false;
      setPassword("");
      setInterrupted(true);
    }, 30_000);
    return () => clearTimeout(timer);
  }, [loading]);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);

  const invited = wantsInvitationInbox(params);
  const isSignup = mode === "signup";
  const captchaSiteKey = process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY
    || (process.env.NODE_ENV === "development" ? HCAPTCHA_DEVELOPMENT_SITE_KEY : undefined);
  const captchaReady = Boolean(captchaSiteKey && captchaToken);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) setRememberMe(getRememberMePreference());
    });
    return () => {
      active = false;
    };
  }, []);

  const copy = useMemo(
    () =>
      isSignup
        ? {
            title: "Choose your path.",
            body: "Create your Playbook account and enter the pathway that matches how you support the scholar journey.",
            button: "Create Account",
          }
        : {
            title: "Run your Playbook.",
            body: "Log in to continue your journey, check progress, connect with support, and make your next play.",
            button: "Log In",
          },
    [isSignup]
  );

  if (interrupted) return (
    <main style={page}>
      <section className="playbook-login-card" role="alert">
        <h1>We couldn’t confirm {isSignup ? "registration" : "sign-in"}</h1>
        <p>Check your connection. {isSignup
          ? "Check your inbox before trying again. Your request may already have arrived."
          : "Keep this device with you and check which account is signed in."}</p>
        <button type="button" onClick={() => window.location.reload()}>Reload to retry</button>
      </section>
    </main>
  );

  function needsPathway() {
    if (!isSignup || PUBLIC_ONBOARDING_ROLES.some(item => item === role)) return false;
    setStatus("Choose your pathway before creating an account.");
    return true;
  }

  async function signInWithGoogle() {
    if (loading || needsPathway()) return;
    setStatus("");
    setLoading(true);

    try {
      if (!isSignup) setRememberMePreference(rememberMe);
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: withInviteReturn(buildGoogleCallbackUrl(window.location.origin, isSignup ? role : null, mode), invited),
        },
      });

      if (error) {
        setStatus(GOOGLE_LOGIN_ERROR_MESSAGE);
      }
    } catch {
      setStatus(GOOGLE_LOGIN_ERROR_MESSAGE);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading || needsPathway()) return;
    setStatus("");

    if (!captchaReady) {
      setStatus(
        captchaSiteKey
          ? "Complete the security check before continuing."
          : "Authentication is temporarily unavailable because the security check is not configured."
      );
      return;
    }

    setLoading(true);

    try {
      if (isSignup) {
        const screeningError = await screenNewPassword(password);
        if (!currentAttempt.current) return;
        if (screeningError) {
          setStatus(screeningError);
          return;
        }
        const origin = window.location.origin;

        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            emailRedirectTo: withInviteReturn(`${origin}/auth/callback`, invited),
            captchaToken: captchaToken || undefined,
            data: buildSignupMetadata(role),
          },
        });

        if (error) {
          setCaptchaToken(null);
          setCaptchaKey((current) => current + 1);
          setStatus(getSignupErrorMessage());
          return;
        }

        if (!currentAttempt.current) return;
        // Keep the signup address out of browser history, referrers and request logs.
        const query = new URLSearchParams({ role });

        router.push(withInviteReturn(`/check-email?${query.toString()}`, invited));
        return;
      }

      setRememberMePreference(rememberMe);

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password,
        options: { captchaToken: captchaToken || undefined },
      });

      if (!currentAttempt.current) return;
      if (error || !data.user || !data.session) {
        setCaptchaToken(null);
        setCaptchaKey((current) => current + 1);
        setStatus(getLoginErrorMessage());
        return;
      }

      let destination: string;
      let profile: LoginProfile | null;
      try {
        const result = await supabase
          .from("profiles")
          .select("id,onboarding_completed,profile_mode,role,is_admin,is_active")
          .eq("id", data.user.id)
          .maybeSingle<LoginProfile & {id: string}>();
        if (!currentAttempt.current) return;
        if (result.error) throw result.error;
        if (result.data && result.data.id !== data.user.id) throw new Error("Profile mismatch");
        profile = result.data;
        const current = await supabase.auth.getSession();
        if (!currentAttempt.current) return;
        if (current.error || current.data.session?.user.id !== data.user.id ||
            !data.session.access_token || current.data.session.access_token !== data.session.access_token) {
          throw new Error("Session changed");
        }
        const metadata = data.user.user_metadata;
        destination = getLoginDestination(profile, metadata?.profile_mode || metadata?.role || metadata?.requested_role);
      } catch {
        setPassword("");
        setCaptchaToken(null);
        setCaptchaKey((current) => current + 1);
        // The profile request may have outlived the session that initiated it.
        try {
          const current = await supabase.auth.getSession();
          if (!currentAttempt.current) return;
          if (current.error) throw current.error;
          const session = current.data.session;
          if (session) {
            if (session.user.id !== data.user.id || session.access_token !== data.session.access_token) {
              setStatus("Your browser session changed. Check the signed-in account before continuing.");
              return;
            }
            const cleanup = await supabase.auth.signOut({ scope: "local" });
            if (cleanup.error) throw cleanup.error;
          }
          setStatus("Your account was verified, but Playbook could not load your access profile. Please try again.");
        } catch {
          setStatus("Playbook could not load your access profile or confirm sign-out. Keep this device with you and sign out once connected.");
        }
        return;
      }

      startSignedInActivity();
      router.replace(afterInviteAuth(destination, invited, profile));
    } catch {
      // Network failures and unexpected auth/profile exceptions must not leave
      // a constituent on an indefinitely spinning login or signup form.
      setCaptchaToken(null);
      setCaptchaKey((current) => current + 1);
      setStatus(isSignup
        ? "Playbook could not complete your registration. Please try again."
        : "Playbook could not complete your login. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main style={page} data-visual-canon="PGDS-001" data-auth-surface={isSignup ? "signup" : "login"}>
      <section className="playbook-login-card" aria-labelledby="playbook-auth-title">
        <div className="playbook-login-brand">
          <Image unoptimized width={1200} height={800}
            src={isSignup ? PLAYBOOK_HERO_VISUALS.signup.image : PLAYBOOK_HERO_VISUALS.login.image}
            alt={isSignup ? PLAYBOOK_HERO_VISUALS.signup.alt : PLAYBOOK_HERO_VISUALS.login.alt}
            style={brandImage}
          />
          <div style={brandOverlay} />
          <div className="playbook-login-brand-content">
            <PlaybookLogo size={82} priority />
            <p style={eyebrow}>The Playbook</p>
            <h1 id="playbook-auth-title" className="playbook-login-title">{copy.title}</h1>
            <p style={body}>{copy.body}</p>
            {invited && <p style={body}>Use the invited account. You can review pending invitations after sign-in and any required setup.</p>}
          </div>
        </div>

        <form onSubmit={handleSubmit} style={form}>
          <div>
            <p style={formEyebrow}>
              {isSignup ? "Create account" : "Welcome back"}
            </p>
            <h2 style={formTitle}>{isSignup ? "Sign up" : "Log in"}</h2>
          </div>

          {isSignup && (
            <div>
              <div style={sectionLabel}>Choose your pathway</div>
              <div style={roleGrid}>
                {USER_PATHWAYS.map((option) => {
                  const active = role === option.role;

                  return (
                    <button
                      key={option.role}
                      type="button"
                      aria-pressed={active}
                      disabled={loading}
                      onClick={() => { setRole(option.role); setStatus(""); }}
                      style={{
                        ...roleCard,
                        borderColor: active ? "#FF6C31" : "rgba(255,255,255,.18)",
                        background: active ? "rgba(255,91,31,.18)" : "rgba(255,255,255,.05)",
                      }}
                    >
                      <strong style={{ color: active ? "#FF8A50" : "#FFFFFF" }}>
                        {option.label}
                      </strong>
                      <span>{option.short}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <label style={label}>
            Email
            <input
              id="login-email"
              name="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
              style={input}
            />
          </label>

          {!isSignup && (
            <div style={rememberGroup}>
              <label style={rememberRow}>
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  aria-describedby="remember-me-help"
                />
                Remember me
              </label>
              <p id="remember-me-help" style={rememberHelp}>
                Keep this session after you close the browser. Use only on a personal device.
              </p>
            </div>
          )}

          <label style={label}>
            Password
            <input
              id="login-password"
              name="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              type="password"
              autoComplete={isSignup ? "new-password" : "current-password"}
              required
              minLength={isSignup ? SIGNUP_PASSWORD_MIN_LENGTH : 6}
              aria-describedby={isSignup ? "signup-password-help" : undefined}
              placeholder="Enter password"
              style={input}
            />
          </label>

          {isSignup && (
            <p id="signup-password-help" style={passwordHelp}>
              Use at least {SIGNUP_PASSWORD_MIN_LENGTH} characters. Never reuse a password from another account.
            </p>
          )}

          {!isSignup && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 16, justifyContent: "space-between" }}>
              <Link href="/reset-password" style={forgotPasswordLink}>Forgot your password?</Link>
              <Link href="/check-email?resend=1" style={forgotPasswordLink}>Need a new verification link?</Link>
            </div>
          )}

          {(
            <section aria-labelledby="signup-security-heading" style={captchaPanel}>
              <div>
                <h3 id="signup-security-heading" style={captchaHeading}>Security check</h3>
                <p id="signup-security-help" style={captchaHelp}>
                  Complete this check to protect your Playbook account.
                </p>
              </div>
              {captchaSiteKey ? (
                <div className="playbook-captcha-widget" aria-describedby="signup-security-help">
                  <HCaptcha
                    key={captchaKey}
                    sitekey={captchaSiteKey}
                    onVerify={(token) => {
                      setCaptchaToken(token);
                      setStatus("");
                    }}
                    onExpire={() => {
                      setCaptchaToken(null);
                      setStatus("The security check expired. Complete it again to continue.");
                    }}
                    onError={() => {
                      setCaptchaToken(null);
                      setStatus("The security check could not be completed. Please try again.");
                    }}
                  />
                </div>
              ) : (
                <p role="status" style={captchaUnavailable}>
                  Authentication is temporarily unavailable. Please try again later.
                </p>
              )}
              <p role="status" aria-live="polite" style={captchaState}>
                {captchaReady ? "Security check complete." : "Security check required."}
              </p>
            </section>
          )}

          {status && <div role="alert" aria-live="polite" style={statusBox}>{status}</div>}

          <button
            type="button"
            onClick={signInWithGoogle}
            disabled={loading}
            aria-busy={loading}
            style={googleButton}
          >
            {loading ? "Opening Google..." : "Continue with Google"}
          </button>

          <div style={divider}>or</div>

          <button
            type="submit"
            disabled={loading || !captchaReady}
            aria-busy={loading}
            aria-describedby={isSignup ? "signup-security-help" : undefined}
            style={primaryButton}
          >
            {loading ? "Working..." : copy.button}
          </button>

          <div style={switchRow}>
            <span>
              {isSignup ? "Already have an account?" : "New to The Playbook?"}
            </span>
            <button
              type="button"
              disabled={loading}
              onClick={() => { setStatus(""); setMode(isSignup ? "login" : "signup"); }}
              style={switchButton}
            >
              {isSignup ? "Log in" : "Create account"}
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}

const page: React.CSSProperties = {
  minHeight: "100vh",
  background:
    "radial-gradient(circle at 78% 16%, rgba(255,91,31,.22), transparent 30%), linear-gradient(135deg,#06172D 0%,#081D38 56%,#031023 100%)",
  display: "grid",
  placeItems: "center",
  padding: 24,
  color: "#FFFFFF",
};

const brandImage: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  objectFit: "cover",
};

const brandOverlay: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  background: "linear-gradient(180deg,rgba(15,23,42,.74),rgba(15,23,42,.94))",
};

const eyebrow: React.CSSProperties = {
  marginTop: 24,
  fontFamily: "'Space Mono', monospace",
  fontSize: 11,
  fontWeight: 900,
  letterSpacing: ".18em",
  textTransform: "uppercase",
  color: "#F97316",
};

const body: React.CSSProperties = {
  color: "rgba(248,247,244,.76)",
  fontSize: 20,
  lineHeight: 1.5,
  maxWidth: 580,
};

const form: React.CSSProperties = {
  padding: "clamp(28px,4vw,52px)",
  display: "flex",
  flexDirection: "column",
  justifyContent: "center",
  gap: 18,
  background: "rgba(4,18,39,.94)",
  color: "#FFFFFF",
};

const formEyebrow: React.CSSProperties = {
  fontFamily: "'Space Mono', monospace",
  fontSize: 11,
  fontWeight: 900,
  letterSpacing: ".16em",
  textTransform: "uppercase",
  color: "#FF9A6C",
  margin: 0,
};

const formTitle: React.CSSProperties = {
  fontSize: 38,
  margin: "6px 0 0",
};

const sectionLabel: React.CSSProperties = {
  fontFamily: "'Space Mono', monospace",
  fontSize: 10,
  fontWeight: 900,
  letterSpacing: ".14em",
  textTransform: "uppercase",
  color: "#9FB2C8",
  marginBottom: 10,
};

const roleGrid: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))",
  gap: 10,
  maxHeight: 260,
  overflowY: "auto",
  paddingRight: 4,
};

const roleCard: React.CSSProperties = {
  textAlign: "left",
  border: "1.5px solid #E2E8F0",
  borderRadius: 16,
  padding: 14,
  display: "grid",
  gap: 6,
  cursor: "pointer",
  color: "#B8C8DA",
  fontSize: 12,
  lineHeight: 1.35,
};

const label: React.CSSProperties = {
  display: "grid",
  gap: 8,
  fontWeight: 900,
};

const input: React.CSSProperties = {
  border: "1px solid rgba(255,255,255,.24)",
  borderRadius: 16,
  padding: "15px 18px",
  fontSize: 18,
  outline: "none",
  background: "rgba(255,255,255,.08)",
  color: "#FFFFFF",
};

const passwordHelp: React.CSSProperties = {
  color: "#B8C8DA",
  fontSize: 13,
  lineHeight: 1.5,
  margin: "-10px 0 0",
};

const statusBox: React.CSSProperties = {
  background: "#FFF7ED",
  color: "#9A3412",
  border: "1px solid #FED7AA",
  borderRadius: 16,
  padding: 14,
  fontWeight: 800,
};

const captchaPanel: React.CSSProperties = {
  display: "grid",
  gap: 12,
  padding: 16,
  border: "1px solid #CBD5E1",
  borderRadius: 16,
  background: "#F8FAFC",
};

const captchaHeading: React.CSSProperties = {
  margin: 0,
  fontSize: 16,
  color: "#0F172A",
};

const captchaHelp: React.CSSProperties = {
  margin: "4px 0 0",
  color: "#475569",
  fontSize: 13,
  lineHeight: 1.5,
};

const captchaState: React.CSSProperties = {
  margin: 0,
  color: "#475569",
  fontSize: 13,
  fontWeight: 800,
};

const captchaUnavailable: React.CSSProperties = {
  margin: 0,
  color: "#9A3412",
  fontSize: 13,
  fontWeight: 800,
};

const primaryButton: React.CSSProperties = {
  border: "none",
  borderRadius: 999,
  background: "#C2410C",
  color: "#FFFFFF",
  padding: "17px 24px",
  fontSize: 20,
  fontWeight: 950,
  cursor: "pointer",
};

const switchRow: React.CSSProperties = {
  display: "flex",
  justifyContent: "center",
  gap: 8,
  flexWrap: "wrap",
  color: "#B8C8DA",
  fontWeight: 800,
};

const switchButton: React.CSSProperties = {
  border: "none",
  background: "transparent",
  color: "#FF9A6C",
  fontWeight: 950,
  cursor: "pointer",
};

const forgotPasswordLink: React.CSSProperties = {
  alignSelf: "flex-end",
  color: "#FF9A6C",
  fontWeight: 900,
  textDecoration: "underline",
  textUnderlineOffset: 3,
};


const rememberRow: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  fontWeight: 800,
  color: "#B8C8DA",
};

const rememberGroup: React.CSSProperties = {
  display: "grid",
  gap: 4,
};

const rememberHelp: React.CSSProperties = {
  margin: "0 0 0 24px",
  color: "#64748B",
  fontSize: 12,
  lineHeight: 1.45,
};


const googleButton: React.CSSProperties = {
  border: "1px solid rgba(255,255,255,.28)",
  borderRadius: 999,
  background: "rgba(255,255,255,.08)",
  color: "#FFFFFF",
  padding: "16px 22px",
  fontSize: 18,
  fontWeight: 950,
  cursor: "pointer",
};

const divider: React.CSSProperties = {
  textAlign: "center",
  color: "#B8C8DA",
  fontWeight: 900,
  fontFamily: "'Space Mono', monospace",
  fontSize: 11,
  textTransform: "uppercase",
};