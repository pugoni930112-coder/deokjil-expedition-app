alter table public.fan_community_posts
  add column attachments jsonb not null default '[]'::jsonb,
  add constraint fan_community_attachments_array
    check (jsonb_typeof(attachments) = 'array' and jsonb_array_length(attachments) <= 5);

grant select (attachments)
  on public.fan_community_posts to anon, authenticated;
grant insert (id, attachments)
  on public.fan_community_posts to authenticated;

create or replace view public.fan_community_posts_public
with (security_invoker = true)
as
select id, category, title, content, author_nickname, created_at, attachments
from public.fan_community_posts;

revoke all on public.fan_community_posts_public from anon, authenticated;
grant select on public.fan_community_posts_public to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'fan-community-attachments',
  'fan-community-attachments',
  false,
  26214400,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'video/mp4', 'video/webm', 'video/quicktime', 'application/pdf']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Anyone can view attachments on community posts"
  on storage.objects for select
  to public
  using (
    bucket_id = 'fan-community-attachments'
    and exists (
      select 1
      from public.fan_community_posts p
      cross join lateral jsonb_array_elements(p.attachments) attachment
      where attachment ->> 'path' = storage.objects.name
    )
  );

create policy "Members can upload own community attachments"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'fan-community-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Members can delete own community attachments"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'fan-community-attachments'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

grant select on storage.objects to anon;

notify pgrst, 'reload schema';
