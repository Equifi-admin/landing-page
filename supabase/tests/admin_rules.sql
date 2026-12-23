-- Checks that only admins can use the admin functions, and that the numbers add up.
-- Everything is rolled back. Run:  psql "$DATABASE_URL" -f supabase/tests/admin_rules.sql
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'admin@example.com', now(), '{"full_name":"Admin"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b@example.com', now(), '{"full_name":"Ben"}');
insert into public.admins values ('aaaaaaaa-0000-4000-8000-000000000001');
insert into public.offerings (id, name, kind, share_price_cents, total_shares, status, is_sample) values
  ('cccccccc-0000-4000-8000-000000000001', 'Real', 'equity', 1000, 100, 'open', false),
  ('cccccccc-0000-4000-8000-000000000003', 'Sample', 'equity', 1000, 10, 'open', true);

create function pg_temp.expect_error(statement text, expected text) returns void language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlerrm not like '%' || expected || '%' then
      raise exception 'wanted "%" but got "%" from: %', expected, sqlerrm, statement;
    end if;
    return;
  end;
  raise exception 'should have failed: %', statement;
end $$;
create function pg_temp.sign_in(id text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', id, true);
  perform set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, true);
end $$;
create function pg_temp.record(kind text, cents bigint, shares int, day date default current_date) returns void
language sql as $$
  select public.admin_add_transaction('bbbbbbbb-0000-4000-8000-000000000002',
    'cccccccc-0000-4000-8000-000000000001', kind, cents, shares, day);
$$;

-- Ben is not an admin: every admin function refuses him.
select pg_temp.sign_in('bbbbbbbb-0000-4000-8000-000000000002');
set local role authenticated;
do $$
declare statement text;
begin
  assert not public.is_admin();
  foreach statement in array array[
    'select public.admin_list_offerings()',
    'select public.admin_save_offering(null, ''{}'')',
    'select public.admin_delete_offering(''cccccccc-0000-4000-8000-000000000001'')',
    'select public.admin_list_users()',
    'select public.admin_get_user(auth.uid())',
    'select public.admin_set_suspended(''aaaaaaaa-0000-4000-8000-000000000001'', true)',
    'select public.admin_set_admin(auth.uid(), true)',
    'select public.admin_delete_transaction(gen_random_uuid())'
  ] loop
    perform pg_temp.expect_error(statement, 'not_admin');
  end loop;
  perform pg_temp.expect_error('select pg_temp.record(''purchase'', 1, 1)', 'not_admin');
  perform pg_temp.expect_error('insert into public.admins values (auth.uid())', 'permission denied');
  perform pg_temp.expect_error('select * from public.admins', 'permission denied');
  perform pg_temp.expect_error('select * from public.audit_log', 'permission denied');
  perform pg_temp.expect_error('select public.rebuild_holding(auth.uid(), auth.uid())', 'permission denied');
  perform public.reserve_shares('cccccccc-0000-4000-8000-000000000001', 30);
end $$;

-- The admin
select pg_temp.sign_in('aaaaaaaa-0000-4000-8000-000000000001');
do $$
declare
  ben constant uuid := 'bbbbbbbb-0000-4000-8000-000000000002';
  real constant uuid := 'cccccccc-0000-4000-8000-000000000001';
  o public.offerings;
  details jsonb;
begin
  assert public.is_admin();
  assert (select count(*) from public.profiles) = 1, 'an admin''s own pages still show only their data';
  assert (select count(*) from public.reservations) = 0, 'same for reservations';
  assert (select active_reservations from public.admin_list_users() where id = ben) = 1;
  assert (select count(*) from public.admin_list_users('BEN example')) = 1, 'search matches every word, in any case';
  assert (select count(*) from public.admin_list_users('ben nobody')) = 0;
  assert (select count(*) from public.admin_list_users('%')) = 0, 'symbols are searched for as they are';
  assert (select count(*) from public.admin_list_users('', 1, 0)) = 1;
  assert (select a.id <> b.id from public.admin_list_users('', 1, 0) a, public.admin_list_users('', 1, 1) b), 'pages do not overlap';

  details := '{"name":"New","location":"FL","kind":"equity","property_type":"Retail","summary":"s","description":"",
    "image_url":null,"share_price_cents":500,"total_shares":10,"min_shares":1,"target_yield_bps":null,
    "term_months":null,"status":"draft","is_sample":false}';
  o := public.admin_save_offering(null, details);
  assert (select count(*) from public.offerings where id = o.id) = 0, 'drafts stay out of Browse, even for admins';
  o := public.admin_save_offering(o.id, details || '{"status":"open","name":"Renamed"}');
  assert o.name = 'Renamed' and o.status = 'open';
  perform public.admin_delete_offering(o.id);

  -- 40 bought for $400, then 10 more for $200, then 25 sold.
  perform pg_temp.record('purchase', 40000, 40);
  o := (select x from public.admin_list_offerings() x where x.id = real);
  assert o.reserved_shares = 40, 'the purchase replaces the 30 reserved';
  perform pg_temp.record('purchase', 20000, 10);
  perform pg_temp.record('sale', 50000, 25);
  assert public.admin_get_user(ben) -> 'holdings' -> 0 ->> 'shares' = '25';
  assert public.admin_get_user(ben) -> 'holdings' -> 0 ->> 'cost_cents' = '30000', 'half the cost is left';
  perform pg_temp.expect_error('select pg_temp.record(''sale'', 1, 26)', 'not_enough_held');
  perform pg_temp.expect_error('select pg_temp.record(''purchase'', 1, 76)', 'not_enough_shares');
  perform pg_temp.expect_error('select pg_temp.record(''distribution'', 1, null, current_date + 5)', 'future_date');
  perform pg_temp.record('distribution', 1234, null);

  perform pg_temp.expect_error(format('select public.admin_delete_offering(%L)', real), 'offering_in_use');
  perform pg_temp.expect_error(format('select public.admin_save_offering(%L, %L)', real, details), 'below_taken_shares');
  perform pg_temp.expect_error(format('select public.admin_add_transaction(%L, %L, ''purchase'', 1, 1, current_date)',
    ben, 'cccccccc-0000-4000-8000-000000000003'), 'sample_offering');

  -- Removing the sale puts the shares back.
  perform public.admin_delete_transaction((select (t ->> 'id')::uuid
    from jsonb_array_elements(public.admin_get_user(ben) -> 'transactions') t where t ->> 'kind' = 'sale'));
  assert public.admin_get_user(ben) -> 'holdings' -> 0 ->> 'shares' = '50';

  perform pg_temp.expect_error('select public.admin_set_admin(auth.uid(), false)', 'own_account');
  perform pg_temp.expect_error('select public.admin_set_suspended(auth.uid(), true)', 'own_account');
  perform pg_temp.expect_error('select public.delete_my_account()', 'admin_account');
  perform public.admin_set_admin(ben, true);
  perform pg_temp.expect_error(format('select public.admin_set_suspended(%L, true)', ben), 'user_is_admin');
  perform public.admin_set_admin(ben, false);
  perform public.admin_set_suspended(ben, true);
  assert (select suspended from public.admin_list_users() where id = ben);
  perform pg_temp.expect_error(format('select public.admin_set_admin(%L, true)', ben), 'cannot_be_admin');
  perform public.admin_set_suspended(ben, false);
end $$;
reset role;
do $$
begin
  assert (select count(*) from public.audit_log where actor_id <> 'aaaaaaaa-0000-4000-8000-000000000001') = 0,
    'only admin changes are logged';
  assert (select count(*) from public.audit_log where table_name = 'transactions') = 5, 'four added, one removed';
  assert (select count(*) from public.audit_log where action in ('suspend', 'restore')) = 2;
end $$;

-- Visitors who are not signed in
set local role anon;
do $$ begin perform pg_temp.expect_error('select public.admin_list_users()', 'permission denied'); end $$;
rollback;
\echo admin rules ok
