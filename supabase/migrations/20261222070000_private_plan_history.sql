-- No runtime grants. A save is explicit and the caller supplies the last seen revision.
create table private.goal_revisions (
  owner_id uuid not null references public.profiles(id),
  revision bigint not null check(revision>0),
  path text not null check(length(btrim(path)) between 1 and 80),
  motivation text not null check(length(motivation)<=240),
  evidence text not null check(length(evidence)<=240),
  first_step text not null check(length(first_step)<=240),
  restored_from bigint,
  primary key(owner_id,revision),
  foreign key(owner_id,restored_from) references private.goal_revisions(owner_id,revision)
);
create table private.resume_copies (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  source_ids uuid[] not null,
  sections jsonb not null,
  expires_at timestamptz not null check(isfinite(expires_at)),
  withdrawn_at timestamptz,
  erasure_requested_at timestamptz
);
create index resume_owner_expiry on private.resume_copies(owner_id,expires_at);
alter table private.goal_revisions enable row level security;
alter table private.resume_copies enable row level security;
revoke all on private.goal_revisions,private.resume_copies from public,anon,authenticated,service_role;

create function private.goal_history(p_expected bigint default null,p_fields text[] default null,p_restore bigint default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  latest bigint;
begin
  if actor is null or not private.current_user_is_onboarded_learner()
    or not exists(select from public.profiles where id=actor and is_active)
    then raise insufficient_privilege; end if;
  if p_expected is not null then
    perform pg_advisory_xact_lock(hashtextextended('goal:'||actor::text,0));
    select coalesce(max(revision),0) into latest from private.goal_revisions where owner_id=actor;
    if latest<>p_expected then raise exception 'Reload before saving' using errcode='40001'; end if;
    if p_restore is not null and p_fields is null then
      insert into private.goal_revisions
        select actor,latest+1,path,motivation,evidence,first_step,revision
        from private.goal_revisions where owner_id=actor and revision=p_restore;
      if not found then raise insufficient_privilege; end if;
    elsif p_restore is null and array_ndims(p_fields)=1 and array_lower(p_fields,1)=1 and cardinality(p_fields)=4 then
      insert into private.goal_revisions values(actor,latest+1,btrim(p_fields[1]),p_fields[2],p_fields[3],p_fields[4],null);
    else raise invalid_parameter_value;
    end if;
  elsif p_fields is not null or p_restore is not null then raise invalid_parameter_value;
  end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('revision',revision,'path',path,'motivation',motivation,
    'evidence',evidence,'firstStep',first_step,'restoredFrom',restored_from) order by revision),'[]'::jsonb)
    from private.goal_revisions where owner_id=actor);
end $$;
revoke all on function private.goal_history(bigint,text[],bigint) from public,anon,authenticated,service_role;

-- A credential excerpt for the owner only. No public links or caller-authored verification claims.
create function private.resume_copy(op text, k uuid default null, sources uuid[] default null, deadline timestamptz default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  r private.resume_copies%rowtype;
  entries jsonb;
begin
  if actor is null or not exists(select from public.profiles where id=actor and is_active)
    or not private.current_user_is_onboarded_learner() then raise insufficient_privilege; end if;
  if op='create' then
    if k is not null or deadline is null or not isfinite(deadline) or deadline<=clock_timestamp()
      or sources is null or cardinality(sources) not between 1 and 50 or array_ndims(sources)<>1
      or (select count(distinct x) from unnest(sources) x)<>cardinality(sources)
      then raise invalid_parameter_value; end if;
    select jsonb_agg(jsonb_build_object('id',c.id,'title',c.credential_name,'course',c.course_slug,
      'issuedAt',c.issued_at,'issuer','Playbook Learning') order by s.position)
      into entries from unnest(sources) with ordinality s(id,position)
      join public.learning_credentials c on c.id=s.id and c.user_id=actor and c.revoked_at is null;
    if jsonb_array_length(entries) is distinct from cardinality(sources) then raise insufficient_privilege; end if;
    insert into private.resume_copies(owner_id,source_ids,sections,expires_at)
      values(actor,sources,entries,deadline) returning * into r;
    return jsonb_build_object('id',r.id,'expiresAt',r.expires_at);
  end if;
  select * into r from private.resume_copies where id=k and owner_id=actor for update;
  if not found then raise insufficient_privilege; end if;
  if op in ('withdraw','request-erasure') then
    update private.resume_copies set withdrawn_at=coalesce(withdrawn_at,clock_timestamp()),
      erasure_requested_at=case when op='request-erasure' then coalesce(erasure_requested_at,clock_timestamp())
        else erasure_requested_at end where id=k returning * into r;
    return jsonb_build_object('withdrawnAt',r.withdrawn_at,'erasureRequestedAt',r.erasure_requested_at);
  end if;
  if op is distinct from 'export' or r.withdrawn_at is not null or r.expires_at<=clock_timestamp()
    or (select count(*) from public.learning_credentials where id=any(r.source_ids)
      and user_id=actor and revoked_at is null)<>cardinality(r.source_ids)
    then raise insufficient_privilege; end if;
  return jsonb_build_object('version',1,'credentials',r.sections,'expiresAt',r.expires_at);
end $$;
revoke all on function private.resume_copy(text,uuid,uuid[],timestamptz) from public,anon,authenticated,service_role;
