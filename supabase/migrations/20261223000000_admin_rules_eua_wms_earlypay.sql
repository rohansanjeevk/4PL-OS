-- Three admin-only event types the page enforced before the database did (#1104): a contributor who bypasses the page
-- cannot write them on the standalone app. Same list as ADMIN_ONLY in src/kernel/roles.ts.
--   EUA_PRICE_SET      EU allowance prices behind the carbon surcharge estimate (#1034)
--   WMS_CUSTOMER_SET   a warehouse customer's storage and handling rates, what it is charged (#516)
--   EARLYPAY_DECIDED   accepting early payment changes who a payment run pays (#515)
insert into public.admin_event_types (type) values
  ('EUA_PRICE_SET'),
  ('WMS_CUSTOMER_SET'),
  ('EARLYPAY_DECIDED')
on conflict (type) do nothing;
