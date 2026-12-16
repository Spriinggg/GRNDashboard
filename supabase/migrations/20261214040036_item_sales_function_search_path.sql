-- Run on the grn-dashboard project on 14 December 2026.
-- The Supabase advisor flagged the 7 item sales functions for a mutable search_path (lint 0011). They only use schema-qualified names
-- (public.item_...), so an empty search_path is safe. 20261214035644_create_item_sales.sql already has this for a fresh run.
alter function public.jsonb_add_items(jsonb, jsonb) set search_path = '';
alter function public.save_item_day(text, text, text, date, text, jsonb, integer, integer, boolean) set search_path = '';
alter function public.rebuild_item_month(date) set search_path = '';
alter function public.item_sales_page(text[]) set search_path = '';
alter function public.stage_item_pairs(text, integer, jsonb, jsonb) set search_path = '';
alter function public.commit_item_pairs(text, integer) set search_path = '';
alter function public.item_partners(text, integer, integer, integer) set search_path = '';
