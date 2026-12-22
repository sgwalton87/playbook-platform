-- Provision independently of learners. One authority per owner, source and supervisor.
create table private.dsr_authority (
 id uuid primary key default gen_random_uuid(),
 learner uuid not null references public.profiles(id) on delete cascade,
 supervisor uuid not null references public.profiles(id) on delete cascade,
 kind text not null check(kind in ('activity','accomplishment')),
 source_id uuid not null, organization text not null check(btrim(organization)<>''),
 signer text not null check(btrim(signer)<>''), email text not null,
 expires_at timestamptz not null check(isfinite(expires_at)), revoked_at timestamptz,
 relationship_id uuid, check(supervisor<>learner)
);
create unique index dsr_one_active on private.dsr_authority(learner,kind,source_id) where revoked_at is null;
create table private.dsr_reviews (
 token text primary key, authority uuid not null references private.dsr_authority(id) on delete cascade,
 snapshot jsonb not null, invitation jsonb not null, receipt jsonb,
 created_at timestamptz not null default clock_timestamp(), cancelled boolean not null default false
);
create index dsr_recent on private.dsr_reviews(authority,created_at desc);
create table private.dsr_register (
 serial text primary key, learner uuid not null references public.profiles(id) on delete cascade,
 proofs text[] not null, receipt jsonb not null, revoked_at timestamptz
);
alter table private.dsr_authority enable row level security;
alter table private.dsr_reviews enable row level security;
alter table private.dsr_register enable row level security;
revoke all on private.dsr_authority,private.dsr_reviews,private.dsr_register from public,anon,authenticated;

-- A change followed by a reversal must not revive proof.
create function private.dsr_invalidate() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update private.dsr_reviews r set cancelled=true from private.dsr_authority a
 where a.id=r.authority and a.kind=tg_argv[0] and a.source_id=old.id and not r.cancelled;
 return null;
end $$;
revoke all on function private.dsr_invalidate() from public,anon,authenticated;
-- Some installations have no legacy activity store. Do not create a second
-- source of truth or grant access there. Accomplishment review still works.
do $adapter$
begin
 if to_regclass('public.student_activities') is null then
  create view private.dsr_activity_source as select null::uuid id,null::uuid student_id,
   null::text activity_name,null::text activity_type,null::text role_title,null::text organization,
   null::numeric total_hours,null::text description,null::timestamptz created_at where false;
 else
  create view private.dsr_activity_source as select id,student_id,activity_name,activity_type,
   role_title,organization,total_hours,description,created_at from public.student_activities;
  create trigger dsr_activity_change after update or delete on public.student_activities
 for each row execute function private.dsr_invalidate('activity');
 end if;
end $adapter$;
revoke all on private.dsr_activity_source from public,anon,authenticated;
create trigger dsr_award_change after update or delete on public.achievements
 for each row execute function private.dsr_invalidate('accomplishment');

-- An active connection alone does not permit access. Match the approved
-- institution and verified address too. Disclosure still requires per-entry consent.
create view private.dsr_supervisors as
 select r.id,r.scholar_id,r.supporter_id,p.full_name as signer,v.school,lower(u.email) as email
 from public.support_relationships r
 join (
  select coach_user_id as person,school,official_school_email as email,'coach' as role from public.coach_verification_requests where status='approved'
  union all select educator_user_id,school,official_edu_email,'educator' from public.educator_verification_requests where status='approved'
  union all select counselor_user_id,school,official_email,'counselor' from public.counselor_verification_requests where status='approved'
 ) v on v.person=r.supporter_id and v.role=r.relationship
 join public.profiles p on p.id=v.person and p.is_active and coalesce(p.profile_mode,p.role)=case v.role when 'counselor' then 'high-school-counselor' else v.role end
 join auth.users u on u.id=p.id and lower(u.email)=lower(v.email) and u.email_confirmed_at is not null
 where r.status='active' and r.ended_at is null and r.scholar_id<>r.supporter_id and lower(r.supporter_email)=lower(u.email);
create view private.dsr_sources as
 select b.profile_id as learner,a.id,'accomplishment' as kind,a.title,a.organization from public.achievements a
 join public.playbook_records b on b.id=a.record_id and b.deleted_at is null and b.status='active' where a.deleted_at is null
 union all select student_id,id,'activity',activity_name,organization from private.dsr_activity_source;
revoke all on private.dsr_supervisors,private.dsr_sources from public,anon,authenticated;

create view private.dsr_current as
 select s.learner, s.id, s.supervisor, jsonb_build_object(
 'id',s.id,'supervisor',s.supervisor,'email',s.email,'signer',s.signer,
 'expiresAt',floor(extract(epoch from s.expires_at)*1000),'authorized',true,'revoked',false,
 'entry', jsonb_build_object('id',s.source_id,'kind',s.kind,'owner',s.learner,
 'name',p.full_name,'revision',jsonb_build_array(p.full_name,s.signer,s.organization,
 a.updated_at,t.created_at,a.category,a.role,t.activity_type,t.role_title)::text,
 'title',coalesce(a.title,t.activity_name),'organization',s.organization,
 'dates',concat_ws(' – ',a.start_date,a.end_date),'hours',t.total_hours::numeric,
 'details',concat_ws(' · ',a.category,a.role,t.activity_type,t.role_title,a.description,t.description))) as snapshot
 from private.dsr_authority s
 join public.profiles p on p.id=s.learner and p.is_active and p.onboarding_completed
 and coalesce(p.profile_mode::text,p.role::text) in ('scholar','scholar-athlete','transition-youth')
 join public.profiles v on v.id=s.supervisor and v.is_active
 join auth.users u on u.id=v.id and u.email_confirmed_at is not null and lower(u.email)=lower(s.email)
 left join public.achievements a on s.kind='accomplishment' and a.id=s.source_id and a.deleted_at is null
 left join public.playbook_records b on b.id=a.record_id and b.profile_id=s.learner and b.deleted_at is null and b.status='active'
 left join private.dsr_activity_source t on s.kind='activity' and t.id=s.source_id and t.student_id=s.learner
 where (s.relationship_id is null or exists(select 1 from private.dsr_supervisors x
 where x.id=s.relationship_id and x.scholar_id=s.learner and x.supporter_id=s.supervisor
 and x.email=s.email and x.school=s.organization and x.signer=s.signer))
 and s.revoked_at is null and s.expires_at>now() and (b.id is not null or t.id is not null)
 and btrim(p.full_name)<>'' and lower(coalesce(nullif(btrim(coalesce(a.organization,t.organization)),''),s.organization))=lower(s.organization);
revoke all on private.dsr_current from public,anon,authenticated;

-- Server adapter supplies authenticated actor. No client role can invoke these operations.
create function public.dsr_exchange(op text, actor uuid, payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 item private.dsr_current; reg private.dsr_register; result jsonb; target uuid:=actor;
 token_id text:=payload->>'token'; proof jsonb:=payload->'invitation';
begin
 if op='lookup' then
  select * into strict reg from private.dsr_register where serial=payload->>'serial' and revoked_at is null;
  target:=reg.learner;
 end if;
 if target is null then raise insufficient_privilege; end if;
 if op='unassigned' then
  return (select coalesce(jsonb_agg(jsonb_build_object('kind',x.kind,'id',x.id,'title',x.title,'organization',x.organization) order by x.title),'[]')
  from private.dsr_sources x where x.learner=actor and not exists(select 1 from private.dsr_current c
  where c.learner=actor and c.snapshot->'entry'->>'id'=x.id::text and c.snapshot->'entry'->>'kind'=x.kind));
 elsif op='match' then
  perform pg_advisory_xact_lock(hashtext(actor::text));
  update private.dsr_authority old_scope set revoked_at=now()
   where learner=actor and revoked_at is null and kind=payload->>'kind' and source_id=(payload->>'id')::uuid
    and (expires_at<=now() or (relationship_id is not null and not exists(
     select 1 from private.dsr_current live where live.id=old_scope.id)));
  insert into private.dsr_authority(learner,supervisor,kind,source_id,organization,signer,email,expires_at,relationship_id)
   select actor,v.supporter_id,x.kind,x.id,v.school,v.signer,v.email,now()+interval '1 year',v.id
   from private.dsr_sources x join private.dsr_supervisors v on v.scholar_id=x.learner
   where x.learner=actor and x.id=(payload->>'id')::uuid and x.kind=payload->>'kind'
    and v.email=lower(btrim(payload->>'email')) and lower(v.signer)=lower(btrim(payload->>'signer'))
    and lower(v.school)=lower(btrim(payload->>'organization'))
    and lower(coalesce(nullif(btrim(x.organization),''),v.school))=lower(v.school)
   order by v.id limit 1;
  if not found then raise insufficient_privilege; end if;
  return 'true';
 elsif op in ('list','lookup','register') then
  select coalesce(jsonb_agg(jsonb_build_object('assignment',c.snapshot,'entry',c.snapshot->'entry',
    'token',r.token,'receipt',r.receipt,'until',r.invitation->'expiresAt') order by c.id),'[]') into result
  from private.dsr_current c left join lateral (
   select * from private.dsr_reviews d where d.authority=c.id and d.snapshot=c.snapshot and not d.cancelled
   order by d.created_at desc limit 1
  ) r on true where c.learner=target and (op='list' or
   (r.receipt->>'decision'='confirmed' and (op='register' or r.token=any(reg.proofs))));
  if op='lookup' then
   if jsonb_array_length(result)<>cardinality(reg.proofs) then raise insufficient_privilege; end if;
   return jsonb_build_object('owner',target,'receipt',reg.receipt,'states',result);
  elsif op='register' then
   if result='[]' or result is distinct from payload->'states' then raise insufficient_privilege; end if;
   insert into private.dsr_register(serial,learner,proofs,receipt)
    values(payload->'receipt'->>'serial',actor,array(select x->>'token' from jsonb_array_elements(result) x),payload->'receipt');
   return 'true';
  end if;
  return result;
 elsif op='invite' then
  perform pg_advisory_xact_lock(hashtext(actor::text));
  select * into strict item from private.dsr_current where learner=actor and id=(proof->>'assignment')::uuid;
  if item.snapshot is distinct from payload->'snapshot' or
    (select count(*) from private.dsr_reviews d join private.dsr_authority s on s.id=d.authority
     where s.learner=actor and d.created_at>now()-interval '1 day')>=20 or
    exists(select 1 from private.dsr_reviews d where d.authority=item.id and not d.cancelled and
      d.snapshot=item.snapshot and (d.receipt->>'decision'='confirmed' or
      (d.receipt is null and (d.invitation->>'expiresAt')::bigint>extract(epoch from now())*1000)))
   then raise insufficient_privilege; end if;
  insert into private.dsr_reviews(token,authority,snapshot,invitation)
   values(proof->>'tokenHash',item.id,item.snapshot,proof);
  return 'true';
 elsif op='cancel' then
  update private.dsr_reviews d set cancelled=true from private.dsr_authority s
   where s.id=d.authority and s.learner=actor and d.token=token_id and d.receipt is null;
  return 'true';
 elsif op in ('open','decide') then
  select jsonb_build_object('snapshot',c.snapshot,'invitation',d.invitation) into strict result
    from private.dsr_reviews d join private.dsr_current c on c.id=d.authority
    where d.token=token_id and c.supervisor=actor and d.snapshot=c.snapshot and not d.cancelled
    and d.receipt is null and (d.invitation->>'expiresAt')::bigint>extract(epoch from clock_timestamp())*1000
    for update of d;
  if op='open' then return result; end if;
  if result->'snapshot' is distinct from payload->'snapshot' or payload->'receipt'->>'digest' is distinct from result->'invitation'->>'digest'
    then raise insufficient_privilege; end if;
  update private.dsr_reviews set receipt=payload->'receipt' where token=token_id and receipt is null and not cancelled;
  if not found then raise insufficient_privilege; end if;
  return 'true';
 end if;
 raise insufficient_privilege;
end $$;
revoke all on function public.dsr_exchange(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.dsr_exchange(text,uuid,jsonb) to service_role;
