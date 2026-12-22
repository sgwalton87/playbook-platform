-- Only the narrow public wrappers are exposed through PostgREST.
create table private.office_cases (
 id uuid primary key default gen_random_uuid(),
 topic text not null check(topic in ('Account access','Program question','Technical problem','Other')),
 subject text not null check(char_length(subject) between 4 and 160),
 state text not null default 'Open' check(state in ('Open','In progress','Resolved')),
 created_by uuid not null, create_request_id uuid not null, owner_id uuid, resolution text,
 unique (created_by, create_request_id),
 updated_at timestamptz not null default now()
);
create index office_cases_updated on private.office_cases(updated_at desc);
create table private.office_history (
 id uuid primary key default gen_random_uuid(), case_id uuid references private.office_cases,
 actor uuid not null, action text not null, recorded_at timestamptz not null default now()
);
create index office_history_time on private.office_history(recorded_at desc);
alter table private.office_cases enable row level security;
alter table private.office_history enable row level security;
revoke all on private.office_cases, private.office_history from public,anon,authenticated;

create function private.office_v1(section text, term text, page_number integer, command jsonb, role_filter text[])
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 uid uuid := auth.uid();
 ticket uuid;
 enrollment_total bigint;
 operation text := command->>'action';
 summary jsonb := '{}'::jsonb;
 rows_out jsonb;
 needle text := lower(trim(coalesce(term,'')));
begin
 if uid is null or not private.current_user_is_platform_operator() or not exists (
    select 1 from public.profiles p where p.id=uid and p.is_active is true
     and (p.role::text in ('admin','founder') or p.is_admin is true)
 ) then raise insufficient_privilege; end if;
 if page_number is null or page_number not between 0 and 10000 or length(needle)>100 then
    raise exception 'Invalid office query';
 end if;
 if command is not null then
   if section is distinct from 'support' then raise insufficient_privilege; end if;
   if operation='Create' then
     -- The unique key serializes concurrent retries, including a lost first response.
     insert into private.office_cases(topic,subject,created_by,create_request_id)
       values(command->>'topic',trim(command->>'subject'),uid,(command->>'requestId')::uuid)
       on conflict (created_by,create_request_id) do nothing returning id into ticket;
     if ticket is null then
       if not exists (
         select 1 from private.office_cases c
         where c.created_by=uid and c.create_request_id=(command->>'requestId')::uuid
           and c.topic=command->>'topic' and c.subject=trim(command->>'subject')
       ) then raise exception 'Case request does not match the original submission'; end if;
       -- The original action already wrote its audit event in the same transaction.
       return jsonb_build_object('saved',true);
     end if;
   elsif operation='Claim' then
     update private.office_cases set state='In progress',owner_id=uid,updated_at=now()
       where id=(command->>'id')::uuid and state='Open' returning id into ticket;
   elsif operation='Resolve' and length(trim(command->>'resolution')) between 4 and 200 then
     update private.office_cases set state='Resolved',resolution=trim(command->>'resolution'),updated_at=now()
       where id=(command->>'id')::uuid and state='In progress' and owner_id=uid returning id into ticket;
   end if;
   if ticket is null then raise exception 'Check the current case status'; end if;
   insert into private.office_history(case_id,actor,action) values(ticket,uid,operation);
   return jsonb_build_object('saved',true);
 end if;
 if section in ('overview','reports') then
   select jsonb_build_object(
     'Profiles',count(*),'Active accounts',count(*) filter(where is_active),
     'Joined in 30 days',count(*) filter(where created_at>=now()-interval '30 days'),
     'Module completions in 30 days',(select count(*) from public.learning_module_progress where completed_at>=now()-interval '30 days'),
     'Verified attendance',(select count(*) from public.community_event_attendance where attended and verified_at is not null),

     'Open reports',(select count(*) from public.moderation_reports where status in ('open','reviewing')),
     'Unresolved cases',(select count(*) from private.office_cases where state<>'Resolved')
   ) into summary from public.profiles;
   if private.current_user_is_verification_reviewer() then
     summary := summary || jsonb_build_object('Verification requests',(select count(*) from public.get_verification_review_queue()));
   end if;
   -- Hosted legacy enrollments are optional and distinct from module completions.
   if to_regclass('public.enrollments') is not null then
     execute 'select count(*) from public.enrollments' into enrollment_total;
     summary := summary || jsonb_build_object('Course enrollments',enrollment_total);
   end if;
 end if;
 select coalesce(jsonb_agg(to_jsonb(page_rows)),'[]'::jsonb) into rows_out from (
 select * from (
   select 'people' area,p.id::text ref,coalesce(nullif(trim(p.full_name),''),p.username,'Unnamed profile') label,
   coalesce(nullif(p.profile_mode,''),p.role::text,'Unassigned') kind,
   case when p.is_active then 'Active' else 'Inactive' end || ' · ' || coalesce(p.verification_status::text,'Unverified') status,
   p.created_at stamp, case when p.onboarding_completed then 'Onboarded' else 'Onboarding incomplete' end detail
   from public.profiles p
   union all select 'schools',id::text,coalesce(school,school_district),school_district,status::text,submitted_at,'District application' from public.district_verification_requests
   union all select 'colleges',id::text,college_name,department,status::text,submitted_at,'Admissions application' from public.admissions_verification_requests
   union all select 'partners',id::text,name,'Brand',case when active then 'Active' else 'Inactive' end,updated_at,category from public.brand_partners
   union all select 'partners',id::text,organization_name,'Community',status::text,submitted_at,organization_type::text from public.community_partner_verification_requests
   union all select 'courses',slug,title,'Curriculum',status::text,null,pillar::text from public.learning_courses
   union all select 'events',e.id::text,title,event_type::text,status::text,starts_at,
   (select count(*) from public.community_event_attendance a where a.event_id=e.id and a.attended and a.verified_at is not null)::text || ' verified attendees' from public.community_events e
   union all select 'communications',id::text,coalesce(organization_name,'Verification email'),outcome::text,delivery_status::text,created_at,attempt_count::text || ' attempts' from public.verification_communications
   union all select 'security',id::text,request_type::text,'Verification',new_status::text,created_at,previous_status::text from public.verification_review_events
   union all select 'security',id::text,event_type::text,'Relationship',new_status::text,occurred_at,previous_status::text from public.relationship_security_events
   union all select 'security',id::text,'Case '||left(case_id::text,8),'Support',action,recorded_at,'Operator '||left(actor::text,8) from private.office_history
   union all select 'support',id::text,subject,topic,state,updated_at,
   case when state='Resolved' then resolution when owner_id=uid then 'Assigned to me' when owner_id is not null then 'Assigned' else 'Unassigned' end from private.office_cases
   union all select 'reports',role::text,coalesce(role::text,'Unassigned'),'Accounts',count(*)::text,null,
   count(*) filter(where is_active)::text || ' active' from public.profiles group by role
 ) data where area=section and (role_filter is null or kind=any(role_filter)) and (needle='' or strpos(lower(concat_ws(' ',label,kind,status,ref)),needle)>0)
 order by stamp desc nulls last,label,ref,kind limit 26 offset 25*page_number
 ) page_rows;
 return jsonb_build_object('metrics',summary,'rows',rows_out,'asOf',now());
end $$;
create function public.office_v1(section text, term text default '',page_number integer default 0,command jsonb default null,role_filter text[] default null)
returns jsonb language sql security invoker set search_path='' as $$
 select private.office_v1(section,term,page_number,command,role_filter);
$$;
revoke all on function private.office_v1(text,text,integer,jsonb,text[]),public.office_v1(text,text,integer,jsonb,text[]) from public,anon;
grant execute on function private.office_v1(text,text,integer,jsonb,text[]),public.office_v1(text,text,integer,jsonb,text[]) to authenticated;
