-- 12A — A rating requires at least one visit (specs/12-taste-match.md, Part A)

-- ───── backfill (lossless): rated places with no visit get one on their created date ─────
-- Their current status is kept (a want_to_go place becomes "want to go back").
create temporary table _rated_unvisited on commit drop as
  select p.id, p.user_id, p.status, p.created_at::date as visited_on
  from public.places p
  where p.rating is not null
    and not exists (select 1 from public.visits v where v.place_id = p.id);

insert into public.visits (user_id, place_id, visited_on)
  select user_id, id, visited_on from _rated_unvisited;

update public.places p set status = r.status
  from _rated_unvisited r
  where p.id = r.id and p.status <> r.status;

-- ───── enforce: rating only when the place has a visit ─────
create function public.enforce_rating_requires_visit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.rating is not null
     and not exists (select 1 from public.visits v where v.place_id = new.id) then
    raise exception 'rating_requires_visit' using errcode = 'P0001',
      hint = 'Log a visit before rating a place.';
  end if;
  return new;
end $$;

create trigger places_rating_requires_visit
  before insert or update of rating on public.places
  for each row execute function public.enforce_rating_requires_visit();

-- ───── removing the last visit clears the rating and returns the place to the list ─────
create function public.clear_rating_on_last_visit() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.visits v where v.place_id = old.place_id) then
    update public.places
      set rating = null, status = 'want_to_go'
      where id = old.place_id and (rating is not null or status <> 'want_to_go');
  end if;
  return null;
end $$;

create trigger visits_clear_rating
  after delete on public.visits
  for each row execute function public.clear_rating_on_last_visit();

-- ───── save_place: write the rating after the visit exists ─────
create or replace function public.save_place(payload jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare
  v_id          uuid := coalesce((payload->>'id')::uuid, gen_random_uuid());
  v_uid         uuid := auth.uid();
  v_tag_names   text[];
  v_primary     text := nullif(payload->>'primary_tag', '');
  v_primary_id  uuid;
  v_visited_on  date := nullif(payload->>'visited_on', '')::date;
  v_status      public.place_status := coalesce(payload->>'status', 'want_to_go')::public.place_status;
  v_rating      smallint := nullif(payload->>'rating','')::smallint;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;

  select coalesce(array_agg(lower(t)), '{}') into v_tag_names
    from jsonb_array_elements_text(coalesce(payload->'tag_names', '[]'::jsonb)) t;
  if array_length(v_tag_names, 1) > 10 then raise exception 'too_many_tags'; end if;

  -- rating is deliberately left out here; it is set once visits are in place (below)
  insert into public.places as p (id, user_id, name, address, lat, lng, google_place_id, geocoder_ref, status, note, origin)
  values (
    v_id, v_uid,
    payload->>'name', nullif(payload->>'address',''),
    (payload->>'lat')::double precision, (payload->>'lng')::double precision,
    nullif(payload->>'google_place_id',''), nullif(payload->>'geocoder_ref',''),
    v_status, nullif(payload->>'note',''),
    coalesce(nullif(payload->>'origin',''), 'manual')::public.place_origin
  )
  on conflict (id) do update set
    name = excluded.name, address = excluded.address, lat = excluded.lat, lng = excluded.lng,
    status = excluded.status, note = excluded.note
  where p.user_id = v_uid;
  if not found then raise exception 'place_not_found' using errcode = 'P0002'; end if;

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
    if v_status = 'want_to_go' then
      update public.places set status = 'want_to_go' where id = v_id;
    end if;
  end if;

  -- enforced by places_rating_requires_visit
  update public.places set rating = v_rating where id = v_id and rating is distinct from v_rating;

  return v_id;
end $$;
