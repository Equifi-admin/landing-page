-- Admin area. Admins never get wider table access: everything they do goes
-- through the admin_* functions below, which check the admins table first.
-- That keeps an admin's own Portfolio and Browse pages showing only their data.

create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Who changed what. Written by triggers, and readable only from the Supabase dashboard.
create table public.audit_log (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  table_name text not null,
  old_row jsonb,
  new_row jsonb,
  created_at timestamptz not null default now()
);

alter table public.admins enable row level security;
alter table public.audit_log enable row level security;
revoke all on public.admins, public.audit_log from anon, authenticated;

-- Shares belong on the record itself, so holdings can always be worked out again.
-- clock_timestamp() keeps same-day records in the order they were entered.
alter table public.transactions
  alter column created_at set default clock_timestamp(),
  add column shares integer check (shares > 0),
  add constraint shares_match_kind check ((kind in ('purchase', 'sale')) = (shares is not null)),
  add constraint trades_need_offering check (kind not in ('purchase', 'sale') or offering_id is not null);

alter table public.reservations drop constraint reservations_status_check;
alter table public.reservations add constraint reservations_status_check
  check (status in ('active', 'cancelled', 'completed'));

-- ---------------------------------------------------------------- helpers

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

create function public.require_admin() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
end $$;

create function public.log_admin_change() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.is_admin() then
    insert into public.audit_log (actor_id, action, table_name, old_row, new_row)
    values (auth.uid(), lower(tg_op), tg_table_name,
      case when tg_op <> 'INSERT' then to_jsonb(old) end,
      case when tg_op <> 'DELETE' then to_jsonb(new) end);
  end if;
  return null;
end $$;

create trigger log_changes after insert or update or delete on public.offerings
  for each row execute function public.log_admin_change();
create trigger log_changes after insert or update or delete on public.transactions
  for each row execute function public.log_admin_change();
create trigger log_changes after insert or update or delete on public.admins
  for each row execute function public.log_admin_change();

-- reserved_shares counts every share that is spoken for: reserved or owned.
create function public.refresh_taken_shares(p_offering_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_total integer;
  v_taken bigint;
begin
  select total_shares into v_total from public.offerings
  where id = p_offering_id and not is_sample for update;
  if not found then return; end if; -- example listings keep their invented figure
  select coalesce((select sum(shares) from public.reservations
                   where offering_id = p_offering_id and status = 'active'), 0)
       + coalesce((select sum(shares) from public.holdings where offering_id = p_offering_id), 0)
  into v_taken;
  if v_taken > v_total then raise exception 'not_enough_shares'; end if;
  update public.offerings set reserved_shares = v_taken where id = p_offering_id;
end $$;

-- Works out a holding from its purchases and sales, at average cost.
create function public.rebuild_holding(p_user_id uuid, p_offering_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_shares bigint := 0;
  v_cost bigint := 0;
  t record;
begin
  for t in select kind, shares, amount_cents from public.transactions
           where user_id = p_user_id and offering_id = p_offering_id and kind in ('purchase', 'sale')
           order by occurred_on, created_at, id loop
    if t.kind = 'purchase' then
      v_shares := v_shares + t.shares;
      v_cost := v_cost + t.amount_cents;
    else
      if t.shares > v_shares then raise exception 'not_enough_held'; end if;
      v_cost := v_cost - round(v_cost::numeric * t.shares / v_shares);
      v_shares := v_shares - t.shares;
    end if;
  end loop;
  if v_shares = 0 then
    delete from public.holdings where user_id = p_user_id and offering_id = p_offering_id;
  else
    insert into public.holdings (user_id, offering_id, shares, cost_cents)
    values (p_user_id, p_offering_id, v_shares, v_cost)
    on conflict (user_id, offering_id) do update
      set shares = excluded.shares, cost_cents = excluded.cost_cents, updated_at = now();
  end if;
end $$;

-- ---------------------------------------------------------------- listings

create function public.admin_list_offerings() returns setof public.offerings
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query select * from public.offerings order by created_at desc;
end $$;

-- Creates a listing when p_id is null, otherwise replaces its details.
create function public.admin_save_offering(p_id uuid, p_details jsonb) returns public.offerings
language plpgsql security definer set search_path = '' as $$
declare
  d public.offerings := jsonb_populate_record(null::public.offerings, p_details);
  v_result public.offerings;
begin
  perform public.require_admin();
  if p_id is null then
    insert into public.offerings (name, location, kind, property_type, summary, description, image_url,
      share_price_cents, total_shares, min_shares, target_yield_bps, term_months, status, is_sample)
    values (d.name, d.location, d.kind, d.property_type, d.summary, d.description, d.image_url,
      d.share_price_cents, d.total_shares, d.min_shares, d.target_yield_bps, d.term_months, d.status, d.is_sample)
    returning * into v_result;
    return v_result;
  end if;

  select * into v_result from public.offerings where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if d.is_sample and not v_result.is_sample and v_result.reserved_shares > 0 then
    raise exception 'offering_in_use';
  end if;
  if d.total_shares < v_result.reserved_shares and not v_result.is_sample then
    raise exception 'below_taken_shares';
  end if;
  update public.offerings set
    name = d.name, location = d.location, kind = d.kind, property_type = d.property_type,
    summary = d.summary, description = d.description, image_url = d.image_url,
    share_price_cents = d.share_price_cents, total_shares = d.total_shares, min_shares = d.min_shares,
    target_yield_bps = d.target_yield_bps, term_months = d.term_months, status = d.status, is_sample = d.is_sample,
    reserved_shares = case when v_result.is_sample and not d.is_sample then 0
                           else least(reserved_shares, d.total_shares) end
  where id = p_id returning * into v_result;
  return v_result;
end $$;

create function public.admin_delete_offering(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  delete from public.offerings where id = p_id;
  if not found then raise exception 'not_found'; end if;
exception when foreign_key_violation then
  raise exception 'offering_in_use';
end $$;

-- ---------------------------------------------------------------- users

create function public.admin_list_users() returns table (
  id uuid, email text, full_name text, state text, accredited text, created_at timestamptz,
  confirmed boolean, suspended boolean, is_admin boolean, invested_cents bigint, active_reservations bigint
) language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query
    select u.id, u.email::text, p.full_name, p.state, p.accredited, u.created_at,
      u.email_confirmed_at is not null,
      coalesce(u.banned_until > now(), false),
      exists (select 1 from public.admins a where a.user_id = u.id),
      coalesce((select sum(h.cost_cents) from public.holdings h where h.user_id = u.id), 0)::bigint,
      (select count(*) from public.reservations r where r.user_id = u.id and r.status = 'active')
    from auth.users u join public.profiles p on p.id = u.id
    order by u.created_at desc;
end $$;

create function public.admin_get_user(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user jsonb;
begin
  perform public.require_admin();
  select to_jsonb(p) || jsonb_build_object(
      'email', u.email, 'confirmed', u.email_confirmed_at is not null,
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

-- A suspended user can't log in or stay logged in. A page that is already open
-- can keep working until its access token runs out, within an hour.
create function public.admin_set_suspended(p_user_id uuid, p_suspended boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  if p_user_id = auth.uid() then raise exception 'own_account'; end if;
  if p_suspended and exists (select 1 from public.admins where user_id = p_user_id) then
    raise exception 'user_is_admin';
  end if;
  update auth.users set banned_until = case when p_suspended then now() + interval '100 years' end
  where id = p_user_id;
  if not found then raise exception 'not_found'; end if;
  if p_suspended then delete from auth.sessions where user_id = p_user_id; end if;
  insert into public.audit_log (actor_id, action, table_name, new_row)
  values (auth.uid(), case when p_suspended then 'suspend' else 'restore' end, 'users',
    jsonb_build_object('user_id', p_user_id));
end $$;

create function public.admin_set_admin(p_user_id uuid, p_admin boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.require_admin();
  -- Nobody can remove themselves, so there is always at least one admin.
  if p_user_id = auth.uid() then raise exception 'own_account'; end if;
  if p_admin then
    if not exists (select 1 from auth.users where id = p_user_id
                   and email_confirmed_at is not null and coalesce(banned_until <= now(), true)) then
      raise exception 'cannot_be_admin';
    end if;
    insert into public.admins (user_id) values (p_user_id) on conflict do nothing;
  else
    delete from public.admins where user_id = p_user_id;
  end if;
end $$;

-- Same as before, except that admins are refused, so the last one can't vanish.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from public.admins where user_id = v_user) then raise exception 'admin_account'; end if;
  if exists (select 1 from public.holdings where user_id = v_user)
     or exists (select 1 from public.transactions where user_id = v_user) then
    raise exception 'account_has_investments';
  end if;
  for v_id in select id from public.reservations where user_id = v_user and status = 'active' loop
    perform public.cancel_reservation(v_id);
  end loop;
  delete from auth.users where id = v_user;
end $$;

-- ---------------------------------------------------------------- records

create function public.admin_add_transaction(
  p_user_id uuid, p_offering_id uuid, p_kind text, p_amount_cents bigint, p_shares integer, p_occurred_on date
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_sample boolean;
begin
  perform public.require_admin();
  if not exists (select 1 from auth.users where id = p_user_id) then raise exception 'not_found'; end if;
  if p_occurred_on > current_date + 1 then raise exception 'future_date'; end if;
  -- Locks the listing first, in the same order as reserve_shares.
  select is_sample into v_sample from public.offerings where id = p_offering_id for update;
  if not found then raise exception 'not_found'; end if;
  if v_sample then raise exception 'sample_offering'; end if;

  insert into public.transactions (user_id, offering_id, kind, amount_cents, shares, occurred_on)
  values (p_user_id, p_offering_id, p_kind, p_amount_cents,
    case when p_kind in ('purchase', 'sale') then p_shares end, p_occurred_on);
  if p_kind = 'purchase' then
    update public.reservations set status = 'completed'
    where user_id = p_user_id and offering_id = p_offering_id and status = 'active';
  end if;
  if p_kind in ('purchase', 'sale') then
    perform public.rebuild_holding(p_user_id, p_offering_id);
    perform public.refresh_taken_shares(p_offering_id);
  end if;
end $$;

create function public.admin_delete_transaction(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  t public.transactions;
begin
  perform public.require_admin();
  select * into t from public.transactions where id = p_id;
  if not found then raise exception 'not_found'; end if;
  perform 1 from public.offerings where id = t.offering_id for update;
  delete from public.transactions where id = p_id;
  if t.kind in ('purchase', 'sale') then
    perform public.rebuild_holding(t.user_id, t.offering_id);
    perform public.refresh_taken_shares(t.offering_id);
  end if;
end $$;

-- ---------------------------------------------------------------- access

revoke execute on function public.is_admin(), public.require_admin(), public.log_admin_change(),
  public.refresh_taken_shares(uuid), public.rebuild_holding(uuid, uuid),
  public.admin_list_offerings(), public.admin_save_offering(uuid, jsonb), public.admin_delete_offering(uuid),
  public.admin_list_users(), public.admin_get_user(uuid), public.admin_set_suspended(uuid, boolean),
  public.admin_set_admin(uuid, boolean),
  public.admin_add_transaction(uuid, uuid, text, bigint, integer, date),
  public.admin_delete_transaction(uuid)
from public, anon, authenticated;
grant execute on function public.is_admin(),
  public.admin_list_offerings(), public.admin_save_offering(uuid, jsonb), public.admin_delete_offering(uuid),
  public.admin_list_users(), public.admin_get_user(uuid), public.admin_set_suspended(uuid, boolean),
  public.admin_set_admin(uuid, boolean),
  public.admin_add_transaction(uuid, uuid, text, bigint, integer, date),
  public.admin_delete_transaction(uuid)
to authenticated;

-- ---------------------------------------------------------------- photos

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('offering-photos', 'offering-photos', true, 5242880, array['image/jpeg', 'image/png', 'image/webp']);

-- Anyone can view a photo by its address. Only admins can add one.
create policy "admins add offering photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'offering-photos' and (select public.is_admin()));
