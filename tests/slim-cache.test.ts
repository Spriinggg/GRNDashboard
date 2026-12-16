import { test } from "node:test";
import assert from "node:assert/strict";
import { SAFETY_MS, mergeCached, sinceOf } from "../src/lib/slim-cache-plan.ts";
import type { CachedDay } from "../src/lib/slim-cache-plan.ts";

const d = (id: string, u: string, data = id): CachedDay<string> => ({ id, u, data });
const map = (...rows: CachedDay<string>[]) => new Map(rows.map((r) => [r.id, r]));

test("sinceOf asks from the newest updated_at minus the safety margin", () => {
  const since = sinceOf(map(d("a", "2026-12-10T10:00:00.000Z"), d("b", "2026-12-14T10:00:00.000Z")));
  assert.equal(since, new Date(Date.parse("2026-12-14T10:00:00.000Z") - SAFETY_MS).toISOString());
});

test("an empty copy has nothing to ask from, so everything is read", () => {
  assert.equal(sinceOf(new Map()), null);
});

test("a changed day replaces the cached one and the rest stay", () => {
  const r = mergeCached(map(d("a", "2026-12-01T00:00:00Z", "old"), d("b", "2026-12-01T00:00:00Z")), [d("a", "2026-12-14T00:00:00Z", "new")], new Set(["a", "b"]));
  assert.equal(r.rows.get("a")?.data, "new");
  assert.equal(r.rows.get("b")?.data, "b");
  assert.deepEqual(r.missing, []);
  assert.deepEqual(r.dropped, []);
});

test("a day read again with an older updated_at does not replace a newer cached one", () => {
  const r = mergeCached(map(d("a", "2026-12-14T00:00:00Z", "newer")), [d("a", "2026-12-01T00:00:00Z", "older")], new Set(["a"]));
  assert.equal(r.rows.get("a")?.data, "newer");
});

test("a day read again with the same updated_at (the safety margin) is harmless", () => {
  const r = mergeCached(map(d("a", "2026-12-14T00:00:00Z", "x")), [d("a", "2026-12-14T00:00:00Z", "x")], new Set(["a"]));
  assert.equal(r.rows.size, 1);
  assert.deepEqual(r.missing, []);
});

test("a cached day that the index no longer lists (deleted) is dropped", () => {
  const r = mergeCached(map(d("a", "2026-12-01T00:00:00Z"), d("gone", "2026-12-01T00:00:00Z")), [], new Set(["a"]));
  assert.deepEqual([...r.rows.keys()], ["a"]);
  assert.deepEqual(r.dropped, ["gone"]);
});

test("a day the index lists but the copy does not hold is reported as missing, so the copy is not trusted", () => {
  const r = mergeCached(map(d("a", "2026-12-01T00:00:00Z")), [], new Set(["a", "new"]));
  assert.deepEqual(r.missing, ["new"]);
});

test("a day added since the copy was made arrives as a changed day", () => {
  const r = mergeCached(map(d("a", "2026-12-01T00:00:00Z")), [d("new", "2026-12-15T09:00:00Z")], new Set(["a", "new"]));
  assert.deepEqual(r.missing, []);
  assert.equal(r.rows.size, 2);
});
