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
  created_at
from public.fan_marketplace_posts;

revoke all on public.fan_marketplace_posts_member_details from anon, authenticated;
grant select on public.fan_marketplace_posts_member_details to authenticated;

notify pgrst, 'reload schema';
