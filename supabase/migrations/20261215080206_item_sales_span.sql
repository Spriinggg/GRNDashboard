-- NOT YET RUN. Review it, then it is applied once to the Supabase project grn-dashboard.
--
-- For the Item sales card on the Dashboard (see src/app/page.tsx). The Dashboard works on the dates the user picks (it opens on "Today") and on the outlet,
-- region and search filters. item_sales_page only returns whole months for the whole chain, so it cannot follow either. The day table
-- (item_sales_day: one row for each outlet, day and platform, with {item: [units, net]}) can.
--
-- This adds one READ-ONLY function: for a range of dates (and optionally some outlets and platforms) it returns the totals and the items with the most net sales.
--   * Nothing is created except the function. No table, no data is read into or changed anywhere.
--   * It runs with the caller's rights (not SECURITY DEFINER), so the row level security of item_sales_day applies as for any other read.
--   * It has a fixed search_path and a 20 second limit, like item_sales_page. A whole year takes about 2.5 seconds, a month about 0.25 seconds.
--   * EXECUTE is revoked from everyone and given back to signed-in users only (anon cannot call it).
--
-- Result (jsonb): { units, net, bills, outlets, items: [ { name, u, n } ... ] }
--   units, net, bills: totals over every item in the range (net can include refunds, as item_sales_page does)
--   outlets: how many outlets have rows in the range
--   items: the p_limit items with the most net sales (net above 0), largest first
-- A range with no rows gives zeros and an empty list. Called with p_outlets = null it covers every outlet; with an empty array it covers none.
--
-- To undo (nothing else depends on it until the app is switched over):
--   drop function if exists public.item_sales_span(date, date, text[], text[], integer);

create or replace function public.item_sales_span(
  p_from date,
  p_to date,
  p_outlets text[] default null,
  p_platforms text[] default array['pos'],
  p_limit integer default 5
)
returns jsonb
language sql
stable
set statement_timeout to '20s'
set search_path to ''
as $$
  with d as (
    select outlet_key, bills, items
    from public.item_sales_day
    where date_iso between p_from and p_to
      and (p_outlets is null or outlet_key = any (p_outlets))
      and (p_platforms is null or platform = any (p_platforms))
  ),
  lines as (
    select e.key as item, (e.value ->> 0)::numeric as u, (e.value ->> 1)::numeric as n
    from d, jsonb_each(case when jsonb_typeof(d.items) = 'object' then d.items else '{}'::jsonb end) e
  ),
  per_item as (
    select item, sum(u) as u, sum(n) as n from lines group by item
  ),
  top as (
    select item, u, n from per_item where n > 0 order by n desc, item limit greatest(p_limit, 0)
  )
  select jsonb_build_object(
    'units',   coalesce((select sum(u) from per_item), 0),
    'net',     coalesce((select sum(n) from per_item), 0),
    'bills',   coalesce((select sum(bills) from d), 0),
    'outlets', (select count(distinct outlet_key) from d),
    'items',   coalesce((select jsonb_agg(jsonb_build_object('name', item, 'u', u, 'n', n) order by n desc, item) from top), '[]'::jsonb)
  );
$$;

revoke all on function public.item_sales_span(date, date, text[], text[], integer) from public, anon;
grant execute on function public.item_sales_span(date, date, text[], text[], integer) to authenticated;

-- After running, check: (1) one month against the monthly function, they must agree to the cent (Nov 2026, POS):
--   select (public.item_sales_span('2026-11-01', '2026-11-30') ->> 'net')::numeric a,
--          (select sum((i -> 'n' ->> 10)::numeric) from jsonb_array_elements(public.item_sales_page(array['pos']) -> 'items') i) b;
-- (2) a day with no data gives zeros: select public.item_sales_span('2026-12-15', '2026-12-15');
-- (3) anon cannot call it: select has_function_privilege('anon', 'public.item_sales_span(date,date,text[],text[],integer)', 'execute');   -- false
