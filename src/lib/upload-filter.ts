// Filters and search for the "Data for each day" table on the Upload page: one filter for each column, and a search box that looks
// in every column. It imports nothing, so it can be tested on its own (tests/upload-filter.test.ts).

/** What a column filter can ask of a file column: any, loaded, or missing. */
export type Tri = "all" | "yes" | "no";
/** The "Uploaded by" choice for a day whose uploader was not recorded. */
export const NO_UPLOADER = "__none__";

/** The text of one table row, as the person sees it. */
export type UploadRow = {
  outlet: string;
  date: string; // as written in the files, 26/11/2026
  dateText: string; // as shown, 26 Nov 2026
  sales: boolean; // POS sales loaded
  chLabels: string[]; // names of the delivery channels the day has, e.g. Grab
  count: boolean;
  movement: boolean;
  grn: boolean;
  items: number;
  by: string; // uploaded by, "" when not recorded
  atText: string; // when it was uploaded, as shown
  files: string[]; // the files that made the day
};

export type ColumnFilters = { outlet: string; by: string; sales: Tri; count: Tri; movement: Tri; grn: Tri };
/** `outlet` and `by` are "" for any. */
export const NO_COLUMN_FILTERS: ColumnFilters = { outlet: "", by: "", sales: "all", count: "all", movement: "all", grn: "all" };

const triOk = (v: boolean, t: Tri) => t === "all" || (t === "yes" ? v : !v);

export function matchesColumns(r: UploadRow, f: ColumnFilters): boolean {
  return (
    (f.outlet === "" || r.outlet === f.outlet) &&
    (f.by === "" || (f.by === NO_UPLOADER ? r.by === "" : r.by === f.by)) &&
    triOk(r.sales, f.sales) &&
    triOk(r.count, f.count) &&
    triOk(r.movement, f.movement) &&
    triOk(r.grn, f.grn)
  );
}

/** Everything the table shows for a row, as one lower-case line, with the words "loaded" and "missing" for the file columns. */
export function searchText(r: UploadRow): string {
  const state = (name: string, v: boolean) => `${name} ${v ? "loaded" : "missing"}`;
  return [
    r.outlet,
    r.date,
    r.dateText,
    state("pos", r.sales),
    state("stock count", r.count),
    state("movement", r.movement),
    state("grn", r.grn),
    ...r.chLabels,
    r.chLabels.length ? "" : "no channel",
    String(r.items),
    r.by,
    r.atText,
    ...r.files,
  ]
    .join(" ")
    .toLowerCase();
}

// "movement missing" or "pos loaded" is one question about one column, so it is looked for as a phrase and not as two loose words.
const STATE_PHRASE = /\b(pos|stock count|count|movement|grn)\s+(loaded|missing)\b/g;

// A date typed as "25 nov" is one thing to look for, so the 25 is not matched against the number of items.
const DATE_PHRASE = /\b\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(\s+\d{4})?\b/g;

/** Every word typed has to be found somewhere in the row, in any order. A column name followed by loaded or missing is looked for as a phrase. */
export function matchesSearch(r: UploadRow, q: string): boolean {
  let rest = q.toLowerCase();
  const phrases: string[] = [];
  rest = rest.replace(STATE_PHRASE, (_m, col: string, st: string) => {
    phrases.push(`${col === "count" ? "stock count" : col} ${st}`);
    return " ";
  });
  // A date matches by its day and month, whether the row writes the month short ("nov") or the search spells it out ("november").
  rest = rest.replace(DATE_PHRASE, (m: string) => {
    const [d, mon] = m.split(/\s+/);
    phrases.push(`${d} ${mon.slice(0, 3)}`);
    return " ";
  });
  const words = rest.split(/\s+/).filter(Boolean);
  if (!words.length && !phrases.length) return true;
  const hay = searchText(r);
  return phrases.every((p) => hay.includes(p)) && words.every((w) => hay.includes(w));
}

/** The different values of a column with how many rows have each, sorted, leaving out blanks. */
export function distinct<T>(rows: T[], pick: (r: T) => string): { value: string; count: number }[] {
  const m = new Map<string, number>();
  for (const r of rows) {
    const v = pick(r);
    if (v) m.set(v, (m.get(v) ?? 0) + 1);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([value, count]) => ({ value, count }));
}
