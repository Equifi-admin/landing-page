-- Checks the rules for phone numbers. Everything is rolled back.
-- Run:  psql "$DATABASE_URL" -f supabase/tests/phone_rules.sql
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'a@example.com'),
  ('bbbbbbbb-0000-4000-8000-000000000002', 'b@example.com');
insert into public.admins values ('bbbbbbbb-0000-4000-8000-000000000002');

do $$
begin
  begin
    insert into auth.users (id, phone) values ('cccccccc-0000-4000-8000-000000000003', '13055550199');
  exception when others then
    assert sqlerrm = 'email_required', sqlerrm;
    return;
  end;
  raise exception 'an account without an email should be refused';
end $$;

-- What Supabase does once a code is accepted
update auth.users set phone = '13055550100', phone_confirmed_at = now() where id = 'aaaaaaaa-0000-4000-8000-000000000001';
update auth.users set phone = '13055550101', phone_confirmed_at = now() where id = 'bbbbbbbb-0000-4000-8000-000000000002';

select set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000002', true),
  set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002","role":"authenticated"}', true) \g /dev/null
set local role authenticated;
do $$
declare v jsonb := public.admin_get_user('aaaaaaaa-0000-4000-8000-000000000001') -> 'user';
begin
  assert v ->> 'phone' = '+13055550100', 'the profile has the verified number';
  assert (v ->> 'phone_verified')::boolean, 'admins see that it is verified';
end $$;

select set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true),
  set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true) \g /dev/null
-- A number typed straight into the profile must not look verified.
update public.profiles set phone = '+13055559999';
reset role;
do $$
begin
  perform set_config('request.jwt.claim.sub', 'bbbbbbbb-0000-4000-8000-000000000002', true);
  perform set_config('request.jwt.claims', '{"sub":"bbbbbbbb-0000-4000-8000-000000000002"}', true);
  assert not (public.admin_get_user('aaaaaaaa-0000-4000-8000-000000000001') #>> '{user,phone_verified}')::boolean, 'typed number';
  perform set_config('request.jwt.claim.sub', 'aaaaaaaa-0000-4000-8000-000000000001', true);
  perform set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001"}', true);
end $$;

set local role authenticated;
select public.remove_my_phone() \g /dev/null
reset role;
do $$
begin
  assert (select phone is null and phone_confirmed_at is null from auth.users where email = 'a@example.com'), 'removed';
  assert (select phone = '' from public.profiles where id = 'aaaaaaaa-0000-4000-8000-000000000001'), 'removed from the profile';
  assert (select phone = '13055550101' from auth.users where email = 'b@example.com'), 'others keep theirs';
end $$;

rollback;
\echo phone rules ok
