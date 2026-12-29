-- Server-only sliding-window limiter. Never store API keys or user credentials.
create schema bot_registration_private;
revoke all on schema bot_registration_private from public, anon, authenticated;

create table bot_registration_private.bot_registration_limits (
  key_id text primary key check (key_id ~ '^[0-9a-f]{64}$'),
  attempts timestamptz[] not null default '{}',
  updated_at timestamptz not null default clock_timestamp()
);
revoke all on bot_registration_private.bot_registration_limits from public, anon, authenticated, service_role;
alter table bot_registration_private.bot_registration_limits enable row level security;

create function public.consume_bot_registration_limit(p_key_id text) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare
  recent timestamptz[];
  checked_at timestamptz;
begin
  if p_key_id is null or p_key_id !~ '^[0-9a-f]{64}$' then
    raise exception 'invalid key identifier' using errcode = '22023';
  end if;
  -- A locked row serializes concurrent requests for the same key.
  insert into bot_registration_private.bot_registration_limits(key_id) values (p_key_id)
    on conflict (key_id) do update set key_id = excluded.key_id;
  select attempts into recent from bot_registration_private.bot_registration_limits
    where key_id = p_key_id for update;
  checked_at := clock_timestamp();
  select coalesce(array_agg(attempt order by attempt), '{}'::timestamptz[])
    into recent from unnest(recent) attempt where attempt > checked_at - interval '60 seconds';
  if cardinality(recent) >= 10 then
    return jsonb_build_object('allowed', false, 'retry_after',
      greatest(1, ceil(extract(epoch from recent[1] + interval '60 seconds' - checked_at))::integer));
  end if;
  update bot_registration_private.bot_registration_limits set attempts = array_append(recent, checked_at), updated_at = checked_at
    where key_id = p_key_id;
  -- Keep the current row locked; skip concurrently used rows while cleaning rotated keys.
  delete from bot_registration_private.bot_registration_limits where key_id in (
    select key_id from bot_registration_private.bot_registration_limits
    where key_id <> p_key_id and updated_at < checked_at - interval '1 day'
    for update skip locked
  );
  return jsonb_build_object('allowed', true, 'retry_after', 0);
end;
$$;
revoke all on function public.consume_bot_registration_limit(text) from public, anon, authenticated;
grant execute on function public.consume_bot_registration_limit(text) to service_role;

-- Reserve a normalized ID across Auth/profiles HTTP calls. Leases recover from
-- interrupted workers; ownership prevents one request releasing another's lock.
create table bot_registration_private.reservations (
  user_id text primary key check (user_id ~ '^[a-z0-9._-]{3,32}$'),
  owner uuid not null,
  expires_at timestamptz not null
);
revoke all on bot_registration_private.reservations from public, anon, authenticated, service_role;
alter table bot_registration_private.reservations enable row level security;

create function public.reserve_bot_registration(p_user_id text, p_owner uuid) returns boolean
language plpgsql volatile security definer set search_path = '' as $$
declare
  reserved boolean;
begin
  if p_user_id is null or p_user_id !~ '^[a-z0-9._-]{3,32}$' or p_owner is null then
    raise exception 'invalid reservation' using errcode = '22023';
  end if;
  insert into bot_registration_private.reservations(user_id, owner, expires_at)
    values (p_user_id, p_owner, clock_timestamp() + interval '5 minutes')
    on conflict (user_id) do update set owner = excluded.owner, expires_at = excluded.expires_at
    where bot_registration_private.reservations.expires_at < clock_timestamp()
    returning true into reserved;
  delete from bot_registration_private.reservations where user_id in (
    select user_id from bot_registration_private.reservations
    where user_id <> p_user_id and expires_at < clock_timestamp()
    for update skip locked
  );
  return coalesce(reserved, false);
end;
$$;
create function public.release_bot_registration(p_user_id text, p_owner uuid) returns void
language sql volatile security definer set search_path = '' as $$
  delete from bot_registration_private.reservations where user_id = p_user_id and owner = p_owner;
$$;
revoke all on function public.reserve_bot_registration(text,uuid) from public, anon, authenticated;
revoke all on function public.release_bot_registration(text,uuid) from public, anon, authenticated;
grant execute on function public.reserve_bot_registration(text,uuid) to service_role;
grant execute on function public.release_bot_registration(text,uuid) to service_role;
