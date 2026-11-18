# 01 — Data Model

## Goal
A Postgres/PostGIS schema that ships Phase 1 and absorbs Phases 2–3 using **additive migrations only**.

## Key modelling decisions

1. **Place ≠ visit.** `places` holds the identity (where, what, your opinion). `visits` holds dated visits, so one place can have many. The MVP UI writes at most one visit per place, but Phase 2's "places visited this week" is a plain range query on `visits.visited_on`.
2. **Status is derived, with one stored flag.** `places.status` is `'want_to_go' | 'visited'`. A trigger sets it to `visited` when a visit row exists. The user can manually re-mark a place as want-to-go ("want to go back"). Re-marking keeps the visit history.
3. **Rating is `smallint 1–5`, nullable.** The UI can show stars or tier labels (5 Must Go · 4 Great · 3 Good · 2 Meh · 1 Skip) from a per-user setting. Storage never changes.
4. **Tags are rows, not a text array.** This lets each tag have a colour and icon, supports renames, and makes the "primary tag" a real FK for marker styling.
5. **Geography type.** `location geography(Point, 4326)` stores the point. Generated `lat`/`lng` columns make client reads easy.
6. **Phase 3 hooks in Phase 1:** `places.origin` (`manual | discovery | import`) and a nullable `places.external_place_id`. In M1 that column is a plain `uuid`. The Phase 3 migration adds the FK. Google `place_id` is stored as text: Google's ToS lets you keep place IDs indefinitely.

## Phase 1 schema (migration `0001_init.sql`)

```sql
create extension if not exists postgis;
create extension if not exists pg_trgm;   -- fuzzy name search

-- Per-user settings (1:1 with auth.users)
create table profiles (
  id            uuid primary key references auth.users on delete cascade,
  display_name  text,
  rating_style  text not null default 'stars' check (rating_style in ('stars','tiers')),
  week_starts_on smallint not null default 1 check (week_starts_on between 0 and 6), -- Phase 2
  home_city     text,                                                                -- Phase 3 default region
  created_at    timestamptz not null default now()
);

create type place_status as enum ('want_to_go','visited');
create type place_origin as enum ('manual','discovery','import');

create table places (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users on delete cascade,
  name               text not null check (char_length(name) between 1 and 200),
  address            text,
  location           geography(Point,4326) not null,
  lat                double precision generated always as (st_y(location::geometry)) stored,
  lng                double precision generated always as (st_x(location::geometry)) stored,
  google_place_id    text,
  geocoder_ref       text,               -- MapTiler feature id, for re-lookup
  status             place_status not null default 'want_to_go',
  rating             smallint check (rating between 1 and 5),
  note               text check (char_length(note) <= 500),
  primary_tag_id     uuid,               -- FK added below (tags defined after)
  cover_photo_id     uuid,               -- FK added in 05 migration
  origin             place_origin not null default 'manual',
  external_place_id  uuid,               -- FK added in Phase 3
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (user_id, google_place_id)      -- prevents dup saves of same POI
);
create index places_user_idx     on places (user_id);
create index places_location_gix on places using gist (location);
create index places_name_trgm    on places using gin (name gin_trgm_ops);

create table visits (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  place_id    uuid not null references places on delete cascade,
  visited_on  date not null,
  note        text check (char_length(note) <= 500), -- optional per-visit note (UI later)
  created_at  timestamptz not null default now()
);
create index visits_user_date_idx on visits (user_id, visited_on desc);  -- Phase 2 hot path
create index visits_place_idx     on visits (place_id);

create table tags (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users on delete cascade,
  name       text not null check (name ~ '^[a-z0-9][a-z0-9-]{0,31}$'), -- stored without '#'
  color      text not null default '#6366f1' check (color ~ '^#[0-9a-fA-F]{6}$'),
  icon       text,                       -- lucide icon name, optional
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table place_tags (
  place_id uuid not null references places on delete cascade,
  tag_id   uuid not null references tags   on delete cascade,
  user_id  uuid not null default auth.uid() references auth.users on delete cascade,
  primary key (place_id, tag_id)
);
create index place_tags_tag_idx on place_tags (tag_id);

alter table places add constraint places_primary_tag_fk
  foreign key (primary_tag_id) references tags on delete set null;

create table photos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  place_id      uuid not null references places on delete cascade,
  storage_path  text not null,           -- {user_id}/{place_id}/{photo_id}.webp
  thumb_path    text not null,           -- {user_id}/{place_id}/{photo_id}_t.webp
  width         int not null,
  height        int not null,
  bytes         int not null,
  blurhash      text,
  taken_at      timestamptz,             -- from EXIF; Phase 2 can prefer this
  position      smallint not null default 0,
  created_at    timestamptz not null default now()
);
create index photos_place_idx on photos (place_id, position);

alter table places add constraint places_cover_photo_fk
  foreign key (cover_photo_id) references photos on delete set null;

create table share_links (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users on delete cascade,
  token         text not null unique,    -- 22-char base62, crypto-random
  title         text,
  filter        jsonb not null,          -- same shape as FilterState (06)
  include_notes boolean not null default true,
  include_photos boolean not null default true,
  expires_at    timestamptz,
  revoked_at    timestamptz,
  view_count    int not null default 0,
  created_at    timestamptz not null default now()
);
```

### Triggers & constraints

```sql
-- updated_at
create function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger places_touch before update on places for each row execute function touch_updated_at();

-- max 5 photos per place
create function enforce_photo_limit() returns trigger language plpgsql as $$
begin
  if (select count(*) from photos where place_id = new.place_id) >= 5 then
    raise exception 'photo_limit_reached' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger photos_limit before insert on photos for each row execute function enforce_photo_limit();

-- inserting a visit flips status to visited
create function mark_visited() returns trigger language plpgsql as $$
begin update places set status = 'visited' where id = new.place_id and status <> 'visited'; return new; end $$;
create trigger visits_mark after insert on visits for each row execute function mark_visited();

-- primary_tag must be one of the place's tags (enforced in RPC save_place; see 04)
```

### Row-level security

Enable RLS on every table above. Apply the same policy to each user-owned table:

```sql
alter table places enable row level security;
create policy "own rows" on places for all
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- repeat for visits, tags, place_tags, photos, share_links; profiles uses id = auth.uid()
```

Cross-ownership guard: a `place_tags` / `visits` / `photos` insert must reference a place owned by the same user. Enforce this in the `with check` clause:
`with check (user_id = auth.uid() and exists (select 1 from places p where p.id = place_id and p.user_id = auth.uid()))`.

The share page (07) reads through a `security definer` function that takes a token and does **not** use RLS bypass for anything else.

### RPCs

| Function | Purpose |
|---|---|
| `places_geojson()` | Returns a FeatureCollection of the caller's places with `status, rating, primary_tag_color, primary_tag_icon, tag_ids[], visit_dates[], last_visited_on, cover_thumb_path` in properties. One round-trip on map load. |
| `save_place(payload jsonb)` | Upserts the place, replaces tags, sets primary tag, and optionally inserts a visit, in one transaction. Validates that primary_tag ∈ tags. Returns the place row. |
| `places_in_week(start date)` | Phase 2. Covered by the `visits_user_date_idx` index. |
| `share_view(token text)` | `security definer`. Validates token/expiry/revocation, increments the view count, and returns filtered places with notes/photos stripped as configured. |

## Phase 2 additions (`0010_recaps.sql`)
```sql
create table recaps (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users on delete cascade,
  week_start  date not null,
  layout      text not null,            -- '3x3' | 'bento-5' | ...
  place_ids   uuid[] not null,          -- ordered selection the user curated
  png_path    text,                     -- cached render in storage
  share_token text unique,
  created_at  timestamptz not null default now(),
  unique (user_id, week_start)
);
```

## Phase 3 additions (`0020_discovery.sql`)
These are global, shared tables (not per-user), written only by the service role. Clients get read access to aggregated scores only. Full DDL is in [09](09-discovery-engine.md). Summary:

- `external_places`: canonical POIs (google_place_id, name, location, city, category).
- `source_documents`: fetched Reddit posts/comments and articles (url, source, published_at, hash).
- `place_mentions`: extracted mentions → external_place (sentiment, confidence, snippet).
- `place_signals`: Google rating/review count snapshots (stored ≤30 days per ToS, refreshed).
- `niche_scores`: current score per external place, plus components.
- `user_dismissed_discoveries` (per-user, RLS).
- `alter table places add constraint places_external_fk foreign key (external_place_id) references external_places on delete set null;`

## Generated types
Run `supabase gen types typescript --local > src/lib/db.types.ts` in CI. Zod schemas in `src/lib/schemas.ts` mirror the check constraints (name ≤200, note ≤500, rating 1–5, tag regex).

## Acceptance criteria
- [ ] `supabase db reset` applies migrations and the seed (20 places across 3 cities, 8 tags, visits spanning 3 weeks).
- [ ] As user A, a select on any table returns 0 of user B's rows. pgTAP tests cover each table.
- [ ] Inserting a 6th photo fails with `photo_limit_reached`.
- [ ] Inserting a visit flips `status` to `visited`.
- [ ] `places_geojson()` returns 5,000 places in <300 ms locally.
