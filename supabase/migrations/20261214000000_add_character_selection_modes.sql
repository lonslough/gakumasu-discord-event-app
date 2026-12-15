-- Reviewed v16: pair/free selection with an explicit, non-character sentinel.
-- Existing editions/answers remain unchanged. No RLS policy is broadened.
alter table public.event_editions add column character_selection_mode text not null default 'pair'
  check (character_selection_mode in ('pair', 'free'));

create function public.character_roster_ids() returns text[]
language sql immutable set search_path = '' as $$
  select array['saki','temari','kotone','mao','lilja','china','sumika','hiro','rinami','ume','misuzu','sena','tsubame']::text[];
$$;

create function public.all_event_characters(mode text, options jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select mode = 'free' and not exists (
    select 1 from unnest(public.character_roster_ids()) required(id)
    where not exists (select 1 from jsonb_array_elements(options) c
      where c->>'id' = required.id and coalesce(c->'enabled', 'true'::jsonb) = 'true'::jsonb)
  );
$$;

create function public.character_rank_eligible(mode text, options jsonb, category text) returns boolean
language sql immutable set search_path = '' as $$
  select (mode = 'free' and category = '__unspecified__') or exists (
    select 1 from jsonb_array_elements(options) c where c->>'id' = category
  );
$$;

create function public.validate_edition_character_selection() returns trigger
language plpgsql security definer set search_path = '' as $$
declare total integer; answered text;
begin
  if jsonb_typeof(new.character_options) is distinct from 'array' then
    raise exception 'characters must be an array' using errcode = '23514';
  end if;
  total := jsonb_array_length(new.character_options);
  if total not between 1 and 13 or (new.character_selection_mode = 'pair' and total <> 2)
    or (select count(distinct c->>'id') from jsonb_array_elements(new.character_options) c) <> total
    or exists (select 1 from jsonb_array_elements(new.character_options) c
      where jsonb_typeof(c) is distinct from 'object' or jsonb_typeof(c->'id') is distinct from 'string'
        or not coalesce((c->>'id') = any(public.character_roster_ids()), false)) then
    raise exception 'invalid character selection' using errcode = '23514';
  end if;
  -- Edition UPDATE already holds the same row lock used for every submission write.
  if tg_op = 'UPDATE' and (new.character_options is distinct from old.character_options
    or new.character_selection_mode is distinct from old.character_selection_mode) then
    for answered in select distinct s.category from public.submissions s
      where s.event_id = old.id and s.category <> '__unspecified__' loop
      if not exists (select 1 from jsonb_array_elements(new.character_options) c
        where c->>'id' = answered) then
        raise exception 'answered character cannot be removed' using errcode = '23514';
      end if;
    end loop;
  end if;
  return new;
end;
$$;
drop trigger validate_event_edition_characters on public.event_editions;
create trigger validate_event_edition_characters before insert or update of character_options, character_selection_mode
on public.event_editions for each row execute function public.validate_edition_character_selection();

create or replace function public.validate_submission_character() returns trigger
language plpgsql security definer set search_path = '' as $$
declare edition public.event_editions;
begin
  select * into edition from public.event_editions e where e.id = new.event_id for no key update;
  if not found then raise exception 'event not found' using errcode = '23514'; end if;
  if public.all_event_characters(edition.character_selection_mode, edition.character_options) then
    new.category := '__unspecified__';
    return new;
  end if;
  -- Preserve untouched legacy answers when updating unrelated fields. New or changed
  -- character selections, including resubmitting an unspecified answer, must be configured.
  if tg_op = 'UPDATE' and new.category = old.category and new.event_id = old.event_id
    and new.category <> '__unspecified__' then return new; end if;
  if not exists (select 1 from jsonb_array_elements(edition.character_options) c
    where c->>'id' = new.category and coalesce(c->'enabled', 'true'::jsonb) = 'true'::jsonb) then
    raise exception 'selected character is not configured for this event' using errcode = '23514';
  end if;
  return new;
end;
$$;
drop trigger validate_submission_character on public.submissions;
create trigger validate_submission_character before insert or update on public.submissions
for each row execute function public.validate_submission_character();
-- Normalizing a legacy category must reset review even for an UPDATE that omits category.
drop trigger reset_review_on_submission_change on public.submissions;
create trigger reset_review_on_submission_change after update on public.submissions for each row
when (old.category is distinct from new.category or old.score_image_path is distinct from new.score_image_path
  or old.deck_image_path is distinct from new.deck_image_path)
execute function public.reset_submission_review_on_submission_change();

create function public.get_event_character_usage(p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.is_admin() then
    raise exception 'administrator required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.event_editions where id = p_event_id) then
    raise exception 'event not found' using errcode = '22023';
  end if;
  return (select coalesce(jsonb_object_agg(ids.id, (
    select count(*) from public.submissions s where s.event_id = p_event_id and s.category = ids.id
  )), '{}'::jsonb) from unnest(public.character_roster_ids()) ids(id));
end;
$$;

create or replace function public.get_event_settings()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'event_id', event.id, 'event_name', event.name,
    'rules_description', event.rules_description,
    'submission_start_at', event.submission_start_at,
    'submission_end_at', event.submission_end_at,
    'character_options', event.character_options, 'character_selection_mode', event.character_selection_mode,
    'division_settings', event.division_settings,
    'server_now', now(),
    'accepting_submissions', public.is_submission_period_open(event.id)
  ) from public.event_editions event where event.is_active;
$$;

create or replace function public.list_public_ranking_events()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', e.id, 'name', e.name, 'is_active', e.is_active,
      'character_options', e.character_options, 'character_selection_mode', e.character_selection_mode, 'division_settings', e.division_settings, 'created_at', e.created_at
    ) order by e.created_at desc), '[]'::jsonb)
    from public.event_editions e where e.ranking_published
  );
end;
$$;


create or replace function public.get_public_rankings(p_event_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  characters jsonb;
  mode text;
begin
  if (select auth.uid()) is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  select e.character_options, e.character_selection_mode into characters, mode
  from public.event_editions e where e.id = p_event_id and e.ranking_published;
  if not found then
    raise exception 'ranking is not published' using errcode = '42501';
  end if;

  return (
    with ranked as (
      select s.category, s.entry_division, s.discord_username, s.producer_name,
        r.confirmed_score,
        row_number() over (
          partition by case when mode = 'free' then '' else s.category end, s.entry_division
          order by r.confirmed_score desc, s.updated_at asc
        ) as rank
      from public.submissions s
      join public.submission_reviews r on r.submission_id = s.id
      where s.event_id = p_event_id
        and r.verification_status = 'verified' and r.confirmed_score is not null
        and public.character_rank_eligible(mode, characters, s.category)
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'category', category, 'entry_division', entry_division, 'rank', rank,
      'discord_username', discord_username, 'producer_name', producer_name,
      'confirmed_score', confirmed_score
    ) order by case when mode = 'free' then '' else category end, entry_division, rank), '[]'::jsonb)
    from ranked where rank <= 10
  );
end;
$$;


create or replace function public.list_my_submission_history()
returns jsonb language sql stable security definer set search_path = '' as $$
  with ranked as (
    select s.id,
      row_number() over (
        partition by s.event_id, case when e.character_selection_mode = 'free' then '' else s.category end, s.entry_division
        order by r.confirmed_score desc, s.updated_at asc
      ) as rank
    from public.submissions s
    join public.submission_reviews r on r.submission_id = s.id
    join public.event_editions e on e.id = s.event_id
    where r.verification_status = 'verified' and r.confirmed_score is not null
      and exists (
        select 1 from public.submissions mine
        where mine.user_id = (select auth.uid())
          and mine.event_id = s.event_id and (e.character_selection_mode = 'free' or mine.category = s.category)
          and mine.entry_division = s.entry_division
      )
      and public.character_rank_eligible(e.character_selection_mode, e.character_options, s.category)
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'rank', ranked.rank,
    'event_id', e.id,
    'event_name', e.name,
    'is_active', e.is_active,
    'character_options', e.character_options, 'character_selection_mode', e.character_selection_mode,
    'division_settings', e.division_settings,
    'discord_username', s.discord_username,
    'producer_name', s.producer_name,
    'category', s.category,
    'entry_division', s.entry_division,
    'created_at', s.created_at,
    'updated_at', s.updated_at,
    'score_image_path', s.score_image_path,
    'deck_image_path', s.deck_image_path,
    'beginner_proof_image_path', s.beginner_proof_image_path,
    'login_days_proof_image_path', s.login_days_proof_image_path,
    'verification_status', coalesce(r.verification_status, 'pending'),
    'confirmed_score', case when r.verification_status = 'verified'
      then r.confirmed_score else null end
  ) order by e.created_at desc, e.id desc), '[]'::jsonb)
  from public.submissions s
  join public.event_editions e on e.id = s.event_id
  left join public.submission_reviews r on r.submission_id = s.id
  left join ranked on ranked.id = s.id
  where s.user_id = (select auth.uid());
$$;

revoke all on function public.list_my_submission_history() from public, anon;
grant execute on function public.list_my_submission_history() to authenticated;


create or replace function public.get_my_rank_neighbor(p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare caller uuid := (select auth.uid()); result jsonb;
begin
  if caller is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_event_id is null or not public.is_submission_period_open(p_event_id) then
    return jsonb_build_object('status', 'closed', 'higher_score', null);
  end if;
  with mine as (
    select s.category, s.entry_division from public.submissions s
    where s.event_id = p_event_id and s.user_id = caller
  ), ranked as (
    select s.user_id, row_number() over ranking_order as position,
      lag(r.confirmed_score) over ranking_order as higher_score
    from public.submissions s
    join public.submission_reviews r on r.submission_id = s.id
    join public.event_editions e on e.id = s.event_id
    join mine m on m.entry_division = s.entry_division
      and (e.character_selection_mode = 'free' or m.category = s.category)
    where s.event_id = p_event_id and r.verification_status = 'verified' and r.confirmed_score is not null
      and public.character_rank_eligible(e.character_selection_mode, e.character_options, s.category)
    window ranking_order as (order by r.confirmed_score desc, s.updated_at asc)
  ) select jsonb_build_object('status', case when position = 1 then 'first' else 'ranked' end,
    'higher_score', higher_score) into result from ranked where user_id = caller;
  return coalesce(result, jsonb_build_object('status', 'unranked', 'higher_score', null));
end;
$$;

revoke all on function public.character_roster_ids(), public.all_event_characters(text,jsonb),
 public.character_rank_eligible(text,jsonb,text), public.validate_edition_character_selection() from public, anon, authenticated;
revoke all on function public.get_event_character_usage(uuid) from public, anon;
grant execute on function public.get_event_character_usage(uuid) to authenticated;
