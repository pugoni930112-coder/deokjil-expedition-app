grant usage on schema marketplace_private to anon, authenticated;

create or replace function marketplace_private.current_user_owns_community_post(target_post_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.fan_community_posts p
    where p.id = target_post_id and p.user_id = (select auth.uid())
  );
$$;
revoke all on function marketplace_private.current_user_owns_community_post(uuid) from public, anon, authenticated;
grant execute on function marketplace_private.current_user_owns_community_post(uuid) to anon, authenticated;

create or replace function marketplace_private.current_user_owns_fan_restaurant(target_restaurant_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.fan_restaurants r
    where r.id = target_restaurant_id and r.user_id = (select auth.uid())
  );
$$;
revoke all on function marketplace_private.current_user_owns_fan_restaurant(uuid) from public, anon, authenticated;
grant execute on function marketplace_private.current_user_owns_fan_restaurant(uuid) to anon, authenticated;

create or replace function marketplace_private.current_user_owns_restaurant_contribution(target_contribution_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.fan_restaurant_contributions c
    where c.id = target_contribution_id and c.user_id = (select auth.uid())
  );
$$;
revoke all on function marketplace_private.current_user_owns_restaurant_contribution(uuid) from public, anon, authenticated;
grant execute on function marketplace_private.current_user_owns_restaurant_contribution(uuid) to anon, authenticated;

create policy "Members can update their own fan community posts"
  on public.fan_community_posts for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Members can delete their own fan community posts"
  on public.fan_community_posts for delete to authenticated
  using ((select auth.uid()) = user_id);
grant update (category, title, content, attachments) on public.fan_community_posts to authenticated;
grant delete on public.fan_community_posts to authenticated;

create policy "Members can update their own fan restaurant contributions"
  on public.fan_restaurant_contributions for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Members can delete their own fan restaurant contributions"
  on public.fan_restaurant_contributions for delete to authenticated
  using ((select auth.uid()) = user_id);
grant update (evidence, foods, media) on public.fan_restaurant_contributions to authenticated;
grant delete on public.fan_restaurant_contributions to authenticated;

create or replace view public.fan_community_posts_public
with (security_invoker = true)
as
select id, category, title, content, author_nickname, created_at, attachments,
       marketplace_private.current_user_owns_community_post(id) as is_owner
from public.fan_community_posts;
revoke all on public.fan_community_posts_public from anon, authenticated;
grant select on public.fan_community_posts_public to anon, authenticated;

create or replace view public.fan_restaurants_public
with (security_invoker = true)
as
select id, name, address, category, description, evidence, foods, latitude, longitude, created_at,
       marketplace_private.current_user_owns_fan_restaurant(id) as is_owner
from public.fan_restaurants;
revoke all on public.fan_restaurants_public from anon, authenticated;
grant select on public.fan_restaurants_public to anon, authenticated;

create or replace view public.fan_restaurant_contributions_public
with (security_invoker = true)
as
select id, restaurant_id, author_label, evidence, foods, media, created_at,
       marketplace_private.current_user_owns_restaurant_contribution(id) as is_owner
from public.fan_restaurant_contributions;
revoke all on public.fan_restaurant_contributions_public from anon, authenticated;
grant select on public.fan_restaurant_contributions_public to anon, authenticated;

create or replace view public.expedition_records_public
with (security_invoker = false)
as
select id, category, title, subtitle, event_date, place, review, image_path,
       created_at, author_nickname, (user_id = (select auth.uid())) as is_owner
from public.expedition_records
where is_public = true;
revoke all on public.expedition_records_public from anon, authenticated;
grant select on public.expedition_records_public to anon, authenticated;

notify pgrst, 'reload schema';
