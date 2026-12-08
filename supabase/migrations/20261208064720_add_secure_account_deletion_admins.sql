create table public.app_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.app_admins enable row level security;
revoke all on public.app_admins from public, anon, authenticated;
grant select, insert, delete on public.app_admins to service_role;

insert into public.app_admins (user_id)
values ('8d37baab-f96a-4471-bc6a-6ede732ec245')
on conflict (user_id) do nothing;

notify pgrst, 'reload schema';
