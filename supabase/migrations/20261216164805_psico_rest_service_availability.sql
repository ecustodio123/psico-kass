begin;

-- A null service keeps the previously configured general availability.
alter table public.psico_rest_weekly
  add column service_id text references public.psico_rest_services(id);
alter table public.psico_rest_exceptions
  add column service_id text references public.psico_rest_services(id);

grant select (service_id) on public.psico_rest_bookings to authenticated;

create function public.psico_rest_save_weekly(p_day integer, p_intervals jsonb, p_service text) returns void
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
  delete from public.psico_rest_weekly where weekday = p_day and service_id is not distinct from p_service;
  insert into public.psico_rest_weekly (weekday, opens, closes, service_id)
    select p_day, opens, closes, p_service from jsonb_to_recordset(p_intervals) as intervals(opens time, closes time);
end;
$$;

revoke execute on function public.psico_rest_save_weekly(integer,jsonb,text) from public, anon, authenticated, service_role;
grant execute on function public.psico_rest_save_weekly(integer,jsonb,text) to authenticated;

-- Existing administrators still edit the general schedule with two arguments.
create or replace function public.psico_rest_save_weekly(p_day integer, p_intervals jsonb) returns void
language sql security invoker set search_path = '' as $$
  select public.psico_rest_save_weekly(p_day, p_intervals, null::text);
$$;

-- A service with its own intervals uses its own schedule across the whole week.
-- Exceptions can apply to all services or to the requested service.
create or replace function public.psico_rest_hold(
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
  v_has_service_schedule boolean;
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
  select exists(select 1 from public.psico_rest_weekly where service_id = p_service)
    into v_has_service_schedule;
  v_end := v_start + make_interval(mins => v_service.duration_minutes);
  v_busy := v_end + make_interval(mins => v_service.buffer_minutes);
  if p_day not between v_today and v_today + 59 or v_start < v_now + interval '120 minutes'
    or not exists (
      select 1 from public.psico_rest_weekly
      where weekday = extract(isodow from p_day) and p_time >= opens
        and service_id is not distinct from (case when v_has_service_schedule then p_service end)
        and v_end <= (p_day + closes) at time zone 'America/Lima'
        and mod(extract(epoch from p_time - opens), 60 * (v_service.duration_minutes + v_service.buffer_minutes)) = 0
    ) or exists (
      select 1 from public.psico_rest_exceptions where day = p_day
        and (service_id is null or service_id = p_service)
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

notify pgrst, 'reload schema';
commit;
