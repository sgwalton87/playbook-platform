import { transcriptRows } from "@/lib/scholar/transcriptRows";
import { requireUser } from "@/lib/supabase/server";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { buildScholarRecord } from "@/lib/scholar/record";
import { transcriptPdf } from "@/lib/scholar/transcriptPdf";

const headers = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
function fail(status:number) {
  return new Response(status === 503
    ? "We couldn’t prepare your transcript. Go back and try again."
    : "Go back and sign in with your learner account, then reopen your transcript.",
    {status,headers});
}

export async function POST(request:Request) {
  const {user,supabase} = await requireUser();
  if (!user) return fail(401);
  const form = await request.formData().catch(() => null);
  if (!form || form.get("owner") !== user.id) return fail(403);
  const mode = form.get("mode");
  if (mode !== "inline" && mode !== "attachment") return fail(400);
  const authorized = () => requireLearnerAuthority(supabase,user.id,{requireOnboarding:true,requireActiveOwner:true}).catch(() => null);
  const pathway = await authorized();
  if (!pathway) return fail(403);
  try {
    const [profile, progress, credentials, sourceActivities] = await Promise.all([
      supabase.from("profiles").select("*").eq("id",user.id).single(),
      transcriptRows((first, last) => supabase.from("ag_progress").select("*", {count:"exact"}).eq("user_id",user.id).order("updated_at",{ascending:false})
        .order("id").range(first, last)),
      transcriptRows((first, last) => supabase.from("learning_credentials").select("id,credential_name,course_slug,issued_at", {count:"exact"}).eq("user_id",user.id)
        .order("id").range(first, last)),
      transcriptRows((first, last) => supabase.from("student_activities").select("*", {count:"exact"}).eq("student_id",user.id)
        .order("id").range(first, last)),
    ]);
    let activities = sourceActivities.error ? null : sourceActivities.data;
    if (sourceActivities.error?.code === "PGRST205") {
      const absent = await supabase.rpc("record_activity_store_absent");
      if (!absent.error && absent.data === true) activities = [];
    }
    if (profile.error || !profile.data || progress.error || !progress.data ||
        credentials.error || !credentials.data || !activities) return fail(503);
    const record = buildScholarRecord({profile:profile.data, agProgress:progress.data, activities});
    const bytes = await transcriptPdf(record, credentials.data);
    if (await authorized() !== pathway) return fail(403);
    return new Response(new Uint8Array(bytes),{headers:{
      ...headers,"Content-Type":"application/pdf",
      "Content-Disposition":mode+'; filename="playbook-transcript.pdf"',
    }});
  } catch { return fail(503); }
}
