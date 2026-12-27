-- Admin-only event types the page enforced before the database did (#1042): one migration for all 18, so a
-- contributor who bypasses the page cannot write them on the standalone app. Two award spend or set spending limits
-- (SPOT_AWARDED, SPOT_LIMITS_SET). Same list as ADMIN_ONLY in roles.ts.
insert into public.admin_event_types (type) values
  ('EMISSION_FACTOR_SET'),
  ('DISRUPTION_DELAY_ADOPTED'),
  ('BRAND_RETURN_RULE_SET'),
  ('CLIENT_AI_SET'),
  ('SPOT_AWARDED'),
  ('REPLAN_THRESHOLDS_SET'),
  ('SPOT_LIMITS_SET'),
  ('PATH_DEFAULT_SET'),
  ('MASTER_OWNER_SET'),
  ('MASTER_CHANGE_DECIDED'),
  ('TDABC_RATES_SET'),
  ('CONTRACT_RECORD_SET'),
  ('RISK_ENTRY_SET'),
  ('DECARBON_TARGET_SET'),
  ('SOE_WEEK_PLAN_SET'),
  ('STOCK_SERVICE_LEVELS_SET'),
  ('STOCK_POLICY_DECIDED'),
  ('LONG_ASSUMPTIONS_SET')
on conflict (type) do nothing;
