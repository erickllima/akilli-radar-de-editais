alter table public.akilli_pay_checkouts
  alter column external_reference drop default,
  alter column external_reference type text using external_reference::text,
  alter column external_reference set default gen_random_uuid()::text;
alter table public.akilli_pay_checkouts drop constraint if exists akilli_pay_checkouts_external_reference_format;
alter table public.akilli_pay_checkouts add constraint akilli_pay_checkouts_external_reference_format
  check (char_length(external_reference) between 1 and 120 and external_reference ~ '^[A-Za-z0-9_.:@-]+$');