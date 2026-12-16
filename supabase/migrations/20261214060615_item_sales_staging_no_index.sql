-- Run on the grn-dashboard project on 14 December 2026, after 20261214055637_item_sales_staging_lean.sql.
-- That file (unlogged + autovacuum setting) did not stop the growth: after 54 more files the two staging tables were 25 MB again, nearly all of it
-- the primary-key indexes. Every file inserts its pairs in random order and deletes them again; the index pages split and are never given back,
-- whatever autovacuum does. The staging tables are tiny (a few thousand rows that live for a few seconds), so they do not need an index at all:
-- stage_item_pairs deletes a chunk and inserts it again (no duplicates are possible), commit_item_pairs reads one file with a group by.
-- Without a key, the dead rows are plain heap space that autovacuum gives back to the table for the next file.
-- Nothing else changes (columns, policies, grants, functions). To undo: add the primary keys back.
alter table public.item_pairs_stage drop constraint if exists item_pairs_stage_pkey;
alter table public.item_bills_stage drop constraint if exists item_bills_stage_pkey;
truncate table public.item_pairs_stage, public.item_bills_stage;
