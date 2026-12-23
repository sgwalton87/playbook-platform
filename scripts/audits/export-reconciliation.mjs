import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { verifyPortableScope } from "./portable-scope.mjs";

// Read only the fields covered by the two private JSON downloads. The caller
// supplies the disposable database connection, never an app session or URL.
export function ownerQuery(id, activities) {
  assert.match(id, /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
  assert.ok(typeof activities === "boolean");
  const filter = "user_id='" + id + "'";
  const rows = query => "coalesce((select json_agg(r) from ("+query+") r),'[]'::json)";
  return `with active as (
    select id,summary from public.playbook_records
    where profile_id='${id}' and status='active' and deleted_at is null
  ) select json_build_object(
    'summary',(select summary from active),
    'achievements',${rows("select id,title,category,description,created_at from public.achievements where record_id in (select id from active) and deleted_at is null")},
    'activities',${activities ? rows("select id,activity_name,total_hours,to_jsonb(a)->>'volunteer_hours' as volunteer_hours from public.student_activities a where student_id='"+id+"'") : "'[]'::json"},
    'requirements',${rows("select id,subject,years_completed,years_required from public.ag_progress where "+filter)},
    'credentials',${rows("select id,credential_name,issued_at,course_slug from public.learning_credentials where revoked_at is null and "+filter)},
    'badges',${rows("select id,badge_name from public.achievement_badges b where (b.badge_key <> 'course-complete' or exists (select 1 from public.learning_credentials c where c.user_id=b.user_id and c.course_slug=b.source_id and c.revoked_at is null)) and "+filter)}
  ) as snapshot`;
}

const label = v => typeof v === "string" ? v.trim() || null : null;
const number = v => {
  if (typeof v !== "number" && !(typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim()))) return null;
  return Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
};

export function reconcile(path, data, source) {
  verifyPortableScope(path, data, source.badges);
  const mappings = {
    credentials: r => ({name:label(r.credential_name),issuedAt:label(r.issued_at),courseSlug:label(r.course_slug)}),
    requirements: r => ({subject:label(r.subject),yearsCompleted:number(r.years_completed),yearsRequired:number(r.years_required)}),
    badges: r => ({name:label(r.badge_name)}),
  };
  if (path === "record/export") {
    assert.ok(source.summary === data.summary, "Record summary mismatch");
    mappings.activities = r => ({name:label(r.activity_name),hours:number(r.total_hours ?? r.volunteer_hours)});
    mappings.achievements = r => ({title:r.title,category:r.category,description:r.description,savedAt:r.created_at});
  }
  for (const [name, project] of Object.entries(mappings)) {
    const expected = new Map(source[name].map(r => [r.id,{sourceId:r.id,...project(r)}]));
    assert.ok(expected.size === source[name].length && expected.size === data[name].length &&
      data[name].every(row => isDeepStrictEqual(row,expected.get(row.sourceId))),
    "Source reconciliation failed for " + name);
  }
}
