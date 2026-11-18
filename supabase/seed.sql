-- Local dev seed: demo@spotted.local (log in via magic link; read the email at http://127.0.0.1:54324)
do $$
declare
  uid uuid := '00000000-0000-4000-8000-000000000001';
begin
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    created_at, updated_at, raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', 'demo@spotted.local', '',
    now(), now(), now(), '{"provider":"email","providers":["email"]}', '{}', '', '', '', '');

  insert into auth.identities (id, user_id, provider_id, provider, identity_data, created_at, updated_at, last_sign_in_at)
  values (gen_random_uuid(), uid, uid::text, 'email',
    jsonb_build_object('sub', uid::text, 'email', 'demo@spotted.local', 'email_verified', true), now(), now(), now());

  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);

  perform public.save_place(p) from jsonb_array_elements($j$[
    {"name":"Devoción","address":"69 Grand St, Brooklyn, NY","lat":40.7163,"lng":-73.9645,"status":"visited","rating":5,"note":"Skylight + the greenhouse wall. Ridiculous light at 3pm.","tag_names":["coffee","work-friendly"],"visited_on":"2026-11-10"},
    {"name":"Russ & Daughters","address":"179 E Houston St, New York, NY","lat":40.7224,"lng":-73.9883,"status":"visited","rating":5,"note":"Classic on an everything bagel. Take a number, don't be a hero.","tag_names":["food"],"visited_on":"2026-11-08"},
    {"name":"Prospect Park","address":"Brooklyn, NY","lat":40.6602,"lng":-73.9690,"status":"visited","rating":4,"note":"Long Meadow on a weekday morning = peace.","tag_names":["outdoors"],"visited_on":"2026-11-09"},
    {"name":"Via Carota","address":"51 Grove St, New York, NY","lat":40.7334,"lng":-74.0036,"status":"visited","rating":5,"note":"Cacio e pepe. Go early or accept your fate (the wait).","tag_names":["food","date-night"],"visited_on":"2026-11-01"},
    {"name":"McNally Jackson","address":"134 Prince St, New York, NY","lat":40.7247,"lng":-73.9985,"status":"visited","rating":4,"tag_names":["shop"],"visited_on":"2026-10-28"},
    {"name":"Little Island","address":"Pier 55, New York, NY","lat":40.7420,"lng":-74.0101,"status":"visited","rating":3,"note":"Cute, crowded. Sunset makes it worth it.","tag_names":["outdoors"],"visited_on":"2026-10-25"},
    {"name":"Attaboy","address":"134 Eldridge St, New York, NY","lat":40.7193,"lng":-73.9913,"status":"want_to_go","tag_names":["drinks","date-night"]},
    {"name":"Win Son Bakery","address":"164 Graham Ave, Brooklyn, NY","lat":40.7089,"lng":-73.9438,"status":"want_to_go","note":"Mochi donut, allegedly life-changing.","tag_names":["food","hidden-gem"]},
    {"name":"Brooklyn Botanic Garden","address":"990 Washington Ave, Brooklyn, NY","lat":40.6694,"lng":-73.9624,"status":"want_to_go","tag_names":["outdoors"]},
    {"name":"Sey Coffee","address":"18 Grattan St, Brooklyn, NY","lat":40.7052,"lng":-73.9330,"status":"visited","rating":4,"tag_names":["coffee","hidden-gem"],"visited_on":"2026-11-11"},
    {"name":"Superiority Burger","address":"119 Avenue A, New York, NY","lat":40.7263,"lng":-73.9838,"status":"visited","rating":2,"note":"Fine! Hype did it no favours.","tag_names":["food"],"visited_on":"2026-10-19"},
    {"name":"The Elk","address":"128 Charles St, New York, NY","lat":40.7337,"lng":-74.0083,"status":"want_to_go","tag_names":["coffee"]}
  ]$j$::jsonb) as p;
end $$;
