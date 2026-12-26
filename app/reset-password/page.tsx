"use client";

import { screenNewPassword } from "@/lib/auth/screenNewPassword";

import Link from "next/link";
import { SESSION_INACTIVITY_LIMIT_MS } from "@/lib/auth/sessionTimeout";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import PlaybookLogo from "@/components/brand/PlaybookLogo";
import {
  buildPasswordResetRedirectUrl,
  PASSWORD_RESET_LINK_ERROR,
  PASSWORD_RESET_MIN_LENGTH,
  PASSWORD_RESET_REQUEST_ERROR,
  PASSWORD_RESET_REQUEST_MESSAGE,
  PASSWORD_RESET_UPDATE_ERROR,
  validateResetPasswords,
} from "@/lib/auth";
import { supabase } from "@/lib/supabaseClient";
import HCaptcha from "@hcaptcha/react-hcaptcha";

const HCAPTCHA_DEVELOPMENT_SITE_KEY = "10000000-ffff-ffff-ffff-000000000001";
import "./reset-password.css";

type RecoveryState = "request" | "verifying" | "update" | "cleanup" | "changedAccount" | "complete";

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<main className="password-reset-page">Preparing secure recovery…</main>}>
      <ResetPasswordContent />
    </Suspense>
  );
}

function ResetPasswordContent() {
  const [state, setState] = useState<RecoveryState>("verifying");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [captchaKey, setCaptchaKey] = useState(0);
  const sitekey = process.env.NEXT_PUBLIC_HCAPTCHA_SITE_KEY || (process.env.NODE_ENV === "development" ? HCAPTCHA_DEVELOPMENT_SITE_KEY : undefined);

  // Wall time covers suspended tabs. Monotonic time covers a clock set back.
  const deadline = useRef({ wall: 0, monotonic: 0 });
  const remaining = useCallback(() => Math.min(
    deadline.current.wall - Date.now(),
    deadline.current.monotonic - performance.now(),
  ), []);
  const draftGeneration = useRef(0);
  const recoveryForm = useRef<HTMLFormElement>(null);
  const writing = useRef(false);
  const cleaning = useRef(false);
  const [expired, setExpired] = useState(false);
  const cleanupUser = useRef<string | null>(null);
  const sending = useRef(false);
  const linkRequest = useRef<number | null>(null);
  useEffect(() => () => {
    if (linkRequest.current !== null) window.clearTimeout(linkRequest.current);
    linkRequest.current = null;
  }, []);
  const recoveryUser = useRef<string | null>(null);

  function invalidateRecovery(message = PASSWORD_RESET_LINK_ERROR) {
    recoveryUser.current = null;
    setPassword("");
    setConfirmation("");
    setStatus(message);
    setState("request");
  }

  async function requestReset(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    if (!sitekey || !captchaToken) {
      setStatus("Complete the security check before requesting a reset link.");
      return;
    }
    sending.current = true;
    setLoading(true);
    setStatus("");

    // Only the active link request may unlock its form. A provider timeout
    // cannot establish whether delivery occurred. Never resend automatically.
    function settle(message: string) {
      if (linkRequest.current !== timer) return;
      window.clearTimeout(timer);
      linkRequest.current = null;
      setStatus(message);
      // The provider may have consumed the challenge before a connection failed.
      setCaptchaToken(null);
      setCaptchaKey(k => k + 1);
      sending.current = false;
      setLoading(false);
    }
    const timer = window.setTimeout(() => {
      settle("We couldn’t confirm the request. Check your inbox and spam folder before requesting another link. Open the newest link in this browser.");
    }, 120_000);
    linkRequest.current = timer;
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: buildPasswordResetRedirectUrl(window.location.origin),
        captchaToken,
      });
      settle(error ? PASSWORD_RESET_REQUEST_ERROR : PASSWORD_RESET_REQUEST_MESSAGE);
    } catch {
      settle(PASSWORD_RESET_REQUEST_ERROR);
    }
  }

  const finishRecovery = useCallback(async (timedOut: boolean) => {
    if (!cleanupUser.current || cleaning.current) return;
    cleaning.current = true;
    setLoading(true);
    setStatus("");
    try {
      // Check local identity again before a retry. Never replay the password write.
      async function readOwner() {
        const { data, error } = await supabase.auth.getSession();
        if (error || data?.session === undefined) throw new Error("Session lookup failed.");
        if (data.session === null) return null;
        const id = data.session.user?.id;
        if (!id) throw new Error("Missing session owner.");
        return id;
      }
      const owner = cleanupUser.current;
      let current = await readOwner();
      if (current === owner) {
        const result = await supabase.auth.signOut({ scope: "local" });
        if (result.error) throw result.error;
        // A successful request alone cannot establish that this browser is clear.
        current = await readOwner();
        if (current === owner) throw new Error("Session remains open.");
      }
      if (current !== null) {
        cleanupUser.current = null;
        setState("changedAccount");
        return;
      }
      cleanupUser.current = null;
      if (timedOut) {
        setStatus("Your recovery session expired. Request a fresh link to reset your password.");
        setState("request");
      } else {
        setState("complete");
      }
    } catch {
      setStatus((timedOut ? "Your recovery session expired, but " : "Your password changed, but ") +
        "we couldn’t confirm sign-out. Keep this device with you and retry when connected.");
    } finally {
      cleaning.current = false;
      setLoading(false);
    }
  }, []);

  const expireIfDue = useCallback(() => {
    if (!recoveryUser.current) return true;
    if (remaining() > 0) return false;
    setPassword("");
    setConfirmation("");
    // An already submitted Auth write cannot be cancelled. Resolve its outcome
    // before deciding whether cleanup should report a password change.
    if (writing.current) return true;
    cleanupUser.current = recoveryUser.current;
    recoveryUser.current = null;
    setExpired(true);
    setState("cleanup");
    void finishRecovery(true);
    return true;
  }, [finishRecovery, remaining]);

  useEffect(() => {
    let active = true;
    let exchangedUser: string | undefined;
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "PASSWORD_RECOVERY") exchangedUser = session?.user.id;
      if (event === "SIGNED_OUT" || (event === "SIGNED_IN" && session?.user.id !== recoveryUser.current)) {
        exchangedUser = undefined;
        if (recoveryUser.current) invalidateRecovery();
      }
    });

    async function establishRecoverySession() {
      if (!active) return;
      // Read once after mount. Subscribing to useSearchParams here would cancel
      // the exchange when Next synchronizes the cleaned history entry.
      const { pathname, search, hash: fragment } = window.location;
      if (!search && !fragment) {
        setState("request");
        return;
      }
      deadline.current = {
        wall: Date.now() + SESSION_INACTIVITY_LIMIT_MS,
        monotonic: performance.now() + SESSION_INACTIVITY_LIMIT_MS,
      };
      const params = new URLSearchParams(search);
      try {
        window.history.replaceState(null, "", pathname);
      } catch {
        // Leave the credential-bearing entry before showing a new challenge.
        window.location.replace(pathname);
        return;
      }
      const fragmentParams = new URLSearchParams(fragment.slice(1));
      const invalidFragment = ["access_token", "refresh_token", "code", "token_hash", "error", "error_code", "error_description", "type"]
        .some(key => fragmentParams.has(key));
      const hash = params.get("token_hash");
      const code = params.get("code");
      if (invalidFragment || params.has("error") || params.has("error_code") || params.has("error_description") ||
          params.has("access_token") || params.has("refresh_token") ||
          params.getAll("type").length > 1 ||
          params.getAll("code").length + params.getAll("token_hash").length !== 1 ||
          (params.has("type") && params.get("type") !== "recovery") || (!hash && !code)) {
        invalidateRecovery();
        return;
      }
      // The emailed PKCE code cannot establish a session in a different browser.
      // Let the SDK handle the exchange. Never substitute an existing sign-in.
      const retryHere = "This browser couldn’t verify the link. Request a fresh link here and open it in this same browser on this device.";
      const result = hash
        ? await supabase.auth.verifyOtp({ token_hash: hash, type: "recovery" })
        : await supabase.auth.exchangeCodeForSession(code!).catch(() => null);
      if (!active) return;
      if (!result || (code && result.error)) {
        invalidateRecovery(retryHere);
        return;
      }
      const id = result.data.session?.user.id;
      if (result.error || !id || (!hash && exchangedUser !== id)) {
        invalidateRecovery();
        return;
      }
      recoveryUser.current = id;
      if (expireIfDue()) return;
      setStatus("");
      setState("update");
    }

    // A development effect replay must not consume the one-time code twice.
    queueMicrotask(() => void establishRecoverySession().catch(() => {
      if (active) invalidateRecovery();
    }));
    return () => {
      active = false;
      recoveryUser.current = null;
      listener.subscription.unsubscribe();
    };
  }, [expireIfDue]);

  useEffect(() => {
    if (state !== "update") return;
    const check = () => { expireIfDue(); };
    const clearDraft = () => {
      // A cached page may freeze before React commits its next render.
      draftGeneration.current++;
      recoveryForm.current?.querySelectorAll<HTMLInputElement>('input[type="password"]')
        .forEach(input => { input.value = ""; });
      setPassword("");
      setConfirmation("");
    };
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) clearDraft();
      check();
    };
    const timer = window.setTimeout(check, Math.max(0, Math.ceil(remaining())));
    window.addEventListener("pagehide", clearDraft);
    window.addEventListener("pageshow", restore);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", clearDraft);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [state, expireIfDue, remaining]);

  async function updatePassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setStatus("");
    if (sending.current || expireIfDue()) return;
    const generation = draftGeneration.current;
    const validationError = validateResetPasswords(password, confirmation);
    if (validationError) {
      setStatus(validationError);
      return;
    }

    sending.current = true;
    setLoading(true);
    try {
      const screeningError = await screenNewPassword(password);
      if (generation !== draftGeneration.current || expireIfDue()) return;
      if (screeningError) {
        setStatus(screeningError);
        return;
      }
      const identity = await supabase.auth.getUser();
      if (generation !== draftGeneration.current || expireIfDue()) return;
      if (identity.error || !recoveryUser.current || identity.data.user?.id !== recoveryUser.current) {
        invalidateRecovery();
        return;
      }
      const verifiedUser = recoveryUser.current;
      writing.current = true;
      const { error } = await supabase.auth.updateUser({ password });
      if (error) {
        setStatus(PASSWORD_RESET_UPDATE_ERROR);
        return;
      }

      recoveryUser.current = null;
      cleanupUser.current = verifiedUser;
      setPassword("");
      setConfirmation("");
      setState("cleanup");
    } catch {
      if (recoveryUser.current) setStatus(PASSWORD_RESET_UPDATE_ERROR);
      return;
    } finally {
      writing.current = false;
      sending.current = false;
      if (recoveryUser.current) expireIfDue();
      if (!cleaning.current) setLoading(false);
    }
    await finishRecovery(false);
  }

  return (
    <main className="password-reset-page" data-design-canon="PGDS-001">
      <section className="password-reset-card" aria-labelledby="password-reset-title">
        <aside className="password-reset-brand">
          <PlaybookLogo size={132} priority />
          <p className="password-reset-eyebrow">Account recovery</p>
          <h1 id="password-reset-title">
            {state === "complete" ? "Your next play is ready." : "Get back in your Playbook."}
          </h1>
          <p>
            Reset access securely without changing your role, Scholar Record, or progress.
          </p>
        </aside>

        <div className="password-reset-content">
          {state === "verifying" && (
            <div role="status" aria-live="polite" className="password-reset-state">
              <span className="password-reset-spinner" aria-hidden="true" />
              <h2>Verifying your reset link</h2>
              <p>This should only take a moment.</p>
            </div>
          )}

          {state === "request" && (
            <form onSubmit={requestReset} className="password-reset-form">
              <div>
                <p className="password-reset-label">Forgot your password?</p>
                <h2>Request a secure reset link</h2>
                <p>Request the link in the browser where you’ll set your password. If your mail app opens a different browser, return here and open the newest link in this browser.</p>
              </div>
              <label>
                Email
                <input
                  name="email"
                  disabled={loading}
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@example.com"
                />
              </label>
              <div aria-label="Security check">
                {sitekey ? <HCaptcha key={captchaKey} sitekey={sitekey} onVerify={setCaptchaToken} onExpire={() => {
                  setCaptchaToken(null);
                  setStatus("The security check expired. Complete it again to continue.");
                }} onError={() => {
                  setCaptchaToken(null);
                  setStatus("The security check couldn’t load. Reload the check to try again.");
                }} /> : <p role="alert">Security check unavailable.</p>}
              </div>
              {sitekey && !loading && !captchaToken && status && <button type="button" onClick={()=>{
                setStatus("");
                setCaptchaKey(k=>k+1);
              }}>Reload security check</button>}
              {status && <div className="password-reset-notice" role="status" aria-live="polite">{status}</div>}
              <button type="submit" disabled={loading || !sitekey || !captchaToken} aria-busy={loading}>
                {loading ? "Sending…" : "Send reset link"}
              </button>
              <Link href="/login">Return to login</Link>
            </form>
          )}

          {state === "update" && (
            <form ref={recoveryForm} onSubmit={updatePassword} className="password-reset-form">
              <div>
                <p className="password-reset-label">Secure link verified</p>
                <h2>Create a new password</h2>
                <p>For your security, complete this step within five minutes of opening the link.</p>
                <p id="password-rules">Use at least {PASSWORD_RESET_MIN_LENGTH} characters and a password you do not use elsewhere.</p>
              </div>
              <label>
                New password
                <input
                  name="password"
                  type="password"
                  disabled={loading}
                  autoComplete="new-password"
                  minLength={PASSWORD_RESET_MIN_LENGTH}
                  required
                  aria-describedby="password-rules"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <label>
                Confirm new password
                <input
                  name="password-confirmation"
                  type="password"
                  disabled={loading}
                  autoComplete="new-password"
                  minLength={PASSWORD_RESET_MIN_LENGTH}
                  required
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                />
              </label>
              {status && <div className="password-reset-notice password-reset-error" role="alert" aria-live="assertive">{status}</div>}
              <button type="submit" disabled={loading} aria-busy={loading}>
                {loading ? "Updating…" : "Update password"}
              </button>
            </form>
          )}

          {state === "cleanup" && (
            <div className="password-reset-state">
              {status ? (
                <>
                  <p role="alert">{status}</p>
                  <button type="button" disabled={loading} onClick={() => void finishRecovery(expired)}>Retry sign-out</button>
                </>
              ) : <p role="status">{expired ? "Recovery session expired. Signing out…" : "Password changed. Signing out…"}</p>}
            </div>
          )}

          {state === "changedAccount" && (
            <p role="alert">{expired ? "Recovery session expired." : "Your password changed."} A different account is now signed in on this browser. Check that account before leaving this device.</p>
          )}

          {state === "complete" && (
            <div className="password-reset-state" role="status" aria-live="polite">
              <p className="password-reset-label">Password updated</p>
              <h2>Your account is secure</h2>
              <p>Log in with your new password to continue to your authority-scoped Playbook experience.</p>
              <Link className="password-reset-primary-link" href="/login">Continue to login</Link>
            </div>
          )}
        </div>
      </section>
    </main>
  );
}
