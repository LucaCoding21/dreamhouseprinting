-- ============================================================================
-- Supabase Security Advisor fixes.
--
-- 1. public._app_migrations (made by scripts/db-push.mjs to record what ran)
--    had no RLS, so the public anon key could read and rewrite it. Nothing in
--    the app reads it; db-push runs as the owner, which RLS doesn't stop.
-- 2. Trigger helpers get a fixed search_path.
-- 3. handle_new_user is a trigger, never something to call over the API.
--
-- Deliberately NOT changed: is_staff, is_staff_admin, has_perm, my_org and
-- can_see_order stay executable by anon/authenticated. The RLS policies call
-- them as the visitor, so revoking EXECUTE would break every policy, and they
-- only ever answer about the caller.
-- ============================================================================

do $$
begin
  if to_regclass('public._app_migrations') is not null then
    alter table public._app_migrations enable row level security;
    revoke all on public._app_migrations from anon, authenticated;
  end if;
end $$;

alter function public.touch_updated_at() set search_path = public;
alter function public.assign_order_number() set search_path = public;
alter function public.assign_quote_number() set search_path = public;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
