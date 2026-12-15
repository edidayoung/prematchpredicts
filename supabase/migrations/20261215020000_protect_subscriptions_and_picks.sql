-- Run this only AFTER the updated user site is live. The old site activates plans from the
-- browser, so running it early would stop payments from unlocking accounts.

begin;

-- True when the person asking has a paid plan that hasn't ended.
create or replace function public.has_active_subscription()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.user_profiles
    where id = (select auth.uid())
      and subscription_status = 'active'
      and (subscription_end_date is null or subscription_end_date > now())
  );
$$;

-- 1. Users can change their own username, but not their plan, end date or role.
revoke insert, update on public.user_profiles from anon, authenticated;
grant insert (id, username) on public.user_profiles to authenticated;
grant update (username, username_last_updated, updated_at) on public.user_profiles to authenticated;

-- 2. Only the server records payments.
revoke insert, update, delete on public.payment_transactions from anon, authenticated;

-- 3. Picks that aren't settled yet are for subscribers only. Settled picks stay public.
-- Each table gets a policy that opens it and a "restrictive" one that narrows it. They work
-- alongside whatever policies are already there, and even if row security was off before.
alter table public.daily_picks enable row level security;
drop policy if exists "Picks can be read" on public.daily_picks;
create policy "Picks can be read"
  on public.daily_picks for select to anon, authenticated
  using (true);
drop policy if exists "Unsettled picks need a subscription" on public.daily_picks;
create policy "Unsettled picks need a subscription"
  on public.daily_picks as restrictive for select to anon, authenticated
  using (status <> 'pending' or (select public.has_active_subscription()));

alter table public.ten_odds_picks enable row level security;
drop policy if exists "Picks can be read" on public.ten_odds_picks;
create policy "Picks can be read"
  on public.ten_odds_picks for select to anon, authenticated
  using (true);
drop policy if exists "Unsettled picks need a subscription" on public.ten_odds_picks;
create policy "Unsettled picks need a subscription"
  on public.ten_odds_picks as restrictive for select to anon, authenticated
  using (status <> 'pending' or (select public.has_active_subscription()));

commit;
