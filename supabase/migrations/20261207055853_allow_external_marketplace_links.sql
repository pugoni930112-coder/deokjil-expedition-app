alter table public.fan_marketplace_posts
  drop constraint if exists fan_marketplace_external_payment_url_official_bunjang,
  add constraint fan_marketplace_external_payment_url_https
    check (
      external_payment_url is null
      or external_payment_url ~ '^https://([A-Za-z0-9-]+\.)+[A-Za-z]{2,}(:[0-9]{1,5})?/[^[:space:]]+$'
    );

notify pgrst, 'reload schema';
