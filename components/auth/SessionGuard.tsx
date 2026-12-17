"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import LearnerScreen from "./LearnerScreen";
import { VerifiedViewerContext } from "./verified-viewer";
import { logout } from "@/lib/auth/logout";
import {
  getNextSessionCheckDelay,
  getSessionTimeoutState,
  SESSION_ACTIVITY_STORAGE_KEY,
} from "@/lib/auth/sessionTimeout";

import { isPublicRoute, isPortfolioLink } from "@/lib/app-shell";

export default function SessionGuard({children}:{children:React.ReactNode}) {
  const pathname = usePathname();
  const isPublic = isPublicRoute(pathname) || pathname === "/check-email";
  useEffect(() => {
    if (isPublic && !isPortfolioLink(pathname)) localStorage.removeItem(SESSION_ACTIVITY_STORAGE_KEY);
  }, [isPublic, pathname]);
  return isPublic ? <>{children}</> : <PrivateSession pathname={pathname}>{children}</PrivateSession>;
}

function PrivateSession({children,pathname}:{children:React.ReactNode;pathname:string}) {
  const [showWarning, setShowWarning] = useState(false);
  const [identity, setIdentity] = useState<string | null | undefined>(undefined);
  const hasSession = identity === undefined ? null : identity !== null;
  const expiringRef = useRef(false);


  useEffect(() => {
    let generation = 0;
    let verified: string | undefined;
    let active = true;
    function verify(expected?: string) {
      const ticket = ++generation;
      verified = undefined;
      setIdentity(undefined);
      // Run outside the auth callback lock. Never mount private content from a cached session alone.
      queueMicrotask(async () => {
        if (!active || generation !== ticket) return;
        try {
          const {data,error} = await supabase.auth.getUser();
          if (!active || generation !== ticket) return;
          const id = data.user?.id;
          if (!error && id && (!expected || expected === id)) verified = id;
        } catch {
          if (active && generation === ticket) verified = undefined;
        } finally {
          if (active && generation === ticket) setIdentity(verified ?? null);
        }
      });
    }
    function restore(event:PageTransitionEvent) {
      if (event.persisted) verify();
    }
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT" || !session) {
        generation++;
        verified = undefined;
        setIdentity(null);
      } else if (session.user.id !== verified || event === "USER_UPDATED") {
        verify(session.user.id);
      }
    });
    queueMicrotask(() => { if (active && !generation) verify(); });
    window.addEventListener("pageshow",restore);
    return () => {
      active = false;
      generation++;
      window.removeEventListener("pageshow",restore);
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (hasSession !== false || expiringRef.current) return;
    window.location.replace(pathname === "/explore" ? "/login?next=/explore" : "/login");
  }, [hasSession, pathname]);

  useEffect(() => {
    if (hasSession !== true) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastActivityAt = Date.now();

    async function expireSession() {
      if (expiringRef.current) return;
      expiringRef.current = true;
      localStorage.removeItem(SESSION_ACTIVITY_STORAGE_KEY);

      const result = await logout(supabase);
      if (!result.ok) {
        // If global revocation is temporarily unavailable, still remove this
        // browser's session before leaving an unattended authenticated route.
        await supabase.auth.signOut({ scope: "local" });
      }

      window.location.replace("/login?reason=session-timeout");
    }

    function scheduleCheck() {
      if (timer) clearTimeout(timer);
      const now = Date.now();
      const state = getSessionTimeoutState(lastActivityAt, now);
      setShowWarning(state === "warning");

      if (state === "expired") {
        void expireSession();
        return;
      }

      timer = setTimeout(scheduleCheck, getNextSessionCheckDelay(lastActivityAt, now));
    }

    function recordActivity() {
      lastActivityAt = Date.now();
      localStorage.setItem(SESSION_ACTIVITY_STORAGE_KEY, String(lastActivityAt));
      scheduleCheck();
    }

    function syncActivity(event: StorageEvent) {
      if (event.key !== SESSION_ACTIVITY_STORAGE_KEY || !event.newValue) return;
      const syncedActivity = Number(event.newValue);
      if (Number.isFinite(syncedActivity) && syncedActivity > lastActivityAt) {
        lastActivityAt = syncedActivity;
        scheduleCheck();
      }
    }

    function checkWhenVisible() {
      if (document.visibilityState === "visible") scheduleCheck();
    }

    const storedActivity = Number(localStorage.getItem(SESSION_ACTIVITY_STORAGE_KEY));
    if (Number.isFinite(storedActivity) && storedActivity > 0) {
      lastActivityAt = storedActivity;
    } else {
      localStorage.setItem(SESSION_ACTIVITY_STORAGE_KEY, String(lastActivityAt));
    }

    const events: Array<keyof WindowEventMap> = [
      "pointerdown",
      "keydown",
      "scroll",
      "touchstart",
    ];
    events.forEach((event) => window.addEventListener(event, recordActivity, { passive: true }));
    window.addEventListener("storage", syncActivity);
    window.addEventListener("focus", scheduleCheck);
    document.addEventListener("visibilitychange", checkWhenVisible);
    scheduleCheck();

    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, recordActivity));
      window.removeEventListener("storage", syncActivity);
      window.removeEventListener("focus", scheduleCheck);
      document.removeEventListener("visibilitychange", checkWhenVisible);
    };
  }, [hasSession, pathname]);

  if (!identity) return <main role="status">Checking your session…</main>;

  return (
    <VerifiedViewerContext.Provider key={identity} value={identity}>
      {/^\/(record|transcript)\/?$/.test(pathname)
        ? <LearnerScreen key={pathname} owner={identity}>{children}</LearnerScreen>
        : children}
      {showWarning && <div className="playbook-session-warning" role="alertdialog" aria-modal="true" aria-labelledby="session-warning-title" aria-describedby="session-warning-description">
      <div className="playbook-session-warning__card">
        <p className="playbook-session-warning__eyebrow">Security check</p>
        <h2 id="session-warning-title">Are you still there?</h2>
        <p id="session-warning-description">
          Your session will end in less than a minute because there has been no activity.
        </p>
        <button type="button" autoFocus onClick={() => window.dispatchEvent(new Event("pointerdown"))}>
          Stay signed in
        </button>
      </div>
    </div>}
    </VerifiedViewerContext.Provider>
  );
}
