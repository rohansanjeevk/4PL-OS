-- #550: a connection to an ERP, TMS or WMS and its field mapping decide what enters the event log, so only an admin
-- sets them (CONNECTION_SET, kernel/connectors.ts). Running a sync (CONNECTOR_SYNCED) stays a contributor's work.
insert into public.admin_event_types (type) values
  ('CONNECTION_SET')
on conflict (type) do nothing;
