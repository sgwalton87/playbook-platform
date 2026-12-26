import { exportRows } from "@/lib/scholar/exportRows";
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
  const allowed=()=>requireLearnerAuthority(supabase,owner,{requireOnboarding:true,requireActiveOwner:true}).catch(()=>null);
  const pathway = await allowed();
  if (!pathway) return fail(403);

  async function read(table:string,fields:string,key:string,id:string):Promise<Record<string,unknown>[]> {
    return exportRows(async cursor => {
      let query=supabase.from(table).select(fields,{count:"exact"}).eq(key,id).order("id").limit(100);
      if(table==="achievements") query=query.is("deleted_at",null);
      if(cursor) query=query.gt("id",cursor);
      const result=await query;
      if (!cursor && table==="student_activities" && fields.endsWith(",volunteer_hours") &&
          result.error?.code==="42703" && result.error.message.includes("volunteer_hours")) {
        const data=await read(table,"id,activity_name,total_hours",key,id);
        return {data,count:data.length,error:null};
      }
      if (table==="student_activities" && !cursor && result.error?.code==="PGRST205") {
        const absent=await supabase.rpc("record_activity_store_absent");
        if(!absent.error && absent.data===true) return {data:[],count:0,error:null};
      }
      return result;
    });
  }
  const resume = !pdf && request.headers.get("x-record-purpose")==="resume";
  if(resume && expectedOwner!==owner) return fail(403);
  const active=()=>supabase.from("playbook_records").select("id,summary,updated_at",{count:"exact"})
    .eq("profile_id",owner).eq("status","active").is("deleted_at",null).limit(2);
  try {
    const first=await active();
    if(first.error || !first.data) return fail(503);
    if(first.data.length>1 || (first.count!=null && first.count>1)) return fail(409);
    if(first.count!==first.data.length) return fail(503);
    const record=first.data[0];
    if(resume) {
      const [achievements,proofs]=await Promise.all([
        record ? read("achievements","id,title,created_at","record_id",record.id) : [],
        read("resume_learning_proof","id,credential_name,issued_at,course_slug,issuer,outcome,verification","user_id",owner),
      ]);
      const latest=await active();
      if(latest.error || !latest.data || latest.count!==first.count || latest.data.length!==first.data.length ||
        latest.data[0]?.id!==record?.id || latest.data[0]?.updated_at!==record?.updated_at) return fail(409);
      if (await allowed() !== pathway) return fail(403);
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
    if (await allowed() !== pathway) return fail(403);
    if(current.count!==first.count || current.data.length!==first.data.length || current.data[0]?.id!==record?.id ||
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
      if (await allowed() !== pathway) return fail(403);
      return new Response(new Uint8Array(bytes),{headers:{...headers,"Content-Type":"application/pdf",
        "Content-Disposition":pdf.mode+'; filename="digital-scholar-record-unofficial.pdf"'}});
    }
    return Response.json(copy,{headers:{...headers,"Content-Disposition":'attachment; filename="playbook-record.json"'}});
  } catch {return fail(503);}
}
