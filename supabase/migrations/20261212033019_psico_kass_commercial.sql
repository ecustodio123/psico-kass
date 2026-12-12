begin;
create schema if not exists extensions;
create extension if not exists btree_gist with schema extensions;
set local search_path = pg_catalog, extensions, public;

create role psico_kass_engine nologin noinherit nobypassrls;
create role psico_kass_runtime nologin noinherit nobypassrls;
create schema psico_kass;
revoke all on schema psico_kass from public;
grant usage, create on schema psico_kass to psico_kass_engine;
grant usage on schema psico_kass to psico_kass_runtime;

create table psico_kass.professionals (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  timezone text not null check (timezone = 'America/Lima'),
  active boolean not null default true
);
create table psico_kass.services (
  id text primary key,
  professional_id uuid not null references psico_kass.professionals,
  name text not null,
  price_minor integer not null check (price_minor > 0),
  currency text not null check (currency = 'PEN'),
  duration_minutes smallint not null check (duration_minutes > 0),
  buffer_minutes smallint not null check (buffer_minutes >= 0),
  modality text not null,
  active boolean not null default true
);
create table psico_kass.bookings (
  id uuid primary key default gen_random_uuid(),
  buyer_id uuid not null,
  reference uuid not null unique default gen_random_uuid(),
  idempotency_key uuid not null,
  request_payload jsonb not null,
  service_id text not null references psico_kass.services,
  professional_id uuid not null references psico_kass.professionals,
  service_name text not null,
  professional_name text not null,
  timezone text not null,
  modality text not null,
  amount_minor integer not null check (amount_minor > 0),
  currency text not null check (currency = 'PEN'),
  duration_minutes smallint not null check (duration_minutes > 0),
  buffer_minutes smallint not null check (buffer_minutes >= 0),
  status text not null default 'held' check (status in ('held', 'expired', 'cancelled', 'confirmed', 'paid_pending_resolution')),
  created_at timestamptz not null default clock_timestamp(),
  current_version integer not null default 1 check (current_version >= 1),
  kafka_order_id uuid unique,
  kafka_installation_id uuid,
  kafka_merchant_id uuid,
  kafka_group_id uuid,
  financial_dispatch_blocked boolean not null default false,
  verified_attempt_id uuid unique,
  capture_proof_id text unique,
  confirmed_at timestamptz,
  check (num_nonnulls(kafka_installation_id, kafka_merchant_id, kafka_group_id) in (0, 3)),
  check (status not in ('confirmed', 'paid_pending_resolution')
    or (kafka_order_id is not null and verified_attempt_id is not null and capture_proof_id is not null)),
  check ((status = 'confirmed') = (confirmed_at is not null)),
  unique (buyer_id, idempotency_key),
  unique (id, professional_id)
);
create index bookings_buyer_created on psico_kass.bookings (buyer_id, created_at desc);

create table psico_kass.allocations (
  booking_id uuid not null,
  version integer not null check (version >= 1),
  professional_id uuid not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  busy_until timestamptz not null,
  expires_at timestamptz not null,
  status text not null default 'held' check (status in ('held', 'expired', 'cancelled', 'confirmed')),
  updated_at timestamptz not null default clock_timestamp(),
  primary key (booking_id, version),
  foreign key (booking_id, professional_id) references psico_kass.bookings (id, professional_id),
  check (starts_at < ends_at and ends_at <= busy_until and expires_at <= starts_at),
  exclude using gist (
    professional_id with =, tstzrange(starts_at, busy_until, '[)') with &&
  ) where (status in ('held', 'confirmed'))
);
alter table psico_kass.bookings add constraint booking_current_allocation foreign key (id, current_version)
  references psico_kass.allocations (booking_id, version) deferrable initially deferred;
create unique index allocations_active_booking on psico_kass.allocations (booking_id) where status in ('held', 'confirmed');
create index allocations_expiration on psico_kass.allocations (professional_id, expires_at) where status = 'held';

insert into psico_kass.professionals (id, name, timezone)
values ('aaff4c17-7aa1-455e-81e5-cd4df1b016ac', 'Kassandra Carrera', 'America/Lima');
insert into psico_kass.services values (
  'individual-online', 'aaff4c17-7aa1-455e-81e5-cd4df1b016ac',
  'Sesión psicológica individual online', 6000, 'PEN', 50, 10, 'Online', true
);

alter table psico_kass.professionals enable row level security;
alter table psico_kass.professionals force row level security;
alter table psico_kass.services enable row level security;
alter table psico_kass.services force row level security;
alter table psico_kass.bookings enable row level security;
alter table psico_kass.bookings force row level security;
alter table psico_kass.allocations enable row level security;
alter table psico_kass.allocations force row level security;
create policy engine_professionals on psico_kass.professionals for select to psico_kass_engine using (active);
create policy engine_services on psico_kass.services for select to psico_kass_engine using (active);
create policy engine_bookings_read on psico_kass.bookings for select to psico_kass_engine using (true);
create policy engine_bookings_insert on psico_kass.bookings for insert to psico_kass_engine with check (status = 'held');
create policy engine_bookings_update on psico_kass.bookings for update to psico_kass_engine
  using (status = 'held') with check (status in ('expired', 'cancelled'));
create policy engine_allocations_read on psico_kass.allocations for select to psico_kass_engine using (true);
create policy engine_allocations_insert on psico_kass.allocations for insert to psico_kass_engine with check (status = 'held');
create policy engine_allocations_update on psico_kass.allocations for update to psico_kass_engine
  using (status = 'held') with check (status in ('expired', 'cancelled'));
grant select on all tables in schema psico_kass to psico_kass_engine;
grant insert (buyer_id, idempotency_key, request_payload, service_id, professional_id, service_name,
  professional_name, timezone, modality, amount_minor, currency, duration_minutes, buffer_minutes)
  on psico_kass.bookings to psico_kass_engine;
grant insert (booking_id, version, professional_id, starts_at, ends_at, busy_until, expires_at)
  on psico_kass.allocations to psico_kass_engine;
grant update (status) on psico_kass.bookings to psico_kass_engine;
grant update (status, updated_at) on psico_kass.allocations to psico_kass_engine;

create function psico_kass.catalog() returns jsonb
language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object(
    'services', coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'professionalId', s.professional_id, 'name', s.name, 'priceMinor', s.price_minor,
      'currency', s.currency, 'duration', s.duration_minutes, 'buffer', s.buffer_minutes, 'modality', s.modality
    ) order by s.id) from psico_kass.services s join psico_kass.professionals p on p.id=s.professional_id), '[]'),
    'professionals', coalesce((select jsonb_agg(jsonb_build_object(
      'id', p.id, 'name', p.name, 'timezone', p.timezone
    ) order by p.id) from psico_kass.professionals p), '[]')
  )
$$;

-- Shared by listing and hold creation. Only the engine may supply a clock instant.
create function psico_kass.slots(p_service text, p_professional uuid, p_now timestamptz, p_day date)
returns table(day date, starts_at timestamptz, ends_at timestamptz, busy_until timestamptz, status text)
language sql stable set search_path = pg_catalog as $$
  with settings as (
    select s.*, p.timezone, (p_now at time zone p.timezone)::date as today
    from psico_kass.services s join psico_kass.professionals p on p.id = s.professional_id
    where s.id = p_service and p.id = p_professional
  ), days as (
    select s.*, (s.today + n)::date as day, n,
      extract(isodow from s.today + n)::int as weekday
    from settings s cross join generate_series(0, 59) n
    where p_day is null or s.today + n = p_day
  ), windows as (
    select d.*, case when n = 7 then time '10:00' else time '09:00' end as opens,
      case when n = 7 then time '16:00' when weekday = 6 then time '13:00' else time '18:00' end as closes
    from days d where n <> 3 and weekday <> 7
  ), candidates as (
    select w.*, t as local_start,
      t + make_interval(mins => duration_minutes) as local_end,
      t + make_interval(mins => duration_minutes + buffer_minutes) as local_busy
    from windows w cross join lateral generate_series(
      w.day + w.opens,
      w.day + w.closes - make_interval(mins => w.duration_minutes + w.buffer_minutes),
      make_interval(mins => w.duration_minutes + w.buffer_minutes)
    ) t
  ), instants as (
    select c.*, local_start at time zone timezone as start_at,
      local_end at time zone timezone as end_at, local_busy at time zone timezone as busy_at
    from candidates c
  )
  select i.day, i.start_at, i.end_at, i.busy_at,
    case when i.start_at < p_now + interval '120 minutes' then 'elapsed'
      when i.n = 5 and tsrange(i.local_start, i.local_busy, '[)') &&
        tsrange(i.day + time '12:00', i.day + time '14:00', '[)') then 'blocked'
      when (i.weekday <= 5 and exists (
        select 1 from (values (time '11:00'), (time '15:00')) as demo(t)
        where tsrange(i.local_start, i.local_busy, '[)') &&
          tsrange(i.day + demo.t, i.day + demo.t + interval '50 minutes', '[)')
      )) or exists (
        select 1 from psico_kass.allocations a
        where a.professional_id = p_professional
          and (a.status = 'confirmed' or (a.status = 'held' and a.expires_at > p_now))
          and tstzrange(a.starts_at, a.busy_until, '[)') && tstzrange(i.start_at, i.busy_at, '[)')
      ) then 'occupied'
      else 'available'
    end
  from instants i order by i.start_at
$$;

create function psico_kass.availability(p_service text, p_professional uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object(
    'today', (statement_timestamp() at time zone p.timezone)::date,
    'end', (statement_timestamp() at time zone p.timezone)::date + 59,
    'timezone', p.timezone,
    'slots', coalesce((
      select jsonb_agg(jsonb_build_object(
        'date', x.day, 'time', to_char(x.starts_at at time zone p.timezone, 'HH24:MI'),
        'end', to_char(x.ends_at at time zone p.timezone, 'HH24:MI'), 'status', x.status
      ) order by x.starts_at)
      from psico_kass.slots(p_service, p_professional, statement_timestamp(), null) x
    ), '[]')
  ) from psico_kass.professionals p join psico_kass.services s on s.professional_id = p.id
    where p.id = p_professional and s.id = p_service
$$;

create function psico_kass.booking_view(p_buyer uuid, p_id uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object(
    'id', b.id, 'reference', b.reference, 'version', a.version, 'serverNow', statement_timestamp(),
    'status', case when b.status = 'held' and a.expires_at <= statement_timestamp() then 'expired' else b.status end,
    'expiresAt', a.expires_at, 'date', (a.starts_at at time zone b.timezone)::date,
    'time', to_char(a.starts_at at time zone b.timezone, 'HH24:MI'),
    'startsAt', a.starts_at, 'endsAt', a.ends_at, 'timezone', b.timezone,
    'serviceId', b.service_id, 'serviceName', b.service_name, 'professionalId', b.professional_id,
    'professionalName', b.professional_name, 'amountMinor', b.amount_minor, 'currency', b.currency,
    'duration', b.duration_minutes, 'buffer', b.buffer_minutes, 'modality', b.modality
  ) from psico_kass.bookings b join psico_kass.allocations a on a.booking_id = b.id and a.version = b.current_version
  where b.buyer_id = p_buyer and (p_id is null or b.id = p_id)
  order by (b.status = 'held' and a.expires_at > statement_timestamp()) desc, b.created_at desc, b.id
  limit 1
$$;

create function psico_kass.expire_holds(p_professional uuid, p_now timestamptz) returns void
language sql set search_path = pg_catalog as $$
  with expired as (
    update psico_kass.allocations set status='expired', updated_at=p_now
    where professional_id=p_professional and status='held' and expires_at <= p_now
    returning booking_id, version
  )
  update psico_kass.bookings b set status='expired' from expired e
    where b.id=e.booking_id and b.current_version=e.version and b.status='held'
$$;

create function psico_kass.create_hold(p_buyer uuid, p_key uuid, p_service text, p_professional uuid,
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
  select * into service from psico_kass.services where id=p_service and professional_id=p_professional;
  if not found then raise exception 'catalog_not_found'; end if;
  select * into professional from psico_kass.professionals where id=p_professional;
  if not found then raise exception 'catalog_not_found'; end if;

  perform pg_advisory_xact_lock(hashtextextended('psico:professional:' || p_professional, 0));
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

create function psico_kass.cancel_hold(p_buyer uuid, p_id uuid) returns uuid
language plpgsql security definer set search_path = pg_catalog as $$
declare
  booking psico_kass.bookings%rowtype;
  db_now timestamptz;
begin
  select * into booking from psico_kass.bookings where id=p_id and buyer_id=p_buyer;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('psico:professional:' || booking.professional_id, 0));
  db_now := clock_timestamp();
  perform psico_kass.expire_holds(booking.professional_id, db_now);
  select * into booking from psico_kass.bookings where id=p_id and buyer_id=p_buyer;
  if booking.status = 'held' then
    update psico_kass.allocations set status='cancelled', updated_at=db_now
      where booking_id=booking.id and version=booking.current_version and status='held';
    update psico_kass.bookings set status='cancelled' where id=booking.id;
  elsif booking.status not in ('cancelled','expired') then
    raise exception 'booking_not_cancellable';
  end if;
  return p_id;
end
$$;

-- The managed admin is not a superuser. Delegate ownership only during installation.
grant psico_kass_engine to current_user with inherit true, set true;
alter function psico_kass.catalog() owner to psico_kass_engine;
alter function psico_kass.slots(text, uuid, timestamptz, date) owner to psico_kass_engine;
alter function psico_kass.availability(text, uuid) owner to psico_kass_engine;
alter function psico_kass.booking_view(uuid, uuid) owner to psico_kass_engine;
alter function psico_kass.expire_holds(uuid, timestamptz) owner to psico_kass_engine;
alter function psico_kass.create_hold(uuid, uuid, text, uuid, date, time, integer) owner to psico_kass_engine;
alter function psico_kass.cancel_hold(uuid, uuid) owner to psico_kass_engine;
revoke create on schema psico_kass from psico_kass_engine;
revoke all on all functions in schema psico_kass from public;
grant execute on function psico_kass.catalog(), psico_kass.availability(text, uuid),
  psico_kass.booking_view(uuid, uuid), psico_kass.create_hold(uuid, uuid, text, uuid, date, time, integer),
  psico_kass.cancel_hold(uuid, uuid) to psico_kass_runtime;
grant psico_kass_engine to current_user with inherit false, set false;
commit;
