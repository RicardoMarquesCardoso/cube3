-- CUBE³ synced life counter: one row per running match (key = eventId:matchId), kept apart from the
-- event row so a life tap does not rewrite and broadcast the whole event. Read-only for browsers.
create table public.cube3_lives (
  key        text primary key,
  event_id   text not null references public.cube3_events(id) on delete cascade,
  match_id   text not null,
  game       integer not null,
  life       jsonb not null,
  curve      jsonb not null default '[]'::jsonb,
  t0         bigint not null,
  version    integer not null default 1,
  updated_at timestamptz not null default now()
);
create index cube3_lives_event on public.cube3_lives (event_id);
alter table public.cube3_lives enable row level security;
create policy cube3_lives_read on public.cube3_lives for select to anon, authenticated using (true);
revoke insert, update, delete on public.cube3_lives from anon, authenticated;
alter table public.cube3_lives replica identity full;
alter publication supabase_realtime add table public.cube3_lives;

-- optimistic write: p_version 0 = create; returns the new version or null on conflict
create function public.cube3_life_save(p_event text, p_match text, p_game integer, p_life jsonb, p_curve jsonb, p_t0 bigint, p_version integer)
returns integer language plpgsql set search_path = '' as $$
declare v integer;
begin
  if p_version = 0 then
    insert into public.cube3_lives (key, event_id, match_id, game, life, curve, t0)
    values (p_event || ':' || p_match, p_event, p_match, p_game, p_life, p_curve, p_t0)
    on conflict (key) do nothing returning version into v;
    return v;
  end if;
  update public.cube3_lives set game = p_game, life = p_life, curve = p_curve, t0 = p_t0, version = version + 1, updated_at = now()
  where key = p_event || ':' || p_match and version = p_version returning version into v;
  return v;
end $$;
revoke execute on function public.cube3_life_save(text, text, integer, jsonb, jsonb, bigint, integer) from public, anon, authenticated;
