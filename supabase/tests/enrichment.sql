-- 11 enrichment: queue trigger, opt-outs, refresh limits, RLS. Everything is rolled back.
-- Run: docker exec -i supabase_db_mapapp psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/enrichment.sql
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000b1', 'enrich-a@example.com'),
  ('00000000-0000-0000-0000-0000000000b2', 'enrich-b@example.com');

-- service-role side: a public Google venue and a private (unmatched) venue
insert into public.external_places (id, google_place_id, name, lat, lng) values
  ('00000000-0000-0000-0000-00000000e001', 'ChIJpublic', 'Public Cafe', 1, 1),
  ('00000000-0000-0000-0000-00000000e002', null, 'Mum''s House', 2, 2);
insert into public.place_enrichments (external_place_id, model, summary) values
  ('00000000-0000-0000-0000-00000000e001', 'test', 'public'),
  ('00000000-0000-0000-0000-00000000e002', 'test', 'private');
create temp table t (k text primary key, v uuid);
grant all on t to authenticated;

-- ── as user A ──
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
do $$
declare v_id uuid;
begin
  v_id := public.save_place('{"name":"Sey Coffee","lat":40.7,"lng":-73.9,"status":"want_to_go","tag_names":[]}');
  insert into t values ('sey', v_id);
  assert (select stage from public.enrichment_jobs where place_id = v_id) = 'resolve', '1: save queues a resolve job';

  v_id := public.save_place('{"name":"Dropped pin","lat":1,"lng":1,"status":"want_to_go","tag_names":[]}');
  assert not exists (select 1 from public.enrichment_jobs where place_id = v_id), '2: "Dropped pin" is never queued';

  -- A links a pin to the private venue (as the worker would; done as owner here for the test)
  insert into public.places (name, lat, lng, external_place_id)
    values ('Mum''s', 2, 2, '00000000-0000-0000-0000-00000000e002');
  assert (select count(*) from public.place_enrichments) = 2, '3: owner sees public + own private venue';
  assert not exists (select 1 from public.enrichment_runs), '4: runs are not readable by users';
end $$;

-- ── worker (service role) marks Sey done ──
reset role;
update public.enrichment_jobs set stage = 'done', updated_at = now() where place_id = (select v from t where k = 'sey');

-- ── user A again ──
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
do $$
declare v_id uuid := (select v from t where k = 'sey');
begin
  update public.places set note = 'just a note' where id = v_id;
  assert (select stage from public.enrichment_jobs where place_id = v_id) = 'done', '5: note edit does not re-queue';

  assert public.request_enrichment_refresh(v_id) = 'rate_limited', '6: refresh within a day of done is rate-limited';

  update public.places set lat = 40.71 where id = v_id;
  assert (select stage from public.enrichment_jobs where place_id = v_id) = 'resolve', '7: moving the pin re-queues';

  update public.places set enrich = false where id = v_id;
  assert not exists (select 1 from public.enrichment_jobs where place_id = v_id), '8: Hide removes the pending job';

  update public.places set enrich = true where id = v_id;
  update public.profiles set enrichment_enabled = false where id = auth.uid();
  update public.places set name = 'Sey Coffee Roasters' where id = v_id;
  assert not exists (select 1 from public.enrichment_jobs where place_id = v_id), '9: profile opt-out blocks queueing';

  begin
    perform public.claim_enrichment_jobs(null, 10);
    assert false, '10: users must not be able to claim jobs';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ── user B: can see the public venue but not A's private one ──
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b2","role":"authenticated"}', true);
do $$
begin
  assert (select count(*) from public.place_enrichments) = 1, '11: other users only see public venues';
  assert not exists (select 1 from public.external_places where google_place_id is null), '12: private venue hidden';
  assert not exists (select 1 from public.enrichment_jobs), '13: other users'' jobs hidden';
  raise notice 'enrichment: all 13 checks passed';
end $$;

rollback;
