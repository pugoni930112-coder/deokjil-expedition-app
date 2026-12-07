alter table public.fan_marketplace_posts
  add column external_payment_url text,
  add constraint fan_marketplace_external_payment_url_official_bunjang
    check (
      external_payment_url is null
      or external_payment_url ~ '^https://(m\.)?bunjang\.co\.kr/products/[0-9]+([/?#].*)?$'
    );

grant select (external_payment_url) on public.fan_marketplace_posts to authenticated;
grant insert (external_payment_url) on public.fan_marketplace_posts to authenticated;
grant update (external_payment_url) on public.fan_marketplace_posts to authenticated;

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
  marketplace_private.current_user_owns_marketplace_post(id) as is_owner,
  external_payment_url
from public.fan_marketplace_posts;

revoke all on public.fan_marketplace_posts_member_details from anon, authenticated;
grant select on public.fan_marketplace_posts_member_details to authenticated;

notify pgrst, 'reload schema';
