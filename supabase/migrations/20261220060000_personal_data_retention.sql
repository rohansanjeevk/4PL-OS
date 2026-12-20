-- Personal data kept only as long as needed (issue #392). Nothing here deletes anything: the scheduled worker purges
-- (server/privacy, with the service role), and these are the rules around it.
--
--   1. RETENTION_SET (the team's retention periods) and PERSONAL_DATA_PURGED (the worker's record of what kinds it
--      removed, and how many) are admin-only event types: no other member can change the periods, or write a record
--      that seems to say data was removed.
--   2. A carrier's tender answer now carries a random nonce. When the driver's phone number in it is purged, the
--      event keeps a SHA-256 commitment so its tamper-evident history still verifies (src/kernel/chain.ts); the
--      nonce salts that commitment, so the number cannot be found again by trying every phone number. The function
--      is otherwise unchanged from 20261219020000_tender_links.sql.

insert into public.admin_event_types (type) values ('RETENTION_SET'), ('PERSONAL_DATA_PURGED') on conflict do nothing;

create or replace function public.tender_link_answer(token text, answer text, reason text default null, vehicle text default null, driver_phone text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  l public.tender_links := public.tender_link_row(token);
  t bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  v text := upper(regexp_replace(btrim(coalesce(vehicle, '')), '\s+', ' ', 'g'));
  p text := btrim(coalesce(driver_phone, ''));
  r text := nullif(left(btrim(coalesce(reason, '')), 300), '');
  eid text;
  ev jsonb;
begin
  if answer is null or answer not in ('accepted', 'rejected') then raise exception 'Accept or decline.'; end if;
  if l.answer is not null then raise exception 'This tender has already been answered from this link.'; end if;
  if now() > l.expires_at then raise exception 'This tender has expired. Ask the logistics team for a new one.'; end if;
  if exists (select 1 from public.load_events(l.team_id, l.load_id, array['TENDER_RESPONSE', 'TENDER_WITHDRAWN']) e where e ->> 'tenderId' = l.tender_id) then
    raise exception 'This tender is closed: it was answered another way or withdrawn.';
  end if;
  if answer = 'accepted' then
    if v !~ '^[A-Z0-9][A-Z0-9 -]{2,19}$' then raise exception 'Enter the vehicle number, 3 to 20 letters and digits.'; end if;
    if p !~ '^\+?[0-9][0-9 ()-]{6,19}$' then raise exception 'Enter the driver''s phone number.'; end if;
  elsif r is null then raise exception 'Say why you decline, so the team can find another carrier.';
  end if;
  -- the same id however often it is sent: one answer per link
  eid := 'evt_tlink_' || substr(l.token_hash, 1, 32);
  ev := jsonb_strip_nulls(jsonb_build_object('id', eid, 'aggregateId', l.load_id, 'shipmentId', l.load_id, 'type', 'TENDER_RESPONSE',
    'tenderId', l.tender_id, 'loadId', l.load_id, 'response', answer, 'reason', to_jsonb(r), 'via', 'link',
    'vehicle', case when answer = 'accepted' then to_jsonb(v) end, 'driverPhone', case when answer = 'accepted' then to_jsonb(p) end,
    'nonce', replace(gen_random_uuid()::text, '-', ''),
    'occurredAt', t, 'recordedAt', t, 'source', 'link', 'actor', 'carrier:' || l.party_id, 'ws', 'live'));
  update public.tender_links x set answer = tender_link_answer.answer, answered_at = now() where x.token_hash = l.token_hash and x.answer is null;
  if not found then raise exception 'This tender has already been answered from this link.'; end if;
  insert into public.docs (team_id, collection, id, data, written_by)
  values (l.team_id, 'events', 'live_' || eid, jsonb_build_object('kind', 'event', 'event', ev), public.link_writer(l.team_id, l.created_by))
  on conflict do nothing;
  return answer;
end $$;
