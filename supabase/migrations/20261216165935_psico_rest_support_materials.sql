begin;

create table public.psico_rest_support_materials (
  id uuid primary key,
  title text not null check (char_length(trim(title)) between 1 and 120),
  description text not null default '' check (char_length(description) <= 400),
  created_at timestamptz not null default now()
);

alter table public.psico_rest_support_materials enable row level security;
revoke all on public.psico_rest_support_materials from public, anon, authenticated, service_role;
grant select, insert on public.psico_rest_support_materials to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('psico-support-materials', 'psico-support-materials', false, 6291456, array['application/pdf']);

notify pgrst, 'reload schema';
commit;
