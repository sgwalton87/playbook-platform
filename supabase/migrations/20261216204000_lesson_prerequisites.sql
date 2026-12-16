-- Curriculum is released through reviewed migrations. Position is presentation only.
create function private.finance_prerequisites() returns jsonb
language sql immutable set search_path = '' as $$
  select '{"budget":["money-101"]}'::jsonb;
$$;

create function private.validate_lesson_prerequisites(course text, rules jsonb)
returns void language plpgsql stable set search_path = '' as $$
begin
  if course is null or jsonb_typeof(rules) is distinct from 'object' then
    raise invalid_parameter_value;
  end if;
  if exists (
    select from jsonb_each(rules) rule
    where jsonb_typeof(rule.value) <> 'array'
  ) then raise invalid_parameter_value; end if;
  if exists (
    select from jsonb_each(rules) rule
    cross join lateral jsonb_array_elements(rule.value) item
    where jsonb_typeof(item.value) <> 'string'
  ) then raise invalid_parameter_value; end if;

  if exists (
    with keys as (
      select jsonb_object_keys(rules) as lesson
      union
      select jsonb_array_elements_text(value) from jsonb_each(rules)
    )
    select from keys where not exists (
      select from public.learning_modules m
      where m.course_slug = course and m.module_key = keys.lesson and m.required
    )
  ) then raise exception 'Missing or optional lesson in prerequisite rules' using errcode = '23514'; end if;

  -- UNION deduplicates reachable pairs, so cycles terminate even in a branching graph.
  if exists (
    with recursive edges as (
      select key as lesson, jsonb_array_elements_text(value) as needed from jsonb_each(rules)
    ), paths(lesson, needed) as (
      select * from edges
      union
      select p.lesson, e.needed from paths p join edges e on e.lesson = p.needed
    )
    select from paths where lesson = needed
  ) then raise exception 'Lesson prerequisite cycle' using errcode = '23514'; end if;
end;
$$;

select private.validate_lesson_prerequisites('money-in-the-game', private.finance_prerequisites());

create function private.check_finance_lesson() returns trigger
language plpgsql set search_path = '' as $$
declare
  rules jsonb := private.finance_prerequisites();
begin
  if not (rules ? new.module_key) then return new; end if;

  -- Prior credit stays valid, including when a completed lesson is retried.
  if exists (
    select from public.learning_module_progress p
    where p.user_id = new.user_id and p.course_slug = new.course_slug and p.module_key = new.module_key
  ) then return new; end if;

  if exists (
    select from jsonb_array_elements_text(rules -> new.module_key) as prerequisite(lesson)
    where not exists (
      select from public.learning_module_progress p
      where p.user_id = new.user_id and p.course_slug = new.course_slug and p.module_key = prerequisite.lesson
    )
  ) then raise exception 'Complete the prerequisite lessons first.' using errcode = 'P0039'; end if;
  return new;
end;
$$;

revoke all on function private.finance_prerequisites(),
  private.validate_lesson_prerequisites(text,jsonb), private.check_finance_lesson()
  from public, anon, authenticated;

-- Both governed RPCs write through these boundaries before granting credit or rewards.
create trigger finance_lesson_work_guard before insert or update on public.learning_module_responses
  for each row when (new.course_slug = 'money-in-the-game')
  execute function private.check_finance_lesson();
create trigger finance_lesson_credit_guard before insert on public.learning_module_progress
  for each row when (new.course_slug = 'money-in-the-game')
  execute function private.check_finance_lesson();

-- The course screen already renders learning objectives on each lesson.
update public.learning_modules
set learning_objectives = '["Complete Money 101 for Athletes before starting this budget."]'::jsonb || learning_objectives
where course_slug = 'money-in-the-game' and module_key = 'budget'
  and not (learning_objectives ? 'Complete Money 101 for Athletes before starting this budget.');
