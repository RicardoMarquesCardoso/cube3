-- CUBE³ multiplayer: everything prefixed cube3_ (this project also hosts fantasy-ditporto).
-- Browsers may only READ cube3_events. All writes go through the cube3-act edge function
-- (service role), which validates every action with the shared engine.

create table public.cube3_events (
  id         text primary key,
  code       text not null,
  version    integer not null default 1,
  phase      text not null,
  active     boolean not null default true,
  state      jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- one open protocol at a time
create unique index cube3_events_one_active on public.cube3_events (active) where active;

-- device-token hashes and sealed ballots: never readable by clients
create table public.cube3_secrets (
  event_id text primary key references public.cube3_events(id) on delete cascade,
  data     jsonb not null
);

-- telemetry is append-only
create table public.cube3_telemetry (
  id       bigint generated always as identity primary key,
  event_id text not null references public.cube3_events(id),
  at       timestamptz not null,
  type     text not null,
  actor    text,
  data     jsonb not null default '{}'::jsonb
);
create index cube3_telemetry_event on public.cube3_telemetry (event_id, at);

create function public.cube3_telemetry_immutable() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'cube3_telemetry is append-only';
end $$;
create trigger cube3_telemetry_no_change before update or delete on public.cube3_telemetry
  for each row execute function public.cube3_telemetry_immutable();

alter table public.cube3_events    enable row level security;
alter table public.cube3_secrets   enable row level security;
alter table public.cube3_telemetry enable row level security;

create policy cube3_events_read on public.cube3_events for select to anon, authenticated using (true);
revoke insert, update, delete on public.cube3_events from anon, authenticated;
revoke all on public.cube3_secrets, public.cube3_telemetry from anon, authenticated;

-- ───────── functions used by the edge function (service role only) ─────────
create function public.cube3_active()
returns table (id text, version integer, state jsonb, secret jsonb, updated_at timestamptz)
language sql stable set search_path = '' as $$
  select e.id, e.version, e.state, s.data, e.updated_at
  from public.cube3_events e join public.cube3_secrets s on s.event_id = e.id
  where e.active limit 1
$$;

create function public.cube3_load(p_id text)
returns table (id text, version integer, state jsonb, secret jsonb, updated_at timestamptz)
language sql stable set search_path = '' as $$
  select e.id, e.version, e.state, s.data, e.updated_at
  from public.cube3_events e join public.cube3_secrets s on s.event_id = e.id
  where e.id = p_id
$$;

create function public.cube3_log_telemetry(p_id text, p_tel jsonb)
returns void language sql set search_path = '' as $$
  insert into public.cube3_telemetry (event_id, at, type, actor, data)
  select p_id, to_timestamp((t->>'at')::double precision / 1000), t->>'type', t->>'actor', coalesce(t->'data', '{}'::jsonb)
  from jsonb_array_elements(coalesce(p_tel, '[]'::jsonb)) t
$$;

create function public.cube3_create(p_id text, p_code text, p_state jsonb, p_secret jsonb, p_tel jsonb)
returns boolean language plpgsql set search_path = '' as $$
begin
  insert into public.cube3_events (id, code, phase, active, state) values (p_id, p_code, p_state->>'phase', true, p_state);
  insert into public.cube3_secrets (event_id, data) values (p_id, p_secret);
  perform public.cube3_log_telemetry(p_id, p_tel);
  return true;
exception when unique_violation then
  return false;
end $$;

-- optimistic concurrency: commits only if p_version is still the current version
create function public.cube3_commit(p_id text, p_version integer, p_state jsonb, p_secret jsonb, p_phase text, p_active boolean, p_tel jsonb)
returns integer language plpgsql set search_path = '' as $$
declare v integer;
begin
  update public.cube3_events
     set state = p_state, phase = p_phase, active = p_active, version = version + 1, updated_at = now()
   where id = p_id and version = p_version
  returning version into v;
  if v is null then return null; end if;
  update public.cube3_secrets set data = p_secret where event_id = p_id;
  perform public.cube3_log_telemetry(p_id, p_tel);
  return v;
end $$;

revoke execute on function public.cube3_active(), public.cube3_load(text), public.cube3_log_telemetry(text, jsonb),
  public.cube3_create(text, text, jsonb, jsonb, jsonb), public.cube3_commit(text, integer, jsonb, jsonb, text, boolean, jsonb),
  public.cube3_telemetry_immutable()
  from public, anon, authenticated;
grant execute on function public.cube3_active(), public.cube3_load(text), public.cube3_log_telemetry(text, jsonb),
  public.cube3_create(text, text, jsonb, jsonb, jsonb), public.cube3_commit(text, integer, jsonb, jsonb, text, boolean, jsonb)
  to service_role;

-- live updates to every phone (and the TV later)
alter publication supabase_realtime add table public.cube3_events;
