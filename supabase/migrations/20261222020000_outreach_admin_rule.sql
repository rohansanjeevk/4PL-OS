-- #561: which kinds of carrier message the outreach agent may send without a person's approval is an admin's
-- decision, and starts at none (rule 4; kernel/outreach.ts). Drafting, approving and recording a send stay with
-- contributors.
insert into public.admin_event_types (type) values
  ('OUTREACH_ALONE_SET')
on conflict (type) do nothing;
