-- Checks that investors see only their own data. Everything is rolled back.
-- Run it on any copy of the database:  psql "$DATABASE_URL" -f supabase/tests/access_rules.sql
-- It stops at the first failure and prints "access rules ok" when all pass.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email, raw_user_meta_data) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@example.com', '{"full_name":"Ana"}'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b@example.com', '{}');
insert into public.offerings (id, name, kind, share_price_cents, total_shares, min_shares, status, is_sample) values
  ('cccccccc-0000-4000-8000-000000000001', 'Open', 'equity', 1000, 10, 2, 'open', false),
  ('cccccccc-0000-4000-8000-000000000002', 'Draft', 'equity', 1000, 10, 1, 'draft', false),
  ('cccccccc-0000-4000-8000-000000000003', 'Sample', 'equity', 1000, 10, 1, 'open', true);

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

-- Ana
select pg_temp.sign_in('aaaaaaaa-0000-4000-8000-000000000001');
set local role authenticated;
do $$
declare r public.reservations;
begin
  assert (select count(*) = 1 and min(full_name) = 'Ana' from public.profiles), 'sees only her own profile';
  assert (select count(*) from public.offerings where name = 'Draft') = 0, 'drafts are hidden';
  update public.profiles set goal = 'income';
  assert (select goal from public.profiles) = 'income', 'can edit her profile';
  perform pg_temp.expect_error('update public.profiles set created_at = now()', 'permission denied');
  perform pg_temp.expect_error('update public.offerings set share_price_cents = 1', 'permission denied');
  perform pg_temp.expect_error('insert into public.holdings values (auth.uid(), ''cccccccc-0000-4000-8000-000000000001'', 1, 1)', 'permission denied');
  perform pg_temp.expect_error('insert into public.transactions (user_id, kind, amount_cents) values (auth.uid(), ''distribution'', 1)', 'permission denied');
  perform pg_temp.expect_error('insert into public.reservations (user_id, offering_id, shares, share_price_cents) values (auth.uid(), ''cccccccc-0000-4000-8000-000000000001'', 1, 1)', 'permission denied');
  perform pg_temp.expect_error('select public.reserve_shares(''cccccccc-0000-4000-8000-000000000001'', 1)', 'below_minimum');
  perform pg_temp.expect_error('select public.reserve_shares(''cccccccc-0000-4000-8000-000000000001'', 11)', 'not_enough_shares');
  perform pg_temp.expect_error('select public.reserve_shares(''cccccccc-0000-4000-8000-000000000002'', 1)', 'offering_not_open');
  perform pg_temp.expect_error('select public.reserve_shares(''cccccccc-0000-4000-8000-000000000003'', 1)', 'sample_offering');
  r := public.reserve_shares('cccccccc-0000-4000-8000-000000000001', 8);
  assert r.share_price_cents = 1000, 'keeps the price at the time';
  perform pg_temp.expect_error('select public.reserve_shares(''cccccccc-0000-4000-8000-000000000001'', 2)', 'already_reserved');
  insert into public.watchlist (offering_id) values ('cccccccc-0000-4000-8000-000000000001');
end $$;

-- Ben
select pg_temp.sign_in('bbbbbbbb-0000-4000-8000-000000000002');
do $$
begin
  assert (select count(*) from public.reservations) = 0, 'cannot see Ana''s reservation';
  assert (select count(*) from public.watchlist) = 0, 'cannot see Ana''s saved list';
  update public.profiles set full_name = 'hacked' where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  assert not found, 'cannot edit Ana''s profile';
  delete from public.watchlist;
  perform pg_temp.expect_error('select public.reserve_shares(''cccccccc-0000-4000-8000-000000000001'', 3)', 'not_enough_shares');
end $$;
reset role;
do $$
declare v_id uuid := (select id from public.reservations where user_id = 'aaaaaaaa-0000-4000-8000-000000000001');
begin
  assert (select count(*) from public.watchlist where user_id = 'aaaaaaaa-0000-4000-8000-000000000001') = 1, 'Ben''s delete did not touch Ana''s list';
  perform pg_temp.expect_error(format('select public.cancel_reservation(%L)', v_id), 'reservation_not_found');
end $$;

-- Visitors who are not signed in
set local role anon;
do $$
declare t text;
begin
  foreach t in array array['profiles', 'offerings', 'watchlist', 'reservations', 'holdings', 'transactions'] loop
    perform pg_temp.expect_error('select * from public.' || t, 'permission denied');
  end loop;
  perform pg_temp.expect_error('select public.delete_my_account()', 'permission denied');
end $$;
reset role;

-- Deleting an account
select pg_temp.sign_in('aaaaaaaa-0000-4000-8000-000000000001');
set local role authenticated;
select public.delete_my_account();
reset role;
insert into public.holdings values ('bbbbbbbb-0000-4000-8000-000000000002', 'cccccccc-0000-4000-8000-000000000001', 1, 1000);
do $$
begin
  assert (select count(*) from public.profiles where full_name = 'Ana') = 0, 'profile is gone';
  assert (select reserved_shares from public.offerings where id = 'cccccccc-0000-4000-8000-000000000001') = 0, 'shares are released';
  perform pg_temp.sign_in('bbbbbbbb-0000-4000-8000-000000000002');
  perform pg_temp.expect_error('select public.delete_my_account()', 'account_has_investments');
end $$;

rollback;
\echo access rules ok
