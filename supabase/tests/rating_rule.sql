-- 12A rating rule. Run: docker exec -i supabase_db_mapapp psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/rating_rule.sql
-- Everything runs in one transaction and is rolled back.
begin;

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'rating-test@example.com');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

do $$
declare
  v_id uuid;
  v_place record;
  v_failed boolean;
begin
  -- 1. want_to_go with a rating and no visit → rejected
  v_failed := false;
  begin
    perform public.save_place('{"name":"T1","lat":1,"lng":1,"status":"want_to_go","rating":4,"tag_names":[]}');
  exception when others then
    if sqlerrm <> 'rating_requires_visit' then raise; end if;
    v_failed := true;
  end;
  assert v_failed, '1: rating without a visit should fail';

  -- 2. visited with a date + rating in one save → ok
  v_id := public.save_place('{"name":"T2","lat":1,"lng":1,"status":"visited","visited_on":"2026-11-01","rating":5,"tag_names":[]}');
  select * into v_place from public.places where id = v_id;
  assert v_place.rating = 5 and v_place.status = 'visited', '2: rating should save with visit';

  -- 3. editing an existing visited place keeps/changes rating without a new date
  perform public.save_place(jsonb_build_object('id', v_id, 'name','T2','lat',1,'lng',1,'status','visited','rating',3,'tag_names','[]'::jsonb));
  assert (select rating from public.places where id = v_id) = 3, '3: rating edit on visited place';

  -- 4. direct update bypassing the RPC is also blocked
  insert into public.places (name, lat, lng) values ('T4', 1, 1) returning id into v_id;
  v_failed := false;
  begin
    update public.places set rating = 2 where id = v_id;
  exception when others then
    if sqlerrm <> 'rating_requires_visit' then raise; end if;
    v_failed := true;
  end;
  assert v_failed, '4: direct rating update without visit should fail';

  -- 5. removing the last visit clears rating and resets status; removing a non-last one does not
  v_id := public.save_place('{"name":"T5","lat":1,"lng":1,"status":"visited","visited_on":"2026-11-01","rating":4,"tag_names":[]}');
  insert into public.visits (place_id, visited_on) values (v_id, '2026-11-05');
  delete from public.visits where place_id = v_id and visited_on = '2026-11-05';
  assert (select rating from public.places where id = v_id) = 4, '5a: non-last visit removal keeps rating';
  delete from public.visits where place_id = v_id;
  select * into v_place from public.places where id = v_id;
  assert v_place.rating is null and v_place.status = 'want_to_go', '5b: last visit removal clears rating';

  -- 6. "want to go back": rated, visited, re-marked want_to_go keeps its rating
  v_id := public.save_place('{"name":"T6","lat":1,"lng":1,"status":"want_to_go","visited_on":"2026-11-01","rating":5,"tag_names":[]}');
  select * into v_place from public.places where id = v_id;
  assert v_place.rating = 5 and v_place.status = 'want_to_go', '6: want-to-go-back keeps rating';

  -- 7. deleting a rated place (cascading its visits) works
  delete from public.places where id = v_id;
  assert not exists (select 1 from public.places where id = v_id), '7: cascade delete';

  raise notice 'rating_rule: all 7 checks passed';
end $$;

rollback;
