import { supabase } from "@/lib/supabaseClient";

// The caller can learn only their own current decision. Storage and Feed
// inserts independently enforce it, including if it changes after this check.
export async function canPublishPublicStory(): Promise<boolean> {
  try {
    const check = await supabase.rpc("can_publish_feed_publicly");
    const result: unknown = check.data;
    return !check.error && result === true;
  } catch {
    return false;
  }
}

export async function confirmPublicWriter(owner: string): Promise<void> {
  const viewer = await supabase.auth.getUser();
  if (!owner || viewer.error || viewer.data.user?.id !== owner || !(await canPublishPublicStory())) {
    throw new Error("Check your account and public sharing permission before posting.");
  }
}

async function requireViewer(owner: string, current: () => boolean): Promise<void> {
  const result = await supabase.auth.getUser();
  if (!current() || !owner || result.error || result.data.user?.id !== owner) {
    throw new Error("Your account changed. Check the current account before continuing.");
  }
}

export async function reviewFeedConsent(owner: string, current: () => boolean): Promise<string | null> {
  await requireViewer(owner, current);
  const { data: raw, error } = await supabase.rpc("feed_consent_for_withdrawal", { expected_owner: owner });
  const data: unknown = raw;
  if (error || !(data === null || (typeof data === "string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(data)))) {
    throw new Error("Could not check Feed consent.");
  }
  return data;
}

export async function withdrawFeedConsent(owner: string, decision: string, current: () => boolean): Promise<void> {
  await requireViewer(owner, current);
  const result = await supabase.rpc("withdraw_feed_consent", {
    expected_owner: owner, expected_decision: decision,
  });
  const confirmed: unknown = result.data;
  if (result.error || confirmed !== true) throw new Error("Withdrawal was not confirmed.");
}

export async function shareableOwnStories(ids: string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  try {
    const {data,error} = await supabase.rpc("my_shareable_feed_stories", {story_ids:ids});
    if (!error && Array.isArray(data)) return new Set(ids.filter(id => data.includes(id)));
  } catch {
    // A failed lookup must not turn owner-only history into a shareable link.
  }
  return new Set();
}
