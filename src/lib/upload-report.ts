// What happened to each file of an upload, put together for the result dialog, plus how far along the upload is for the ring.
// It imports nothing, so it can be tested on its own (tests/upload-report.test.ts).

export type Item = { name: string; detail: string };
export type FileRead = { name: string; kind: string; days: number };
export type FileRow = { name: string; kind: string; days: number; status: "added" | "warning" | "failed"; detail: string };
export type Report = {
  rows: FileRow[];
  /** Notes about the whole upload (for example counts flagged as likely mistakes), not about one file. */
  extra: Item[];
  counts: { added: number; warning: number; failed: number };
  allFailed: boolean;
  /** True when something is not plainly added, so the dialog is worth showing. */
  needsLook: boolean;
};

/** `files` in the order they were chosen. `failed` are files that could not be read, `notes` are things worth a look in files that were added. */
export function buildReport(files: FileRead[], failed: Item[], notes: Item[]): Report {
  const failedBy = new Map<string, string[]>();
  for (const f of failed) failedBy.set(f.name, [...(failedBy.get(f.name) ?? []), f.detail]);
  const noteBy = new Map<string, string[]>();
  const names = new Set(files.map((f) => f.name));
  const extra: Item[] = [];
  for (const n of notes) {
    if (names.has(n.name)) noteBy.set(n.name, [...(noteBy.get(n.name) ?? []), n.detail]);
    else extra.push(n);
  }
  const rows: FileRow[] = files.map((f) => {
    const bad = failedBy.get(f.name);
    if (bad) return { ...f, days: 0, status: "failed", detail: bad.join(" ") };
    const note = noteBy.get(f.name);
    return note ? { ...f, status: "warning", detail: note.join(" ") } : { ...f, status: "added", detail: "" };
  });
  const count = (s: FileRow["status"]) => rows.filter((r) => r.status === s).length;
  const counts = { added: count("added"), warning: count("warning"), failed: count("failed") };
  return { rows, extra, counts, allFailed: rows.length > 0 && counts.failed === rows.length, needsLook: counts.warning + counts.failed > 0 || extra.length > 0 };
}

/** How far the upload is, 0 to 1, or null when there is nothing to measure yet. */
export function uploadFraction(p: { stage: "reading" | "saving"; done: number; total: number }): number | null {
  if (p.total <= 0) return null;
  return Math.min(1, Math.max(0, p.done / p.total));
}
