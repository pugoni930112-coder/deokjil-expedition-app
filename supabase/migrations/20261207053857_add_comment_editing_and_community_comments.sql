grant usage on schema marketplace_private to anon, authenticated;

create or replace function marketplace_private.current_user_owns_expedition_comment(target_comment_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.expedition_record_comments c
    where c.id = target_comment_id and c.user_id = (select auth.uid())
  );
$$;
revoke all on function marketplace_private.current_user_owns_expedition_comment(uuid) from public, anon, authenticated;
grant execute on function marketplace_private.current_user_owns_expedition_comment(uuid) to anon, authenticated;

create policy "Members can update their own expedition comments"
  on public.expedition_record_comments for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
grant update (content) on public.expedition_record_comments to authenticated;

create or replace view public.expedition_record_comments_public
with (security_invoker = true)
as
select id, record_id, author_nickname, content, created_at,
       marketplace_private.current_user_owns_expedition_comment(id) as is_owner
from public.expedition_record_comments;
revoke all on public.expedition_record_comments_public from anon, authenticated;
grant select on public.expedition_record_comments_public to anon, authenticated;

create table public.fan_community_post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.fan_community_posts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  author_nickname text not null,
  content text not null check (char_length(trim(content)) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index fan_community_post_comments_post_created_idx
  on public.fan_community_post_comments (post_id, created_at);
alter table public.fan_community_post_comments enable row level security;

create policy "Anyone can read comments on fan community posts"
  on public.fan_community_post_comments for select to anon, authenticated using (true);
create policy "Members can comment on fan community posts as themselves"
  on public.fan_community_post_comments for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Members can update their own fan community comments"
  on public.fan_community_post_comments for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Members can delete their own fan community comments"
  on public.fan_community_post_comments for delete to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.set_fan_community_comment_author()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  profile_nickname text;
begin
  new.user_id := (select auth.uid());
  if new.user_id is null then
    raise exception 'Sign in to comment.';
  end if;
  select nullif(trim(u.raw_user_meta_data ->> 'nickname'), '') into profile_nickname
  from auth.users u where u.id = new.user_id;
  if profile_nickname is null or char_length(profile_nickname) not between 2 and 20 then
    raise exception 'A valid profile nickname is required to comment.';
  end if;
  new.author_nickname := profile_nickname;
  return new;
end;
$$;
create trigger fan_community_post_comments_set_author
before insert on public.fan_community_post_comments
for each row execute function public.set_fan_community_comment_author();
revoke all on function public.set_fan_community_comment_author() from public, anon, authenticated;

grant select (id, post_id, author_nickname, content, created_at)
  on public.fan_community_post_comments to anon, authenticated;
grant insert (post_id, content) on public.fan_community_post_comments to authenticated;
grant update (content) on public.fan_community_post_comments to authenticated;
grant delete on public.fan_community_post_comments to authenticated;

create or replace function marketplace_private.current_user_owns_community_comment(target_comment_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.fan_community_post_comments c
    where c.id = target_comment_id and c.user_id = (select auth.uid())
  );
$$;
revoke all on function marketplace_private.current_user_owns_community_comment(uuid) from public, anon, authenticated;
grant execute on function marketplace_private.current_user_owns_community_comment(uuid) to anon, authenticated;

create or replace view public.fan_community_post_comments_public
with (security_invoker = true)
as
select id, post_id, author_nickname, content, created_at,
       marketplace_private.current_user_owns_community_comment(id) as is_owner
from public.fan_community_post_comments;
revoke all on public.fan_community_post_comments_public from anon, authenticated;
grant select on public.fan_community_post_comments_public to anon, authenticated;

notify pgrst, 'reload schema';
