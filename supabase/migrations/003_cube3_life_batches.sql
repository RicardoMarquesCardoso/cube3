-- Remember which tap batches were applied, so one re-sent after a lost reply is not counted twice.
-- Additive: the previous cube3_life_save stays, so the server already published keeps working.
-- Apply BEFORE publishing the server version that calls cube3_life_save_v2.
alter table public.cube3_lives add column if not exists seen jsonb not null default '[]'::jsonb;

create function public.cube3_life_save_v2(p_event text, p_match text, p_game integer, p_life jsonb, p_curve jsonb, p_t0 bigint, p_seen jsonb, p_version integer)
returns integer language plpgsql set search_path = '' as $$
declare v integer;
begin
  if p_version = 0 then
    insert into public.cube3_lives (key, event_id, match_id, game, life, curve, t0, seen)
    values (p_event || ':' || p_match, p_event, p_match, p_game, p_life, p_curve, p_t0, p_seen)
    on conflict (key) do nothing returning version into v;
    return v;
  end if;
  update public.cube3_lives set game = p_game, life = p_life, curve = p_curve, t0 = p_t0, seen = p_seen, version = version + 1, updated_at = now()
  where key = p_event || ':' || p_match and version = p_version returning version into v;
  return v;
end $$;
revoke execute on function public.cube3_life_save_v2(text, text, integer, jsonb, jsonb, bigint, jsonb, integer) from public, anon, authenticated;
grant execute on function public.cube3_life_save_v2(text, text, integer, jsonb, jsonb, bigint, jsonb, integer) to service_role;
