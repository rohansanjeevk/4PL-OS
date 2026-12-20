-- Open-Meteo as a weather forecast source (#425). Two new event types, both admin-only in the database as in
-- src/kernel/roles.ts: an admin's switches and rain thresholds for the feed, and the worker's record of each fetch
-- (written with the service role; a member must not be able to forge one, since it paces the free plan's calls).
insert into public.admin_event_types (type) values ('WEATHER_FEED_SET'), ('WEATHER_FEED_RUN') on conflict do nothing;
