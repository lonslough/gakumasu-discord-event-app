-- Return the Nth verified score, or the last verified score when fewer than N exist.
create or replace function public.get_my_award_line(p_event_id uuid) returns jsonb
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
  select ranked.confirmed_score into cutoff
  from (
  select r.confirmed_score, row_number() over (order by r.confirmed_score desc, s.updated_at asc) as position
  from public.submissions s
  join public.submission_reviews r on r.submission_id = s.id
  where s.event_id = p_event_id and s.entry_division = mine.entry_division
    and (edition.character_selection_mode = 'free' or s.category = mine.category)
    and public.character_rank_eligible(edition.character_selection_mode, edition.character_options, s.category)
    and r.verification_status = 'verified' and r.confirmed_score is not null
  ) ranked
  where ranked.position <= edition.award_rank_limit
  order by ranked.position desc limit 1;
  return case when found then jsonb_build_object('status', 'score', 'score', cutoff)
    else jsonb_build_object('status', 'empty', 'score', null) end;
end;
$$;
revoke all on function public.get_my_award_line(uuid) from public, anon;
grant execute on function public.get_my_award_line(uuid) to authenticated;
