-- App-wide settings as key/value rows. First use: the maintenance switch, so an admin can hold staff out
-- of the app while the system is being fixed. Everyone signed in may read a setting; only admins may change
-- one (public.is_admin() from auth_setup.sql).

create table if not exists public.app_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.app_settings enable row level security;

drop policy if exists app_settings_select on public.app_settings;
drop policy if exists app_settings_write on public.app_settings;
create policy app_settings_select on public.app_settings for select to authenticated using (true);
create policy app_settings_write on public.app_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

insert into public.app_settings (key, value) values ('maintenance', '{"on": false}'::jsonb) on conflict (key) do nothing;
