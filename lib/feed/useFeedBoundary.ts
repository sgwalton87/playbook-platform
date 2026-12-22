"use client";

import { useEffect } from "react";
import { supabase } from "@/lib/supabaseClient";

// Clear rendered rows before rechecking their audiences. No network or auth
// calls in the auth callback: a changed viewer remounts the whole feed.
export function useFeedBoundary(clearRows: () => void, reload: () => void, resetViewer: () => void) {
  useEffect(() => {
    let viewer: string | undefined;
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      const next = session?.user.id ?? "";
      if (event === "SIGNED_OUT" || (viewer !== undefined && viewer !== next)) resetViewer();
      viewer = next;
    });
    function refresh() {
      clearRows();
      if (!document.hidden) reload();
    }
    function restore(event: PageTransitionEvent) {
      if (event.persisted) refresh();
    }
    window.addEventListener("pagehide", clearRows);
    window.addEventListener("pageshow", restore);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      data.subscription.unsubscribe();
      window.removeEventListener("pagehide", clearRows);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [clearRows, reload, resetViewer]);
}
