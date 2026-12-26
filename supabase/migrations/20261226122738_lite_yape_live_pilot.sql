-- Allow a single live Yape reservation while leaving settlement unresolved.
alter table public.kafka_pay_lite_payments
  drop constraint kafka_pay_lite_environment_check,
  add constraint kafka_pay_lite_environment_check
    check (environment in ('test','live')),
  add constraint kafka_pay_lite_yape_pilot_check
    check (environment<>'live' or method<>'yape' or
      (amount_minor between 300 and 200000 and status in ('processing','unknown')));

create unique index kafka_pay_lite_single_yape_pilot
  on public.kafka_pay_lite_payments(environment) where environment='live' and method='yape';

-- Retain the existing service_role grant and DEVS overload.
create or replace function public.kafka_pay_lite_reserve(p_id uuid, p_reference text, p_amount_minor integer, p_currency text, p_method text, p_environment text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  found_payment public.kafka_pay_lite_payments;
begin
  if p_id is null or p_reference is null or p_reference !~ '^[A-Za-z0-9_-]{1,96}$'
    or p_amount_minor is null or p_amount_minor not between 300 and 999900
    or p_environment is null or p_environment not in ('test','live')
    or (p_environment='live' and p_method='yape' and p_amount_minor > 200000)
    or p_currency is distinct from 'PEN' or p_method is null or p_method not in ('card','yape') then
    raise exception 'invalid_payment_intent' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('kafka-pay-lite:' || p_reference, 0));

  if exists (select from public.kafka_pay_lite_payments
    where reference=p_reference and environment<>p_environment) then
    raise exception 'obligation_environment_mismatch' using errcode = '22023';
  end if;

  if exists (select from public.kafka_pay_lite_payments
    where reference=p_reference and (amount_minor<>p_amount_minor or currency<>p_currency)) then
    raise exception 'obligation_amount_mismatch' using errcode = '22023';
  end if;
  select * into found_payment from public.kafka_pay_lite_payments where id=p_id;
  if found then
    if found_payment.reference<>p_reference or found_payment.method<>p_method or found_payment.environment<>p_environment then
      raise exception 'attempt_identity_mismatch' using errcode = '22023';
    end if;
    return jsonb_build_object('reserved',false,'payment',to_jsonb(found_payment));
  end if;
  select * into found_payment from public.kafka_pay_lite_payments where reference=p_reference and status<>'declined';
  if found then
    return jsonb_build_object('reserved',false,'payment',to_jsonb(found_payment));
  end if;

  if p_environment='live' and p_method='yape' and exists
    (select from public.kafka_pay_lite_payments where reference=p_reference) then
    raise exception 'live_yape_requires_new_obligation' using errcode = '22023';
  end if;

  insert into public.kafka_pay_lite_payments(id,reference,amount_minor,currency,method,status,environment)
    values(p_id,p_reference,p_amount_minor,p_currency,p_method,'processing',p_environment) returning * into found_payment;
  return jsonb_build_object('reserved',true,'payment',to_jsonb(found_payment));
end $$;
