import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { supabase } from "@/lib/supabaseClient";
import { mapProfileToPortfolio } from "./profile";
import { buildPortfolioIntelligence } from "./intelligence";
import { buildScholarRecord } from "../scholar-record";

export async function getPortfolioByUsername(username: string) {
  const {data,error:authError} = await supabase.auth.getUser();
  if (authError || !data.user) return null;
  const owner = data.user.id;
  const authorized = () => requireLearnerAuthority(supabase,owner,{requireOnboarding:true}).catch(()=>null);
  if (!await authorized()) return null;
  const { data: profileData, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id",owner)
    .eq("username", username)
    .maybeSingle();

  if (error || !profileData || profileData.id !== owner) {
    return null;
  }

  const [{ data: certData }, { data: badgeData }, { data: feedData }, { data: activityData }] =
    await Promise.all([
      supabase.from("certificates").select("*").eq("user_id", profileData.id).order("issued_at", { ascending: false }),
      supabase.from("user_badges").select("id,awarded_at,badges(id,name,description,image_url)").eq("user_id", profileData.id).order("awarded_at", { ascending: false }),
      supabase.from("feed_posts").select("*").eq("user_id", profileData.id).or("visibility.eq.public,visibility.is.null").order("created_at", { ascending: false }).limit(50),
      supabase.from("student_activities").select("*").eq("student_id", profileData.id).order("created_at", { ascending: false }),
    ]);

  const current = await supabase.auth.getUser();
  if (current.error || current.data.user?.id !== owner || !await authorized()) return null;
  const portfolio = mapProfileToPortfolio(profileData);

  const intelligence = buildPortfolioIntelligence({
    rawProfile: profileData,
    portfolio,
    certificates: certData || [],
    badges: badgeData || [],
    posts: feedData || [],
    activities: activityData || [],
  });

  const assembled = {
    rawProfile: profileData,
    portfolio,
    intelligence,
    certificates: certData || [],
    badgeRows: badgeData || [],
    posts: feedData || [],
    activities: activityData || [],
  };

  return {
    ...assembled,
    scholarRecord: buildScholarRecord(assembled),
  };
}
