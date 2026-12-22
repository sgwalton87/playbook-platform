-- Owner reads only. The issuer is the canonical Playbook course transaction,
-- never an organization supplied by a learner or inferred from a course title.
create view public.resume_learning_proof with (security_invoker=true) as
 select c.id,c.user_id,c.course_slug,c.credential_name,c.issued_at,
        'Playbook Learning'::text as issuer,'completed'::text as outcome,
        'current'::text as verification
 from public.learning_credentials c
 where c.user_id=(select auth.uid()) and c.revoked_at is null
   and jsonb_typeof(c.evidence->'completed_modules')='number'
   and jsonb_typeof(c.evidence->'required_modules')='number'
   and c.evidence->'required_modules' > '0'::jsonb
   and c.evidence->'completed_modules' >= c.evidence->'required_modules'
   and exists(select 1 from public.achievement_badges b where b.user_id=c.user_id
     and b.badge_key='course-complete' and b.source_type='course' and b.source_id=c.course_slug)
   and exists(select 1 from public.reward_events r where r.scholar_id=c.user_id
     and r.event_type='course.completed' and r.source_id=c.course_slug and r.processed is true);
revoke all on public.resume_learning_proof from public,anon,authenticated;
grant select on public.resume_learning_proof to authenticated;
