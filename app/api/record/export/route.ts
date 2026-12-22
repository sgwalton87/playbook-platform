import {requireUser} from "@/lib/supabase/server";
import {requireLearnerAuthority} from "@/lib/auth/learner-authority";
import {ownerCredentials,sourceRecord} from "@/lib/scholar/source-record";

const headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const fail=(status:number)=>Response.json({error:"Unable to prepare your Record. Check your sign-in and retry."},{headers,status});
const label=(value:unknown)=>typeof value==="string" ? value : null;

export async function GET(request:Request) {
  return prepare(request);
}

export async function POST(request:Request) {
  const form = await request.formData().catch(()=>null);
  const mode = form?.get("mode");
  const owner = form?.get("owner");
  if (!form || typeof owner !== "string" || !owner || (mode !== "inline" && mode !== "attachment") ||
      [...form.keys()].some(key=>key!=="mode" && key!=="owner")) return fail(400);
  const result = await prepare(request,{mode,owner});
  if (result.ok) return result;
  return new Response(result.status === 409
    ? "Go back, check your name and saved entries, then open the latest copy."
    : "We couldn’t open your record. Go back, check your sign-in and try again.",
    {status:result.status,headers});
}

async function prepare(request:Request, pdf?:{mode:"inline"|"attachment";owner:string}) {
  const {user,supabase}=await requireUser();
  if(!user) return fail(401);
  if(new URL(request.url).search) return fail(400);
  const owner=user.id;
  const expectedOwner=pdf?.owner ?? request.headers.get("x-record-owner");
  if(expectedOwner!==null && expectedOwner!==owner) return fail(403);
  const allowed=()=>requireLearnerAuthority(supabase,owner,{requireOnboarding:true}).catch(()=>null);
  if(!await allowed()) return fail(403);

  async function read(table:string,fields:string,key:string,id:string):Promise<Record<string,unknown>[]> {
    const rows:Record<string,unknown>[]=[];
    let cursor="";
    for(;;) {
      let query=supabase.from(table).select(fields).eq(key,id).order("id").limit(100);
      if(table==="achievements") query=query.is("deleted_at",null);
      if(cursor) query=query.gt("id",cursor);
      const result=await query;
      // Pre-upgrade installations expose total_hours only. Never hide other source errors.
      if (table==="student_activities" && fields.endsWith(",volunteer_hours") &&
          result.error?.code==="42703" && result.error.message.includes("volunteer_hours")) {
        return read(table,"id,activity_name,total_hours",key,id);
      }
      const {data,error}=result;
      if (table === "student_activities" && !cursor && error?.code === "PGRST205") {
        const absent = await supabase.rpc("record_activity_store_absent");
        if (!absent.error && absent.data === true) return [];
      }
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
  const resume = !pdf && request.headers.get("x-record-purpose")==="resume";
  if(resume && expectedOwner!==owner) return fail(403);
  const active=()=>supabase.from("playbook_records").select("id,summary,updated_at")
    .eq("profile_id",owner).eq("status","active").is("deleted_at",null).limit(2);
  try {
    const first=await active();
    if(first.error || !first.data) return fail(503);
    if(first.data.length>1) return fail(409);
    const record=first.data[0];
    if(resume) {
      const [achievements,proofs]=await Promise.all([
        record ? read("achievements","id,title,created_at","record_id",record.id) : [],
        read("resume_learning_proof","id,credential_name,issued_at,course_slug,issuer,outcome,verification","user_id",owner),
      ]);
      const latest=await active();
      if(latest.error || !latest.data || latest.data.length!==first.data.length ||
        latest.data[0]?.id!==record?.id || latest.data[0]?.updated_at!==record?.updated_at) return fail(409);
      if(!await allowed()) return fail(403);
      const credentials=ownerCredentials(proofs).map((item,i)=>{
        const row=proofs[i];
        if(row.issuer!=="Playbook Learning" || row.verification!=="current" || row.outcome!=="completed" || !item.courseSlug)
          throw new Error("Incomplete proof");
        return {...item,issuer:row.issuer,outcome:row.outcome,verification:row.verification};
      });
      return Response.json({version:1,credentials,achievements:achievements.map(row=>({
        sourceId:row.id,title:label(row.title),savedAt:label(row.created_at)
      }))},{headers});
    }
    const [achievements,activities,agProgress,certificates,badges]=await Promise.all([
      record ? read("achievements","id,title,category,description,created_at","record_id",record.id) : [],
      read("student_activities","id,activity_name,total_hours,volunteer_hours","student_id",owner),
      read("ag_progress","id,subject,years_completed,years_required","user_id",owner),
      read("learning_credentials","id,credential_name,issued_at,course_slug","user_id",owner),
      read("achievement_badges","id,badge_name","user_id",owner),
    ]);
    const sources=sourceRecord({activities,agProgress,badges});
    const current=await active();
    if(current.error || !current.data) return fail(503);
    if(!await allowed()) return fail(403);
    if(current.data.length!==first.data.length || current.data[0]?.id!==record?.id ||
      current.data[0]?.updated_at!==record?.updated_at) return fail(409);
    const copy = {
      version:1,exportedAt:new Date().toISOString(),summary:label(record?.summary),
      achievements:achievements.map(row=>({sourceId:row.id,title:label(row.title),category:label(row.category),
        description:label(row.description),savedAt:label(row.created_at)})),
      activities:sources.activities,requirements:sources.requirements,
      credentials:ownerCredentials(certificates),badges:sources.badges,
    };
    if (pdf) {
      const profile = await supabase.from("profiles").select("full_name,first_name,last_name").eq("id",owner).single();
      if (profile.error || !profile.data) return fail(503);
      const name = profile.data.full_name || [profile.data.first_name,profile.data.last_name].filter(Boolean).join(" ");
      if (!name || ![copy.summary,...copy.achievements,...copy.activities,...copy.requirements,...copy.credentials,...copy.badges].some(Boolean)) return fail(409);
      const {unofficialRecordPdf} = await import("@/lib/scholar/digitalRecordPdf");
      const bytes = await unofficialRecordPdf(name,copy);
      if (!await allowed()) return fail(403);
      return new Response(new Uint8Array(bytes),{headers:{...headers,"Content-Type":"application/pdf",
        "Content-Disposition":pdf.mode+'; filename="digital-scholar-record-unofficial.pdf"'}});
    }
    return Response.json(copy,{headers:{...headers,"Content-Disposition":'attachment; filename="playbook-record.json"'}});
  } catch {return fail(503);}
}
