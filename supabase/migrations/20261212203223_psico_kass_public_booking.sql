begin;

alter table psico_kass.demo_access add column public_buyer boolean not null default false;
alter table psico_kass.demo_access add constraint public_buyer_role check (not public_buyer or role = 'buyer');
grant insert (public_buyer) on psico_kass.demo_access to psico_kass_finance;

create table psico_kass.public_booking_limits (
  lane text not null check (lane in ('guest_ip','guest_total','requests','hold_ip')),
  fingerprint text not null check (fingerprint ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  hits integer not null check (hits > 0),
  primary key (lane, fingerprint)
);
create index public_booking_limits_expiry on psico_kass.public_booking_limits (expires_at);
alter table psico_kass.public_booking_limits enable row level security;
alter table psico_kass.public_booking_limits force row level security;
create policy public_limits_finance on psico_kass.public_booking_limits to psico_kass_finance using (true) with check (true);
grant select, insert, update (expires_at, hits), delete on psico_kass.public_booking_limits to psico_kass_finance;

-- The local consumer can mint only short-lived buyer invitations. Kafka Pay
-- still creates and authenticates sessions with the released Hosted Demo API.
create role psico_kass_guest_issuer nologin noinherit nobypassrls;
grant usage on schema kafka_pay_demo to psico_kass_guest_issuer;
grant insert (digest, role, cohort, expires_at) on kafka_pay_demo.invites to psico_kass_guest_issuer;
create policy psico_guest_invites on kafka_pay_demo.invites for insert to psico_kass_guest_issuer
  with check (role = 'buyer' and expires_at > statement_timestamp()
    and expires_at <= statement_timestamp() + interval '1 minute');

create function psico_kass.issue_guest_invite(p_digest text, p_cohort uuid) returns void
language sql security definer set search_path = pg_catalog as $$
  insert into kafka_pay_demo.invites (digest,role,cohort,expires_at)
  values (p_digest,'buyer',p_cohort,statement_timestamp()+interval '1 minute')
$$;
revoke all on function psico_kass.issue_guest_invite(text,uuid) from public;
grant execute on function psico_kass.issue_guest_invite(text,uuid) to psico_kass_finance;
grant psico_kass_guest_issuer to current_user with set true;
grant create on schema psico_kass to psico_kass_guest_issuer;
alter function psico_kass.issue_guest_invite(text,uuid) owner to psico_kass_guest_issuer;
revoke create on schema psico_kass from psico_kass_guest_issuer;
grant psico_kass_guest_issuer to current_user with set false;

create function psico_kass.create_public_hold(p_buyer uuid,p_key uuid,p_service text,p_professional uuid,
  p_day date,p_time time,p_minutes integer) returns uuid
language plpgsql security definer set search_path = pg_catalog as $$
begin
  -- Same lock and lookup as create_hold, preserving idempotent retries.
  perform pg_advisory_xact_lock(hashtextextended('psico:buyer:' || p_buyer, 0));
  if not exists(select 1 from psico_kass.bookings where buyer_id=p_buyer and idempotency_key=p_key) then
    if exists(select 1 from psico_kass.bookings b join psico_kass.allocations a
      on a.booking_id=b.id and a.version=b.current_version
      where b.buyer_id=p_buyer and b.status='held' and a.status='held' and a.expires_at>clock_timestamp()) then
      raise exception 'active_hold_exists';
    end if;
    if (select count(*) from psico_kass.bookings where buyer_id=p_buyer
       and created_at>clock_timestamp()-interval '1 hour') >= 3 then
      raise exception 'booking_rate_limited';
    end if;
  end if;
  return psico_kass.create_hold(p_buyer,p_key,p_service,p_professional,p_day,p_time,p_minutes);
end
$$;
revoke all on function psico_kass.create_public_hold(uuid,uuid,text,uuid,date,time,integer) from public;
grant execute on function psico_kass.create_public_hold(uuid,uuid,text,uuid,date,time,integer) to psico_kass_runtime;
grant psico_kass_engine to current_user with set true;
grant create on schema psico_kass to psico_kass_engine;
alter function psico_kass.create_public_hold(uuid,uuid,text,uuid,date,time,integer) owner to psico_kass_engine;
revoke create on schema psico_kass from psico_kass_engine;
grant psico_kass_engine to current_user with set false;

commit;
