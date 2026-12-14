-- Prerequisites: Vault secrets radar_project_url and radar_cron_secret must be provisioned outside source control.
select cron.schedule(
  'akilli-pay-sync-6h',
  '17 */6 * * *',
  $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name='radar_project_url') || '/functions/v1/akilli-pay',
    headers := jsonb_build_object(
      'Content-Type','application/json',
      'x-radar-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='radar_cron_secret')
    ),
    body := '{"action":"sync-batch"}'::jsonb,
    timeout_milliseconds := 60000
  );
  $job$
);