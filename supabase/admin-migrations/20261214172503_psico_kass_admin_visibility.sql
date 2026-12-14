begin;
-- Return membership only. The administrative runtime never reads auth.users or demo_access directly.
create function psico_kass.admin_real_buyer(p_buyer uuid, p_excluded uuid[]) returns boolean
language sql stable security definer set search_path=pg_catalog as $$
  select cardinality(p_excluded)>0 and p_buyer <> all(p_excluded)
    and exists (
      select 1 from psico_kass.admin_users
      where user_id=nullif(current_setting('psico_kass.admin_subject',true),'')::uuid and is_active
    )
    and exists (
      select 1 from auth.users where id=p_buyer and email_confirmed_at is not null and is_anonymous is false
    )
    and not exists (
      select 1 from psico_kass.demo_access where subject=p_buyer
    )
$$;
-- These tables force RLS. The trusted function owner needs the scoped policies even on hosts without BYPASSRLS.
create policy admin_visibility_active on psico_kass.admin_users for select to current_user
  using (user_id=nullif(current_setting('psico_kass.admin_subject',true),'')::uuid and is_active);
create policy admin_visibility_demo on psico_kass.demo_access for select to current_user
  using (subject is not null);
revoke all on function psico_kass.admin_real_buyer(uuid,uuid[]) from public;
grant execute on function psico_kass.admin_real_buyer(uuid,uuid[]) to psico_kass_admin_runtime;
grant select (buyer_id) on psico_kass.bookings to psico_kass_admin_runtime;
commit;
