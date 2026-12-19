-- M40: the learner's issuance and standing in one database snapshot.
-- Deploy this read migration before its app readers; it does not enable decision writes.
begin;

create function public.read_my_course_credential_standing(
  p_expected_owner uuid,
  p_after uuid default null,
  p_course text default null,
  p_fields text default 'basic'
) returns table (
  id uuid, credential_name text, issued_at timestamptz, course_slug text,
  completed_modules integer, standing text, standing_version integer, standing_since timestamptz
)
language plpgsql stable security definer set search_path = pg_catalog as $$
declare
  actor uuid := auth.uid();
begin
  -- Signed-in browsers can read only their own approved fields. Expected owner is
  -- a guard against session swaps, never a selector for a different learner.
  if actor is null or actor is distinct from p_expected_owner or
     auth.jwt()->>'role' is distinct from 'authenticated' or
     auth.jwt()->'is_anonymous' is distinct from 'false'::jsonb then
    raise exception 'Credential standing unavailable' using errcode = '42501';
  end if;
  if p_fields is null or p_fields not in ('basic','course','evidence','id') or
     (p_course is not null and (length(p_course) > 160 or length(trim(p_course)) < 1)) then
    raise exception 'Credential standing unavailable' using errcode = '22023';
  end if;

  return query
  select c.id,
    case when p_fields <> 'id' then c.credential_name end,
    case when p_fields <> 'id' then c.issued_at end,
    case when p_fields in ('course','evidence') then c.course_slug end,
    case when p_fields = 'evidence'
      and jsonb_typeof(c.evidence->'completed_modules') = 'number'
      and (c.evidence->>'completed_modules') ~ '^[1-9][0-9]{0,5}$'
      then (c.evidence->>'completed_modules')::integer end,
    case when d.action = 'withdraw' then 'withdrawn' else 'active' end,
    coalesce(d.version,0), coalesce(d.decided_at,c.issued_at)
  from public.learning_credentials c
  left join lateral (
    select e.action,e.version,e.decided_at
    from credential_governance.credential_decisions e
    where e.credential_id = c.id order by e.version desc limit 1
  ) d on true
  where c.user_id = actor and (p_after is null or c.id > p_after)
    and (p_course is null or c.course_slug = p_course)
  order by c.id limit 100;
end;
$$;
revoke all on function public.read_my_course_credential_standing(uuid,uuid,text,text)
from public, anon, authenticated, service_role;
grant execute on function public.read_my_course_credential_standing(uuid,uuid,text,text) to authenticated;

commit;
