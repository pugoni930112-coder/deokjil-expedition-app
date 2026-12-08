create table public.fan_marketplace_chat_reads (
  conversation_id uuid not null references public.fan_marketplace_chats(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);

alter table public.fan_marketplace_chat_reads enable row level security;

create policy "Members can read their own marketplace chat read state"
  on public.fan_marketplace_chat_reads for select to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.fan_marketplace_chats c
      where c.id = conversation_id and (select auth.uid()) in (c.buyer_id, c.seller_id)
    )
  );
create policy "Members can create their own marketplace chat read state"
  on public.fan_marketplace_chat_reads for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.fan_marketplace_chats c
      where c.id = conversation_id and (select auth.uid()) in (c.buyer_id, c.seller_id)
    )
  );
create policy "Members can update their own marketplace chat read state"
  on public.fan_marketplace_chat_reads for update to authenticated
  using (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.fan_marketplace_chats c
      where c.id = conversation_id and (select auth.uid()) in (c.buyer_id, c.seller_id)
    )
  )
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.fan_marketplace_chats c
      where c.id = conversation_id and (select auth.uid()) in (c.buyer_id, c.seller_id)
    )
  );

revoke all on public.fan_marketplace_chat_reads from anon, authenticated;
grant select (conversation_id, user_id, last_read_at)
  on public.fan_marketplace_chat_reads to authenticated;
grant insert (conversation_id, user_id, last_read_at)
  on public.fan_marketplace_chat_reads to authenticated;
grant update (last_read_at)
  on public.fan_marketplace_chat_reads to authenticated;

-- Start existing threads as read so the initial rollout does not produce false unread alerts.
insert into public.fan_marketplace_chat_reads (conversation_id, user_id, last_read_at)
select id, buyer_id, now() from public.fan_marketplace_chats
union all
select id, seller_id, now() from public.fan_marketplace_chats
on conflict (conversation_id, user_id) do nothing;

notify pgrst, 'reload schema';
