-- Approved mock v17: per-edition awards and authenticated, own-class cutoff score.
alter table public.event_editions add column award_rank_limit integer default 3
  constraint event_editions_award_rank_limit_check check (award_rank_limit between 1 and 100);
comment on column public.event_editions.award_rank_limit is
  'Top N award places for every class; NULL means unset. Existing editions default to 3.';

create or replace function public.get_event_settings()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'event_id', event.id, 'event_name', event.name,
    'rules_description', event.rules_description,
    'submission_start_at', event.submission_start_at,
    'submission_end_at', event.submission_end_at,
    'character_options', event.character_options, 'character_selection_mode', event.character_selection_mode,
    'division_settings', event.division_settings, 'award_rank_limit', event.award_rank_limit,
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
      'character_options', e.character_options, 'character_selection_mode', e.character_selection_mode, 'division_settings', e.division_settings, 'award_rank_limit', e.award_rank_limit, 'created_at', e.created_at
    ) order by e.created_at desc), '[]'::jsonb)
    from public.event_editions e where e.ranking_published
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
    'division_settings', e.division_settings, 'award_rank_limit', e.award_rank_limit,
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

create function public.get_my_award_line(p_event_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  caller uuid := (select auth.uid());
  edition public.event_editions;
  mine public.submissions;
  cutoff bigint;
begin
  if caller is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select * into edition from public.event_editions where id = p_event_id;
  if not found or not public.is_submission_period_open(p_event_id) then
    return jsonb_build_object('status', 'closed', 'score', null);
  end if;
  select * into mine from public.submissions where event_id = p_event_id and user_id = caller;
  if not found or edition.award_rank_limit is null
    or not public.character_rank_eligible(edition.character_selection_mode, edition.character_options, mine.category) then
    return jsonb_build_object('status', 'hidden', 'score', null);
  end if;
  -- The caller need not be verified. The cutoff itself uses only verified scores.
  select r.confirmed_score into cutoff
  from public.submissions s
  join public.submission_reviews r on r.submission_id = s.id
  where s.event_id = p_event_id and s.entry_division = mine.entry_division
    and (edition.character_selection_mode = 'free' or s.category = mine.category)
    and public.character_rank_eligible(edition.character_selection_mode, edition.character_options, s.category)
    and r.verification_status = 'verified' and r.confirmed_score is not null
  order by r.confirmed_score desc, s.updated_at asc
  offset (edition.award_rank_limit - 1) limit 1;
  return case when found then jsonb_build_object('status', 'score', 'score', cutoff)
    else jsonb_build_object('status', 'guaranteed', 'score', null) end;
end;
$$;
revoke all on function public.get_my_award_line(uuid) from public, anon;
grant execute on function public.get_my_award_line(uuid) to authenticated;
