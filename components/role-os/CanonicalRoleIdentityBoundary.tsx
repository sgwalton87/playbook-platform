"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import { supabase } from "@/lib/supabaseClient";
import {
  getRoleDestination,
  requirePlaybookRole,
  type PlaybookRole,
} from "@/lib/roles/registry";

/** UI boundary only: backend authorization and RLS must separately enforce ownership. */
export default function CanonicalRoleIdentityBoundary({
  role, children,
}: { role: PlaybookRole; children: React.ReactNode }) {
  return <RoleSession key={role} role={role}>{children}</RoleSession>;
}

function RoleSession({role, children}: {role:PlaybookRole; children:React.ReactNode}) {
  const router = useRouter();
  const [account, setAccount] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let live = true;
    let generation = 0;
    let viewer: string | undefined;
    let suspended = false;
    let timer: ReturnType<typeof setTimeout>;
    function lock() {
      generation++;
      clearTimeout(timer);
      setAccount("");
      setError("");
    }
    async function check(expected?: string) {
      const ticket = ++generation;
      const current = () => live && !suspended && ticket === generation;
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (!current()) return;
        if (authError || !auth.user) {
          router.replace("/login");
          return;
        }
        if ((expected && auth.user.id !== expected) || (viewer && auth.user.id !== viewer)) {
          setError("Your account changed. Reopen your dashboard.");
          return;
        }
        viewer = auth.user.id;
        const result = await supabase.from("profiles")
          .select("id,is_active,role,profile_mode,onboarding_completed")
          .eq("id", auth.user.id).maybeSingle();
        if (!current()) return;
        const profile = result.data;
        if (result.error || !profile || profile.id !== auth.user.id ||
            profile.is_active !== true || isPlatformOperatorRole(profile.role)) {
          setError("We couldn't confirm an active account. Check your sign-in and try again.");
          return;
        }
        const actual = requirePlaybookRole(profile.profile_mode ?? profile.role);
        if (actual !== role) {
          router.replace(getRoleDestination(actual));
          return;
        }
        if (profile.onboarding_completed !== true) {
          router.replace(`/start?first=1&role=${encodeURIComponent(actual)}`);
          return;
        }
        setAccount(auth.user.id);
      } catch {
        if (current()) setError("We couldn't verify your role. Reopen your dashboard to try again.");
      }
    }
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (!live || suspended) return;
      const id = session?.user.id;
      if (event === "INITIAL_SESSION" && !viewer) {
        viewer = id;
        return;
      }
      if (event !== "SIGNED_OUT" && id && id === viewer && event !== "USER_UPDATED") return;
      lock();
      viewer = id;
      if (event === "SIGNED_OUT" || !id) {
        router.replace("/login");
        return;
      }
      // Defer the next Supabase call until the auth listener releases its lock.
      timer = setTimeout(() => void check(id), 0);
    });
    function hide() {
      suspended = true;
      lock();
    }
    function restore(event: PageTransitionEvent) {
      if (!event.persisted) return;
      lock();
      suspended = false;
      viewer = undefined;
      void check();
    }
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    void check();
    return () => {
      live = false;
      clearTimeout(timer);
      subscription.unsubscribe();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, [role, router]);

  if (error) return <main role="alert" style={{ padding: 32 }}>{error}</main>;
  if (!account) return <main style={{ padding: 32 }}>Verifying your Playbook role…</main>;
  return <>{children}</>;
}
