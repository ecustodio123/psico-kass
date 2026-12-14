begin;
set local search_path=pg_catalog,extensions,public;
create role psico_kass_admin_runtime nologin noinherit nobypassrls;
grant usage on schema psico_kass to psico_kass_admin_runtime;

create table psico_kass.admin_users (
  user_id uuid primary key references auth.users(id),
  display_name text not null check (length(display_name) between 1 and 120),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table psico_kass.weekly_availability (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references psico_kass.professionals(id),
  weekday smallint not null check (weekday between 1 and 7),
  opens time not null,
  closes time not null,
  check (opens < closes),
  exclude using gist (professional_id with =, weekday with =,
    tsrange(date '2000-01-01' + opens, date '2000-01-01' + closes, '[)') with &&)
);
create table psico_kass.availability_exceptions (
  id uuid primary key default gen_random_uuid(),
  professional_id uuid not null references psico_kass.professionals(id),
  day date not null,
  opens time not null,
  closes time not null,
  reason text not null default '' check (length(reason) <= 160),
  check (opens < closes)
);
create index availability_exceptions_day on psico_kass.availability_exceptions(professional_id,day);
insert into psico_kass.weekly_availability(professional_id,weekday,opens,closes)
select p.id,d,time '09:00',case when d=6 then time '13:00' else time '18:00' end
from psico_kass.professionals p cross join generate_series(1,6) d;

alter table psico_kass.services add column description text not null default '' check (length(description) <= 300);
alter table psico_kass.bookings add column attendance text
  check (attendance in ('completed','no_show'));

alter table psico_kass.admin_users enable row level security;
alter table psico_kass.admin_users force row level security;
alter table psico_kass.weekly_availability enable row level security;
alter table psico_kass.weekly_availability force row level security;
alter table psico_kass.availability_exceptions enable row level security;
alter table psico_kass.availability_exceptions force row level security;

create policy admin_self on psico_kass.admin_users for select to psico_kass_admin_runtime
  using (is_active and user_id=nullif(current_setting('psico_kass.admin_subject',true),'')::uuid);
grant select (user_id,display_name,is_active) on psico_kass.admin_users to psico_kass_admin_runtime;
create function psico_kass.admin_active() returns boolean
language sql stable set search_path=pg_catalog as $$
  select exists (select 1 from psico_kass.admin_users where is_active)
$$;
revoke all on function psico_kass.admin_active() from public;
grant execute on function psico_kass.admin_active() to psico_kass_admin_runtime;

create policy admin_professionals on psico_kass.professionals for select to psico_kass_admin_runtime using (psico_kass.admin_active());
create policy admin_services on psico_kass.services for all to psico_kass_admin_runtime
  using (psico_kass.admin_active()) with check (psico_kass.admin_active());
create policy admin_weekly on psico_kass.weekly_availability for all to psico_kass_admin_runtime
  using (psico_kass.admin_active()) with check (psico_kass.admin_active());
create policy admin_exceptions on psico_kass.availability_exceptions for all to psico_kass_admin_runtime
  using (psico_kass.admin_active()) with check (psico_kass.admin_active());
create policy admin_bookings_read on psico_kass.bookings for select to psico_kass_admin_runtime using (psico_kass.admin_active());
create policy admin_booking_attendance on psico_kass.bookings for update to psico_kass_admin_runtime
  using (status='confirmed' and psico_kass.admin_active()) with check (status='confirmed' and psico_kass.admin_active());
create policy admin_allocations_read on psico_kass.allocations for select to psico_kass_admin_runtime using (psico_kass.admin_active());
create policy admin_allocations_move on psico_kass.allocations for update to psico_kass_admin_runtime
  using (status='held' and psico_kass.admin_active()) with check (status='held' and psico_kass.admin_active());
create policy admin_intent_summary on psico_kass.payment_intents for select to psico_kass_admin_runtime using (psico_kass.admin_active());
create policy engine_weekly on psico_kass.weekly_availability for select to psico_kass_engine using (true);
create policy engine_exceptions on psico_kass.availability_exceptions for select to psico_kass_engine using (true);
grant select on psico_kass.weekly_availability,psico_kass.availability_exceptions to psico_kass_engine;
grant select on psico_kass.professionals,psico_kass.services,psico_kass.allocations,
  psico_kass.weekly_availability,psico_kass.availability_exceptions to psico_kass_admin_runtime;
grant insert on psico_kass.services to psico_kass_admin_runtime;
grant update (name,description,price_minor,duration_minutes,buffer_minutes,active) on psico_kass.services to psico_kass_admin_runtime;
grant insert,update,delete on psico_kass.weekly_availability,psico_kass.availability_exceptions to psico_kass_admin_runtime;
grant select (id,reference,confirmation_reference,service_name,service_id,professional_id,timezone,amount_minor,currency,duration_minutes,
  buffer_minutes,status,current_version,checkout_started_at,financial_dispatch_blocked,kafka_order_id,
  kafka_installation_id,kafka_merchant_id,kafka_group_id,capture_proof_id,verified_attempt_id,refund_status,
  confirmed_at,created_at,attendance) on psico_kass.bookings to psico_kass_admin_runtime;
grant update (attendance) on psico_kass.bookings to psico_kass_admin_runtime;
grant update (starts_at,ends_at,busy_until,updated_at) on psico_kass.allocations to psico_kass_admin_runtime;
grant select (booking_id,method,phase,created_at,attempt_id) on psico_kass.payment_intents to psico_kass_admin_runtime;

create function psico_kass.schedule_slots(p_professional uuid, p_now timestamptz, p_day date,
  p_duration integer, p_buffer integer, p_ignore uuid default null)
returns table(day date, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status text)
language sql stable set search_path=pg_catalog as $$
  with settings as (
    select p.timezone,(p_now at time zone p.timezone)::date as today
    from psico_kass.professionals p where p.id=p_professional and p.active
  ), candidates as (
    select d.day,s.timezone,t as local_start,
      t + make_interval(mins=>p_duration) as local_end,
      t + make_interval(mins=>p_duration+p_buffer) as local_busy
    from settings s cross join generate_series(0,59) n
    cross join lateral (select s.today+n as day) d
    join psico_kass.weekly_availability w
      on w.professional_id=p_professional and w.weekday=extract(isodow from d.day)
    cross join lateral generate_series(d.day+w.opens,d.day+w.closes-make_interval(mins=>p_duration+p_buffer),
      make_interval(mins=>p_duration+p_buffer)) t
    where p_day is null or p_day=d.day
  ), instants as (
    select c.*,local_start at time zone timezone as start_at,local_end at time zone timezone as end_at,
      local_busy at time zone timezone as busy_at
    from candidates c
  )
  select i.day,i.start_at,i.end_at,i.busy_at,
    case when i.start_at < p_now+interval '120 minutes' then 'elapsed'
      when exists (select 1 from psico_kass.availability_exceptions e
        where e.professional_id=p_professional and e.day=i.day
          and tsrange(i.local_start,i.local_busy,'[)') && tsrange(e.day+e.opens,e.day+e.closes,'[)')) then 'blocked'
      when exists (select 1 from psico_kass.allocations a where a.professional_id=p_professional
        and a.booking_id is distinct from p_ignore
        and (a.status='confirmed' or (a.status='held' and a.expires_at>p_now))
        and tstzrange(a.starts_at,a.busy_until,'[)') && tstzrange(i.start_at,i.busy_at,'[)')) then 'occupied'
      else 'available' end
  from instants i order by i.start_at
$$;
revoke all on function psico_kass.schedule_slots(uuid,timestamptz,date,integer,integer,uuid) from public;
grant execute on function psico_kass.schedule_slots(uuid,timestamptz,date,integer,integer,uuid)
  to psico_kass_engine,psico_kass_admin_runtime;

grant psico_kass_engine to current_user with inherit true, set true;
create or replace function psico_kass.slots(p_service text,p_professional uuid,p_now timestamptz,p_day date)
returns table(day date, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status text)
language sql stable set search_path=pg_catalog as $$
  select slot.* from psico_kass.services s
  cross join lateral psico_kass.schedule_slots(p_professional,p_now,p_day,s.duration_minutes,s.buffer_minutes) slot
  where s.id=p_service and s.professional_id=p_professional and s.active
$$;

-- Read the catalog under the same lock used for schedule and price edits.
create or replace function psico_kass.create_hold(p_buyer uuid, p_key uuid, p_service text, p_professional uuid,
  p_day date, p_time time, p_minutes integer) returns uuid
language plpgsql security definer set search_path = pg_catalog as $$
declare
  command jsonb := jsonb_build_object('serviceId', p_service, 'professionalId', p_professional, 'date', p_day, 'time', p_time);
  existing psico_kass.bookings%rowtype;
  service psico_kass.services%rowtype;
  professional psico_kass.professionals%rowtype;
  candidate record;
  db_now timestamptz;
  booking uuid;
begin
  if p_buyer is null or p_key is null or p_minutes is null or p_minutes not between 1 and 120 then
    raise exception 'invalid_request';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('psico:buyer:' || p_buyer, 0));
  select * into existing from psico_kass.bookings where buyer_id=p_buyer and idempotency_key=p_key;
  if found then
    if existing.request_payload <> command then raise exception 'idempotency_conflict'; end if;
    return existing.id;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('psico:professional:' || p_professional, 0));
  select * into service from psico_kass.services where id=p_service and professional_id=p_professional;
  if not found then raise exception 'catalog_not_found'; end if;
  select * into professional from psico_kass.professionals where id=p_professional;
  if not found then raise exception 'catalog_not_found'; end if;

  db_now := clock_timestamp();
  perform psico_kass.expire_holds(p_professional, db_now);
  select * into candidate from psico_kass.slots(p_service, p_professional, db_now, p_day) s
  where (s.starts_at at time zone professional.timezone)::time = p_time and s.status = 'available'
    and s.starts_at >= db_now + make_interval(mins => p_minutes);
  if not found then raise exception 'slot_unavailable'; end if;

  insert into psico_kass.bookings (buyer_id, idempotency_key, request_payload, service_id, professional_id,
    service_name, professional_name, timezone, modality, amount_minor, currency, duration_minutes, buffer_minutes)
  values (p_buyer, p_key, command, p_service, p_professional, service.name, professional.name, professional.timezone,
    service.modality, service.price_minor, service.currency, service.duration_minutes, service.buffer_minutes)
  returning id into booking;
  insert into psico_kass.allocations (booking_id, version, professional_id, starts_at, ends_at, busy_until, expires_at)
  values (booking, 1, p_professional, candidate.starts_at, candidate.ends_at, candidate.busy_until,
    db_now + make_interval(mins => p_minutes));
  return booking;
exception when exclusion_violation then raise exception 'slot_unavailable';
end
$$;

grant psico_kass_engine to current_user with inherit false, set false;
-- Restrict the financial engine to the existing cancellation entry point.
create function psico_kass.admin_cancel_unpaid(p_id uuid) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare
  booking psico_kass.bookings%rowtype;
begin
  if not exists (select 1 from psico_kass.admin_users where is_active
    and user_id=nullif(current_setting('psico_kass.admin_subject',true),'')::uuid) then
    raise exception 'admin_required';
  end if;
  select * into booking from psico_kass.bookings where id=p_id;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('psico:professional:' || booking.professional_id,0));
  select * into booking from psico_kass.bookings where id=p_id;
  if booking.status<>'held' or booking.checkout_started_at is not null or booking.financial_dispatch_blocked then
    raise exception 'booking_locked';
  end if;
  return psico_kass.cancel_hold(booking.buyer_id,p_id);
end
$$;
grant psico_kass_engine to current_user with inherit true, set true;
grant create on schema psico_kass to psico_kass_engine;
alter function psico_kass.admin_cancel_unpaid(uuid) owner to psico_kass_engine;
revoke create on schema psico_kass from psico_kass_engine;
grant psico_kass_engine to current_user with inherit false,set false;
create policy engine_admin_self on psico_kass.admin_users for select to psico_kass_engine
  using (is_active and user_id=nullif(current_setting('psico_kass.admin_subject',true),'')::uuid);
grant select (user_id,is_active) on psico_kass.admin_users to psico_kass_engine;
revoke all on function psico_kass.admin_cancel_unpaid(uuid) from public;
grant execute on function psico_kass.admin_cancel_unpaid(uuid),psico_kass.release_due(uuid) to psico_kass_admin_runtime;
commit;
