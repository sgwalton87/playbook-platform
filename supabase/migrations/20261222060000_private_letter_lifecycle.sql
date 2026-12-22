-- Dormant pending release review. Never read letter_text or copied request evidence.
create table private.letter_invites (
  id uuid primary key default gen_random_uuid(),
  scholar uuid not null references public.profiles(id),
  relationship_id uuid not null,
  writer uuid not null references public.profiles(id),
  expires_at timestamptz not null check(isfinite(expires_at)),
  state text not null default 'invited' check(state in ('invited','accepted','declined','submitted','withdrawn')),
  reminders boolean not null default false,
  credential uuid references public.learning_credentials(id) on delete set null,
  draft text,
  cited uuid,
  check (scholar <> writer)
);
create table private.letter_submissions (
  invite uuid primary key references private.letter_invites(id),
  body text not null,
  source_id uuid,
  submitted_at timestamptz not null default clock_timestamp()
);
create table private.letter_audit (
  invite uuid not null references private.letter_invites(id),
  action text not null,
  occurred_at timestamptz not null default clock_timestamp()
);
create index letter_history on private.letter_audit(invite,occurred_at);
alter table private.letter_invites enable row level security;
alter table private.letter_submissions enable row level security;
alter table private.letter_audit enable row level security;
revoke all on private.letter_invites, private.letter_submissions, private.letter_audit
  from public, anon, authenticated, service_role;

-- Authenticated account IDs only. The invitation ID alone confers no authority.
create function private.invite_letter(p_link uuid, p_end timestamptz) returns uuid
language plpgsql security definer set search_path='' as $$
declare actor uuid := auth.uid(); k uuid; p_writer uuid;
begin
  select supporter_id into p_writer from public.support_relationships where id=p_link and scholar_id=actor and relationship='mentor' and status='active' and ended_at is null;
  if p_writer is null or actor is null or actor=p_writer or not coalesce(private.current_user_is_onboarded_learner(),false)
    or p_end is null or p_end<=clock_timestamp() or not isfinite(p_end)
    or not exists (select from public.profiles where id=actor and is_active)
    or not exists (select from public.profiles where id=p_writer and is_active and role::text='mentor')
    or private.user_block_exists(actor,p_writer) then raise insufficient_privilege; end if;
  insert into private.letter_invites(scholar,relationship_id,writer,expires_at) values(actor,p_link,p_writer,p_end) returning id into k;
  insert into private.letter_audit values(k,'invited',default);
  return k;
end $$;
revoke all on function private.invite_letter(uuid,timestamptz) from public,anon,authenticated,service_role;

create function private.letter_action(k uuid, op text, ref uuid default null, content text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  actor uuid := auth.uid();
  r private.letter_invites%rowtype;
  source_title text;
  result jsonb := '{}'::jsonb;
begin
  select * into r from private.letter_invites where id=k and actor in (scholar,writer) for update;
  if not found or r.state in ('withdrawn','declined') then raise insufficient_privilege; end if;
  if op='withdraw' and actor in (r.scholar,r.writer) then
    update private.letter_invites set state='withdrawn',credential=null,draft=null,cited=null,reminders=false where id=k;
  elsif r.expires_at<=clock_timestamp() or private.user_block_exists(r.scholar,r.writer)
    or not exists (select from public.support_relationships where id=r.relationship_id and scholar_id=r.scholar and supporter_id=r.writer and relationship='mentor' and status='active' and ended_at is null)
    or not exists (select from public.profiles where id=r.scholar and is_active and coalesce(profile_mode,role) in ('scholar','scholar-athlete','transition-youth') and onboarding_completed)
    or not exists (select from public.profiles where id=r.writer and is_active and role::text='mentor') then
    raise insufficient_privilege;
  elsif op='status' then
    return jsonb_build_object('state',r.state,'reminder_allowed',r.state='accepted' and r.reminders);
  elsif actor=r.scholar then
    if op is distinct from 'reference' or r.state not in ('invited','accepted') then raise insufficient_privilege; end if;
    if ref is not null and not exists (select from public.learning_credentials where id=ref and user_id=actor and revoked_at is null)
      then raise insufficient_privilege; end if;
    update private.letter_invites set credential=ref,
      draft=case when cited is null then draft end, cited=null where id=k;
  elsif r.state='invited' and op in ('accept','decline') then
    update private.letter_invites set state=case when op='accept' then 'accepted' else 'declined' end where id=k;
  elsif r.state='submitted' and op in ('submit','read') then
    if op='submit' then return jsonb_build_object('receipt',k); end if;
    if exists (select from private.letter_submissions s where s.invite=k and s.source_id is not null
      and not exists(select from public.learning_credentials c where c.id=s.source_id and c.user_id=r.scholar and c.revoked_at is null))
      then raise insufficient_privilege; end if;
    return (select jsonb_build_object('body',body,'assisted',source_id is not null) from private.letter_submissions where invite=k);
  elsif r.state='accepted' then
    select credential_name into source_title from public.learning_credentials
      where id=r.credential and user_id=r.scholar and revoked_at is null for share;
    if op='preview' then
      return case when source_title is null then '{}'::jsonb else jsonb_build_object('id',r.credential,'name',source_title) end;
    elsif op in ('opt-in','opt-out') then
      update private.letter_invites set reminders=(op='opt-in') where id=k;
    elsif op='assist' then
      -- No model or arbitrary claims. Rebuild the citation on every read and on submission.
      if ref is null or ref is distinct from r.credential or source_title is null or content is not null
        then raise insufficient_privilege; end if;
      update private.letter_invites set cited=ref,draft=null where id=k;
    elsif op in ('draft','upload-text') then
      if content is null or content !~ '[^[:space:]]' or octet_length(content)>16000
        or content ~ '[[:cntrl:]]' and regexp_replace(content,E'[\r\n\t]','','g') ~ '[[:cntrl:]]'
        or (op='upload-text' and (content like '%<%' or content like '%>%' or content like '%PDF-%'))
        then raise invalid_parameter_value; end if;
      update private.letter_invites set draft=content,cited=null where id=k;
    elsif op in ('read','submit') then
      if r.cited is not null then
        if source_title is null or r.cited is distinct from r.credential then raise insufficient_privilege; end if;
        r.draft := format('Template-assisted. Playbook Learning records “%s” [credential %s].',source_title,r.cited);
      end if;
      if op='read' then return jsonb_build_object('draft',r.draft,'assisted',r.cited is not null); end if;
      if r.draft is null then raise insufficient_privilege; end if;
      insert into private.letter_submissions(invite,body,source_id) values(k,r.draft,r.cited);
      update private.letter_invites set state='submitted',draft=null,cited=null,reminders=false where id=k;
      result := jsonb_build_object('receipt',k);
    else raise insufficient_privilege;
    end if;
  else raise insufficient_privilege;
  end if;
  insert into private.letter_audit values(k,op,default);
  return result;
end $$;
revoke all on function private.letter_action(uuid,text,uuid,text) from public,anon,authenticated,service_role;
