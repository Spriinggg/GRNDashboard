import type { Anomaly } from "@/lib/anomaly-detect";

// The follow-up of a flagged count: how far the check has got, what caused it and what was found. It never changes the count itself.
// They are kept in Supabase (lib/anomaly-cases-db.ts), or in the browser in local-only mode (hooks/use-anomaly-cases.ts).
// It imports only a type, so it can be tested on its own (tests/anomaly-cases.test.ts).

export const CASE_STATUSES = ["open", "checking", "resolved"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export const STATUS_LABEL: Record<CaseStatus, string> = { open: "Open", checking: "Checking", resolved: "Resolved" };

/** Flagged counts from this day on need a follow-up. Older ones do not, so they are not a backlog of Open counts, but they can still be followed up. */
export const TRACK_FROM = "2027-01-01";
/** What a page shows for a count: how far its follow-up has got, or that it is from before TRACK_FROM and nobody followed it up. "before" is never saved. */
export const SHOWN_STATUSES = [...CASE_STATUSES, "before"] as const;
export type ShownStatus = (typeof SHOWN_STATUSES)[number];
export const SHOWN_LABEL: Record<ShownStatus, string> = { ...STATUS_LABEL, before: "Before tracking" };

// A fixed list, so the causes can be counted later.
export const CASE_CAUSES = ["unit", "typing", "grn", "wastage", "loss", "other"] as const;
export type CaseCause = (typeof CASE_CAUSES)[number];
export const CAUSE_LABEL: Record<CaseCause, string> = {
  unit: "Wrong unit",
  typing: "Typing mistake",
  grn: "GRN not recorded",
  wastage: "Wastage not recorded",
  loss: "Real loss",
  other: "Other",
};

export type CaseDraft = { status: CaseStatus; cause: CaseCause | null; note: string };
export type CaseEvent = CaseDraft & { at: string; by: string; from: CaseStatus };
/**
 * Newest event first. `by` is the signed-in person who saved it, not the person who counted the stock: the count files do not name one.
 * `about` is the count as it was when it was followed up, so the log can still name it when its day is not loaded or the count was corrected.
 */
export type AnomalyCase = CaseDraft & { at: string; by: string; about: Anomaly; history: CaseEvent[]; /** Worked out, not saved: the count was uploaded again with other figures after this was saved. */ changed?: boolean };

const differs = (a: number, b: number) => Math.abs(a - b) > 0.001;
/**
 * A follow-up against the count as it is now. When a file was uploaded again and the figures are different, the answer was about the old figures, so a
 * resolved one is open again. The history and the cause stay.
 */
export function liveCase(c: AnomalyCase, now: Anomaly | undefined): AnomalyCase {
  if (!now || (!differs(c.about.sys, now.sys) && !differs(c.about.phys, now.phys))) return c;
  return { ...c, changed: true, status: c.status === "resolved" ? "open" : c.status };
}

export const EMPTY_DRAFT: CaseDraft = { status: "open", cause: null, note: "" };
export const draftOf = (c: AnomalyCase | undefined): CaseDraft => (c ? { status: c.status, cause: c.cause, note: c.note } : EMPTY_DRAFT);
export const statusOfCase = (c: AnomalyCase | undefined): CaseStatus => c?.status ?? "open";
export const shownStatus = (c: AnomalyCase | undefined, iso: string): ShownStatus => c?.status ?? (iso < TRACK_FROM ? "before" : "open");

/** Why a follow-up cannot be saved, or null when it can. */
export function draftError(d: CaseDraft): string | null {
  return d.status === "resolved" && !d.cause ? "Choose a cause before you resolve it." : null;
}

export const sameDraft = (a: CaseDraft, b: CaseDraft) => a.status === b.status && a.cause === b.cause && a.note.trim() === b.note.trim();

/** The follow-up after a save, with the change added on top of its history. */
export function applyDraft(prev: AnomalyCase | undefined, about: Anomaly, draft: CaseDraft, by: string, at: string): AnomalyCase {
  const d = { ...draft, note: draft.note.trim() };
  return { ...d, by, at, about, history: [{ ...d, by, at, from: statusOfCase(prev) }, ...(prev?.history ?? [])] };
}

/** The rows of the two tables, as Supabase gives them. */
export type CaseRow = CaseDraft & { id: string; about: Anomaly; updated_at: string; updated_by_name: string };
export type CaseEventRow = CaseDraft & { id: number; case_id: string; from_status: CaseStatus; saved_at: string; saved_by_name: string };

/** The rows put together as follow-ups by anomalyKey, each with its history, newest first. */
export function casesOf(rows: CaseRow[], events: CaseEventRow[]): Record<string, AnomalyCase> {
  const history = new Map<string, CaseEvent[]>();
  for (const e of [...events].sort((a, b) => b.id - a.id)) {
    const list = history.get(e.case_id) ?? [];
    list.push({ status: e.status, cause: e.cause, note: e.note, from: e.from_status, at: e.saved_at, by: e.saved_by_name });
    history.set(e.case_id, list);
  }
  return Object.fromEntries(rows.map((r) => [r.id, { status: r.status, cause: r.cause, note: r.note, at: r.updated_at, by: r.updated_by_name, about: r.about, history: history.get(r.id) ?? [] }]));
}

/** What a save did, in words that follow the person's name: "Aina marked it as Resolved". */
export const eventVerb = (e: CaseEvent) => (e.from !== e.status ? `marked it as ${STATUS_LABEL[e.status]}` : "updated the details");

/** `note` is null when that save left the note as it was, so a history does not repeat it. */
export type LogEntry = CaseEvent & { id: string; key: string; about: Anomaly; newNote: string | null };

export function entriesOf(key: string, c: AnomalyCase | undefined): LogEntry[] {
  return (c?.history ?? []).map((e, i, all) => ({ ...e, id: `${key}#${all.length - i}`, key, about: c!.about, newNote: e.note && e.note !== all[i + 1]?.note ? e.note : null }));
}

/** Every save of every follow-up, newest first. */
export const logOf = (cases: Record<string, AnomalyCase>): LogEntry[] =>
  Object.entries(cases)
    .flatMap(([k, c]) => entriesOf(k, c))
    .sort((a, b) => b.at.localeCompare(a.at));

export type CauseRow = { cause: CaseCause; count: number; value: number; /** Where it happened most. */ topOutlet: string; topOutletCount: number; topItem: string; topItemCount: number };

const most = (names: string[]): [string, number] => [...names.reduce((m, n) => m.set(n, (m.get(n) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];

/** How often each cause was found among some followed-up counts, and what the counts were worth. Causes nobody chose are left out. */
export function causeRows(list: { cause: CaseCause | null; about: Anomaly }[]): CauseRow[] {
  return CASE_CAUSES.flatMap((cause) => {
    const of = list.filter((c) => c.cause === cause).map((c) => c.about);
    if (!of.length) return [];
    const [topOutlet, topOutletCount] = most(of.map((a) => a.outlet));
    const [topItem, topItemCount] = most(of.map((a) => a.item));
    return [{ cause, count: of.length, value: of.reduce((s, a) => s + Math.abs(a.rm), 0), topOutlet, topOutletCount, topItem, topItemCount }];
  });
}

export type GridCell = { count: number; value: number };
export type GridRow = GridCell & { ok: string; outlet: string; cells: Partial<Record<CaseCause, GridCell>> };

/** Each cause at each outlet, the outlet with the most counts first. Counts without a cause are left out. */
export function causeGrid(list: { cause: CaseCause | null; about: Anomaly }[]): GridRow[] {
  const rows = new Map<string, GridRow>();
  for (const { cause, about } of list) {
    if (!cause) continue;
    const row = rows.get(about.ok) ?? { ok: about.ok, outlet: about.outlet, count: 0, value: 0, cells: {} };
    const cell = row.cells[cause] ?? { count: 0, value: 0 };
    const v = Math.abs(about.rm);
    row.cells[cause] = { count: cell.count + 1, value: cell.value + v };
    row.count += 1;
    row.value += v;
    rows.set(about.ok, row);
  }
  return [...rows.values()].sort((a, b) => b.count - a.count || b.value - a.value);
}
