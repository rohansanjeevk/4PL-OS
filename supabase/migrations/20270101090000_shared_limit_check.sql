-- #1464 part 3: the one daily limit every agent acting alone shares (#1459), held in the database, so two people's pages
-- that write a step in the same instant, each fitting alone and not together, cannot both go through.
--
-- The figure keeps one definition. The kernel works out what a document adds to what agents spent alone in the last 24
-- hours (guardShared in src/kernel/sharedlimit.ts) and stamps it on the live document as `aloneInr`, beside `kind`
-- (stampShared: a batch split into parts carries it on one part). Here:
--   1. alone_step(e) names a step taken alone, the same steps as `alone` in sharedlimit.ts: keep the two in step.
--   2. agent_alone_spend keeps, per live document, what it added. It is filled only by the trigger, is keyed by
--      document so a document written again counts once, and outlives compaction, which deletes event documents.
--   3. agent_shared_limits keeps each team's latest limit set in the live workspace. Only an admin can write that
--      event (20261227130000_shared_limit_admin.sql), so the row is an admin's.
--   4. guard_shared_limit, before each insert or update of a live event document: a document with a step taken alone
--      must carry a stamp of zero or more; where the event states its own amount (AGENT_DONE moneyInr) the larger is
--      taken. Writes of one team go one at a time (an advisory lock), and the document is refused when, with what the
--      team's documents added in the last 24 hours by the server's clock, it would pass the limit, or when it spends
--      with no limit set.
--
-- What it does not prove: someone writing past the page as `system` could state too small a stamp for a step whose
-- event carries no amount. That needs the steps written by the server (#1191). No server function writes a step taken
-- alone today (the approval link in `act` records a person's approval), so every writer must stamp one.

create or replace function public.alone_step(e jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select coalesce(e ->> 'ws', '') = 'live' and (
    (e ->> 'type' in ('INVOICE_APPROVED', 'MITIGATION', 'TENDER_SENT', 'SPOT_AWARDED')
      and (e ->> 'actor' = 'system' or coalesce(e ->> 'actor', '') like 'desk:%'))
    or (e ->> 'type' in ('AGENT_DONE', 'AGENT_BOOKING_MADE') and e -> 'alone' = 'true'::jsonb)
    or (e ->> 'type' = 'OPS_ACTED_ALONE' and jsonb_typeof(e -> 'approved') = 'array' and jsonb_array_length(e -> 'approved') > 0)
    or (e ->> 'type' = 'OPS_PLAN_DECIDED' and e -> 'auto' = 'true'::jsonb and jsonb_typeof(e -> 'approved') = 'array' and jsonb_array_length(e -> 'approved') > 0)
  )
$$;

create table public.agent_alone_spend (
  team_id uuid not null references public.teams (id) on delete cascade,
  doc_id text not null,
  inr numeric not null check (inr >= 0),
  at timestamptz not null default now(),
  primary key (team_id, doc_id)
);
create index agent_alone_spend_recent on public.agent_alone_spend (team_id, at);
alter table public.agent_alone_spend enable row level security;

create table public.agent_shared_limits (
  team_id uuid primary key references public.teams (id) on delete cascade,
  per_day_inr numeric not null check (per_day_inr >= 0),
  set_at numeric not null
);
alter table public.agent_shared_limits enable row level security;
-- no policies: only the trigger below reads and writes them
revoke all on public.agent_alone_spend, public.agent_shared_limits from anon, authenticated;

-- a limit already on record in the live workspace (none is expected: the page refused it there until now)
insert into public.agent_shared_limits (team_id, per_day_inr, set_at)
select distinct on (d.team_id) d.team_id, (e ->> 'perDayInr')::numeric, (e ->> 'recordedAt')::numeric
from public.docs d, public.doc_events(d.data) e
where d.collection = 'events' and e ->> 'type' = 'AGENT_SHARED_LIMIT_SET' and e ->> 'ws' = 'live'
  and jsonb_typeof(e -> 'perDayInr') = 'number' and (e ->> 'perDayInr')::numeric >= 0 and jsonb_typeof(e -> 'recordedAt') = 'number'
  and e ->> 'actor' <> 'system' and coalesce(e ->> 'actor', '') not like 'desk:%'
order by d.team_id, (e ->> 'recordedAt')::numeric desc
on conflict (team_id) do nothing;

create or replace function public.guard_shared_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  steps integer;
  own numeric;
  stated numeric;
  adds numeric;
  spent numeric;
  most numeric;
begin
  if new.collection is distinct from 'events' then return new; end if;

  -- a new limit an admin set in the live workspace (the admin rule refuses anyone else's, and the whole write with it)
  insert into public.agent_shared_limits as l (team_id, per_day_inr, set_at)
  select new.team_id, (e ->> 'perDayInr')::numeric, (e ->> 'recordedAt')::numeric
  from public.doc_events(new.data) e
  where e ->> 'type' = 'AGENT_SHARED_LIMIT_SET' and e ->> 'ws' = 'live'
    and jsonb_typeof(e -> 'perDayInr') = 'number' and (e ->> 'perDayInr')::numeric >= 0 and jsonb_typeof(e -> 'recordedAt') = 'number'
    and e ->> 'actor' <> 'system' and coalesce(e ->> 'actor', '') not like 'desk:%'
  order by (e ->> 'recordedAt')::numeric desc
  limit 1
  on conflict (team_id) do update set per_day_inr = excluded.per_day_inr, set_at = excluded.set_at
    where excluded.set_at >= l.set_at;

  select count(*) filter (where public.alone_step(e)),
         coalesce(sum(case when e ->> 'type' = 'AGENT_DONE' and e -> 'alone' = 'true'::jsonb and coalesce(e ->> 'ws', '') = 'live'
                            and jsonb_typeof(e -> 'moneyInr') = 'number' and (e ->> 'moneyInr')::numeric > 0
                           then (e ->> 'moneyInr')::numeric end), 0)
    into steps, own
  from public.doc_events(new.data) e;
  if steps = 0 then return new; end if;

  if jsonb_typeof(new.data -> 'aloneInr') is distinct from 'number' or (new.data ->> 'aloneInr')::numeric < 0 then
    raise exception 'A step an agent takes alone must say what it spends (aloneInr), so the limit all agents share can hold it.'
      using errcode = '42501';
  end if;
  stated := (new.data ->> 'aloneInr')::numeric;
  adds := greatest(stated, own);

  -- one team's steps one at a time, so two pages cannot both use the last of the limit
  perform pg_advisory_xact_lock(hashtextextended(new.team_id::text || ':shared-limit', 0));
  -- a document already counted is only being written again: it counts once, as it did
  if exists (select 1 from public.agent_alone_spend where team_id = new.team_id and doc_id = new.id) then return new; end if;

  if adds > 0 then
    select per_day_inr into most from public.agent_shared_limits where team_id = new.team_id;
    if most is null or most <= 0 then
      raise exception 'No limit shared by all agents is set, so a person must approve what spends money.' using errcode = '42501';
    end if;
    select coalesce(sum(inr), 0) into spent from public.agent_alone_spend
      where team_id = new.team_id and doc_id <> new.id and at > now() - interval '24 hours';
    if spent + adds > most then
      raise exception 'Agents have spent ₹% alone in the last 24 hours. With this they would pass the ₹% they may spend together. A person must approve it.', spent, most
        using errcode = '42501';
    end if;
  end if;

  insert into public.agent_alone_spend as s (team_id, doc_id, inr) values (new.team_id, new.id, adds)
  on conflict (team_id, doc_id) do update set inr = greatest(s.inr, excluded.inr);
  return new;
end $$;
revoke all on function public.guard_shared_limit() from public, anon, authenticated;

create trigger guard_shared_limit before insert or update on public.docs
  for each row execute function public.guard_shared_limit();
