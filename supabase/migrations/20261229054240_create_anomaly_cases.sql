-- Run on the grn-dashboard project on 29 December 2026.
--
-- The follow-up of flagged stock counts (the Anomaly variance page): how far the check has got, what caused it and what was found.
--   anomaly_cases        one row for each count somebody followed up, as it stands now
--   anomaly_case_events  one row for each save, never changed, for the History and the Activity log
--
-- A count nobody followed up has no row. The page works out "Open" or "Before tracking" for it (TRACK_FROM in src/lib/anomaly-cases.ts),
-- so nothing has to be filled in for the days saved so far.
--
-- Any signed-in user can read both tables and save a follow-up. Saving goes through save_anomaly_case() only: it takes the person and the
-- time from the session, never from the browser, and writes the row and its history together. The app cannot change or delete history.
--
-- Additive only: `datasets` and the uploads are not touched. A follow-up stays when its day is deleted, because the log still names it.
-- To undo (this deletes every follow-up):
--   drop function public.save_anomaly_case(jsonb, text, text, text); drop table public.anomaly_case_events; drop table public.anomaly_cases;

create table if not exists public.anomaly_cases (
  id text primary key,                         -- "OUTLETKEY|item code|yyyy-mm-dd", the same as anomalyKey() in src/lib/anomaly-lines.ts
  outlet_key text not null,
  code text not null,
  date_iso date not null,                      -- the day of the count
  status text not null check (status in ('open', 'checking', 'resolved')),
  cause text check (cause in ('unit', 'typing', 'grn', 'wastage', 'loss', 'other')),
  note text not null default '' check (char_length(note) <= 500),
  about jsonb not null,                        -- the count as it was when it was followed up, so a later upload with other figures can be noticed
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users (id) on delete set null,
  updated_by_name text not null,               -- the name the app shows, kept if the account is removed
  constraint anomaly_cases_resolved_needs_cause check (status <> 'resolved' or cause is not null)
);

create table if not exists public.anomaly_case_events (
  id bigint generated always as identity primary key,
  case_id text not null references public.anomaly_cases (id) on delete cascade,
  from_status text not null check (from_status in ('open', 'checking', 'resolved')),
  status text not null check (status in ('open', 'checking', 'resolved')),
  cause text check (cause in ('unit', 'typing', 'grn', 'wastage', 'loss', 'other')),
  note text not null default '',
  saved_at timestamptz not null default now(),
  saved_by uuid references auth.users (id) on delete set null,
  saved_by_name text not null
);

create index if not exists anomaly_cases_date_idx on public.anomaly_cases (date_iso, outlet_key);
create index if not exists anomaly_cases_updated_by_idx on public.anomaly_cases (updated_by);
create index if not exists anomaly_case_events_case_idx on public.anomaly_case_events (case_id, id desc);
create index if not exists anomaly_case_events_saved_by_idx on public.anomaly_case_events (saved_by);

alter table public.anomaly_cases enable row level security;
alter table public.anomaly_case_events enable row level security;

drop policy if exists anomaly_cases_select on public.anomaly_cases;
drop policy if exists anomaly_case_events_select on public.anomaly_case_events;
create policy anomaly_cases_select on public.anomaly_cases for select to authenticated using (true);
create policy anomaly_case_events_select on public.anomaly_case_events for select to authenticated using (true);

-- Supabase gives anon and authenticated all privileges on a new table. Take them back, then allow reading only.
revoke all on public.anomaly_cases, public.anomaly_case_events from anon, authenticated;
grant select on public.anomaly_cases, public.anomaly_case_events to authenticated;

-- Saves one follow-up and adds it to the history. `p_about` is the flagged count as the page shows it (the Anomaly type). Returns the saved row.
-- It runs with the owner's rights because the app itself may not write to the tables, so it checks the session first and trusts nothing else.
create or replace function public.save_anomaly_case(p_about jsonb, p_status text, p_cause text, p_note text)
returns public.anomaly_cases
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_name text;
  v_id text;
  v_about jsonb;
  v_note text := btrim(coalesce(p_note, ''), E' \t\r\n');
  v_old public.anomaly_cases;
  v_from text := 'open';
  v_row public.anomaly_cases;
begin
  if v_user is null then
    raise exception 'Sign in to save a follow-up.' using errcode = '42501';
  end if;
  if coalesce(p_about ->> 'ok', '') = '' or coalesce(p_about ->> 'code', '') = '' or coalesce(p_about ->> 'iso', '') !~ '^\d{4}-\d{2}-\d{2}$'
     or jsonb_typeof(p_about -> 'sys') is distinct from 'number' or jsonb_typeof(p_about -> 'phys') is distinct from 'number' then
    raise exception 'The count is not complete.' using errcode = '22023';
  end if;

  -- The same name the app shows (auth-provider.tsx): the full name, else the name, else the email.
  select coalesce(nullif(u.raw_user_meta_data ->> 'full_name', ''), nullif(u.raw_user_meta_data ->> 'name', ''), u.email, 'Unknown')
    into v_name from auth.users u where u.id = v_user;
  v_name := coalesce(v_name, 'Unknown');

  v_id := (p_about ->> 'ok') || '|' || (p_about ->> 'code') || '|' || (p_about ->> 'iso');
  -- Only the fields the page uses are kept.
  select jsonb_object_agg(k, p_about -> k) into v_about
    from unnest(array['outlet', 'ok', 'item', 'code', 'uom', 'iso', 'sys', 'phys', 'varq', 'rm', 'reasons']) as k
    where p_about ? k;

  -- Two people saving the same count wait for each other, so the history has both saves in order.
  perform pg_advisory_xact_lock(hashtextextended('anomaly_case:' || v_id, 0));
  select * into v_old from public.anomaly_cases c where c.id = v_id;
  if found then
    v_from := v_old.status;
    -- A resolved count that was uploaded again with other figures is open again (liveCase() in src/lib/anomaly-cases.ts).
    if v_from = 'resolved' and (abs((v_old.about ->> 'sys')::numeric - (v_about ->> 'sys')::numeric) > 0.001
                             or abs((v_old.about ->> 'phys')::numeric - (v_about ->> 'phys')::numeric) > 0.001) then
      v_from := 'open';
    end if;
  end if;

  insert into public.anomaly_cases as c (id, outlet_key, code, date_iso, status, cause, note, about, updated_at, updated_by, updated_by_name)
  values (v_id, p_about ->> 'ok', p_about ->> 'code', (p_about ->> 'iso')::date, p_status, p_cause, v_note, v_about, clock_timestamp(), v_user, v_name)
  on conflict (id) do update set
    status = excluded.status, cause = excluded.cause, note = excluded.note, about = excluded.about,
    updated_at = excluded.updated_at, updated_by = excluded.updated_by, updated_by_name = excluded.updated_by_name
  returning c.* into v_row;

  insert into public.anomaly_case_events (case_id, from_status, status, cause, note, saved_at, saved_by, saved_by_name)
  values (v_id, v_from, p_status, p_cause, v_note, v_row.updated_at, v_user, v_name);

  return v_row;
end $$;

revoke all on function public.save_anomaly_case(jsonb, text, text, text) from public, anon;
grant execute on function public.save_anomaly_case(jsonb, text, text, text) to authenticated;

-- After running, check both tables are there and empty (the page fills them):
--   select count(*) from public.anomaly_cases;        -- 0
--   select count(*) from public.anomaly_case_events;  -- 0
