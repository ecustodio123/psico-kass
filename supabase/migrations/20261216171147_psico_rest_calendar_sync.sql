begin;

create table public.psico_rest_calendar_queue (
  booking_id uuid primary key references public.psico_rest_bookings(id),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  next_attempt_at timestamptz not null default now(),
  synced_at timestamptz
);

alter table public.psico_rest_calendar_queue enable row level security;
revoke all on public.psico_rest_calendar_queue from public, anon, authenticated, service_role;
grant select, insert, update (next_attempt_at, synced_at) on public.psico_rest_calendar_queue to service_role;
create index psico_rest_calendar_due
  on public.psico_rest_calendar_queue (next_attempt_at, booking_id) where synced_at is null;

-- Reserve a batch while a worker contacts Google. After a crash it becomes due again.
create function public.psico_rest_claim_calendar_events()
returns table (booking_id uuid, starts_at timestamptz, ends_at timestamptz)
language sql security invoker set search_path = '' as $$
  with due as (
    select q.booking_id
    from public.psico_rest_calendar_queue as q
    where q.synced_at is null and q.next_attempt_at <= now()
    order by q.next_attempt_at, q.booking_id
    limit 10
    for update skip locked
  )
  update public.psico_rest_calendar_queue as q
    set next_attempt_at = now() + interval '5 minutes'
  from due
  where q.booking_id = due.booking_id
  returning q.booking_id, q.starts_at, q.ends_at;
$$;

revoke execute on function public.psico_rest_claim_calendar_events() from public, anon, authenticated, service_role;
grant execute on function public.psico_rest_claim_calendar_events() to service_role;

create function public.psico_rest_enqueue_calendar_event() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.psico_rest_calendar_queue (booking_id, starts_at, ends_at)
    values (new.id, new.starts_at, new.ends_at)
    on conflict (booking_id) do nothing;
  return new;
end;
$$;

revoke execute on function public.psico_rest_enqueue_calendar_event() from public, anon, authenticated, service_role;
create trigger psico_rest_enqueue_calendar_event
  after update of status on public.psico_rest_bookings
  for each row when (old.status is distinct from 'confirmed' and new.status = 'confirmed')
  execute function public.psico_rest_enqueue_calendar_event();

notify pgrst, 'reload schema';
commit;
