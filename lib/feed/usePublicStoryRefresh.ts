"use client";

import { useEffect, useEffectEvent } from "react";
import { supabase } from "@/lib/supabaseClient";
import { chunkFeedIds } from "./pagination";

export async function publicStoryIds(ids: string[]): Promise<Set<string>> {
  const allowed = new Set<string>();
  for (const batch of chunkFeedIds(ids)) {
    const result = await supabase.rpc("current_public_feed_ids", {story_ids: batch});
    const data: unknown = result.data;
    if (result.error || !Array.isArray(data) || !data.every(id => typeof id === "string" && batch.includes(id))) {
      throw new Error("Could not confirm the public audience.");
    }
    for (const id of data) allowed.add(id);
  }
  return allowed;
}

export function storyMediaPath(id: string, value: unknown): string | null {
  if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) return null;
  return value === "/api/social/media/" + id ? value : null;
}

// Revalidate only loaded stories. Pagination must not restart the clock.
// A late or failed check can remove stale content but never add it back.
export function usePublicStoryRefresh(ids: string[], remove: (lost: Set<string>) => void) {
  const snapshot = useEffectEvent(() => [...new Set(ids)]);
  const prune = useEffectEvent(remove);
  const enabled = ids.length > 0;
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let timer: number | undefined;
    const interval = window.setInterval(() => {
      const current = snapshot();
      if (!current.length) return;
      let pending = true;
      const finish = (allowed: Set<string>) => {
        if (!pending || disposed) return;
        pending = false;
        window.clearTimeout(timer);
        const lost = new Set(current.filter(id => !allowed.has(id)));
        if (lost.size) prune(lost);
      };
      timer = window.setTimeout(() => finish(new Set()), 5000);
      void publicStoryIds(current).then(finish, () => finish(new Set()));
    }, 25000);
    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.clearTimeout(timer);
    };
  }, [enabled]);
}
