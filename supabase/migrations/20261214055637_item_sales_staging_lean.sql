-- Run on the grn-dashboard project on 14 December 2026.
-- The two staging tables of the pairs (item_pairs_stage, item_bills_stage) hold rows for a few seconds: stage_item_pairs inserts them and
-- commit_item_pairs deletes them again, for every file. After one month of files (48) they had grown to 16 MB, nearly all of it index space that
-- the many inserts and deletes left behind (about 2,400 live rows, 21,000 dead). Two changes keep that small:
--   1. UNLOGGED: staging rows are never needed after a crash (a stopped upload sends its pairs again), so no write-ahead log is kept for them.
--   2. A table-level autovacuum setting so the dead rows are cleaned after about 200 of them, not after 20 percent of the table (the default
--      scale factor, which for a table that stays almost empty means "almost never").
-- Nothing else changes: same columns, same primary keys, same policies. To undo: alter table ... set logged; alter table ... reset (...);
alter table public.item_pairs_stage set unlogged;
alter table public.item_bills_stage set unlogged;
alter table public.item_pairs_stage set (autovacuum_vacuum_scale_factor = 0, autovacuum_vacuum_threshold = 200);
alter table public.item_bills_stage set (autovacuum_vacuum_scale_factor = 0, autovacuum_vacuum_threshold = 200);
