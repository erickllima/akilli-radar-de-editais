create table if not exists public.akilli_pay_checkouts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 plan text not null check(plan in ('essencial','estrategico')),
 external_reference uuid not null unique default gen_random_uuid(),
 provider_id bigint unique,
 checkout_url text,
 state text not null default 'creating',
 checked_at timestamptz,
 created_at timestamptz not null default now()
);
alter table public.akilli_pay_checkouts enable row level security;
revoke all on public.akilli_pay_checkouts from public,anon,authenticated;
grant select,insert,update,delete on public.akilli_pay_checkouts to service_role;
