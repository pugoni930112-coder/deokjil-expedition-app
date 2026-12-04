create schema if not exists marketplace_private;
revoke all on schema marketplace_private from public, anon, authenticated;
grant usage on schema marketplace_private to authenticated;

create or replace function marketplace_private.current_user_owns_marketplace_post(target_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and exists (
      select 1
      from public.fan_marketplace_posts p
      where p.id = target_post_id
        and p.user_id = (select auth.uid())
    );
$$;

revoke all on function marketplace_private.current_user_owns_marketplace_post(uuid) from public, anon, authenticated;
grant execute on function marketplace_private.current_user_owns_marketplace_post(uuid) to authenticated;

create or replace view public.fan_marketplace_posts_member_details
with (security_invoker = true)
as
select
  id,
  listing_type,
  artist_name,
  item_name,
  desired_item,
  item_condition,
  price_krw,
  shipping_fee_krw,
  media,
  description,
  status,
  created_at,
  marketplace_private.current_user_owns_marketplace_post(id) as is_owner
from public.fan_marketplace_posts;

revoke all on public.fan_marketplace_posts_member_details from anon, authenticated;
grant select on public.fan_marketplace_posts_member_details to authenticated;

notify pgrst, 'reload schema';
