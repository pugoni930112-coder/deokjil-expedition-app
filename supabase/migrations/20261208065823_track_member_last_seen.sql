create table public.app_member_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

alter table public.app_member_activity enable row level security;
revoke all on public.app_member_activity from public, anon, authenticated;
grant select, insert, update on public.app_member_activity to service_role;

notify pgrst, 'reload schema';
