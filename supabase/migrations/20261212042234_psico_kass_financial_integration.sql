begin;
create role psico_kass_finance nologin noinherit nobypassrls;
grant usage on schema psico_kass to psico_kass_finance;
alter table psico_kass.bookings
  add column confirmation_reference uuid unique,
  add column checkout_started_at timestamptz,
  add column demo_scenario text not null default 'success' check (demo_scenario in ('success','rejected','unknown','pending','lost')),
  add column refund_key uuid unique,
  add column refund_status text check (refund_status in ('requested','pending','partial','total','review_required'));
alter table psico_kass.bookings drop constraint bookings_status_check;
alter table psico_kass.bookings add constraint booking_financial_status check (
  status in ('held','expired','cancelled','confirmed','paid_pending_resolution','refunded')
  and (status <> 'refunded' or (refund_status = 'total' and capture_proof_id is not null))
  and (status <> 'confirmed' or confirmation_reference is not null)
);

create table psico_kass.payment_intents (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references psico_kass.bookings,
  allocation_version integer not null,
  request_key uuid not null,
  session_key uuid not null unique default gen_random_uuid(),
  dispatch_key uuid not null unique default gen_random_uuid(),
  method text not null check (method in ('card','yape')),
  scenario text not null check (scenario in ('success','rejected','unknown','pending','lost')),
  phase text not null default 'preparing' check (phase in ('preparing','dispatching','rejected','verified','closed')),
  interaction_id uuid unique,
  attempt_id uuid unique,
  previous_attempt_id uuid,
  created_at timestamptz not null default clock_timestamp(),
  foreign key (booking_id, allocation_version) references psico_kass.allocations (booking_id, version),
  unique (booking_id,request_key)
);
create unique index payment_one_open_intent on psico_kass.payment_intents (booking_id) where phase in ('preparing','dispatching');
create index payment_intents_booking_created on psico_kass.payment_intents (booking_id,created_at desc);
alter table psico_kass.payment_intents enable row level security;
alter table psico_kass.payment_intents force row level security;

create policy finance_bookings_read on psico_kass.bookings for select to psico_kass_finance using (
  buyer_id=nullif(current_setting('psico_kass.subject',true),'')::uuid
  or kafka_group_id=nullif(current_setting('psico_kass.group',true),'')::uuid
);
create policy finance_bookings_update on psico_kass.bookings for update to psico_kass_finance using (
  buyer_id=nullif(current_setting('psico_kass.subject',true),'')::uuid
  or kafka_group_id=nullif(current_setting('psico_kass.group',true),'')::uuid
) with check (
  buyer_id=nullif(current_setting('psico_kass.subject',true),'')::uuid
  or kafka_group_id=nullif(current_setting('psico_kass.group',true),'')::uuid
);
create policy finance_allocation_scope on psico_kass.allocations for all to psico_kass_finance
  using (exists (select 1 from psico_kass.bookings b where b.id=booking_id))
  with check (exists (select 1 from psico_kass.bookings b where b.id=booking_id));
create policy finance_intent_scope on psico_kass.payment_intents for all to psico_kass_finance
  using (exists (select 1 from psico_kass.bookings b where b.id=booking_id))
  with check (exists (select 1 from psico_kass.bookings b where b.id=booking_id));
grant select on psico_kass.bookings, psico_kass.allocations, psico_kass.payment_intents to psico_kass_finance;
grant update (status, current_version, kafka_order_id, kafka_installation_id, kafka_merchant_id, kafka_group_id,
  financial_dispatch_blocked, verified_attempt_id, capture_proof_id, confirmed_at, confirmation_reference,
  checkout_started_at, demo_scenario, refund_key, refund_status) on psico_kass.bookings to psico_kass_finance;
grant update (status,updated_at) on psico_kass.allocations to psico_kass_finance;
grant insert (booking_id,version,professional_id,starts_at,ends_at,busy_until,expires_at,status) on psico_kass.allocations to psico_kass_finance;
grant insert (booking_id,allocation_version,request_key,method,scenario,previous_attempt_id) on psico_kass.payment_intents to psico_kass_finance;
grant update (phase,interaction_id,attempt_id) on psico_kass.payment_intents to psico_kass_finance;

-- Transfer the new function and replace the existing engine functions as the managed admin.
grant psico_kass_engine to current_user with inherit true, set true;
grant create on schema psico_kass to psico_kass_engine;
create function psico_kass.release_due(p_professional uuid) returns void
language sql security definer set search_path=pg_catalog as $$
  select psico_kass.expire_holds(p_professional,clock_timestamp())
$$;
alter function psico_kass.release_due(uuid) owner to psico_kass_engine;
revoke create on schema psico_kass from psico_kass_engine;
revoke all on function psico_kass.release_due(uuid) from public;
grant execute on function psico_kass.release_due(uuid), psico_kass.availability(text,uuid) to psico_kass_finance;

create or replace function psico_kass.cancel_hold(p_buyer uuid, p_id uuid) returns uuid
language plpgsql security definer set search_path=pg_catalog as $$
declare booking psico_kass.bookings%rowtype;
begin
  select * into booking from psico_kass.bookings where id=p_id and buyer_id=p_buyer;
  if not found then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('psico:professional:' || booking.professional_id,0));
  perform psico_kass.expire_holds(booking.professional_id,clock_timestamp());
  select * into booking from psico_kass.bookings where id=p_id and buyer_id=p_buyer;
  if booking.status='held' and not booking.financial_dispatch_blocked then
    update psico_kass.allocations set status='cancelled',updated_at=clock_timestamp()
      where booking_id=booking.id and version=booking.current_version and status='held';
    update psico_kass.bookings set status='cancelled' where id=booking.id;
  elsif booking.status not in ('cancelled','expired') then
    raise exception 'booking_not_cancellable';
  end if;
  return p_id;
end
$$;

create or replace function psico_kass.booking_view(p_buyer uuid, p_id uuid) returns jsonb
language sql stable security definer set search_path = pg_catalog as $$
  select jsonb_build_object(
    'id', b.id, 'reference', b.reference, 'version', a.version, 'serverNow', statement_timestamp(),
    'status', case when b.status = 'held' and a.expires_at <= statement_timestamp() then 'expired' else b.status end,
    'expiresAt', a.expires_at, 'date', (a.starts_at at time zone b.timezone)::date,
    'time', to_char(a.starts_at at time zone b.timezone, 'HH24:MI'),
    'startsAt', a.starts_at, 'endsAt', a.ends_at, 'timezone', b.timezone,
    'serviceId', b.service_id, 'serviceName', b.service_name, 'professionalId', b.professional_id,
    'professionalName', b.professional_name, 'amountMinor', b.amount_minor, 'currency', b.currency,
    'duration', b.duration_minutes, 'buffer', b.buffer_minutes, 'modality', b.modality,
    'financialBlocked', b.financial_dispatch_blocked, 'confirmationReference', b.confirmation_reference,
    'refundStatus', b.refund_status
  ) from psico_kass.bookings b join psico_kass.allocations a on a.booking_id = b.id and a.version = b.current_version
  where b.buyer_id = p_buyer and (p_id is null or b.id = p_id)
  order by (b.status = 'held' and a.expires_at > statement_timestamp()) desc, b.created_at desc, b.id
  limit 1
$$;
grant psico_kass_engine to current_user with inherit false, set false;
commit;
