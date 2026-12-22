-- A safety flag and a self-reported outcome are independent of sponsor decisions.
create table private.scholarship_tracking (
  learner uuid not null references public.profiles(id),
  listing uuid not null references public.marketplace_opportunities(id),
  reported_at timestamptz,
  outcome text check(outcome in ('submitted','awarded','declined')),
  primary key(learner,listing)
);
alter table private.scholarship_tracking enable row level security;
revoke all on private.scholarship_tracking from public,anon,authenticated,service_role;

create function private.scholarship_action(item uuid, op text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  current_row private.scholarship_tracking%rowtype;
begin
  if actor is null or not private.current_user_is_onboarded_learner()
    or not exists (select from public.profiles where id=actor and is_active)
    then raise insufficient_privilege; end if;
  if op in ('report','submitted') then
    perform 1 from public.marketplace_opportunities where id=item and status='published'
      and opportunity_type='scholarship' for share;
    if not found then raise insufficient_privilege; end if;
    insert into private.scholarship_tracking(learner,listing)
      values(actor,item) on conflict do nothing;
  end if;
  select * into current_row from private.scholarship_tracking where learner=actor and listing=item for update;
  if not found then raise insufficient_privilege; end if;
  if op='report' then
    update private.scholarship_tracking set reported_at=coalesce(reported_at,clock_timestamp())
      where learner=actor and listing=item returning * into current_row;
  elsif op in ('submitted','awarded','declined') and
    ((op='submitted' and current_row.outcome is null) or current_row.outcome in ('submitted',op)) then
    update private.scholarship_tracking set outcome=op
      where learner=actor and listing=item returning * into current_row;
  elsif op is distinct from 'read' then raise insufficient_privilege;
  end if;
  return jsonb_build_object('reported_at',current_row.reported_at,'self_reported',current_row.outcome);
end $$;
revoke all on function private.scholarship_action(uuid,text) from public,anon,authenticated,service_role;
