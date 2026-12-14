create index if not exists akilli_pay_checkouts_voucher_idx on public.akilli_pay_checkouts(voucher_id);
create index if not exists discount_vouchers_created_by_idx on public.discount_vouchers(created_by);
create index if not exists radar_ingestion_queue_admin_idx on public.radar_ingestion_queue(admin_action_by);
create index if not exists radar_ingestion_queue_opportunity_idx on public.radar_ingestion_queue(opportunity_id);