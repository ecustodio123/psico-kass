begin;
-- The bridge binds the verified Kafka Pay subject to a code issued for this demo.
-- Authentication and revocation still belong to Hosted Demo.
create table psico_kass.demo_access (
  digest text primary key check (digest ~ '^[0-9a-f]{64}$'),
  role text not null check (role in ('buyer','presenter')),
  subject uuid unique,
  expires_at timestamptz not null default clock_timestamp() + interval '15 minutes'
);
alter table psico_kass.demo_access enable row level security;
alter table psico_kass.demo_access force row level security;
create policy demo_access_finance on psico_kass.demo_access to psico_kass_finance
  using (true) with check (true);
grant select, insert (digest, role), update (subject) on psico_kass.demo_access to psico_kass_finance;
commit;
