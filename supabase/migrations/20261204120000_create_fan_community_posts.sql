create table public.fan_community_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('정보', '공연·티켓', '굿즈', '맛집·장소', '자유')),
  title text not null check (char_length(title) between 2 and 100),
  content text not null check (char_length(content) between 1 and 5000),
  author_nickname text not null,
  created_at timestamptz not null default now()
);

create index fan_community_posts_created_at_idx
  on public.fan_community_posts (created_at desc);

alter table public.fan_community_posts enable row level security;

create policy "Anyone can read fan community posts"
  on public.fan_community_posts for select
  to anon, authenticated
  using (true);

create policy "Members can create fan community posts as themselves"
  on public.fan_community_posts for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create or replace function public.set_fan_community_author_nickname()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  profile_nickname text;
begin
  profile_nickname := nullif(trim(auth.jwt() -> 'user_metadata' ->> 'nickname'), '');
  if profile_nickname is null or char_length(profile_nickname) not between 2 and 20 then
    raise exception 'A valid profile nickname is required to post.';
  end if;

  new.author_nickname := profile_nickname;
  return new;
end;
$$;

create trigger fan_community_posts_set_nickname
before insert on public.fan_community_posts
for each row execute function public.set_fan_community_author_nickname();

revoke all on public.fan_community_posts from anon, authenticated;
grant select (id, category, title, content, author_nickname, created_at)
  on public.fan_community_posts to anon, authenticated;
grant insert (user_id, category, title, content)
  on public.fan_community_posts to authenticated;

create or replace view public.fan_community_posts_public
with (security_invoker = true)
as
select id, category, title, content, author_nickname, created_at
from public.fan_community_posts;

revoke all on public.fan_community_posts_public from anon, authenticated;
grant select on public.fan_community_posts_public to anon, authenticated;

notify pgrst, 'reload schema';
