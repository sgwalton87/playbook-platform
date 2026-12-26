import { requireUser } from "@/lib/supabase/server";
import { requireLearnerAuthority, type LearnerRole } from "@/lib/auth/learner-authority";

const reply=(status:number,body:object={})=>Response.json(body,{
  status,headers:{"Cache-Control":"private, no-store"},
});

export async function GET(request:Request) {
  const {user,supabase}=await requireUser();
  if(!user)return reply(401);
  if(request.headers.get("x-record-owner")!==user.id)return reply(403);
  const params=new URL(request.url).searchParams;
  const target=params.get("achievement");
  if(params.size!==1 || !target || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(target))return reply(400);
  let pathway: LearnerRole;
  try {
    pathway = await requireLearnerAuthority(supabase, user.id, { requireOnboarding: true, requireActiveOwner: true });
  } catch {return reply(403);}
  const {data,error}=await supabase.rpc("current_achievement_evidence",{target});
  if(error || !Array.isArray(data))return reply(503);
  try {
    const confirmed = await requireLearnerAuthority(supabase, user.id, { requireOnboarding: true, requireActiveOwner: true });
    if (confirmed !== pathway) return reply(403);
  } catch {return reply(403);}
  const items=data.slice(0,10).map(({title,issued_at})=>({title,issuedAt:issued_at}));
  return reply(200,{items,more:data.length>10});
}
