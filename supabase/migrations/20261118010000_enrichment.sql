-- 11 — Place enrichment (specs/11-place-enrichment.md)
-- Creates external_places / place_signals here; Phase 3 (09) reuses them.

-- ───── flags ─────
alter table public.profiles add column enrichment_enabled boolean not null default true;
alter table public.places   add column enrich boolean not null default true;

-- ───── canonical venues (global, service-role writes) ─────
create table public.external_places (
  id              uuid primary key default gen_random_uuid(),
  google_place_id text unique,                -- null when research ran without a Google match
  name            text not null,
  lat             double precision not null,
  lng             double precision not null,
  location        extensions.geography(Point,4326)
                    generated always as (extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography) stored,
  region          text,
  category        text,
  created_at      timestamptz not null default now()
);
create index external_places_gix on public.external_places using gist (location);

alter table public.places add constraint places_external_fk
  foreign key (external_place_id) references public.external_places on delete set null;
create index places_external_idx on public.places (external_place_id);

-- Google fields: display + deterministic checks only; ≤30-day TTL (purge_stale_signals)
create table public.place_signals (
  external_place_id uuid primary key references public.external_places on delete cascade,
  rating            real,
  rating_count      int,
  price_level       smallint check (price_level between 0 and 4),
  business_status   text,
  opening_hours     jsonb,
  utc_offset_min    smallint,
  website_uri       text,
  primary_type      text,
  google_maps_uri   text,
  fetched_at        timestamptz not null default now()
);

create table public.place_enrichments (
  external_place_id uuid primary key references public.external_places on delete cascade,
  summary        text check (char_length(summary) <= 600),
  what_to_order  jsonb not null default '[]',
  tips           jsonb not null default '[]',
  vibe_tags      text[] not null default '{}',
  category       text,
  price_hint     smallint check (price_hint between 1 and 4),
  sources        jsonb not null default '[]',
  model          text not null,
  enriched_at    timestamptz not null default now(),
  stale_after    timestamptz not null default now() + interval '90 days'
);

-- ───── job queue (one live job per place) ─────
create table public.enrichment_jobs (
  id           uuid primary key default gen_random_uuid(),
  place_id     uuid not null unique references public.places on delete cascade,
  user_id      uuid not null references auth.users on delete cascade,
  stage        text not null default 'resolve'
                 check (stage in ('resolve','signals','research','done','skipped','failed')),
  force_research boolean not null default false,
  attempts     smallint not null default 0,
  last_error   text,
  run_after    timestamptz not null default now(),
  locked_until timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index enrichment_jobs_due_idx on public.enrichment_jobs (run_after)
  where stage in ('resolve','signals','research');

create table public.enrichment_runs (          -- observability + per-user daily cap
  id         bigint generated always as identity primary key,
  job_id     uuid references public.enrichment_jobs on delete set null,
  user_id    uuid not null references auth.users on delete cascade,
  stage      text not null,
  ok         boolean not null,
  input_tokens  int,
  output_tokens int,
  web_searches  int,
  duration_ms   int,
  error      text,
  created_at timestamptz not null default now()
);
create index enrichment_runs_user_day_idx on public.enrichment_runs (user_id, stage, created_at desc);

-- ───── enqueue on save ─────
create function public.enqueue_enrichment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
     and new.name is not distinct from old.name
     and new.lat = old.lat and new.lng = old.lng
     and new.enrich = old.enrich then
    return new;
  end if;

  if not new.enrich
     or btrim(new.name) = '' or lower(btrim(new.name)) = 'dropped pin'
     or not coalesce((select enrichment_enabled from public.profiles where id = new.user_id), true) then
    delete from public.enrichment_jobs where place_id = new.id and stage in ('resolve','signals','research');
    return new;
  end if;

  insert into public.enrichment_jobs (place_id, user_id)
    values (new.id, new.user_id)
  on conflict (place_id) do update set
    stage = 'resolve', attempts = 0, last_error = null, run_after = now(), locked_until = null, updated_at = now();
  return new;
end $$;

create trigger places_enqueue_enrichment
  after insert or update of name, lat, lng, enrich on public.places
  for each row execute function public.enqueue_enrichment();

-- Refresh button: user-callable, ≤1/day/place, re-runs signals and forces research if >7 days old
create function public.request_enrichment_refresh(p_place_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_place public.places;
  v_job public.enrichment_jobs;
  v_enriched_at timestamptz;
begin
  select * into v_place from public.places where id = p_place_id and user_id = v_uid;
  if not found then raise exception 'place_not_found' using errcode = 'P0002'; end if;
  if not v_place.enrich then return 'disabled'; end if;

  select * into v_job from public.enrichment_jobs where place_id = p_place_id;
  if found and v_job.stage in ('done','failed','skipped') and v_job.updated_at > now() - interval '1 day'
     and v_job.stage <> 'failed' then
    return 'rate_limited';
  end if;

  select e.enriched_at into v_enriched_at
    from public.place_enrichments e where e.external_place_id = v_place.external_place_id;

  insert into public.enrichment_jobs (place_id, user_id, stage, force_research)
    values (p_place_id, v_uid,
            case when v_place.external_place_id is null then 'resolve' else 'signals' end,
            v_enriched_at is null or v_enriched_at < now() - interval '7 days')
  on conflict (place_id) do update set
    stage = excluded.stage, force_research = excluded.force_research,
    attempts = 0, last_error = null, run_after = now(), locked_until = null, updated_at = now();
  return 'queued';
end $$;
grant execute on function public.request_enrichment_refresh(uuid) to authenticated;

-- Worker claim: atomic, skip-locked. Service role only.
create function public.claim_enrichment_jobs(p_user_id uuid, p_limit int)
returns setof public.enrichment_jobs
language sql security definer set search_path = '' as $$
  update public.enrichment_jobs j
     set locked_until = now() + interval '3 minutes', updated_at = now()
   where j.id in (
     select id from public.enrichment_jobs
      where stage in ('resolve','signals','research')
        and run_after <= now()
        and (locked_until is null or locked_until < now())
        and (p_user_id is null or user_id = p_user_id)
      order by run_after
      limit p_limit
      for update skip locked)
  returning j.*;
$$;
revoke execute on function public.claim_enrichment_jobs(uuid, int) from public, anon, authenticated;
grant execute on function public.claim_enrichment_jobs(uuid, int) to service_role;

-- Google content may be cached ≤30 days
create function public.purge_stale_signals() returns int
language sql security definer set search_path = '' as $$
  with d as (delete from public.place_signals where fetched_at < now() - interval '30 days' returning 1)
  select count(*)::int from d;
$$;
revoke execute on function public.purge_stale_signals() from public, anon, authenticated;
grant execute on function public.purge_stale_signals() to service_role;

-- ───── RLS ─────
alter table public.external_places   enable row level security;
alter table public.place_signals     enable row level security;
alter table public.place_enrichments enable row level security;
alter table public.enrichment_jobs   enable row level security;
alter table public.enrichment_runs   enable row level security;

-- A venue is readable if it's a public Google POI, or if the caller has it on their own map.
-- (Unmatched venues come from a private pin, so only its owner may see them.)
create function public.can_read_external_place(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.external_places e where e.id = p_id and e.google_place_id is not null)
      or exists (select 1 from public.places p where p.external_place_id = p_id and p.user_id = (select auth.uid()));
$$;

create policy "read venues" on public.external_places for select to authenticated
  using (public.can_read_external_place(id));
create policy "read signals" on public.place_signals for select to authenticated
  using (public.can_read_external_place(external_place_id));
create policy "read enrichments" on public.place_enrichments for select to authenticated
  using (public.can_read_external_place(external_place_id));
create policy "own jobs" on public.enrichment_jobs for select to authenticated
  using (user_id = (select auth.uid()));
-- enrichment_runs: service role only (no policies)
