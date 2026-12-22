-- Radar warning alerts (issue #104). The worker already told contributors and admins about drafted ops plans
-- (20261217010000_notify, 20261218030000_team_channels); the warnings it raises went unseen unless the app was
-- open. Now the warnings one run raises are one digest alert per person (and one post per team channel),
-- logged in the same table. A warning approves nothing, so it carries no action link.
--
--   notify_prefs.radar   per-person switch for warning digests, on by default like plans
--   notifications.kind   'radar' joins 'plan'; ref is the deterministic id of the warning set, so the
--                        existing unique constraints keep a repeated run from telling anyone twice

alter table public.notify_prefs add column radar boolean not null default true;

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in ('plan', 'radar'));
