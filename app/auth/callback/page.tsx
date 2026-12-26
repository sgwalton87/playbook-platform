"use client";

import { afterInviteAuth, wantsInvitationInbox, withInviteReturn } from "@/lib/invite-auth";
import { startSignedInActivity } from "@/lib/auth/sessionTimeout";
import { isBackOfficeProfile } from "@/lib/auth/login";
import { Suspense, useEffect, useRef } from "react";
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
      if (input.kind !== "existing") {
        const result = input.kind === "email"
          ? await supabase.auth.verifyOtp({ token_hash: input.hash, type: input.type })
          : input.kind === "code"
            ? await supabase.auth.exchangeCodeForSession(input.code)
            : await supabase.auth.setSession({ access_token: input.access, refresh_token: input.refresh });
        signedInUserId = result.data.session?.user.id;
        if (result.error || !signedInUserId) {
          window.location.replace(withInviteReturn(failure, invited));
          return;
        }
      }

      const { data, error } = await supabase.auth.getUser();
      // A different tab may have switched accounts during the exchange.
      // Do not route, initialize a profile, or sign out the other account.
      if (error || !data.user || (signedInUserId && signedInUserId !== data.user.id)) {
        window.location.replace(withInviteReturn(failure, invited));
        return;
      }
      if (!hasVerifiedEmail(data.user)) {
        await supabase.auth.signOut();
        window.location.replace(withInviteReturn(failure, invited));
        return;
      }
      if (signedInUserId) startSignedInActivity();

      const { data: existing, error: profileReadError } = await supabase
        .from("profiles")
        .select("id,onboarding_completed,profile_mode,role,is_admin,is_active")
        .eq("id", data.user.id)
        .maybeSingle();

      if (profileReadError) {
        console.error("Auth profile lookup failed.");
        window.location.replace(withInviteReturn("/login?error=profile_unavailable", invited));
        return;
      }

      if (isBackOfficeProfile(existing)) {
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

        role = resolveAuthCallbackRole({
          // Durable profile identity always outranks mutable auth metadata.
          existingProfileMode: existing?.profile_mode,
          existingProfileRole: existing?.role,
          verifiedSignupRole,
          googleRequestedRole,
          metadataProfileMode: data.user.user_metadata?.profile_mode,
          metadataRole: data.user.user_metadata?.role,
          metadataRequestedRole: data.user.user_metadata?.requested_role,
        });
      } catch {
        console.error("Auth callback role resolution failed closed.");
        await supabase.auth.signOut();

        // A returning Google user with no durable Playbook profile must choose a
        // role before an account can be created. Never substitute Scholar.
        window.location.replace(withInviteReturn("/login?mode=signup&reason=role-required", invited));
        return;
      }

      // Durable identity creation/confirmation is authority-bearing. The client
      // may request the verified signup role, but only the governed RPC may
      // create the profile or confirm that it matches existing durable identity.
      const { error: profileWriteError } = await supabase.rpc(
        "initialize_playbook_profile",
        { desired_role: role }
      );

      if (profileWriteError) {
        console.error("Auth profile persistence failed.");
        await supabase.auth.signOut();
        window.location.replace(withInviteReturn("/login?error=profile_unavailable", invited));
        return;
      }

      if (existing?.onboarding_completed) {
        window.location.replace(afterInviteAuth(getRoleDestination(role), invited, existing));
      } else {
        window.location.replace(afterInviteAuth(getCanonicalOnboardingRoute(role), invited, existing));
      }
    }

    void finishAuth().catch(() => {
      // Leave the credential-bearing entry even if history replacement failed.
      window.location.replace("/login?error=auth_callback");
    });
  }, [params]);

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
