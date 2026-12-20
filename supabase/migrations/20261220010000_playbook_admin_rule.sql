-- #555: publishing, setting aside and withdrawing a playbook drawn from experience (#547, kernel/knowhow.ts) is a
-- reviewer's decision. The page already checks it as admin-only; this makes the database refuse the three types from
-- anyone but an admin, like every other type in ADMIN_ONLY (src/kernel/roles.ts). KNOWHOW_OPT_OUT stays open to every
-- member: it is the writer's own choice.
insert into public.admin_event_types (type) values
  ('PLAYBOOK_DRAFT_PUBLISHED'),
  ('PLAYBOOK_DRAFT_SET_ASIDE'),
  ('PLAYBOOK_WITHDRAWN')
on conflict (type) do nothing;
