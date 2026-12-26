-- An authenticated GET may resolve a live Yape payment. The one-shot index remains in force.
alter table public.kafka_pay_lite_payments
  drop constraint kafka_pay_lite_yape_pilot_check,
  add constraint kafka_pay_lite_yape_pilot_check
    check (environment<>'live' or method<>'yape' or
      (amount_minor between 300 and 200000 and status in ('processing','unknown','paid')));
