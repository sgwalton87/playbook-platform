import { exportRows } from "@/lib/scholar/exportRows";
import { requireUser } from "@/lib/supabase/server";
import { requireLearnerAuthority } from "@/lib/auth/learner-authority";
import { ownerCredentials, sourceRecord } from "@/lib/scholar/source-record";

const headers = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const fail = (status:number) => Response.json({error:"Unable to download your learning record."},{status,headers});

export async function GET(request:Request) {
  const {user,supabase} = await requireUser();
  if (!user) return fail(401);
  const owner=request.headers.get("x-record-owner");
  if(owner!==null&&owner!==user.id)return fail(403);
  if (new URL(request.url).search) return fail(400);
  const allowed = () => requireLearnerAuthority(supabase, user.id, {
    requireOnboarding: true, requireActiveOwner: true,
  }).catch(() => null);
  const pathway = await allowed();
  if (!pathway) return fail(403);
  const learnerId=user.id;
  function rows(table:string,fields:string) {
    return exportRows(cursor => {
      const query=supabase.from(table).select(fields,{count:"exact"}).eq("user_id",learnerId).order("id").limit(100);
      return cursor ? query.gt("id",cursor) : query;
    });
  }
  try {
    const [agProgress,certificates,badges] = await Promise.all([
      rows("ag_progress","id,subject,years_completed,years_required"),
      rows("learning_credentials","id,credential_name,issued_at,course_slug"),
      rows("achievement_badges","id,badge_name"),
    ]);
    if (await allowed() !== pathway) return fail(403);
    const {version,requirements,badges:awards} = sourceRecord({agProgress,badges});
    const credentials = ownerCredentials(certificates);
    return Response.json({version,requirements,credentials,badges:awards},{headers:{
      ...headers,"Content-Disposition":'attachment; filename="playbook-learning.json"',
    }});
  } catch { return fail(503); }
}
