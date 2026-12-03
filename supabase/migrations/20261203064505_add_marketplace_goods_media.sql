alter table public.fan_marketplace_posts
  add column media jsonb not null default '[]'::jsonb,
  add constraint fan_marketplace_media_array
    check (jsonb_typeof(media) = 'array' and jsonb_array_length(media) <= 5);

grant select (media)
  on public.fan_marketplace_posts to anon, authenticated;
grant insert (media)
  on public.fan_marketplace_posts to authenticated;
grant update (media)
  on public.fan_marketplace_posts to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'marketplace-goods-media',
  'marketplace-goods-media',
  true,
  26214400,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Anyone can view marketplace goods media"
  on storage.objects for select
  to public
  using (bucket_id = 'marketplace-goods-media');

create policy "Members can upload own marketplace goods media"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'marketplace-goods-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Members can delete own marketplace goods media"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'marketplace-goods-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
