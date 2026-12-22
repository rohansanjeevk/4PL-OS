-- The client portal assistant (issue #417). A client user's question is answered on the server (server/ai/portal.ts)
-- from their own client-safe copy; each Claude call it makes is logged in ai_calls like any other, with the client
-- it was for, so the proxy can hold each client to a daily budget as well as each person. Still never the prompt.
alter table public.ai_calls add column client_id text check (client_id is null or char_length(client_id) <= 40);
create index ai_calls_client_day on public.ai_calls (team_id, client_id, at) where client_id is not null;
