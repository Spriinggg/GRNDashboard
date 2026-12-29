import { test } from "node:test";
import assert from "node:assert/strict";
import { applyDraft, casesOf, causeGrid, causeRows, draftError, draftOf, entriesOf, eventVerb, liveCase, logOf, sameDraft, shownStatus, statusOfCase } from "../src/lib/anomaly-cases.ts";

const about = { outlet: "Ampang", ok: "AMPANG", item: "Cheese", code: "C1", uom: "KG", iso: "2026-12-20", sys: 100, phys: 1, varq: -99, rm: -3000, reasons: ["large" as const] };

test("a count nobody touched is open", () => {
  assert.equal(statusOfCase(undefined), "open");
  assert.deepEqual(draftOf(undefined), { status: "open", cause: null, note: "" });
  assert.deepEqual(entriesOf("k", undefined), []);
});

test("counts before 1 January 2027 are not Open until somebody follows them up", () => {
  assert.equal(shownStatus(undefined, "2026-12-31"), "before");
  assert.equal(shownStatus(undefined, "2027-01-01"), "open");
  const at = "2027-01-05T02:00:00Z";
  assert.equal(shownStatus(applyDraft(undefined, about, { status: "checking", cause: null, note: "" }, "A", at), "2026-12-20"), "checking");
  assert.equal(shownStatus(applyDraft(undefined, about, { status: "open", cause: null, note: "asked" }, "A", at), "2026-12-20"), "open");
});

test("rows from the database become follow-ups with their history, newest first", () => {
  const row = { id: "AMPANG|C1|2026-12-20", status: "resolved" as const, cause: "typing" as const, note: "", about, updated_at: "2027-01-05T03:00:00+00:00", updated_by_name: "B" };
  const event = { case_id: row.id, cause: null, note: "", saved_by_name: "A" };
  const got = casesOf([row], [
    { ...event, id: 9, from_status: "open", status: "checking", saved_at: "2027-01-05T02:00:00+00:00" },
    { ...event, id: 10, from_status: "checking", status: "resolved", cause: "typing", saved_at: row.updated_at, saved_by_name: "B" },
  ]);
  const c = got[row.id];
  assert.deepEqual([c.status, c.cause, c.by, c.at], ["resolved", "typing", "B", row.updated_at]);
  assert.deepEqual(entriesOf(row.id, c).map((e) => [e.by, eventVerb(e)]), [["B", "marked it as Resolved"], ["A", "marked it as Checking"]]);
  assert.deepEqual(casesOf([], []), {});
});

test("resolving needs a cause, checking does not", () => {
  assert.ok(draftError({ status: "resolved", cause: null, note: "done" }));
  assert.equal(draftError({ status: "resolved", cause: "unit", note: "" }), null);
  assert.equal(draftError({ status: "checking", cause: null, note: "" }), null);
});

test("each save keeps who, when and what changed, newest first", () => {
  const a = applyDraft(undefined, about, { status: "checking", cause: null, note: " asked the outlet " }, "Person A", "2026-12-29T02:00:00Z");
  const b = applyDraft(a, about, { status: "resolved", cause: "grn", note: "asked the outlet" }, "Person B", "2026-12-29T03:00:00Z");
  assert.equal(b.by, "Person B");
  assert.deepEqual(b.history.map(eventVerb), ["marked it as Resolved", "marked it as Checking"]);
  assert.equal(a.history.length, 1); // the earlier follow-up is not changed
  assert.ok(sameDraft(draftOf(b), { status: "resolved", cause: "grn", note: "asked the outlet " }));
  assert.deepEqual(entriesOf("k", b).map((e) => e.newNote), [null, "asked the outlet"]); // an unchanged note is not repeated
});

test("the log joins every count, newest first", () => {
  const one = applyDraft(undefined, about, { status: "checking", cause: null, note: "" }, "A", "2026-12-28T02:00:00Z");
  const one2 = applyDraft(one, about, { status: "checking", cause: "unit", note: "" }, "A", "2026-12-29T05:00:00Z");
  const two = applyDraft(undefined, { ...about, outlet: "Batu Pahat" }, { status: "checking", cause: null, note: "" }, "B", "2026-12-29T01:00:00Z");
  const log = logOf({ one: one2, two });
  assert.deepEqual(log.map((e) => e.key), ["one", "two", "one"]);
  assert.equal(eventVerb(log[0]), "updated the details");
  assert.equal(new Set(log.map((e) => e.id)).size, 3);
});

test("causes are counted with their value and where they happen most", () => {
  const at = (outlet: string, rm: number) => ({ ...about, outlet, rm });
  const rows = causeRows([
    { cause: "typing", about: at("Ampang", -1000) },
    { cause: "typing", about: at("Batu Pahat", 2000) },
    { cause: "typing", about: at("Batu Pahat", -500) },
    { cause: "grn", about: at("Ampang", 300) },
    { cause: null, about: at("Ampang", 9999) },
  ]);
  assert.deepEqual(rows.map((r) => [r.cause, r.count, r.value]), [["typing", 3, 3500], ["grn", 1, 300]]); // short and over do not cancel
  assert.deepEqual([rows[0].topOutlet, rows[0].topOutletCount], ["Batu Pahat", 2]);
  assert.deepEqual(causeRows([]), []);
});

test("the grid counts each cause at each outlet, the busiest outlet first", () => {
  const at = (outlet: string, rm: number) => ({ ...about, outlet, ok: outlet.toUpperCase(), rm });
  const g = causeGrid([
    { cause: "grn", about: at("Ampang", 300) },
    { cause: "typing", about: at("Skudai", -1000) },
    { cause: "typing", about: at("Skudai", 2000) },
    { cause: null, about: at("Banting", 50) },
  ]);
  assert.deepEqual(g.map((r) => [r.ok, r.count, r.value]), [["SKUDAI", 2, 3000], ["AMPANG", 1, 300]]);
  assert.deepEqual(g[0].cells, { typing: { count: 2, value: 3000 } });
});

test("a resolved count opens again when it is uploaded with other figures", () => {
  const c = applyDraft(undefined, about, { status: "resolved", cause: "typing", note: "" }, "A", "2026-12-28T02:00:00Z");
  assert.equal(liveCase(c, { ...about }), c); // the same file again changes nothing
  assert.equal(liveCase(c, undefined), c); // corrected, so no longer flagged
  const again = liveCase(c, { ...about, phys: 7 });
  assert.deepEqual([again.status, again.changed, again.cause, again.history.length], ["open", true, "typing", 1]);
  const done = applyDraft(again, { ...about, phys: 7 }, { status: "resolved", cause: "typing", note: "" }, "B", "2026-12-29T02:00:00Z");
  assert.equal(eventVerb(done.history[0]), "marked it as Resolved");
  assert.equal(liveCase(done, { ...about, phys: 7 }).changed, undefined);
});
