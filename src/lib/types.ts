export type Item = { code: string; name: string; cat: string; sys: number; uom: string; phys: number; varq: number; varrm: number };
export type MvEvent = { t: string; in: number; out: number; r: string; u?: string };
export type Mv = { code: string; name: string; in: number; outPos: number; cost: number; events: MvEvent[] };
export type Sales = { pizzas: number; units: number; net: number };
export type GrnItem = { code: string; desc: string; qty: number; uom: string };
export type Grn = { no: string; storage: string; date: string; items: GrnItem[] };
export type Channels = { shopee?: number; grab?: number; panda?: number; app?: number; appOrders?: number; walkin?: number };
/** One platform's figures for one outlet and day. Money is an exact decimal string, null where the file never stated it. */
export type PlatformSlice = { records: number; amounts: Record<string, string | null>; /** Orders and net sales by hour "0" to "23", for a file that names a time of day (Grab, Shopee). */ hours?: Record<string, { records: number; netSales: string | null }>; /** FoodPanda only: the format the figures came from. A slice saved before this was kept counts as the financial document when it states a tax. */ source?: "orders" | "statement" };
export type Platforms = Partial<Record<'grab' | 'shopee' | 'apps' | 'panda', PlatformSlice>>;
export type Day = {
  ok: string;
  outlet: string;
  date: string;
  items: Item[] | null;
  counts: Record<string, { doc: string; items: Item[] }>;
  sales: Sales | null;
  mv: Record<string, Mv> | null;
  sample: boolean;
  nCounts?: number;
  openDoc?: string;
  closeDoc?: string;
  sum?: { sales: number; ideal: number; actual: number };
  grns?: Grn[];
  channels?: Channels;
  platforms?: Platforms;
  files?: string[];
  upAt?: string;
  upBy?: string;
  /** Set only on a short copy of the day (day_slim: no stock movement, no stock count). A day without it is the full day. A slim day is never saved. */
  _tier?: 'slim';
  /** Only on a short day (day_slim, see supabase/migrations/20261216013705_day_slim_flags_and_food.sql): the few numbers the Upload and Profit & loss pages need from the long part. */
  _hasMv?: boolean;
  _nItems?: number;
  _nGrns?: number;
  _food?: { ok: boolean; sales?: number; ideal?: number; actual?: number; grn: number };
};
// One checklist on one day, as the Treeams report marks it: Open, In Progress, Completed or Closed.
export type ChecklistStatus = 'O' | 'P' | 'C' | 'X';
// `days` is keyed by YYYY-MM-DD. `done` and `exp` are always worked out from it: done is the Completed days, exp every marked day.
export type ChecklistEntry = { done: number; exp: number; days?: Record<string, ChecklistStatus> };
export type Checklist = Record<string, Record<string, ChecklistEntry>>;
export type Role = 'admin' | 'user';
export type DeleteRequest = { id: string; dataset_id: string; outlet?: string; date?: string; requester_email?: string };
export type GrnCheckItem = GrnItem & { status: 'miss' | 'exact' | 'diff'; inq?: number; inuom?: string };
export type GrnCheck = { no: string; items: GrnCheckItem[]; rec: number; total: number; miss: number };
export type Store = Record<string, Day>;
export type Kind = 'sales' | 'stockcount' | 'movement' | 'grn' | 'checklist' | 'channels';
export type CloudState = 'off' | 'synced' | 'saved' | 'loading' | 'error';
export type Money =
  | { ok: false }
  | { ok: true; sales: number; ideal: number; actual: number; variance: number; actPct: number; idealPct: number; varPct: number };
export type StatusCode = 'crit' | 'warn' | 'good' | 'info';
