-- Server-only sliding-window limiter. Never store API keys or user credentials.
-- Uses the existing server-only schema.
revoke all on schema bot_registration_private from public, anon, authenticated;

create table bot_registration_private.bot_password_reset_limits (
  key_id text primary key check (key_id ~ '^[0-9a-f]{64}$'),
  attempts timestamptz[] not null default '{}',
  updated_at timestamptz not null default clock_timestamp()
);
revoke all on bot_registration_private.bot_password_reset_limits from public, anon, authenticated, service_role;
alter table bot_registration_private.bot_password_reset_limits enable row level security;

create function public.consume_bot_password_reset_limit(p_key_id text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  recent timestamptz[];
  checked_at timestamptz;
begin
  if p_key_id is null or p_key_id !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid key identifier' using errcode = '22023';
  end if;
  -- A locked row serializes concurrent requests for the same key.
  insert into bot_registration_private.bot_password_reset_limits(key_id) values (p_key_id)
    on conflict (key_id) do update set key_id = excluded.key_id;
  select attempts into recent from bot_registration_private.bot_password_reset_limits
    where key_id = p_key_id for update;
  checked_at := clock_timestamp();
  select coalesce(array_agg(attempt order by attempt), '{}'::timestamptz[])
    into recent from unnest(recent) attempt where attempt > checked_at - interval '60 seconds';
  if cardinality(recent) >= 10 then
    return jsonb_build_object('allowed', false, 'retry_after',
      greatest(1, ceil(extract(epoch from recent[1] + interval '60 seconds' - checked_at))::integer));
  end if;
  update bot_registration_private.bot_password_reset_limits set attempts = array_append(recent, checked_at), updated_at = checked_at
    where key_id = p_key_id;
  -- Keep the current row locked; skip concurrently used rows while cleaning rotated keys.
  delete from bot_registration_private.bot_password_reset_limits where key_id in (
    select key_id from bot_registration_private.bot_password_reset_limits
    where key_id <> p_key_id and updated_at < checked_at - interval '1 day'
    for update skip locked
  );
  return jsonb_build_object('allowed', true, 'retry_after', 0);
end;
$$;
revoke all on function public.consume_bot_password_reset_limit(text) from public, anon, authenticated;
grant execute on function public.consume_bot_password_reset_limit(text) to service_role;


-- No Discord IDs or passwords are stored. Target reservations use the existing
-- reserve_bot_registration/release_bot_registration RPCs with the login name.
