import {academicNumber as numeric} from "./academic-values";
import type { ScholarRecordInput } from "./types";

function text(...values:unknown[]):string|null {
  for(const value of values) if(typeof value==="string" && value.trim()) return value.trim();
  return null;
}
function object(value:unknown):Record<string,unknown> {
  return value && typeof value==="object" && !Array.isArray(value) ? value as Record<string,unknown> : {};
}
function source(row:Record<string,unknown>) {
  const sourceId = typeof row.id==="number" && Number.isFinite(row.id) ? String(row.id) : text(row.id);
  return {sourceId};
}
function project<T extends Record<string,string|number|null>>(rows:unknown,fields:(row:Record<string,unknown>)=>T) {
  if(!Array.isArray(rows)) return [];
  return rows.map(item=>{
    const row:Record<string,unknown> = typeof item==="string" ? {name:item} : object(item);
    return {...source(row),...fields(row)};
  });
}

const credentialFields = (row:Record<string,unknown>) => ({
  name:text(row.certificate_name,row.credential_name,row.title,row.name),
  issuedAt:text(row.issued_at),
});

// Keep the course reference on private downloads only. It is not proof of issuer identity.
export function ownerCredentials(rows: Record<string,unknown>[]) {
  return project(rows,row=>({...credentialFields(row),courseSlug:text(row.course_slug)}));
}

// Call only on owner-scoped input. Keep raw metadata, notes and contacts out of exports.
export function sourceRecord(input:Partial<Record<keyof ScholarRecordInput,unknown>>) {
  const course = (row:Record<string,unknown>)=>({
    name:text(row.name,row.title,row.course_name,row.current_course,row.course_title),
    credits:numeric(row.credits ?? row.credit),
  });
  const transcript = object(input.transcriptMetadata);
  return {
    profile:source(object(input.profile ?? input.rawProfile)),
    semesters:project(input.semesterHistory,row=>({term:text(row.term,row.semester,row.name),credits:numeric(row.credits)})),
    ap:project(input.ap,course),
    ib:project(input.ib,course),
    dualEnrollment:project(input.dualEnrollment,course),
    honors:project(input.academicHonors,row=>({name:text(row.name,row.title,row.honor)})),
    transcript:{source:text(transcript.source),importedAt:text(transcript.importedAt)},
    creditsEarned:numeric(object(input.academicSummary).creditsEarned),
    version:1 as const,
    courses:project(input.courses ?? input.courseHistory,course),
    currentCourses:project(input.currentCourses,course),
    requirements:project(input.agProgress ?? input.ag_progress,row=>({
      subject:text(row.subject),yearsCompleted:numeric(row.years_completed),yearsRequired:numeric(row.years_required),
    })),
    credentials:project(input.certificates,credentialFields),
    activities:project(input.activities,row=>({name:text(row.activity_name,row.title,row.name),hours:numeric(row.total_hours ?? row.hours ?? row.volunteer_hours)})),
    badges:project(input.badges,row=>({name:text(row.badge_name,row.name,row.title,object(row.badges).name)})),
    posts:project(input.posts,row=>({title:text(row.title,row.name)})),
  };
}
