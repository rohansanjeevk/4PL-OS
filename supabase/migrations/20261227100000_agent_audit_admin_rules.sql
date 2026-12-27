-- Three admin-only event types the page enforced before the database did (#1176, #1215, #1224): what the booking agent
-- may book alone, the floor, ceiling and rounds of the negotiation agent's counter-offers, and the freight audit's
-- match tolerances, which decide what is approved for payment. Same list as ADMIN_ONLY in roles.ts.
insert into public.admin_event_types (type) values
  ('AGENT_BOOKING_LIMITS_SET'),
  ('AGENT_NEGOTIATION_LIMITS_SET'),
  ('AUDIT_TOLERANCE_SET')
on conflict (type) do nothing;
