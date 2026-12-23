-- Keeps pages quick as listings, users and records grow.

-- Looking up everything that belongs to one listing.
create index on public.reservations (offering_id) where status = 'active';
create index on public.holdings (offering_id);
create index on public.transactions (offering_id);
create index on public.watchlist (offering_id);

-- The user list now searches and pages in the database. It used to send every
-- user to the browser, and Supabase cuts any answer off at 1,000 rows.
drop function public.admin_list_users();
create function public.admin_list_users(p_search text default '', p_limit integer default 50, p_offset integer default 0)
returns table (
  id uuid, email text, full_name text, state text, accredited text, created_at timestamptz,
  confirmed boolean, suspended boolean, is_admin boolean, invested_cents bigint, active_reservations bigint
) language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.require_admin();
  return query
    with page as (
      select u.id, u.email::text as email, p.full_name, p.state, p.accredited, u.created_at,
        u.email_confirmed_at, u.banned_until
      from auth.users u join public.profiles p on p.id = u.id
      -- Every word has to appear somewhere in the name or email.
      where not exists (
        select 1 from unnest(string_to_array(lower(trim(p_search)), ' ')) as word
        where position(word in lower(p.full_name || ' ' || coalesce(u.email, ''))) = 0)
      order by u.created_at desc, u.id
      limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)
    )
    select page.id, page.email, page.full_name, page.state, page.accredited, page.created_at,
      page.email_confirmed_at is not null,
      coalesce(page.banned_until > now(), false),
      exists (select 1 from public.admins a where a.user_id = page.id),
      coalesce((select sum(h.cost_cents) from public.holdings h where h.user_id = page.id), 0)::bigint,
      (select count(*) from public.reservations r where r.user_id = page.id and r.status = 'active')
    from page order by page.created_at desc, page.id;
end $$;
revoke execute on function public.admin_list_users(text, integer, integer) from public, anon, authenticated;
grant execute on function public.admin_list_users(text, integer, integer) to authenticated;
