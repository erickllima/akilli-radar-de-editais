begin;

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'admin' check (role in ('admin')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;
revoke all on public.admin_users from anon, authenticated;
grant select,insert,update,delete on public.admin_users to service_role;
insert into public.admin_users(user_id,role,active)
values ('6ec45813-2103-4578-ad9f-5463f507925e','admin',true)
on conflict (user_id) do update set active=true,role='admin';

create table if not exists public.discount_vouchers (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  description text,
  discount_type text not null check (discount_type in ('percent','fixed')),
  discount_value numeric(12,2) not null check (discount_value > 0),
  applicable_plans text[] not null default array['essencial','estrategico']::text[],
  max_redemptions integer check (max_redemptions is null or max_redemptions > 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint discount_vouchers_code_format check (code = upper(code) and code ~ '^[A-Z0-9_-]{3,32}$'),
  constraint discount_vouchers_percent_limit check (discount_type <> 'percent' or discount_value <= 99),
  constraint discount_vouchers_date_order check (expires_at is null or expires_at > starts_at),
  constraint discount_vouchers_plan_check check (applicable_plans <@ array['essencial','estrategico']::text[])
);
alter table public.discount_vouchers enable row level security;
revoke all on public.discount_vouchers from anon, authenticated;
grant select,insert,update,delete on public.discount_vouchers to service_role;

create table if not exists public.voucher_redemptions (
  id uuid primary key default gen_random_uuid(),
  voucher_id uuid not null references public.discount_vouchers(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete cascade,
  checkout_reference text not null,
  provider_id bigint,
  plan text not null check (plan in ('essencial','estrategico')),
  original_amount_cents bigint not null check (original_amount_cents > 0),
  discount_cents bigint not null check (discount_cents > 0),
  final_amount_cents bigint not null check (final_amount_cents >= 100),
  status text not null default 'reserved' check (status in ('reserved','redeemed','released')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(voucher_id,user_id),
  unique(checkout_reference)
);
alter table public.voucher_redemptions enable row level security;
revoke all on public.voucher_redemptions from anon, authenticated;
grant select,insert,update,delete on public.voucher_redemptions to service_role;

alter table public.akilli_pay_checkouts
  add column if not exists voucher_id uuid references public.discount_vouchers(id) on delete set null,
  add column if not exists voucher_code text,
  add column if not exists original_amount_cents bigint,
  add column if not exists discount_cents bigint not null default 0,
  add column if not exists final_amount_cents bigint;

alter table public.radar_ingestion_queue
  add column if not exists admin_notes text,
  add column if not exists admin_action_by uuid references auth.users(id) on delete set null,
  add column if not exists admin_action_at timestamptz;
alter table public.radar_ingestion_queue drop constraint if exists radar_ingestion_queue_status_check;
alter table public.radar_ingestion_queue add constraint radar_ingestion_queue_status_check
  check (status in ('pending','validated','approved','published','review','rejected'));

drop policy if exists active_catalog on public.opportunities;
create policy active_catalog on public.opportunities
for select to authenticated
using (
  status='open'
  and deadline > now()
  and (opens_at is null or opens_at <= now())
  and verified_at is not null
  and exists (
    select 1 from public.subscriptions s
    where s.user_id=(select auth.uid())
      and (
        (s.status='trial' and s.access_until > now())
        or
        (s.status='active' and (s.access_until is null or s.access_until > now()))
      )
  )
  and exists (
    select 1 from public.profiles p
    where p.user_id=(select auth.uid())
      and p.interests && opportunities.interests
  )
);

create index if not exists discount_vouchers_active_code_idx on public.discount_vouchers(active,code);
create index if not exists voucher_redemptions_voucher_status_idx on public.voucher_redemptions(voucher_id,status);
create index if not exists voucher_redemptions_user_idx on public.voucher_redemptions(user_id);
create index if not exists radar_ingestion_queue_status_seen_idx2 on public.radar_ingestion_queue(status,last_seen_at desc);
create index if not exists billing_invoices_user_idx on public.billing_invoices(user_id);

commit;