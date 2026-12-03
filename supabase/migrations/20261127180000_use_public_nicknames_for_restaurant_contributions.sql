create or replace function public.set_fan_restaurant_contribution_author_label()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  profile_nickname text;
begin
  profile_nickname := nullif(trim(auth.jwt() -> 'user_metadata' ->> 'nickname'), '');
  if profile_nickname is not null and char_length(profile_nickname) between 2 and 20 then
    new.author_label := profile_nickname;
  else
    new.author_label := '팬-' || upper(left(new.user_id::text, 4));
  end if;
  return new;
end;
$$;

drop trigger if exists fan_restaurant_contribution_author_label on public.fan_restaurant_contributions;
create trigger fan_restaurant_contribution_author_label
before insert or update of author_label on public.fan_restaurant_contributions
for each row execute function public.set_fan_restaurant_contribution_author_label();

update public.fan_restaurant_contributions c
set author_label = case
  when char_length(trim(coalesce(u.raw_user_meta_data ->> 'nickname', ''))) between 2 and 20
    then trim(u.raw_user_meta_data ->> 'nickname')
  else '팬-' || upper(left(c.user_id::text, 4))
end
from auth.users u
where u.id = c.user_id;

create or replace function public.sync_my_fan_restaurant_contribution_author_label()
returns void
language plpgsql
security definer
set search_path = public, auth
as $$
declare
  profile_nickname text;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다.';
  end if;
  profile_nickname := nullif(trim(auth.jwt() -> 'user_metadata' ->> 'nickname'), '');
  if profile_nickname is null or char_length(profile_nickname) not between 2 and 20 then
    raise exception '닉네임은 2자 이상 20자 이하로 설정해 주세요.';
  end if;
  update public.fan_restaurant_contributions
    set author_label = profile_nickname
    where user_id = auth.uid();
end;
$$;

revoke all on function public.sync_my_fan_restaurant_contribution_author_label() from public, anon, authenticated;
grant execute on function public.sync_my_fan_restaurant_contribution_author_label() to authenticated;
