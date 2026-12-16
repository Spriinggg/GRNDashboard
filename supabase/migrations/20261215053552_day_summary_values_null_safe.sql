-- APPLIED 15 Dec 2026 to the Supabase project grn-dashboard as day_summary_values_null_safe (version 20261215053552), right after day_summary_trigger.
-- The first version of day_summary_values() gave has_ded = null for a day without a sales object (jsonb_typeof of a missing key is null). This is the function as applied.
-- To undo: restore the previous body from 20261215053513_day_summary_trigger.sql and run rebuild_day_summary for every month.

create or replace function public.day_summary_values(p_data jsonb)
returns table (counted boolean, n_counts integer, has_grn boolean, has_ded boolean, variance numeric, sample boolean)
language sql
stable
set search_path = public
as $$
  with mv as (
    select m.value as item
    from jsonb_each(case when jsonb_typeof(p_data -> 'mv') = 'object' then p_data -> 'mv' else '{}'::jsonb end) m
  )
  select
    coalesce((p_data ->> 'nCounts')::numeric, 0) <> 0,
    coalesce((p_data ->> 'nCounts')::numeric, 0)::integer,
    exists (
      select 1
      from mv, jsonb_array_elements(case when jsonb_typeof(mv.item -> 'events') = 'array' then mv.item -> 'events' else '[]'::jsonb end) e
      where e ->> 'r' ~* 'GRN'
    ),
    exists (select 1 from mv where (mv.item ->> 'outPos')::numeric > 0) or coalesce(jsonb_typeof(p_data -> 'sales') = 'object', false),
    coalesce((
      select sum((i ->> 'varrm')::numeric)
      from jsonb_array_elements(case when jsonb_typeof(p_data -> 'items') = 'array' then p_data -> 'items' else '[]'::jsonb end) i
    ), 0),
    coalesce((p_data ->> 'sample')::boolean, false)
$$;
