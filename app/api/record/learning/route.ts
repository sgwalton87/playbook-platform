import { loadCourseCredentialRecords } from "@/lib/scholar/course-credential-records";
import { requireUser } from "@/lib/supabase/server";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { sourceRecord } from "@/lib/scholar/source-record";

const headers = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const fail = (status:number) => Response.json({error:"Unable to download your learning record."},{status,headers});

export async function GET(request:Request) {
  const {user,supabase} = await requireUser();
  if (!user) return fail(401);
  const owner=request.headers.get("x-record-owner");
  if(owner!==null&&owner!==user.id)return fail(403);
  if (new URL(request.url).search) return fail(400);
  try {
    await requireLearnerAuthority(supabase,user.id,{requireOnboarding:true});
  } catch { return fail(403); }
  async function rows(table:string,fields:string) {
    const result:Record<string,unknown>[] = [];
    let cursor = "";
    for (;;) {
      let query = supabase.from(table).select(fields).eq("user_id",user!.id).order("id").limit(100);
      if (cursor) query = query.gt("id",cursor);
      const {data,error} = await query;
      if (error || !data) throw new Error("Read failed");
      if (!data.length) return result;
      const batch:unknown[] = data;
      for (const item of batch) {
        if (!item || typeof item !== "object" || !("id" in item) || typeof item.id !== "string" || item.id<=cursor)
          throw new Error("Invalid cursor");
        cursor = item.id;
        result.push(item as Record<string,unknown>);
      }
      if (data.length<100) return result;
    }
  }
  try {
    const [agProgress,certificates,badges] = await Promise.all([
      rows("ag_progress","id,subject,years_completed,years_required"),
      loadCourseCredentialRecords(supabase,user.id),
      rows("achievement_badges","id,badge_name"),
    ]);
    try {
      await requireLearnerAuthority(supabase,user.id,{requireOnboarding:true});
    } catch { return fail(403); }
    const {version,requirements,credentials,badges:awards} = sourceRecord({agProgress,certificates,badges});
    return Response.json({version,exportedAt:new Date().toISOString(),requirements,credentials,badges:awards},{headers:{
      ...headers,"Content-Disposition":'attachment; filename="playbook-learning.json"',
    }});
  } catch { return fail(503); }
}
