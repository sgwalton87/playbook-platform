"use client";

import { Activity, useEffect, useRef, useState } from "react";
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

import { isPublicRoute } from "@/lib/app-shell";

const SESSION_RESPONSE_MS = 15_000;

export default function SessionGuard({children}:{children:React.ReactNode}) {
  const pathname = usePathname();
  const isPublic = isPublicRoute(pathname) || pathname === "/check-email";
  return isPublic ? <>{children}</> : <PrivateSession pathname={pathname}>{children}</PrivateSession>;
}

function PrivateSession({children,pathname}:{children:React.ReactNode;pathname:string}) {
  const [showWarning, setShowWarning] = useState(false);
  const [identity, setIdentity] = useState<string | null | undefined>(undefined);
  const [checkedPath, setCheckedPath] = useState<string | null>(null);
  const hasSession = identity === undefined ? null : identity !== null;
  const [lock, setLock] = useState<"verification" | "pending" | "failed" | null>(null);
  const expiringRef = useRef(false);
  const pausedRef = useRef(false);
  const checkIdle = useRef<(() => void) | null>(null);
  const [paused, setPaused] = useState(false);


  useEffect(() => {
    let generation = 0;
    let verified: string | undefined;
    let active = true;
    let background = document.visibilityState === "hidden";
    let deadline: ReturnType<typeof setTimeout> | undefined;
    function invalidate() {
      clearTimeout(deadline);
      return ++generation;
    }
    function pause() {
      background = true;
      invalidate();
      pausedRef.current = true;
      setPaused(true);
    }
    function verify(expected?: string, resume = false) {
      const ticket = invalidate();
      if (!resume) {
        verified = undefined;
        setCheckedPath(null);
        setIdentity(undefined);
      }
      if (background || expiringRef.current) return;
      // Run outside the auth callback lock. Never mount private content from a cached session alone.
      queueMicrotask(async () => {
        if (!active || generation !== ticket || expiringRef.current) return;
        deadline = setTimeout(() => {
          if (!active || generation !== ticket || expiringRef.current) return;
          // An outstanding SDK call may still resolve. Discard it and require a fresh load.
          invalidate();
          expiringRef.current = true;
          setIdentity(undefined);
          setLock("verification");
        }, SESSION_RESPONSE_MS);
        let confirmed: string | undefined;
        try {
          const {data,error} = await supabase.auth.getUser();
          if (!active || generation !== ticket) return;
          const id = data.user?.id;
          if (!error && id && (!expected || expected === id)) confirmed = id;
        } catch {
          confirmed = undefined;
        } finally {
          if (active && generation === ticket && !expiringRef.current) {
            clearTimeout(deadline);
            // History restoration can omit focus/visibility events. The idle
            // deadline may also pass while getUser is pending.
            if (resume && confirmed) checkIdle.current?.();
            if (!expiringRef.current) {
              verified = confirmed;
              setIdentity(confirmed ?? null);
              pausedRef.current = false;
              setPaused(false);
            }
          }
        }
      });
    }
    function visibility() {
      if (document.visibilityState === "hidden") {
        pause();
      } else if (background) {
        background = false;
        verify(verified, true);
      }
    }
    function restore(event:PageTransitionEvent) {
      if (event.persisted && !pausedRef.current) pause();
      visibility();
    }
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "SIGNED_OUT" || !session) {
        invalidate();
        verified = undefined;
        setCheckedPath(null);
        setIdentity(null);
      } else if (session.user.id !== verified || event === "USER_UPDATED") {
        verify(session.user.id);
      }
    });
    queueMicrotask(() => { if (active && !generation) verify(); });
    window.addEventListener("pagehide", pause);
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pageshow",restore);
    return () => {
      active = false;
      invalidate();
      window.removeEventListener("pagehide", pause);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pageshow",restore);
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (hasSession !== false || expiringRef.current) return;
    window.location.replace(pathname === "/explore" ? "/login?next=/explore" : "/login");
  }, [hasSession, pathname]);

  useEffect(() => {
    if (hasSession !== true || expiringRef.current) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastActivityAt = Date.now();

    async function expireSession() {
      if (expiringRef.current) return;
      expiringRef.current = true;
      // Hide private content before any network operation. Keep the expired
      // timestamp so a failed sign-out cannot renew this session on reload.
      setLock("pending");
      const global = await logout(supabase).catch(() => null);
      if (!global?.ok) {
        try {
          const local = await supabase.auth.signOut({ scope: "local" });
          if (local.error) {
            setLock("failed");
            return;
          }
        } catch {
          setLock("failed");
          return;
        }
      }

      window.location.replace("/login?reason=session-timeout");
    }

    function scheduleCheck() {
      if (expiringRef.current) return;
      if (timer) clearTimeout(timer);
      const now = Date.now();
      const state = getSessionTimeoutState(lastActivityAt, now);
      setShowWarning(state === "warning");

      if (state === "expired") {
        void expireSession();
        return;
      }

      // Identity alone cannot admit children that start reads on mount.
      setCheckedPath(pathname);
      timer = setTimeout(scheduleCheck, getNextSessionCheckDelay(lastActivityAt, now));
    }

    function recordActivity() {
      if (expiringRef.current || pausedRef.current || document.visibilityState !== "visible") return;
      const now = Date.now();
      // A throttled tab can receive input before its overdue timer fires.
      if (getSessionTimeoutState(lastActivityAt, now) === "expired") {
        void expireSession();
        return;
      }
      lastActivityAt = now;
      localStorage.setItem(SESSION_ACTIVITY_STORAGE_KEY, String(lastActivityAt));
      scheduleCheck();
    }

    function syncActivity(event: StorageEvent) {
      if (event.key !== SESSION_ACTIVITY_STORAGE_KEY || !event.newValue) return;
      const syncedActivity = Number(event.newValue);
      if (Number.isFinite(syncedActivity) && syncedActivity > lastActivityAt) {
        // Compare event time, not delivery time. A sleeping tab may receive
        // timely activity late, but a new event cannot bridge an idle gap.
        if (getSessionTimeoutState(lastActivityAt, syncedActivity) !== "expired") {
          lastActivityAt = syncedActivity;
        }
        scheduleCheck();
      }
    }

    function checkWhenVisible() {
      if (document.visibilityState === "visible") scheduleCheck();
    }

    checkIdle.current = scheduleCheck;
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
      checkIdle.current = null;
      if (timer) clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, recordActivity));
      window.removeEventListener("storage", syncActivity);
      window.removeEventListener("focus", scheduleCheck);
      document.removeEventListener("visibilitychange", checkWhenVisible);
    };
  }, [hasSession, pathname]);

  // SIGNED_OUT can arrive before signOut resolves. Keep the retry deadline
  // independent of the activity listeners that detach on that event.
  useEffect(() => {
    if (lock !== "pending") return;
    const deadline = setTimeout(() => setLock("failed"), SESSION_RESPONSE_MS);
    return () => clearTimeout(deadline);
  }, [lock]);

  if (lock) return (
    <main role="status">
      <h1>Session locked</h1>
      {lock === "pending" ? <p>Signing out after inactivity…</p> : (
        <>
          <p>{lock === "verification"
            ? "We couldn’t check your session. Check your connection and try again."
            : "We couldn’t confirm sign-out. Keep this device with you and reconnect before retrying."}</p>
          <button type="button" onClick={() => window.location.reload()}>Reload to retry</button>
        </>
      )}
    </main>
  );

  if (!identity || checkedPath !== pathname) return <main role="status">Checking your session…</main>;

  return (
    <>
      {paused && <main role="status">Checking your session…</main>}
      {/* Disconnect effects while hidden. Only the same verified viewer can resume this draft. */}
      <Activity mode={paused ? "hidden" : "visible"}>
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
      </Activity>
    </>
  );
}
