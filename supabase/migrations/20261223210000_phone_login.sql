-- Phone numbers: verified on an existing account, then usable to log in.
-- Supabase sends and checks the codes. It keeps the verified number in auth.users.

-- Every account needs an email, so a texted code can log someone in but never
-- create an account. This also stops strangers from using sign-up to send texts.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(new.email, '') = '' then raise exception 'email_required'; end if;
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120));
  return new;
end $$;

-- Keep the contact number in the profile the same as the verified one.
create function public.copy_verified_phone() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set phone = coalesce('+' || nullif(new.phone, ''), '') where id = new.id;
  return new;
end $$;

create trigger on_auth_user_phone_changed after update of phone on auth.users
  for each row when (new.phone is distinct from old.phone)
  execute function public.copy_verified_phone();

-- Supabase has no way for people to remove their own number.
create function public.remove_my_phone() returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update auth.users set phone = null, phone_confirmed_at = null where id = auth.uid();
  delete from auth.identities where user_id = auth.uid() and provider = 'phone';
end $$;

revoke execute on function public.copy_verified_phone(), public.remove_my_phone() from public, anon, authenticated;
grant execute on function public.remove_my_phone() to authenticated;

-- Same as before, plus phone_verified.
create or replace function public.admin_get_user(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user jsonb;
begin
  perform public.require_admin();
  select to_jsonb(p) || jsonb_build_object(
      'email', u.email, 'confirmed', u.email_confirmed_at is not null,
      'phone_verified', u.phone_confirmed_at is not null and p.phone = '+' || u.phone,
      'suspended', coalesce(u.banned_until > now(), false),
      'is_admin', exists (select 1 from public.admins a where a.user_id = u.id))
    into v_user
  from auth.users u join public.profiles p on p.id = u.id where u.id = p_id;
  if v_user is null then raise exception 'not_found'; end if;
  return jsonb_build_object(
    'user', v_user,
    'holdings', coalesce((select jsonb_agg(to_jsonb(h)) from public.holdings h where h.user_id = p_id), '[]'),
    'reservations', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc)
                              from public.reservations r where r.user_id = p_id), '[]'),
    'transactions', coalesce((select jsonb_agg(to_jsonb(t) order by t.occurred_on desc, t.created_at desc)
                              from public.transactions t where t.user_id = p_id), '[]'));
end $$;
