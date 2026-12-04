create table public.fan_marketplace_chats (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.fan_marketplace_posts(id) on delete cascade,
  buyer_id uuid not null references auth.users(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint fan_marketplace_chats_one_buyer_per_post unique (post_id, buyer_id),
  constraint fan_marketplace_chats_distinct_participants check (buyer_id <> seller_id)
);

create index fan_marketplace_chats_buyer_idx on public.fan_marketplace_chats (buyer_id, created_at desc);
create index fan_marketplace_chats_seller_idx on public.fan_marketplace_chats (seller_id, created_at desc);

create table public.fan_marketplace_chat_messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.fan_marketplace_chats(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  sender_nickname text not null,
  content text not null check (char_length(trim(content)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index fan_marketplace_chat_messages_conversation_idx
  on public.fan_marketplace_chat_messages (conversation_id, created_at);

create or replace function public.set_fan_marketplace_chat_seller()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  listing_owner uuid;
begin
  if new.buyer_id <> auth.uid() then
    raise exception 'You can only start a chat as yourself.';
  end if;

  select user_id into listing_owner
  from public.fan_marketplace_posts
  where id = new.post_id
    and listing_type = 'photocard_exchange'
    and status in ('open', 'reserved');

  if listing_owner is null then
    raise exception 'This exchange listing is no longer available.';
  end if;

  if listing_owner = new.buyer_id then
    raise exception 'You cannot start a chat on your own listing.';
  end if;

  new.seller_id := listing_owner;
  return new;
end;
$$;

create trigger fan_marketplace_chats_set_seller
before insert on public.fan_marketplace_chats
for each row execute function public.set_fan_marketplace_chat_seller();

create or replace function public.set_fan_marketplace_chat_message_sender()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  profile_nickname text;
begin
  new.sender_id := auth.uid();
  if new.sender_id is null then
    raise exception 'Sign in to send a message.';
  end if;

  select nullif(trim(raw_user_meta_data ->> 'nickname'), '') into profile_nickname
  from auth.users
  where id = new.sender_id;

  new.sender_nickname := coalesce(profile_nickname, '팬');
  return new;
end;
$$;

create trigger fan_marketplace_chat_messages_set_sender
before insert on public.fan_marketplace_chat_messages
for each row execute function public.set_fan_marketplace_chat_message_sender();

alter table public.fan_marketplace_chats enable row level security;
alter table public.fan_marketplace_chat_messages enable row level security;

create policy "Chat participants can read their conversations"
  on public.fan_marketplace_chats for select to authenticated
  using ((select auth.uid()) in (buyer_id, seller_id));

create policy "Members can start a chat as the buyer"
  on public.fan_marketplace_chats for insert to authenticated
  with check ((select auth.uid()) = buyer_id);

create policy "Chat participants can read messages"
  on public.fan_marketplace_chat_messages for select to authenticated
  using (exists (
    select 1 from public.fan_marketplace_chats c
    where c.id = conversation_id
      and (select auth.uid()) in (c.buyer_id, c.seller_id)
  ));

create policy "Chat participants can send messages"
  on public.fan_marketplace_chat_messages for insert to authenticated
  with check (
    (select auth.uid()) = sender_id
    and exists (
      select 1 from public.fan_marketplace_chats c
      where c.id = conversation_id
        and (select auth.uid()) in (c.buyer_id, c.seller_id)
    )
  );

revoke all on public.fan_marketplace_chats from anon, authenticated;
revoke all on public.fan_marketplace_chat_messages from anon, authenticated;
grant select (id, post_id, buyer_id, seller_id, created_at)
  on public.fan_marketplace_chats to authenticated;
grant insert (post_id, buyer_id)
  on public.fan_marketplace_chats to authenticated;
grant select (id, conversation_id, sender_id, sender_nickname, content, created_at)
  on public.fan_marketplace_chat_messages to authenticated;
grant insert (conversation_id, content)
  on public.fan_marketplace_chat_messages to authenticated;

revoke all on function public.set_fan_marketplace_chat_seller() from public, anon, authenticated;
revoke all on function public.set_fan_marketplace_chat_message_sender() from public, anon, authenticated;

notify pgrst, 'reload schema';
