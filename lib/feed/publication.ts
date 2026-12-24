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
