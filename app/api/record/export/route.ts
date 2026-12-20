import { loadCourseCredentialRecords } from "@/lib/scholar/course-credential-records";
import {requireUser} from "@/lib/supabase/server";
import {requireLearnerAuthority} from "@/lib/auth/learner-authority";
import {sourceRecord} from "@/lib/scholar/source-record";

const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const fail=(status:number)=>Response.json({error:"Unable to prepare your Record. Check your sign-in and retry."},{headers,status});
const label=(value:unknown)=>typeof value==="string" ? value : null;

export async function GET(request:Request) {
  const {user,supabase}=await requireUser();
  if(!user) return fail(401);
  if(new URL(request.url).search) return fail(400);
  const owner=user.id;
  const expectedOwner=request.headers.get("x-record-owner");
  if(expectedOwner!==null && expectedOwner!==owner) return fail(403);
  const allowed=()=>requireLearnerAuthority(supabase,owner,{requireOnboarding:true}).catch(()=>null);
  if(!await allowed()) return fail(403);

  async function read(table:string,fields:string,key:string,id:string) {
    const rows:Record<string,unknown>[]=[];
    let cursor="";
    for(;;) {
      let query=supabase.from(table).select(fields).eq(key,id).order("id").limit(100);
      if(table==="achievements") query=query.is("deleted_at",null);
      if(cursor) query=query.gt("id",cursor);
      const {data,error}=await query;
      if(error || !data) throw new Error("Source unavailable");
      const batch:unknown[]=data;
      for(const row of batch) {
        if(!row || typeof row!=="object" || !("id" in row)) throw new Error("Missing source ID");
        if(typeof row.id!=="string" || row.id<=cursor) throw new Error("Invalid source cursor");
        cursor=row.id;
        rows.push(row);
      }
      if(data.length<100) return rows;
    }
  }
  const active=()=>supabase.from("playbook_records").select("id,summary,updated_at")
    .eq("profile_id",owner).eq("status","active").is("deleted_at",null).limit(2);
  try {
    const first=await active();
    if(first.error || !first.data) return fail(503);
    if(first.data.length>1) return fail(409);
    const record=first.data[0];
    const [achievements,activities,agProgress,certificates,badges]=await Promise.all([
      record ? read("achievements","id,title,category,description,created_at","record_id",record.id) : [],
      read("student_activities","id,activity_name,total_hours,volunteer_hours","student_id",owner),
      read("ag_progress","id,subject,years_completed,years_required","user_id",owner),
      loadCourseCredentialRecords(supabase,owner),
      read("achievement_badges","id,badge_name","user_id",owner),
    ]);
    const sources=sourceRecord({activities,agProgress,certificates,badges});
    const current=await active();
    if(current.error || !current.data) return fail(503);
    if(!await allowed()) return fail(403);
    if(current.data.length!==first.data.length || current.data[0]?.id!==record?.id ||
      current.data[0]?.updated_at!==record?.updated_at) return fail(409);
    return Response.json({
      version:1,exportedAt:new Date().toISOString(),summary:label(record?.summary),
      achievements:achievements.map(row=>({sourceId:row.id,title:label(row.title),category:label(row.category),
        description:label(row.description),savedAt:label(row.created_at)})),
      activities:sources.activities,requirements:sources.requirements,
      credentials:sources.credentials,badges:sources.badges,
    },{headers:{...headers,"Content-Disposition":'attachment; filename="playbook-record.json"'}});
  } catch {return fail(503);}
}
