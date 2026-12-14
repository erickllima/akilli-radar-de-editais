create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

alter table public.akilli_pay_checkouts
  add column if not exists access_granted boolean,
  add column if not exists access_mode text,
  add column if not exists payment_confirmed boolean,
  add column if not exists payment_status text,
  add column if not exists voucher_state text,
  add column if not exists voucher_expires_on date,
  add column if not exists voucher_discount_cents bigint not null default 0,
  add column if not exists latest_invoice_id bigint,
  add column if not exists last_error text,
  add column if not exists last_success_at timestamptz;

create index if not exists akilli_pay_checkouts_checked_at_idx
  on public.akilli_pay_checkouts (checked_at nulls first);

alter table public.billing_invoices
  add column if not exists original_amount_cents bigint,
  add column if not exists discount_cents bigint not null default 0,
  add column if not exists voucher_state text,
  add column if not exists payment_status text,
  add column if not exists provider_checked_at timestamptz;

alter table public.billing_invoices drop constraint if exists billing_invoices_amount_cents_check;
alter table public.billing_invoices add constraint billing_invoices_amount_cents_check check (amount_cents >= 0);

alter table public.billing_invoices drop constraint if exists billing_invoices_check;

alter table public.billing_invoices drop constraint if exists billing_invoices_status_check;
alter table public.billing_invoices add constraint billing_invoices_status_check
  check (status = any (array['pending'::text,'issued'::text,'paid'::text,'cancelled'::text,'overdue'::text,'waived'::text]));
