"use client";

import { RecordOwner } from "@/components/compass/RecordOwner";
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { supabase } from "@/lib/supabaseClient";

type View = "checking" | "unavailable" | "retry" | { id: string; summary: string | null };

// Keep the private Record and the academic panel on the same session lifetime.
export default function CompassLayout({ children }: { children: ReactNode }) {
  const [view, setView] = useState<View>("checking");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let disposed = false;
    let pending: AbortController | undefined;

    function clear() {
      pending?.abort();
      setView("checking");
    }

    function load() {
      if (disposed) return;
      clear();
      if (document.visibilityState === "hidden") return;
      const controller = new AbortController();
      pending = controller;
      const { signal } = controller;
      void (async () => {
        try {
          const { data, error } = await supabase.auth.getUser();
          if (signal.aborted) return;
          if (error || !data.user) return setView("unavailable");
          const response = await fetch("/api/record/summary", {
            cache: "no-store", headers: { "x-record-owner": data.user.id }, signal,
          });
          if (signal.aborted) return;
          if ([401, 403].includes(response.status)) return setView("unavailable");
          if (!response.ok) throw new Error();
          const { record } = await response.json();
          if (signal.aborted) return;
          if (record !== null && record?.summary !== null && typeof record?.summary !== "string") throw new Error();
          setView({ id:data.user.id, summary: record?.summary?.trim() || null });
        } catch {
          if (!signal.aborted) setView("retry");
        }
      })();
    }

    const { data } = supabase.auth.onAuthStateChange(event => {
      if (event === "INITIAL_SESSION") return;
      clear();
      if (event === "SIGNED_OUT") setView("unavailable");
      else queueMicrotask(load);
    });
    window.addEventListener("pagehide", clear);
    window.addEventListener("pageshow", load);
    window.addEventListener("focus", load);
    document.addEventListener("visibilitychange", load);
    load();
    return () => {
      disposed = true;
      pending?.abort();
      data.subscription.unsubscribe();
      window.removeEventListener("pagehide", clear);
      window.removeEventListener("pageshow", load);
      window.removeEventListener("focus", load);
      document.removeEventListener("visibilitychange", load);
    };
  }, [refresh]);

  return <>
    <section aria-label="Compass Record" style={{maxWidth:900,margin:"auto",padding:20,overflowWrap:"anywhere"}}>
      {view === "checking" && <p role="status">Checking your Record…</p>}
      {view === "unavailable" && <p role="status">Private guidance is hidden. Sign in with an eligible Scholar account to continue.</p>}
      {view === "retry" && <p role="alert">Your Record couldn’t be checked. Please try again.</p>}
      {typeof view === "object" && <>
        <h2>Your Record summary</h2>
        <p>{view.summary || "No summary is available. You can still review your academic progress."}</p>
        <Link href="/record">Review your Record</Link>{" "}
      </>}
      {view !== "checking" && <button type="button" onClick={() => {
        setView("checking");
        setRefresh(value => value + 1);
      }}>Refresh Record</button>}
    </section>
    {typeof view === "object" && (
      <RecordOwner.Provider key={view.id} value={{id:view.id,hide:()=>setView("unavailable")}}>
        {children}
      </RecordOwner.Provider>
    )}
  </>;
}
