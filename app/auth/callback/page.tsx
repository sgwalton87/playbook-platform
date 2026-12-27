"use client";

import { afterInviteAuth, wantsInvitationInbox, withInviteReturn } from "@/lib/invite-auth";
import { startSignedInActivity } from "@/lib/auth/sessionTimeout";
import { isBackOfficeProfile, requireActivePublicPathway } from "@/lib/auth/login";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { getCanonicalOnboardingRoute } from "@/lib/onboarding";
import { resolveAuthCallbackRole } from "@/lib/auth/callbackRole";
import { getGoogleRequestedRole } from "@/lib/auth/google";
import { PKCE_CALLBACK_ERROR_MESSAGE } from "@/lib/auth/pkce";
import { parseCallbackInput } from "@/lib/auth/callbackInput";
import { hasVerifiedEmail } from "@/lib/auth/emailVerification";
import { getRoleDestination } from "@/lib/roles/registry";

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={<main style={{ padding: 40 }}>Confirming...</main>}>
      <AuthCallbackContent />
    </Suspense>
  );
}

function AuthCallbackContent() {
  const params = useSearchParams();
  const exchangeStarted = useRef(false);
  const mounted = useRef(false);
  const [interrupted, setInterrupted] = useState(false);

  // Cleaning the URL can replace search params without leaving the page.
  // Track the component lifetime independently of that update.
  useEffect(() => {
    mounted.current = true;
    // The one-time code may already have been consumed. Never replay it.
    const timer = setTimeout(() => {
      mounted.current = false;
      setInterrupted(true);
    }, 30_000);
    return () => { clearTimeout(timer); mounted.current = false; };
  }, []);

  useEffect(() => {
    if (exchangeStarted.current) return;
    exchangeStarted.current = true;

    async function finishAuth() {
      // Snapshot the query before Next synchronizes the sanitized history entry.
      const query = new URLSearchParams(params.toString());
      const invited = wantsInvitationInbox(query);
      const fragment = new URLSearchParams(window.location.hash.slice(1));
      if (window.location.search || window.location.hash) {
        window.history.replaceState(null, "", window.location.pathname);
      }

      const input = parseCallbackInput(query, fragment);
      const failure = query.has("token_hash") ? "/check-email?status=invalid" : "/login?error=auth_callback";
      if (input.kind === "invalid") {
        window.location.replace(withInviteReturn(failure, invited));
        return;
      }

      let signedInUserId: string | undefined;
      let exchangedToken: string | undefined;
      if (input.kind !== "existing") {
        const result = input.kind === "email"
          ? await supabase.auth.verifyOtp({ token_hash: input.hash, type: input.type })
          : input.kind === "code"
            ? await supabase.auth.exchangeCodeForSession(input.code)
            : await supabase.auth.setSession({ access_token: input.access, refresh_token: input.refresh });
        if (!mounted.current) return;
        signedInUserId = result.data.session?.user.id;
        exchangedToken = result.data.session?.access_token;
        if (result.error || !signedInUserId) {
          window.location.replace(withInviteReturn(failure, invited));
          return;
        }
      }

      const { data, error } = await supabase.auth.getUser();
      if (!mounted.current) return;
      // A different tab may have switched accounts during the exchange.
      // Do not route, initialize a profile, or sign out the other account.
      if (error || !data.user || (signedInUserId && signedInUserId !== data.user.id)) {
        window.location.replace(withInviteReturn(failure, invited));
        return;
      }
      async function stop(path: string) {
        if (!mounted.current) return;
        // Clean up only a session created by this exchange and still current.
        if (signedInUserId && exchangedToken) {
          try {
            const current = await supabase.auth.getSession();
            if (!mounted.current) return;
            if (current.error) throw current.error;
            const session = current.data.session;
            if (session?.user.id === signedInUserId && session.access_token === exchangedToken) {
              const cleanup = await supabase.auth.signOut({scope:"local"});
              if (cleanup.error) throw cleanup.error;
            }
          } catch {
            path = "/login?error=session_unconfirmed";
          }
        }
        if (mounted.current) window.location.replace(withInviteReturn(path, invited));
      }
      if (!hasVerifiedEmail(data.user)) return stop(failure);

      const owner = data.user.id;
      async function stillCurrent() {
        if (!mounted.current) return false;
        const current = await supabase.auth.getSession();
        if (!mounted.current) return false;
        const session = current.data.session;
        return !current.error && session?.user.id === owner &&
          (!signedInUserId || (!!exchangedToken && session.access_token === exchangedToken));
      }

      const unavailable = "/login?error=profile_unavailable";
      try {
        const { data: existing, error: profileReadError } = await supabase
          .from("profiles")
          .select("id,onboarding_completed,profile_mode,role,is_admin,is_active")
          .eq("id", data.user.id)
          .maybeSingle();

        if (!mounted.current) return;
        if (profileReadError || (existing && existing.id !== data.user.id)) return stop(unavailable);

        if (isBackOfficeProfile(existing)) {
          if (!await stillCurrent() || !mounted.current) return stop(unavailable);
          if (signedInUserId) startSignedInActivity();
          window.location.replace("/admin");
          return;
        }

        const verifiedSignupRole = input.kind === "email" && input.type === "signup"
          ? data.user.user_metadata?.profile_mode ||
            data.user.user_metadata?.role ||
            data.user.user_metadata?.requested_role
          : null;

        let role;
        try {
          const googleRequestedRole = getGoogleRequestedRole(
            query.get("provider"),
            query.get("role"),
            typeof data.user.app_metadata?.provider === "string"
              ? data.user.app_metadata.provider
              : null,
            Boolean(existing)
          );

          role = existing ? requireActivePublicPathway(existing) : resolveAuthCallbackRole({
            verifiedSignupRole,
            googleRequestedRole,
            metadataProfileMode: data.user.user_metadata?.profile_mode,
            metadataRole: data.user.user_metadata?.role,
            metadataRequestedRole: data.user.user_metadata?.requested_role,
          });
        } catch {
          if (existing) return stop(unavailable);

          // A returning Google user with no durable Playbook profile must choose a
          // role before an account can be created. Never substitute Scholar.
          return stop("/login?mode=signup&reason=role-required");
        }

        // Durable identity creation/confirmation is authority-bearing. The client
        // may request the verified signup role, but only the governed RPC may
        // create the profile or confirm that it matches existing durable identity.
        if (!await stillCurrent() || !mounted.current) return stop(unavailable);
        const { error: profileWriteError } = await supabase.rpc(
          "initialize_playbook_profile",
          { desired_role: role }
        );

        if (profileWriteError || !await stillCurrent() || !mounted.current) return stop(unavailable);
        if (signedInUserId) startSignedInActivity();
        if (existing?.onboarding_completed === true) {
          window.location.replace(afterInviteAuth(getRoleDestination(role), invited, existing));
        } else {
          window.location.replace(afterInviteAuth(getCanonicalOnboardingRoute(role), invited, existing));
        }
      } catch {
        return stop(unavailable);
      }
    }

    void finishAuth().catch(() => {
      if (!mounted.current) return;
      // Leave the credential-bearing entry even if history replacement failed.
      window.location.replace("/login?error=auth_callback");
    });
  }, [params]);

  if (interrupted) return (
    <main className="playbook-auth-loading">
      <section role="alert">
        <h1>We couldn’t confirm sign-in</h1>
        <p>Check your connection and sign in again. The link may already have been used.</p>
        <a href={withInviteReturn("/login", wantsInvitationInbox(params))}>Return to sign in</a>
      </section>
    </main>
  );

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24 }}>
      <section aria-labelledby="auth-callback-title" aria-live="polite" style={{ maxWidth: 520 }}>
        <p style={{ margin: "0 0 8px", fontWeight: 700 }}>Secure sign-in</p>
        <h1 id="auth-callback-title" style={{ margin: "0 0 12px" }}>Opening your Playbook</h1>
        <p style={{ margin: 0 }}>
          Confirming your identity with a one-time protected code. You will continue automatically.
        </p>
        <noscript>{PKCE_CALLBACK_ERROR_MESSAGE}</noscript>
      </section>
    </main>
  );
}
