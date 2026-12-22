-- #562: posting an approved payment run to accounting, making its payout instruction and recording the bank's
-- reference are each an admin's act after the run's approval (rule 4; kernel/payout.ts).
insert into public.admin_event_types (type) values
  ('RUN_POSTED'),
  ('PAYOUT_INSTRUCTED'),
  ('PAYOUT_CONFIRMED')
on conflict (type) do nothing;
