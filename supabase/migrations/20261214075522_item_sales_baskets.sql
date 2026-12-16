-- NOT YET RUN. Gate 4 of ITEM_SALES_PLAN_TECHNICAL.md: what the "What customers buy with it" card needs besides the pairs.
--
-- The old basket file also carried, for each item, how many different items a bill with it has (`i`) and the net sales of such a bill (`v`), and
-- for each month the bills, the items on a bill and the net of a bill (the "Basket trend" chart). They are sums that can only be made while a
-- file is read (a bill is gone after that), so the upload adds them with `add_basket_stats`, once for each file (`item_files.stats_done`).
-- "Items on a bill" counts menu items once each, sizes apart, add-ons and combo names left out (the pizzas inside a combo are counted), as the
-- old page said; the net of a bill is the net of its counted items. `item_baskets_page` returns everything the card reads in one call, in the
-- shape of the old item-baskets.json: {bills, months, billsByMonth, itemsPerBill, valuePerBill, items: {name: {b, i, v, p: [[partner, together, lift]]}}}.
--
-- Additive: two columns and one table, plus two functions. To undo:
--   drop function if exists public.item_baskets_page, public.add_basket_stats;
--   drop table if exists public.item_basket_month;
--   alter table public.item_bills drop column if exists size_sum, drop column if exists net_sum;
--   alter table public.item_files drop column if exists stats_done;

alter table public.item_files add column if not exists stats_done boolean not null default false;
alter table public.item_bills add column if not exists size_sum bigint not null default 0;   -- sum, over the bills with the item, of the items on the bill
alter table public.item_bills add column if not exists net_sum numeric not null default 0;   -- sum, over the bills with the item, of the net of the bill (RM)

create table if not exists public.item_basket_month (
  month date primary key,                       -- first day of the month
  bills bigint not null default 0,              -- bills with at least one counted item
  size_sum bigint not null default 0,           -- sum of the items on those bills
  net_sum numeric not null default 0            -- sum of the net of those bills (RM)
);

alter table public.item_basket_month enable row level security;
drop policy if exists item_basket_month_select on public.item_basket_month;
drop policy if exists item_basket_month_insert on public.item_basket_month;
drop policy if exists item_basket_month_update on public.item_basket_month;
drop policy if exists item_basket_month_delete on public.item_basket_month;
create policy item_basket_month_select on public.item_basket_month for select to authenticated using (true);
create policy item_basket_month_insert on public.item_basket_month for insert to authenticated with check (true);
create policy item_basket_month_update on public.item_basket_month for update to authenticated using (true) with check (true);
create policy item_basket_month_delete on public.item_basket_month for delete to authenticated using (public.is_admin());
grant select, insert, update, delete on public.item_basket_month to authenticated;
revoke all on public.item_basket_month from anon;

-- Adds the basket sums of one file. p_items is {"item": [size_sum, net_sum]}, p_months is {"2026-02-01": [bills, size_sum, net_sum]}.
-- Returns false and adds nothing when the file is unknown or its sums were already added.
create or replace function public.add_basket_stats(p_file text, p_items jsonb, p_months jsonb)
returns boolean
language plpgsql
set statement_timeout = '20s'
set search_path = ''
as $$
begin
  update public.item_files set stats_done = true where hash = p_file and not stats_done;
  if not found then
    return false;
  end if;
  insert into public.item_bills (item, bills, size_sum, net_sum)
  select e.key, 0, (e.value ->> 0)::bigint, (e.value ->> 1)::numeric from jsonb_each(coalesce(p_items, '{}'::jsonb)) e
  on conflict (item) do update set size_sum = public.item_bills.size_sum + excluded.size_sum, net_sum = public.item_bills.net_sum + excluded.net_sum;
  insert into public.item_basket_month (month, bills, size_sum, net_sum)
  select e.key::date, (e.value ->> 0)::bigint, (e.value ->> 1)::bigint, (e.value ->> 2)::numeric from jsonb_each(coalesce(p_months, '{}'::jsonb)) e
  on conflict (month) do update set bills = public.item_basket_month.bills + excluded.bills,
    size_sum = public.item_basket_month.size_sum + excluded.size_sum, net_sum = public.item_basket_month.net_sum + excluded.net_sum;
  return true;
end;
$$;

-- Everything the "What customers buy with it" card reads, in one call. Items with at least p_min_item_bills bills, for each its p_limit strongest
-- partners with at least p_min_together bills together (the rule of the old file), lift = [together / bills(A)] / [bills(B) / bills(all)].
create or replace function public.item_baskets_page(p_min_item_bills integer default 200, p_min_together integer default 30, p_limit integer default 10)
returns jsonb
language sql
stable
set statement_timeout = '20s'
set search_path = ''
as $$
  with tot as (select bills from public.item_pair_total where id = 1),
  big as (select item, bills, size_sum, net_sum from public.item_bills where bills >= p_min_item_bills),
  dir as (
    select item_a as item, item_b as partner, bills as together from public.item_pairs where bills >= p_min_together
    union all
    select item_b, item_a, bills from public.item_pairs where bills >= p_min_together
  ),
  ranked as (
    select d.item, d.partner, d.together,
           round((d.together::numeric / a.bills) / (b.bills::numeric / tot.bills), 2) as lift,
           row_number() over (partition by d.item order by d.together desc, d.partner) as rn
    from dir d
    join big a on a.item = d.item
    join big b on b.item = d.partner
    cross join tot
  ),
  mo as (select * from public.item_basket_month)
  select jsonb_build_object(
    'generated', to_char(now(), 'YYYY-MM-DD'),
    'bills', coalesce((select bills from tot), 0),
    'months', coalesce((select jsonb_agg(to_char(month, 'YYYY-MM') order by month) from mo), '[]'::jsonb),
    'billsByMonth', coalesce((select jsonb_agg(bills order by month) from mo), '[]'::jsonb),
    'itemsPerBill', coalesce((select jsonb_agg(round(size_sum::numeric / nullif(bills, 0), 3) order by month) from mo), '[]'::jsonb),
    'valuePerBill', coalesce((select jsonb_agg(round(net_sum / nullif(bills, 0), 2) order by month) from mo), '[]'::jsonb),
    'items', coalesce((
      select jsonb_object_agg(b.item, jsonb_build_object(
        'b', b.bills,
        'i', round(b.size_sum::numeric / nullif(b.bills, 0), 3),
        'v', round(b.net_sum / nullif(b.bills, 0), 2),
        'p', coalesce((select jsonb_agg(jsonb_build_array(r.partner, r.together, r.lift) order by r.rn) from ranked r where r.item = b.item and r.rn <= p_limit), '[]'::jsonb)
      )) from big b
    ), '{}'::jsonb)
  );
$$;

grant execute on function public.add_basket_stats(text, jsonb, jsonb) to authenticated;
grant execute on function public.item_baskets_page(integer, integer, integer) to authenticated;
revoke execute on function public.add_basket_stats(text, jsonb, jsonb), public.item_baskets_page(integer, integer, integer) from anon, public;

-- After running: select public.item_baskets_page();   -- items with bills; i and v stay 0 until the sums are added (the backfill or an upload).
