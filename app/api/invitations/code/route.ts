import { NextRequest } from "next/server";
import { requireUser } from "@/lib/supabase/server";

import { recipientRole, privateReply } from "@/lib/invitations/server/recipient";

// An invitation code is a locator, never an authorization substitute.
// RLS + exact email + current pending status gate access to the claim token.
export async function POST(request: NextRequest) {
  try {
    const { supabase, user } = await requireUser();
    if (!user?.email?.trim()) return privateReply({error:"Sign in with the invited email first."},{status:401});
    const {code} = await request.json();
    if (typeof code !== "string" || !/^[A-Z0-9_-]{12}$/.test(code.trim().toUpperCase()))
      return privateReply({error:"Enter your 12-character invitation code."},{status:400});
    if (!await recipientRole(supabase,user.id))
      return privateReply({error:"Check your account before reviewing invitations."},{status:403});
    const {data,error} = await supabase.from("support_invitations")
      .select("token,invitee_user_id,invitee_email,status")
      .eq("invite_code",code.trim().toUpperCase())
      .eq("status","pending")
      .maybeSingle();
    if (error) return privateReply({error:"Unable to verify invitation code."},{status:400});
    if (!data || data.status !== "pending" || !data.token || data.invitee_user_id != null || data.invitee_email.trim().toLowerCase() !== user.email.trim().toLowerCase())
      return privateReply({error:"No pending invitation matches this code and signed-in email."},{status:404});
    return privateReply({url:`/invite/${encodeURIComponent(data.token)}`});
  } catch {
    return privateReply({error:"Unable to verify the invitation code."},{status:400});
  }
}
