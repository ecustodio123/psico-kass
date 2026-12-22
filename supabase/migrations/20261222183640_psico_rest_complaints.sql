begin;

create table public.psico_rest_complaints (
  id uuid primary key,
  number bigint not null unique check (number > 0),
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('reclamo', 'queja')),
  provider jsonb not null check (jsonb_typeof(provider) = 'object'),
  submission jsonb not null check (jsonb_typeof(submission) = 'object'),
  status text not null default 'pendiente' check (status in ('pendiente','atendido')),
  response text not null default '' check (char_length(response) <= 4000),
  communicated_on date,
  check (status <> 'atendido' or (char_length(trim(response)) > 0 and communicated_on is not null))
);

alter table public.psico_rest_complaints enable row level security;
revoke all on public.psico_rest_complaints from public, anon, authenticated, service_role;
grant select, insert on public.psico_rest_complaints to service_role;
grant select, update (status, response, communicated_on) on public.psico_rest_complaints to authenticated;

create policy psico_rest_complaints_select on public.psico_rest_complaints for select to authenticated
  using ((select exists(select 1 from public.psico_rest_admins)));
create policy psico_rest_complaints_update on public.psico_rest_complaints for update to authenticated
  using ((select exists(select 1 from public.psico_rest_admins)))
  with check ((select exists(select 1 from public.psico_rest_admins)));

create function public.psico_rest_register_complaint(p_id uuid, p_kind text, p_provider jsonb, p_submission jsonb)
returns table (number bigint, created_at timestamptz, provider jsonb, submission jsonb)
language plpgsql security invoker set search_path = '' as $$
declare
  existing public.psico_rest_complaints%rowtype;
begin
  perform pg_advisory_xact_lock(184014, 3);
  select c.* into existing from public.psico_rest_complaints c where c.id = p_id;
  if found then
    if existing.kind <> p_kind or existing.submission <> p_submission then
      raise exception 'idempotency_conflict';
    end if;
    return query select existing.number, existing.created_at, existing.provider, existing.submission;
    return;
  end if;

  return query
    insert into public.psico_rest_complaints as c (id, number, kind, provider, submission)
    select p_id, coalesce(max(old.number), 0) + 1, p_kind, p_provider, p_submission
    from public.psico_rest_complaints old
    returning c.number, c.created_at, c.provider, c.submission;
end;
$$;
revoke all on function public.psico_rest_register_complaint(uuid,text,jsonb,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.psico_rest_register_complaint(uuid,text,jsonb,jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
