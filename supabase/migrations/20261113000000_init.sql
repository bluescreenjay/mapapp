-- Spotted — Phase 1 schema (see specs/01-data-model.md)
create extension if not exists postgis with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ───────────────────────── profiles ─────────────────────────
create table public.profiles (
  id             uuid primary key references auth.users on delete cascade,
  display_name   text,
  rating_style   text not null default 'stars' check (rating_style in ('stars','tiers')),
  week_starts_on smallint not null default 1 check (week_starts_on between 0 and 6),
  home_city      text,
  created_at     timestamptz not null default now()
);

-- ───────────────────────── places ─────────────────────────
create type public.place_status as enum ('want_to_go','visited');
create type public.place_origin as enum ('manual','discovery','import');

create table public.places (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null default auth.uid() references auth.users on delete cascade,
  name              text not null check (char_length(name) between 1 and 200),
  address           text check (char_length(address) <= 300),
  lat               double precision not null check (lat between -90 and 90),
  lng               double precision not null check (lng between -180 and 180),
  location          extensions.geography(Point,4326)
                      generated always as (extensions.st_setsrid(extensions.st_makepoint(lng, lat), 4326)::extensions.geography) stored,
  google_place_id   text,
  geocoder_ref      text,
  status            public.place_status not null default 'want_to_go',
  rating            smallint check (rating between 1 and 5),
  note              text check (char_length(note) <= 500),
  primary_tag_id    uuid,
  cover_photo_id    uuid,
  origin            public.place_origin not null default 'manual',
  external_place_id uuid,                                  -- FK added in Phase 3
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (user_id, google_place_id)
);
create index places_user_idx     on public.places (user_id);
create index places_location_gix on public.places using gist (location);
create index places_name_trgm    on public.places using gin (name extensions.gin_trgm_ops);

-- ───────────────────────── visits ─────────────────────────
create table public.visits (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  place_id   uuid not null references public.places on delete cascade,
  visited_on date not null,
  note       text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (place_id, visited_on)
);
create index visits_user_date_idx on public.visits (user_id, visited_on desc);

-- ───────────────────────── tags ─────────────────────────
create table public.tags (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  name       text not null check (name ~ '^[a-z0-9][a-z0-9-]{0,31}$'),
  color      text not null default '#FF5A36' check (color ~ '^#[0-9a-fA-F]{6}$'),
  icon       text check (char_length(icon) <= 16),         -- emoji
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.place_tags (
  place_id uuid not null references public.places on delete cascade,
  tag_id   uuid not null references public.tags on delete cascade,
  user_id  uuid not null default auth.uid() references auth.users on delete cascade,
  position smallint not null default 0,
  primary key (place_id, tag_id)
);
create index place_tags_tag_idx on public.place_tags (tag_id);

alter table public.places add constraint places_primary_tag_fk
  foreign key (primary_tag_id) references public.tags on delete set null;

-- ───────────────────────── photos ─────────────────────────
create table public.photos (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users on delete cascade,
  place_id     uuid not null references public.places on delete cascade,
  storage_path text not null,
  thumb_path   text not null,
  width        int not null,
  height       int not null,
  bytes        int not null,
  taken_at     timestamptz,
  position     smallint not null default 0,
  created_at   timestamptz not null default now()
);
create index photos_place_idx on public.photos (place_id, position);

alter table public.places add constraint places_cover_photo_fk
  foreign key (cover_photo_id) references public.photos on delete set null;

-- ───────────────────────── share links ─────────────────────────
create table public.share_links (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users on delete cascade,
  token          text not null unique check (char_length(token) >= 20),
  title          text check (char_length(title) <= 120),
  filter         jsonb not null default '{}'::jsonb,
  include_notes  boolean not null default true,
  include_photos boolean not null default true,
  expires_at     timestamptz,
  revoked_at     timestamptz,
  view_count     int not null default 0,
  created_at     timestamptz not null default now()
);

-- ───────────────────────── triggers ─────────────────────────
create function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger places_touch before update on public.places
  for each row execute function public.touch_updated_at();

create function public.enforce_photo_limit() returns trigger language plpgsql as $$
begin
  if (select count(*) from public.photos where place_id = new.place_id) >= 5 then
    raise exception 'photo_limit_reached' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger photos_limit before insert on public.photos
  for each row execute function public.enforce_photo_limit();

create function public.mark_visited() returns trigger language plpgsql as $$
begin
  update public.places set status = 'visited' where id = new.place_id and status <> 'visited';
  return new;
end $$;
create trigger visits_mark after insert on public.visits
  for each row execute function public.mark_visited();

-- New user → profile + starter tags
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  insert into public.tags (user_id, name, color, icon) values
    (new.id, 'coffee',        '#8A5A44', '☕'),
    (new.id, 'food',          '#FF5A36', '🍜'),
    (new.id, 'drinks',        '#B79CF2', '🍸'),
    (new.id, 'hidden-gem',    '#7FE0C2', '💎'),
    (new.id, 'date-night',    '#FF8FC7', '🕯️'),
    (new.id, 'work-friendly', '#7CC6F2', '💻'),
    (new.id, 'outdoors',      '#A8D672', '🌿'),
    (new.id, 'shop',          '#FFB627', '🛍️');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────────── RLS ─────────────────────────
alter table public.profiles    enable row level security;
alter table public.places      enable row level security;
alter table public.visits      enable row level security;
alter table public.tags        enable row level security;
alter table public.place_tags  enable row level security;
alter table public.photos      enable row level security;
alter table public.share_links enable row level security;

create policy "own profile" on public.profiles for all to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "own places" on public.places for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own tags" on public.tags for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "own share links" on public.share_links for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- child tables: must also reference a place the user owns
create policy "own visits" on public.visits for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists
    (select 1 from public.places p where p.id = place_id and p.user_id = (select auth.uid())));
create policy "own photos" on public.photos for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()) and exists
    (select 1 from public.places p where p.id = place_id and p.user_id = (select auth.uid())));
create policy "own place_tags" on public.place_tags for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
    and exists (select 1 from public.places p where p.id = place_id and p.user_id = (select auth.uid()))
    and exists (select 1 from public.tags t where t.id = tag_id and t.user_id = (select auth.uid())));

-- ───────────────────────── save_place RPC ─────────────────────────
-- One transactional write for the place drawer (specs/04). Runs as the caller, so RLS applies.
create function public.save_place(payload jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id          uuid := coalesce((payload->>'id')::uuid, gen_random_uuid());
  v_uid         uuid := auth.uid();
  v_tag_names   text[];
  v_primary     text := nullif(payload->>'primary_tag', '');
  v_primary_id  uuid;
  v_visited_on  date := nullif(payload->>'visited_on', '')::date;
  v_status      public.place_status := coalesce(payload->>'status', 'want_to_go')::public.place_status;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select coalesce(array_agg(lower(t)), '{}') into v_tag_names
    from jsonb_array_elements_text(coalesce(payload->'tag_names', '[]'::jsonb)) t;
  if array_length(v_tag_names, 1) > 10 then raise exception 'too_many_tags'; end if;

  insert into public.places as p (id, user_id, name, address, lat, lng, google_place_id, geocoder_ref, status, rating, note, origin)
  values (
    v_id, v_uid,
    payload->>'name', nullif(payload->>'address',''),
    (payload->>'lat')::double precision, (payload->>'lng')::double precision,
    nullif(payload->>'google_place_id',''), nullif(payload->>'geocoder_ref',''),
    v_status, nullif(payload->>'rating','')::smallint, nullif(payload->>'note',''),
    coalesce(nullif(payload->>'origin',''), 'manual')::public.place_origin
  )
  on conflict (id) do update set
    name = excluded.name, address = excluded.address, lat = excluded.lat, lng = excluded.lng,
    status = excluded.status, rating = excluded.rating, note = excluded.note
  where p.user_id = v_uid;
  if not found then raise exception 'place_not_found' using errcode = 'P0002'; end if;

  -- tags: create missing (default colour/icon), then replace links
  insert into public.tags (user_id, name)
    select v_uid, n from unnest(v_tag_names) n
    on conflict (user_id, name) do nothing;

  delete from public.place_tags where place_id = v_id;
  insert into public.place_tags (place_id, tag_id, user_id, position)
    select v_id, t.id, v_uid, (o.ord - 1)::smallint
    from unnest(v_tag_names) with ordinality as o(n, ord)
    join public.tags t on t.user_id = v_uid and t.name = o.n;

  if v_primary is not null and lower(v_primary) = any(v_tag_names) then
    select id into v_primary_id from public.tags where user_id = v_uid and name = lower(v_primary);
  elsif array_length(v_tag_names, 1) > 0 then
    select id into v_primary_id from public.tags where user_id = v_uid and name = v_tag_names[1];
  end if;
  update public.places set primary_tag_id = v_primary_id where id = v_id;

  if v_visited_on is not null then
    insert into public.visits (user_id, place_id, visited_on) values (v_uid, v_id, v_visited_on)
      on conflict (place_id, visited_on) do nothing;
    -- trigger flips to visited; honour explicit want_to_go ("want to go back")
    if v_status = 'want_to_go' then
      update public.places set status = 'want_to_go' where id = v_id;
    end if;
  end if;

  return v_id;
end $$;
grant execute on function public.save_place(jsonb) to authenticated;

-- ───────────────────────── storage ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('place-photos', 'place-photos', false, 5242880, array['image/webp','image/jpeg','image/png'])
on conflict (id) do nothing;

create policy "own photo objects read" on storage.objects for select to authenticated
  using (bucket_id = 'place-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own photo objects insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'place-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "own photo objects delete" on storage.objects for delete to authenticated
  using (bucket_id = 'place-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
