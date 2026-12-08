-- shopee_invoices: one row for every fee line on a Shopee e-invoice (Commission Fee, Ads Package, Marketing Ads, SIM Card and EDC Rental Fee).
-- Filled from GRN tracker/shopee_invoices/commission_invoices.csv (read from the invoice PDFs by parse_invoices.py). Same columns as that file.
--
-- The rows are kept exactly as printed on the invoice: the store name is the raw name, every fee type is kept (the app decides which count as
-- "commission and fees"), and Manhattan stores are kept too. The unique key is invoice number + fee type, so loading the same file twice
-- changes nothing and a missing invoice can be added later.
--
-- Additive only. To undo: drop table public.shopee_invoices;

create table if not exists public.shopee_invoices (
  invoice_no text not null,                 -- MYSPFPF + invoice date + INV + 7 digits
  store text not null,                      -- the store name as printed on the invoice
  period_from date not null,                -- first day the invoice covers
  period_to date not null,                  -- last day the invoice covers
  invoice_date date not null,
  description text not null,                -- the fee type
  amount numeric(12, 2) not null,           -- before tax
  tax numeric(12, 2) not null,              -- service tax as printed (not always exactly the rate times the amount)
  total numeric(12, 2) not null,            -- amount plus tax
  tax_rate numeric(4, 1),                   -- tax divided by amount, in percent (6.0 or 8.0)
  file text,                                -- the PDF this row was read from
  primary key (invoice_no, description)
);

create index if not exists shopee_invoices_period_idx on public.shopee_invoices (period_from);
create index if not exists shopee_invoices_store_period_idx on public.shopee_invoices (store, period_from);

alter table public.shopee_invoices enable row level security;

-- Same rules as `datasets`: any signed-in user can read, add and update; only admins can delete. Anonymous users get nothing.
drop policy if exists shopee_invoices_select on public.shopee_invoices;
drop policy if exists shopee_invoices_insert on public.shopee_invoices;
drop policy if exists shopee_invoices_update on public.shopee_invoices;
drop policy if exists shopee_invoices_delete on public.shopee_invoices;
create policy shopee_invoices_select on public.shopee_invoices for select to authenticated using (true);
create policy shopee_invoices_insert on public.shopee_invoices for insert to authenticated with check (true);
create policy shopee_invoices_update on public.shopee_invoices for update to authenticated using (true) with check (true);
create policy shopee_invoices_delete on public.shopee_invoices for delete to authenticated using (public.is_admin());

grant select, insert, update, delete on public.shopee_invoices to authenticated;
