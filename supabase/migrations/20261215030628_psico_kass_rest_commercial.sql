-- Separate commercial data from the legacy booking allocations and MOCK ledger.
begin;

create table public.psico_rest_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);

create table public.psico_rest_services (
  id text primary key default gen_random_uuid()::text check (id ~ '^[a-z0-9-]{1,64}$'),
  name text not null check (length(trim(name)) between 1 and 120),
  description text not null default '' check (length(description) <= 300),
  price_minor integer not null check (price_minor between 1 and 999999),
  duration_minutes integer not null check (duration_minutes between 5 and 480),
  buffer_minutes integer not null check (buffer_minutes between 0 and 180),
  active boolean not null default false
);

create table public.psico_rest_weekly (
  id uuid primary key default gen_random_uuid(),
  weekday integer not null check (weekday between 1 and 7),
  opens time(0) not null, closes time(0) not null check (opens < closes)
);

create table public.psico_rest_exceptions (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  opens time(0) not null, closes time(0) not null check (opens < closes),
  reason text not null default '' check (length(reason) <= 160)
);

create table public.psico_rest_bookings (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null,
  request_key uuid not null,
  service_id text not null references public.psico_rest_services,
  service_name text not null,
  amount_minor integer not null check (amount_minor > 0),
  duration_minutes integer not null,
  buffer_minutes integer not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null check (ends_at > starts_at),
  busy_until timestamptz not null check (busy_until >= ends_at),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  contact_name text not null check (length(trim(contact_name)) between 3 and 120),
  contact_email text not null check (length(contact_email) between 3 and 120),
  contact_phone text not null check (length(contact_phone) between 7 and 25),
  audience text not null check (audience in ('adult', 'guardian')),
  status text not null default 'held' check (status in ('held','expired','cancelled','payment_pending','confirmed')),
  payment_verified_at timestamptz,
  check ((status = 'confirmed') = (payment_verified_at is not null)),
  unique (buyer_id, request_key),
  exclude using gist (tstzrange(starts_at,busy_until,'[)') with &&)
    where (status in ('held','payment_pending','confirmed'))
);
create unique index psico_rest_one_hold on public.psico_rest_bookings(buyer_id)
  where status in ('held','payment_pending');

alter table public.psico_rest_admins enable row level security;
alter table public.psico_rest_services enable row level security;
alter table public.psico_rest_weekly enable row level security;
alter table public.psico_rest_exceptions enable row level security;
alter table public.psico_rest_bookings enable row level security;

revoke all on public.psico_rest_admins, public.psico_rest_services, public.psico_rest_weekly,
  public.psico_rest_exceptions, public.psico_rest_bookings from public, anon, authenticated, service_role;

grant select on public.psico_rest_admins to authenticated;
create policy psico_rest_self on public.psico_rest_admins
  for select to authenticated using (user_id = (select auth.uid()));

grant select, insert, update on public.psico_rest_services to authenticated;
grant select, insert, delete on public.psico_rest_weekly to authenticated;
grant select, insert, update, delete on public.psico_rest_exceptions to authenticated;
grant select (id, service_name, amount_minor, duration_minutes, buffer_minutes, starts_at, ends_at, status)
  on public.psico_rest_bookings to authenticated;
create policy psico_rest_admin on public.psico_rest_services for all to authenticated
  using ((select exists(select 1 from public.psico_rest_admins)))
  with check ((select exists(select 1 from public.psico_rest_admins)));
create policy psico_rest_admin on public.psico_rest_weekly for all to authenticated
  using ((select exists(select 1 from public.psico_rest_admins)))
  with check ((select exists(select 1 from public.psico_rest_admins)));
create policy psico_rest_admin on public.psico_rest_exceptions for all to authenticated
  using ((select exists(select 1 from public.psico_rest_admins)))
  with check ((select exists(select 1 from public.psico_rest_admins)));
create policy psico_rest_confirmed on public.psico_rest_bookings for select to authenticated
  using (status = 'confirmed' and (select exists(select 1 from public.psico_rest_admins)));

grant select on public.psico_rest_services, public.psico_rest_weekly, public.psico_rest_exceptions to service_role;
grant select (id, buyer_id, request_key, service_id, service_name, amount_minor, duration_minutes, buffer_minutes,
  starts_at, ends_at, busy_until, created_at, expires_at, status), insert, update (status)
  on public.psico_rest_bookings to service_role;

-- Settings edits and new holds share the same transaction lock.
create function public.psico_rest_lock_settings() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(184014, 1);
  return null;
end;
$$;
revoke execute on function public.psico_rest_lock_settings() from public, anon, authenticated, service_role;
create trigger psico_rest_lock_settings before insert or update on public.psico_rest_services
  for each statement execute function public.psico_rest_lock_settings();
create trigger psico_rest_lock_settings before insert or update or delete on public.psico_rest_exceptions
  for each statement execute function public.psico_rest_lock_settings();
create trigger psico_rest_lock_settings before insert or delete on public.psico_rest_weekly
  for each statement execute function public.psico_rest_lock_settings();

-- Replace one day's intervals in a single transaction. RLS still applies.
create function public.psico_rest_save_weekly(p_day integer, p_intervals jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists(select 1 from public.psico_rest_admins) then
    raise exception using message = 'admin_required', errcode = '42501';
  end if;
  if p_day not between 1 and 7 or jsonb_typeof(p_intervals) <> 'array'
    or jsonb_array_length(p_intervals) > 8 then raise exception 'invalid_request'; end if;
  perform pg_advisory_xact_lock(184014, 1);
  if exists (
    select 1 from (
      select opens, closes, max(closes) over (order by opens, closes rows between unbounded preceding and 1 preceding) as previous
      from jsonb_to_recordset(p_intervals) as intervals(opens time, closes time)
    ) as intervals
    where opens is null or closes is null or opens >= closes or opens < previous
  ) then raise exception 'overlap'; end if;
  delete from public.psico_rest_weekly where weekday = p_day;
  insert into public.psico_rest_weekly (weekday, opens, closes)
    select p_day, opens, closes from jsonb_to_recordset(p_intervals) as intervals(opens time, closes time);
end;
$$;

-- Both a serialized check and an exclusion constraint protect the full slot plus buffer.
-- payment_pending remains occupied even when expires_at passes. Only held rows can expire.
create function public.psico_rest_hold(
  p_buyer uuid, p_key uuid, p_service text, p_day date, p_time time,
  p_name text, p_email text, p_phone text, p_audience text
) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_now timestamptz;
  v_today date;
  v_start timestamptz;
  v_end timestamptz;
  v_busy timestamptz;
  v_service public.psico_rest_services%rowtype;
  v_id uuid;
  v_matching boolean;
begin
  perform pg_advisory_xact_lock(184014, 1);
  v_now := clock_timestamp();
  v_today := (v_now at time zone 'America/Lima')::date;
  v_start := (p_day + p_time) at time zone 'America/Lima';
  select id, service_id = p_service and starts_at = v_start into v_id, v_matching
    from public.psico_rest_bookings where buyer_id = p_buyer and request_key = p_key;
  if found then
    if not v_matching then raise exception 'idempotency_conflict'; end if;
    return v_id;
  end if;
  update public.psico_rest_bookings set status = 'expired' where status = 'held' and expires_at <= v_now;
  if exists(select 1 from public.psico_rest_bookings where buyer_id = p_buyer and status in ('held','payment_pending'))
    then raise exception 'active_hold_exists'; end if;
  if (select count(*) from public.psico_rest_bookings where buyer_id = p_buyer and created_at > v_now - interval '1 hour') >= 6
    then raise exception 'booking_rate_limited'; end if;
  select * into v_service from public.psico_rest_services where id = p_service and active;
  if not found then raise exception 'slot_unavailable'; end if;
  v_end := v_start + make_interval(mins => v_service.duration_minutes);
  v_busy := v_end + make_interval(mins => v_service.buffer_minutes);
  if p_day not between v_today and v_today + 59 or v_start < v_now + interval '120 minutes'
    or not exists (
      select 1 from public.psico_rest_weekly
      where weekday = extract(isodow from p_day) and p_time >= opens
        and v_end <= (p_day + closes) at time zone 'America/Lima'
        and mod(extract(epoch from p_time - opens), 60 * (v_service.duration_minutes + v_service.buffer_minutes)) = 0
    ) or exists (
      select 1 from public.psico_rest_exceptions where day = p_day
        and v_start < (day + closes) at time zone 'America/Lima'
        and v_busy > (day + opens) at time zone 'America/Lima'
    ) then raise exception 'slot_unavailable'; end if;

  insert into public.psico_rest_bookings (buyer_id, request_key, service_id, service_name, amount_minor,
    duration_minutes, buffer_minutes, starts_at, ends_at, busy_until, created_at, expires_at,
    contact_name, contact_email, contact_phone, audience)
  values (p_buyer, p_key, v_service.id, v_service.name, v_service.price_minor, v_service.duration_minutes,
    v_service.buffer_minutes, v_start, v_end, v_busy, v_now, v_now + interval '10 minutes',
    p_name, p_email, p_phone, p_audience) returning id into v_id;
  return v_id;
exception when exclusion_violation then raise exception 'slot_unavailable';
end;
$$;

revoke execute on function public.psico_rest_save_weekly(integer,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.psico_rest_save_weekly(integer,jsonb) to authenticated;
revoke execute on function public.psico_rest_hold(uuid,uuid,text,date,time,text,text,text,text) from public, anon, authenticated, service_role;
grant execute on function public.psico_rest_hold(uuid,uuid,text,date,time,text,text,text,text) to service_role;

insert into public.psico_rest_services (id,name,price_minor,duration_minutes,buffer_minutes,active)
  values ('individual-online','Sesión psicológica individual online',6000,50,10,true);
insert into public.psico_rest_weekly(weekday,opens,closes)
  select weekday, '09:00', case when weekday = 6 then '13:00'::time else '18:00'::time end
  from generate_series(1,6) as weekday;
insert into public.psico_rest_admins (user_id)
  select id from auth.users
  where id = '2f4a4ade-f11a-4fb6-ab5b-b422f71cba87'
    and lower(email) = 'tester@psicokass.example' and email_confirmed_at is not null and not is_anonymous;

notify pgrst, 'reload schema';
commit;
