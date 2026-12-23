-- EquiFi investor portal: tables, access rules and functions.
-- Every table has row level security on. Investors can read only their own
-- records, and shares change hands only through the functions at the bottom.

-- ---------------------------------------------------------------- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  phone text not null default '' check (char_length(phone) <= 30),
  state text not null default '' check (state = '' or state ~ '^[A-Z]{2}$'),
  -- Self-reported only. This is not a verification of accredited status.
  accredited text not null default 'unknown' check (accredited in ('unknown', 'yes', 'no')),
  goal text not null default '' check (goal in ('', 'income', 'growth', 'both')),
  notify_offerings boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.offerings (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 120),
  location text not null default '',
  kind text not null check (kind in ('equity', 'debt')),
  property_type text not null default '',
  summary text not null default '',
  description text not null default '',
  image_url text,
  share_price_cents bigint not null check (share_price_cents > 0),
  total_shares integer not null check (total_shares > 0),
  reserved_shares integer not null default 0 check (reserved_shares >= 0),
  min_shares integer not null default 1 check (min_shares > 0),
  target_yield_bps integer check (target_yield_bps >= 0),
  term_months integer check (term_months > 0),
  status text not null default 'draft' check (status in ('draft', 'coming_soon', 'open', 'closed')),
  -- Example listings are labelled in the app and can never be reserved.
  is_sample boolean not null default false,
  created_at timestamptz not null default now(),
  check (reserved_shares <= total_shares),
  check (min_shares <= total_shares)
);

create table public.watchlist (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  offering_id uuid not null references public.offerings (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, offering_id)
);

-- A reservation is a non-binding indication of interest. No money moves.
create table public.reservations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  offering_id uuid not null references public.offerings (id),
  shares integer not null check (shares > 0),
  share_price_cents bigint not null,
  status text not null default 'active' check (status in ('active', 'cancelled')),
  created_at timestamptz not null default now(),
  cancelled_at timestamptz
);
create index on public.reservations (user_id, created_at desc);
create unique index one_active_reservation_per_offering
  on public.reservations (user_id, offering_id) where status = 'active';

-- Holdings and transactions are written by EquiFi only (dashboard or secret key).
-- They do not cascade: an account with holdings cannot be deleted by accident.
create table public.holdings (
  user_id uuid not null references auth.users (id),
  offering_id uuid not null references public.offerings (id),
  shares integer not null check (shares > 0),
  cost_cents bigint not null check (cost_cents >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, offering_id)
);

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id),
  offering_id uuid references public.offerings (id),
  kind text not null check (kind in ('purchase', 'distribution', 'sale', 'fee')),
  amount_cents bigint not null check (amount_cents >= 0),
  occurred_on date not null default current_date,
  created_at timestamptz not null default now()
);
create index on public.transactions (user_id, occurred_on desc);

-- ---------------------------------------------------------------- access

alter table public.profiles enable row level security;
alter table public.offerings enable row level security;
alter table public.watchlist enable row level security;
alter table public.reservations enable row level security;
alter table public.holdings enable row level security;
alter table public.transactions enable row level security;

revoke all on public.profiles, public.offerings, public.watchlist,
  public.reservations, public.holdings, public.transactions from anon, authenticated;

grant select on public.profiles, public.offerings, public.watchlist,
  public.reservations, public.holdings, public.transactions to authenticated;
grant update (full_name, phone, state, accredited, goal, notify_offerings)
  on public.profiles to authenticated;
grant insert (offering_id), delete on public.watchlist to authenticated;

create policy "read own profile" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "update own profile" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "signed-in investors read published offerings" on public.offerings
  for select to authenticated using (status <> 'draft');

create policy "read own watchlist" on public.watchlist
  for select to authenticated using (user_id = (select auth.uid()));
create policy "add to own watchlist" on public.watchlist
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "remove from own watchlist" on public.watchlist
  for delete to authenticated using (user_id = (select auth.uid()));

create policy "read own reservations" on public.reservations
  for select to authenticated using (user_id = (select auth.uid()));
create policy "read own holdings" on public.holdings
  for select to authenticated using (user_id = (select auth.uid()));
create policy "read own transactions" on public.transactions
  for select to authenticated using (user_id = (select auth.uid()));

-- ---------------------------------------------------------------- functions

create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_updated before update on public.profiles
  for each row execute function public.touch_updated_at();

-- Give every new account a profile.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Errors raised below use fixed codes that the app turns into messages.
create function public.reserve_shares(p_offering_id uuid, p_shares integer)
returns public.reservations
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_offering public.offerings;
  v_result public.reservations;
begin
  if v_user is null then raise exception 'not_signed_in'; end if;

  -- The row lock stops two investors from taking the same last shares.
  select * into v_offering from public.offerings where id = p_offering_id for update;
  if not found or v_offering.status <> 'open' then raise exception 'offering_not_open'; end if;
  if v_offering.is_sample then raise exception 'sample_offering'; end if;
  if p_shares is null or p_shares < v_offering.min_shares then raise exception 'below_minimum'; end if;
  if p_shares > v_offering.total_shares - v_offering.reserved_shares then
    raise exception 'not_enough_shares';
  end if;
  if exists (select 1 from public.reservations
             where user_id = v_user and offering_id = p_offering_id and status = 'active') then
    raise exception 'already_reserved';
  end if;

  update public.offerings set reserved_shares = reserved_shares + p_shares where id = p_offering_id;
  insert into public.reservations (user_id, offering_id, shares, share_price_cents)
  values (v_user, p_offering_id, p_shares, v_offering.share_price_cents)
  returning * into v_result;
  return v_result;
end $$;

create function public.cancel_reservation(p_reservation_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.reservations;
begin
  update public.reservations set status = 'cancelled', cancelled_at = now()
  where id = p_reservation_id and user_id = auth.uid() and status = 'active'
  returning * into v_row;
  if not found then raise exception 'reservation_not_found'; end if;
  update public.offerings set reserved_shares = greatest(0, reserved_shares - v_row.shares)
  where id = v_row.offering_id;
end $$;

-- App stores require account deletion inside the app. Accounts with
-- investment records are refused, because those records must be kept.
create function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_id uuid;
begin
  if v_user is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from public.holdings where user_id = v_user)
     or exists (select 1 from public.transactions where user_id = v_user) then
    raise exception 'account_has_investments';
  end if;
  for v_id in select id from public.reservations where user_id = v_user and status = 'active' loop
    perform public.cancel_reservation(v_id);
  end loop;
  delete from auth.users where id = v_user;
end $$;

revoke execute on function public.touch_updated_at(), public.handle_new_user(),
  public.reserve_shares(uuid, integer), public.cancel_reservation(uuid),
  public.delete_my_account() from public, anon, authenticated;
grant execute on function public.reserve_shares(uuid, integer),
  public.cancel_reservation(uuid), public.delete_my_account() to authenticated;
