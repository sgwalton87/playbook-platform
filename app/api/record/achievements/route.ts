import { requireUser } from "@/lib/supabase/server";
import { requireLearnerAuthority, type LearnerRole } from "@/lib/auth/learner-authority";
import type { AchievementPage } from "@/lib/playbook-record/achievement-list";

const headers = { "Cache-Control": "private, no-store" };
const fail = (status: number) => Response.json({}, { status, headers });
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export async function GET(request: Request) {
  const { user, supabase } = await requireUser();
  if (!user) return fail(401);
  if (request.headers.get("x-record-owner") !== user.id) return fail(403);
  const params = new URL(request.url).searchParams;
  const after = params.get("after");
  if (params.size > 1 || (params.size && (!after || !uuid.test(after)))) return fail(400);
  let pathway: LearnerRole;
  try {
    pathway = await requireLearnerAuthority(supabase, user.id, { requireOnboarding: true, requireActiveOwner: true });
  } catch {
    return fail(403);
  }

  // Recheck the parent on every page. The cursor is only a position, never an owner selector.
  let query = supabase.from("achievements")
    .select("id,title,category,description,created_at,updated_at,playbook_records!inner(profile_id)")
    .eq("playbook_records.profile_id", user.id)
    .eq("playbook_records.status", "active")
    .is("playbook_records.deleted_at", null)
    .is("deleted_at", null)
    .order("id", { ascending: true }).limit(101);
  if (after) query = query.gt("id", after);
  const { data, error } = await query;
  if (error || !data) return fail(503);
  try {
    const confirmed = await requireLearnerAuthority(supabase, user.id, { requireOnboarding: true, requireActiveOwner: true });
    if (confirmed !== pathway) return fail(403);
  } catch {
    return fail(403);
  }
  const items = data.slice(0, 100).map(row => ({
    sourceId: row.id, title: row.title, category: row.category,
    description: row.description, savedAt: row.created_at, revision: row.updated_at,
  }));
  return Response.json({
    version: 1, items, next: data.length > 100 ? items[99].sourceId : null,
  } satisfies AchievementPage, { headers });
}

export async function PATCH(request: Request) {
  const {user,supabase} = await requireUser();
  if (!user) return fail(401);
  if (request.headers.get("x-record-owner") !== user.id) return fail(403);
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return fail(415);
  const body: Record<string,unknown> | null = await request.json().catch(()=>null);
  if (!body || Object.keys(body).sort().join() !== "consent,description,id,remove,requestId,revision,title") return fail(400);
  const {id,requestId,revision,remove,title,description,consent} = body;
  if (typeof id!=="string" || !uuid.test(id) || typeof requestId!=="string" || !uuid.test(requestId) ||
      typeof revision!=="string" || !Number.isFinite(Date.parse(revision)) ||
      typeof remove!=="boolean" || consent!==true ||
      (remove ? title!==null || description!==null :
        typeof title!=="string" || !title.trim() || title.length>500 ||
        typeof description!=="string" || description.length>20000)) return fail(400);
  try {
    await requireLearnerAuthority(supabase, user.id, { requireOnboarding: true, requireActiveOwner: true });
  } catch { return fail(403); }
  const {data,error} = await supabase.rpc("revise_achievement",{
    request_id:requestId,target:id,expected:revision,removing:remove,
    new_title:title,new_description:description,consent:true,
  });
  if (error?.code==="42501") return fail(403);
  if (error?.code==="P0001") return fail(409);
  if (error || data!==true) return fail(503);
  return Response.json({saved:true},{headers});
}
