-- Switches on the schedule for the worker (issue #11): every 15 minutes, pg_cron asks pg_net to POST to the
-- Edge Function. Run once against the hosted database, after the function is deployed and has run once by hand
-- (README "Scheduled worker"). No secret is written here: the function's URL and its secret are read from the
-- Vault at each run, under the names worker_url and worker_secret, which are created separately.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.unschedule('worker') where exists (select 1 from cron.job where jobname = 'worker');
select cron.schedule('worker', '*/15 * * * *', $job$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'worker_url'),
    headers := jsonb_build_object(
      'content-type', 'application/json',
      'x-worker-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'worker_secret')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  )
$job$);
