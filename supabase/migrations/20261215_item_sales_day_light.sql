-- Run on the grn-dashboard project on 14 December 2026 (after the owner's go-ahead).
--
-- item_sales_day_light: one short row for every outlet, day and platform of item_sales_day, without the items themselves: the bills, the lines, how
-- many different items and the net sales of the day. The Upload page reads it for the "Item sales" column (bills in the cell, the rest on hover), so it
-- never has to read the item objects of 14,000 days. A view that runs as the caller (security_invoker), so the policies of item_sales_day apply.
-- To undo: drop view public.item_sales_day_light;
create or replace view public.item_sales_day_light with (security_invoker = true) as
select
  d.outlet_key,
  d.date_iso,
  d.platform,
  d.bills,
  d.lines,
  (select count(*) from jsonb_object_keys(d.items))::int as n_items,
  (select coalesce(sum((e.value ->> 1)::numeric), 0) from jsonb_each(d.items) e) as net
from public.item_sales_day d;

grant select on public.item_sales_day_light to authenticated;
revoke all on public.item_sales_day_light from anon;
