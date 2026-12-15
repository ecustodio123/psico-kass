begin;

-- The checkout uses the reservation UUID as both the stable attempt ID and the
-- Lite obligation reference. Lite keeps the unique charge ID and evidence.
grant select (contact_email), update (payment_verified_at) on public.psico_rest_bookings to service_role;
grant select (payment_verified_at) on public.psico_rest_bookings to authenticated;

create function public.psico_rest_confirm_lite(p_booking uuid, p_charge text) returns boolean
language plpgsql security invoker set search_path = '' as $$
begin
  update public.psico_rest_bookings as booking
    set status = 'confirmed', payment_verified_at = payment.updated_at
    from public.kafka_pay_lite_payments as payment
    where booking.id = p_booking and booking.status = 'payment_pending'
      and payment.id = booking.id and payment.reference = booking.id::text
      and payment.status = 'paid' and payment.method = 'card' and payment.currency = 'PEN'
      and payment.amount_minor = booking.amount_minor and payment.charge_id = p_charge;
  -- Concurrent retries return the same success for the same verified charge.
  return exists (
    select 1 from public.psico_rest_bookings as booking
    join public.kafka_pay_lite_payments as payment on payment.id = booking.id
    where booking.id = p_booking and booking.status = 'confirmed'
      and payment.reference = booking.id::text and payment.status = 'paid'
      and payment.method = 'card' and payment.currency = 'PEN'
      and payment.amount_minor = booking.amount_minor and payment.charge_id = p_charge
  );
end;
$$;
revoke all on function public.psico_rest_confirm_lite(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.psico_rest_confirm_lite(uuid,text) to service_role;

notify pgrst, 'reload schema';
commit;
