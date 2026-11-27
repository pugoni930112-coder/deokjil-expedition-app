create table public.fan_restaurant_contributions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.fan_restaurants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  author_label text not null default '팬',
  evidence text not null default '' check (char_length(evidence) <= 1200),
  foods text not null default '' check (char_length(foods) <= 500),
  media jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint fan_restaurant_contributions_media_array
    check (case when jsonb_typeof(media) = 'array' then jsonb_array_length(media) <= 4 else false end),
  constraint fan_restaurant_contributions_has_evidence
    check (nullif(trim(evidence), '') is not null or media <> '[]'::jsonb)
);

create index fan_restaurant_contributions_restaurant_created_idx
  on public.fan_restaurant_contributions (restaurant_id, created_at desc);

create or replace function public.set_fan_restaurant_contribution_author_label()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.author_label := '팬-' || upper(left(new.user_id::text, 4));
  return new;
end;
$$;

create trigger fan_restaurant_contribution_author_label
before insert on public.fan_restaurant_contributions
for each row execute function public.set_fan_restaurant_contribution_author_label();

insert into public.fan_restaurant_contributions
  (restaurant_id, user_id, evidence, foods, media, created_at)
select id,
       user_id,
       coalesce(nullif(trim(evidence), ''), nullif(trim(description), ''), '기존 등록 내용'),
       coalesce(foods, ''),
       '[]'::jsonb,
       created_at
from public.fan_restaurants;

alter table public.fan_restaurant_contributions enable row level security;

create policy "Anyone can view fan restaurant contributions"
  on public.fan_restaurant_contributions for select
  to anon, authenticated
  using (true);

create policy "Members can add fan restaurant contributions"
  on public.fan_restaurant_contributions for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

revoke all on public.fan_restaurant_contributions from anon, authenticated;
grant select (id, restaurant_id, author_label, evidence, foods, media, created_at)
  on public.fan_restaurant_contributions to anon, authenticated;
grant insert (restaurant_id, user_id, evidence, foods, media)
  on public.fan_restaurant_contributions to authenticated;
revoke all on function public.set_fan_restaurant_contribution_author_label() from public, anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'fan-restaurant-evidence',
  'fan-restaurant-evidence',
  true,
  26214400,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do update
set public = excluded.public,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "Anyone can view fan restaurant evidence"
  on storage.objects for select
  to public
  using (bucket_id = 'fan-restaurant-evidence');

create policy "Members can upload own restaurant evidence"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'fan-restaurant-evidence'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Members can delete own restaurant evidence"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'fan-restaurant-evidence'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
