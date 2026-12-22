-- Egress on the free plan (2026-12-21, #650): a team feed key read every document of the team's events, about
-- 29 MB of sandbox simulator batches the feed then threw away (the feed builds its tables from live events only,
-- server/feed/edge.ts). Same as liveOnly() in server/read/live.ts: an event document is live when its id starts
-- live_, or its event, or the first event of its batch, carries ws 'live'; an archive is live when its first event
-- does. Nothing else changes: same arguments, checks, page limit and grants.
create or replace function public.feed_key_docs(key text, collection text, page_from integer, page_size integer)
returns table (id text, data jsonb)
language plpgsql stable security definer set search_path = '' as $$
declare k public.feed_keys;
begin
  k := public.feed_key_row(key);
  if k.id is null then raise exception 'feed key not valid' using errcode = '28000'; end if;
  if k.scope not in ('team', 'team_money') then raise exception 'a client key reads only its client feed' using errcode = '42501'; end if;
  if collection not in ('events', 'archive') then raise exception 'events or archive'; end if;
  return query select d.id, d.data from public.docs d
    where d.team_id = k.team_id and d.collection = feed_key_docs.collection
      and (
        (feed_key_docs.collection = 'events' and (d.id like 'live\_%' or d.data #>> '{event,ws}' = 'live' or d.data #>> '{events,0,ws}' = 'live'))
        or (feed_key_docs.collection = 'archive' and d.data #>> '{events,0,ws}' = 'live')
      )
    order by d.id offset greatest(page_from, 0) limit least(greatest(page_size, 1), 1000);
end $$;
