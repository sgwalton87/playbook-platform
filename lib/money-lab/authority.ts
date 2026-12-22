import { requireUser } from "@/lib/supabase/server";
import { isPlatformOperatorRole } from "@/lib/auth/platformOperator";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";

export async function workshopActor() {
  if (process.env.NEXT_PUBLIC_MONEY_LAB_ENABLED !== "enabled") return null;
  const {supabase,user}=await requireUser();
  if (!user) return null;
  const [profile,course]=await Promise.all([
    supabase.from("profiles").select("role,is_active").eq("id",user.id).maybeSingle(),
    supabase.from("learning_courses").select("slug").eq("slug","college-application-playbook").eq("status","published").maybeSingle()
  ]);
  if (profile.error || course.error || profile.data?.is_active !== true || !course.data) return null;
  const host=isPlatformOperatorRole(profile.data.role);
  if (!host) await requireLearnerAuthority(supabase,user.id,{requireOnboarding:true});
  return {host,id:user.id,supabase};
}
