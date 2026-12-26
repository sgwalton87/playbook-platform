import { requireUser } from "@/lib/supabase/server";
import { privateReply, recipientRole } from "@/lib/invitations/server/recipient";

export async function GET(request: Request) {
  try {
    const offsets=new URL(request.url).searchParams.getAll("offset");
    const value=offsets[0] ?? "0";
    const start=Number(value);
    if (offsets.length>1 || !/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(start+30))
      return privateReply({error:"Invalid invitation page."},{status:400});
    const { supabase, user } = await requireUser();
    if (!user?.email?.trim()) return privateReply({error:"Sign in with the invited email."},{status:401});
    const role=await recipientRole(supabase,user.id);
    if (!role) return privateReply({error:"Check your account before reviewing invitations."},{status:403});
    const email = user.email.trim().toLowerCase();
    const { data, error } = await supabase.from("support_invitations")
      .select("id,token,scholar_name,relationship,invitee_email,status,created_at")
      .eq("status","pending").ilike("invitee_email",email.replace(/[\\%_]/g,"\\$&"))
      .order("created_at",{ascending:false}).order("id",{ascending:false}).range(start,start+30);
    if (error || !Array.isArray(data)) throw new Error();
    // Never forward the extra row, a different recipient's token or an email address.
    const invitations=data.slice(0,30).filter(i=>i.status==="pending" && i.invitee_email.trim().toLowerCase()===email)
      .map(i=>({id:i.id,token:i.token,scholarName:i.scholar_name,relationship:i.relationship,createdAt:i.created_at}));
    return privateReply({role,invitations,more:data.length>30});
  } catch {
    return privateReply({error:"Could not load invitations for this account."},{status:503});
  }
}
