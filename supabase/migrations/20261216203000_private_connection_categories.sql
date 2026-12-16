-- Each side owns its own connection row. A reconnect creates a new identity.
create table private.connection_categories (
  connection_id uuid primary key references public.user_connections(id) on delete cascade,
  labels text[] not null,
  revision uuid not null
);
create table private.connection_category_receipts (
  connection_id uuid references public.user_connections(id) on delete cascade,
  request_id uuid,
  fingerprint bytea not null,
  revision uuid not null,
  primary key (connection_id, request_id)
);
alter table private.connection_categories enable row level security;
alter table private.connection_category_receipts enable row level security;
revoke all on private.connection_categories, private.connection_category_receipts from public, anon, authenticated;

-- No direct grants on labels or receipts. Derive the owner from the current session.
create function private.connection_categories_for_edit(
  target uuid, expected_revision uuid, request_id uuid, new_labels text[]
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  peer uuid;
  current_labels text[];
  current_version uuid;
  previous private.connection_category_receipts;
  digest bytea;
begin
  select c.connected_user_id into peer from public.user_connections c
    where c.id = target and c.user_id = actor for update;
  if not found or private.user_block_exists(actor, peer)
     or not exists (select from public.user_connections c
                    where c.user_id = peer and c.connected_user_id = actor)
  then raise insufficient_privilege; end if;

  select labels, revision into current_labels, current_version
    from private.connection_categories where connection_id = target;
  if new_labels is null and request_id is null and expected_revision is null then
    return jsonb_build_object('labels', coalesce(current_labels, '{}'::text[]), 'revision', current_version);
  end if;
  if request_id is null or new_labels is null or cardinality(new_labels) > 50
     or array_ndims(new_labels) > 1
     or exists (select from unnest(new_labels) label
                where label is null or length(label) not between 1 and 64
                   or label <> btrim(label) or label ~ '[[:cntrl:]]' or label !~ '[^[:space:]]')
     or cardinality(new_labels) <> (select count(distinct lower(label)) from unnest(new_labels) label)
  then raise invalid_parameter_value; end if;

  digest := sha256(convert_to(jsonb_build_array(expected_revision, new_labels)::text, 'UTF8'));
  select * into previous from private.connection_category_receipts r
    where r.connection_id = target and r.request_id = $3;
  if found then
    if previous.fingerprint <> digest or previous.revision is distinct from current_version
    then raise exception 'Conflicting category retry'; end if;
  else
    if current_version is distinct from expected_revision then
      raise exception 'Categories changed. Reload before saving.';
    end if;
    current_version := gen_random_uuid();
    insert into private.connection_categories values (target, new_labels, current_version)
      on conflict (connection_id) do update set labels = excluded.labels, revision = excluded.revision;
    insert into private.connection_category_receipts values (target, request_id, digest, current_version);
  end if;
  return jsonb_build_object('labels', new_labels, 'revision', current_version);
end;
$$;

create function public.get_connection_categories(connection_id uuid)
returns jsonb language sql security invoker set search_path = '' as $$
  select private.connection_categories_for_edit(connection_id, null, null, null);
$$;
create function public.save_connection_categories(
  connection_id uuid, expected_revision uuid, request_id uuid, labels text[]
) returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  if request_id is null or labels is null then raise invalid_parameter_value; end if;
  return private.connection_categories_for_edit(connection_id, expected_revision, request_id, labels);
end;
$$;
revoke all on function private.connection_categories_for_edit(uuid,uuid,uuid,text[]),
  public.get_connection_categories(uuid), public.save_connection_categories(uuid,uuid,uuid,text[])
  from public, anon, authenticated;
grant execute on function private.connection_categories_for_edit(uuid,uuid,uuid,text[]),
  public.get_connection_categories(uuid), public.save_connection_categories(uuid,uuid,uuid,text[])
  to authenticated;
