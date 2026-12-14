begin;

alter table public.admin_users drop constraint if exists admin_users_role_check;
alter table public.admin_users
  add constraint admin_users_role_check
  check (role in ('admin','master'));

create unique index if not exists admin_users_single_active_master_idx
  on public.admin_users (role)
  where role='master' and active=true;

create table if not exists public.admin_master_emails (
  email text primary key,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint admin_master_emails_normalized check (email = lower(email))
);

alter table public.admin_master_emails enable row level security;
revoke all on public.admin_master_emails from anon, authenticated;
grant select,insert,update,delete on public.admin_master_emails to service_role;

insert into public.admin_master_emails(email,active)
values ('akillibrasil@gmail.com',true)
on conflict (email) do update set active=true;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.sync_radar_master_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email_confirmed_at is not null
     and exists (
       select 1
       from public.admin_master_emails m
       where m.email = lower(new.email)
         and m.active = true
     )
  then
    update public.admin_users
       set role='admin'
     where role='master'
       and active=true
       and user_id <> new.id;

    insert into public.admin_users(user_id,role,active)
    values (new.id,'master',true)
    on conflict (user_id)
    do update set role='master',active=true;
  end if;

  return new;
end;
$$;

revoke all on function private.sync_radar_master_admin() from public, anon, authenticated;

drop trigger if exists sync_radar_master_admin_on_auth_user on auth.users;
create trigger sync_radar_master_admin_on_auth_user
after insert or update of email,email_confirmed_at on auth.users
for each row execute function private.sync_radar_master_admin();

with target as (
  select id
  from auth.users
  where lower(email)='akillibrasil@gmail.com'
    and email_confirmed_at is not null
)
update public.admin_users a
set role='admin'
where a.role='master'
  and a.active=true
  and exists (select 1 from target)
  and a.user_id not in (select id from target);

insert into public.admin_users(user_id,role,active)
select id,'master',true
from auth.users
where lower(email)='akillibrasil@gmail.com'
  and email_confirmed_at is not null
on conflict (user_id)
do update set role='master',active=true;

commit;