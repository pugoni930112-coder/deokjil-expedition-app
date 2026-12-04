alter table public.expedition_records
  add column author_nickname text not null default '팬',
  add column is_public boolean not null default true;

update public.expedition_records r
set author_nickname = coalesce(nullif(trim(u.raw_user_meta_data ->> 'nickname'), ''), '팬')
from auth.users u
where u.id = r.user_id;

create or replace function public.set_expedition_record_author()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_nickname text;
begin
  select nullif(trim(raw_user_meta_data ->> 'nickname'), '') into profile_nickname
  from auth.users
  where id = auth.uid();
  new.author_nickname := coalesce(profile_nickname, '팬');
  new.is_public := true;
  return new;
end;
$$;

create trigger expedition_records_set_author
before insert on public.expedition_records
for each row execute function public.set_expedition_record_author();

create policy "Anyone can read public expedition records"
  on public.expedition_records for select to anon, authenticated
  using (is_public or (select auth.uid()) = user_id);

grant select (id, image_path, is_public)
  on public.expedition_records to anon;

create or replace view public.expedition_records_public
with (security_invoker = false)
as
select id, category, title, subtitle, event_date, place, review, image_path,
       created_at, author_nickname
from public.expedition_records
where is_public = true;

revoke all on public.expedition_records_public from anon, authenticated;
grant select on public.expedition_records_public to anon, authenticated;

create table public.expedition_record_likes (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.expedition_records(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint expedition_record_likes_unique_user unique (record_id, user_id)
);

create table public.expedition_record_comments (
  id uuid primary key default gen_random_uuid(),
  record_id uuid not null references public.expedition_records(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  author_nickname text not null,
  content text not null check (char_length(trim(content)) between 1 and 1000),
  created_at timestamptz not null default now()
);

create index expedition_record_likes_record_idx on public.expedition_record_likes (record_id);
create index expedition_record_comments_record_created_idx on public.expedition_record_comments (record_id, created_at);

alter table public.expedition_record_likes enable row level security;
alter table public.expedition_record_comments enable row level security;

create policy "Members can read their own expedition likes"
  on public.expedition_record_likes for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Members can like public expedition records"
  on public.expedition_record_likes for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (
    select 1 from public.expedition_records r where r.id = record_id and r.is_public
  ));
create policy "Members can remove their own expedition likes"
  on public.expedition_record_likes for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Anyone can read comments on public expedition records"
  on public.expedition_record_comments for select to anon, authenticated
  using (exists (
    select 1 from public.expedition_records r where r.id = record_id and r.is_public
  ));
create policy "Members can comment on public expedition records"
  on public.expedition_record_comments for insert to authenticated
  with check ((select auth.uid()) = user_id and exists (
    select 1 from public.expedition_records r where r.id = record_id and r.is_public
  ));
create policy "Members can delete their own expedition comments"
  on public.expedition_record_comments for delete to authenticated
  using ((select auth.uid()) = user_id);

create or replace function public.set_expedition_record_comment_author()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_nickname text;
begin
  new.user_id := auth.uid();
  if new.user_id is null then
    raise exception 'Sign in to comment.';
  end if;
  select nullif(trim(raw_user_meta_data ->> 'nickname'), '') into profile_nickname
  from auth.users where id = new.user_id;
  new.author_nickname := coalesce(profile_nickname, '팬');
  return new;
end;
$$;

create trigger expedition_record_comments_set_author
before insert on public.expedition_record_comments
for each row execute function public.set_expedition_record_comment_author();

create or replace view public.expedition_record_engagement_counts
with (security_invoker = false)
as
select r.id as record_id,
       (select count(*)::integer from public.expedition_record_likes l where l.record_id = r.id) as like_count,
       (select count(*)::integer from public.expedition_record_comments c where c.record_id = r.id) as comment_count
from public.expedition_records r
where r.is_public = true;

revoke all on public.expedition_record_likes from anon, authenticated;
revoke all on public.expedition_record_comments from anon, authenticated;
grant select (record_id, user_id) on public.expedition_record_likes to authenticated;
grant insert (record_id, user_id) on public.expedition_record_likes to authenticated;
grant delete on public.expedition_record_likes to authenticated;
grant select (id, record_id, author_nickname, content, created_at)
  on public.expedition_record_comments to anon, authenticated;
grant insert (record_id, user_id, content)
  on public.expedition_record_comments to authenticated;
grant delete on public.expedition_record_comments to authenticated;
grant select on public.expedition_record_engagement_counts to anon, authenticated;

create policy "Anyone can read media attached to public expedition records"
  on storage.objects for select to anon, authenticated
  using (
    bucket_id = 'expedition-record-photos'
    and exists (
      select 1 from public.expedition_records r
      where r.image_path = storage.objects.name and r.is_public = true
    )
  );

grant select on storage.objects to anon;

revoke all on function public.set_expedition_record_author() from public, anon, authenticated;
revoke all on function public.set_expedition_record_comment_author() from public, anon, authenticated;

notify pgrst, 'reload schema';
