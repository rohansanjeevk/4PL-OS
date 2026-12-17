-- Backups on the free plan (issue #108). The free plan has no downloadable backups and no point-in-time
-- recovery, and the owner has ruled out paid plans, so this keeps its own history: every change to a team's
-- documents (the event log and the other collections) and to who belongs to it is recorded with the row as it
-- was, and a team can be put back to any moment in the last 30 days.
--
-- What it protects against: a bad import, a wrong edit, a deleted document or member, a script gone wrong.
-- What it does not: losing the project itself (the history lives in the same database), and files in Storage
-- (POD photos, EDI files), which it does not cover. A copy outside the project is the owner's choice (#108).
--
--   backup.history   one row per insert, update or delete on public.docs, public.memberships and
--                    public.client_members: the table, team, the row's key, and the whole row before the change
--                    (none for an insert). In the "backup" schema, which the API does not serve: no signed-in
--                    user, client users included, can read it. It holds margin.
--   backup.kept_since the earliest moment a restore can go back to
--   public.backup_restore(team, back_to, apply)   service role only: undoes, newest first, every change to the
--                    team after back_to; a dry run (the default) reports what it would do and changes nothing.
--                    The restore's own changes are recorded too, so a restore can itself be undone.
--   cron job backup-purge   daily, drops history older than 30 days

create schema if not exists backup;
revoke all on schema backup from public, anon, authenticated;

create table backup.history (
  seq bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  tbl text not null check (tbl in ('docs', 'memberships', 'client_members')),
  team_id uuid not null,
  key jsonb not null,
  op text not null check (op in ('insert', 'update', 'delete')),
  old jsonb
);
create index history_team_at on backup.history (team_id, at);

create table backup.kept_since (one boolean primary key default true check (one), at timestamptz not null);
insert into backup.kept_since (at) values (now());

create function backup.keep() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r jsonb := case when tg_op = 'INSERT' then to_jsonb(new) else to_jsonb(old) end;
begin
  insert into backup.history (tbl, team_id, key, op, old)
  values (tg_table_name, (r->>'team_id')::uuid,
          case when tg_table_name = 'docs' then jsonb_build_object('collection', r->'collection', 'id', r->'id') else jsonb_build_object('user_id', r->'user_id') end,
          lower(tg_op), case when tg_op = 'INSERT' then null else r end);
  return null;
end $$;
revoke all on function backup.keep() from public, anon, authenticated;

create trigger backup_keep after insert or update or delete on public.docs for each row execute function backup.keep();
create trigger backup_keep after insert or update or delete on public.memberships for each row execute function backup.keep();
create trigger backup_keep after insert or update or delete on public.client_members for each row execute function backup.keep();

create function public.backup_restore(team uuid, back_to timestamptz, apply boolean default false)
returns table (tbl text, op text, rows integer)
language plpgsql security definer set search_path = '' as $$
declare
  h record;
  author uuid;
  counts jsonb := '{}';
  k text;
begin
  if back_to < (select s.at from backup.kept_since s) then
    raise exception 'History is kept from % only; cannot go back to %.', (select s.at from backup.kept_since s), back_to;
  end if;
  begin
    for h in select * from backup.history x where x.team_id = team and x.at > back_to order by x.seq desc loop
      k := h.tbl || ':' || case h.op when 'insert' then 'removed' else 'put back' end;
      if h.tbl = 'docs' then
        if h.op = 'insert' then
          delete from public.docs d where d.team_id = team and d.collection = h.key->>'collection' and d.id = h.key->>'id';
        else
          -- the author may since have been deleted: the team's first admin stands in
          author := (h.old->>'written_by')::uuid;
          if not exists (select 1 from auth.users u where u.id = author) then
            author := (select m.user_id from public.memberships m where m.team_id = team and m.role = 'admin' order by m.created_at limit 1);
          end if;
          if author is null then k := 'docs:skipped (no author)';
          else
            insert into public.docs (team_id, collection, id, data, written_by)
            values (team, h.old->>'collection', h.old->>'id', h.old->'data', author)
            on conflict (team_id, collection, id) do update set data = excluded.data, written_by = excluded.written_by;
          end if;
        end if;
      elsif h.tbl = 'memberships' then
        if h.op = 'insert' then
          delete from public.memberships m where m.team_id = team and m.user_id = (h.key->>'user_id')::uuid;
        elsif not exists (select 1 from auth.users u where u.id = (h.key->>'user_id')::uuid) then k := 'memberships:skipped (user deleted)';
        else
          insert into public.memberships (team_id, user_id, role, display_name, created_at)
          values (team, (h.key->>'user_id')::uuid, (h.old->>'role')::public.team_role, h.old->>'display_name', (h.old->>'created_at')::timestamptz)
          on conflict (team_id, user_id) do update set role = excluded.role, display_name = excluded.display_name;
        end if;
      else
        if h.op = 'insert' then
          delete from public.client_members c where c.team_id = team and c.user_id = (h.key->>'user_id')::uuid;
        elsif not exists (select 1 from auth.users u where u.id = (h.key->>'user_id')::uuid) then k := 'client_members:skipped (user deleted)';
        else
          insert into public.client_members (team_id, user_id, client_id, display_name, created_at)
          values (team, (h.key->>'user_id')::uuid, h.old->>'client_id', h.old->>'display_name', (h.old->>'created_at')::timestamptz)
          on conflict (team_id, user_id) do update set client_id = excluded.client_id, display_name = excluded.display_name;
        end if;
      end if;
      counts := jsonb_set(counts, array[k], to_jsonb(coalesce((counts->>k)::int, 0) + 1));
    end loop;
    if not apply then raise exception using errcode = 'P0001', message = 'backup_restore dry run'; end if;
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'backup_restore dry run' then raise; end if; -- a dry run: every change above is undone
  end;
  return query select split_part(c.key, ':', 1), split_part(c.key, ':', 2), c.value::int from jsonb_each_text(counts) c order by 1, 2;
end $$;
revoke all on function public.backup_restore(uuid, timestamptz, boolean) from public, anon, authenticated;
grant execute on function public.backup_restore(uuid, timestamptz, boolean) to service_role;

create function backup.purge() returns void
language sql security definer set search_path = '' as $$
  delete from backup.history where at < now() - interval '30 days';
  update backup.kept_since set at = greatest(at, now() - interval '30 days');
$$;
revoke all on function backup.purge() from public, anon, authenticated;

create extension if not exists pg_cron;
select cron.schedule('backup-purge', '23 3 * * *', 'select backup.purge()');
