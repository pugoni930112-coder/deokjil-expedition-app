alter table public.fan_marketplace_posts
  add column shipping_fee_krw integer,
  add constraint fan_marketplace_shipping_fee_nonnegative
    check (shipping_fee_krw is null or shipping_fee_krw >= 0);

grant select (shipping_fee_krw)
  on public.fan_marketplace_posts to authenticated;
grant insert (shipping_fee_krw)
  on public.fan_marketplace_posts to authenticated;
grant update (shipping_fee_krw)
  on public.fan_marketplace_posts to authenticated;
