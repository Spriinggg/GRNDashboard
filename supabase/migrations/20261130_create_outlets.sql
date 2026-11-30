-- The list of outlets, and the names each outlet goes by in every source file.
-- Applied to the grn-dashboard Supabase project on 30 November 2026, followed by outlets_seed.sql and outlets_locations_seed.sql.
-- It is safe to run again (create if not exists); run the two seed files after it on a new project.
-- Needs public.is_admin() from supabase/auth_setup.sql.

create table if not exists public.outlets (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,                 -- the GRN name, e.g. "Ampang"
  pos_code text unique,                      -- the 3-digit code at the start of the POS outlet name, e.g. "009". Null when the outlet has no POS yet
  region text check (region in ('klang', 'north', 'south', 'east')),  -- east = Sabah and Sarawak. Null until confirmed
  state text,
  lat double precision,                      -- null until the location is found
  lng double precision,
  location_source text check (location_source in ('osm', 'google_manual', 'estimate', 'manual')),
  location_confirmed boolean not null default false,
  active boolean not null default true,      -- turn off instead of deleting when an outlet closes
  created_at timestamptz not null default now(),
  constraint outlets_lat_lng_together check ((lat is null) = (lng is null)),
  constraint outlets_lat_range check (lat is null or lat between -90 and 90),
  constraint outlets_lng_range check (lng is null or lng between -180 and 180)
);

-- One row for each name an outlet uses in a file. alias_norm is the same clean-up the app does (src/lib/calc.ts norm):
-- upper case, "US PIZZA" and "[RM]" and "(RM)" removed, then letters and digits only. A name can belong to one outlet per source.
create table if not exists public.outlet_aliases (
  id bigint generated always as identity primary key,
  outlet_id uuid not null references public.outlets (id) on delete cascade,
  source text not null check (source in ('grn', 'pos', 'foodpanda', 'app', 'grab', 'shopee')),
  alias text not null,
  alias_norm text generated always as (
    regexp_replace(regexp_replace(upper(alias), '\[RM\]|US PIZZA|\(RM\)', '', 'g'), '[^A-Z0-9]', '', 'g')
  ) stored,
  constraint outlet_aliases_source_norm_key unique (source, alias_norm),
  constraint outlet_aliases_norm_not_empty check (alias_norm <> '')
);
create index if not exists outlet_aliases_outlet_idx on public.outlet_aliases (outlet_id);

alter table public.outlets enable row level security;
alter table public.outlet_aliases enable row level security;

-- Every signed-in user can read. Only admins can add or change outlets, locations and names.
drop policy if exists outlets_select on public.outlets;
drop policy if exists outlets_insert on public.outlets;
drop policy if exists outlets_update on public.outlets;
drop policy if exists outlets_delete on public.outlets;
create policy outlets_select on public.outlets for select to authenticated using (true);
create policy outlets_insert on public.outlets for insert to authenticated with check (public.is_admin());
create policy outlets_update on public.outlets for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy outlets_delete on public.outlets for delete to authenticated using (public.is_admin());

drop policy if exists outlet_aliases_select on public.outlet_aliases;
drop policy if exists outlet_aliases_insert on public.outlet_aliases;
drop policy if exists outlet_aliases_update on public.outlet_aliases;
drop policy if exists outlet_aliases_delete on public.outlet_aliases;
create policy outlet_aliases_select on public.outlet_aliases for select to authenticated using (true);
create policy outlet_aliases_insert on public.outlet_aliases for insert to authenticated with check (public.is_admin());
create policy outlet_aliases_update on public.outlet_aliases for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy outlet_aliases_delete on public.outlet_aliases for delete to authenticated using (public.is_admin());
