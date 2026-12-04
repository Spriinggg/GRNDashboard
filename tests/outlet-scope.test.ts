import { test } from "node:test";
import assert from "node:assert/strict";
import { buildScope, normName, reasonText } from "../src/lib/outlet-scope.ts";
import { coverageOf } from "../src/lib/coverage.ts";

const scope = buildScope(["Ampang", "SS2", "Kota Damansara", "Taman Connaught", "Bundusan Sabah"]);

test("normName cleans a name the same way the app does", () => {
  assert.equal(normName("AMPANG [RM]"), "AMPANG");
  assert.equal(normName("US PIZZA - Kota Damansara"), "KOTADAMANSARA");
  assert.equal(normName("TAMAN CONNAUGHT[RM]"), "TAMANCONNAUGHT");
});

test("an HQ outlet is accepted whatever the spelling of the storage", () => {
  assert.deepEqual(scope.check("AMPANG [RM]"), { ok: true, key: "AMPANG", name: "Ampang" });
  assert.deepEqual(scope.check("Ss2"), { ok: true, key: "SS2", name: "SS2" });
  assert.deepEqual(scope.check("TAMAN CONNAUGHT[RM]"), { ok: true, key: "TAMANCONNAUGHT", name: "Taman Connaught" });
});

test("Manhattan Fish Market (MFM) storages are refused as another brand, even when the place has an HQ outlet", () => {
  for (const n of ["MFM Kota Damansara [RM]", "MFM TAMAN CONNAUGHT[RM]", "MFM TANJUNG TOKONG [RM]", "MFM Hextar World Empire City Mall [RM]"]) {
    assert.deepEqual(scope.check(n), { ok: false, reason: "other-brand" }, n);
  }
});

test("a testing storage is refused", () => {
  assert.deepEqual(scope.check("Raw Material - Testing"), { ok: false, reason: "testing" });
});

test("any other name that is not one of the HQ outlets is refused as not HQ", () => {
  assert.deepEqual(scope.check("Austin"), { ok: false, reason: "not-hq" });
  assert.deepEqual(scope.check(""), { ok: false, reason: "blank" });
});

test("isHqKey tells a saved outlet key apart", () => {
  assert.equal(scope.isHqKey("AMPANG"), true);
  assert.equal(scope.isHqKey("MFMKOTADAMANSARA"), false);
  assert.equal(scope.isHqKey("AUSTIN"), false);
});

test("reasonText gives a plain sentence for each reason", () => {
  assert.match(reasonText("other-brand"), /Manhattan Fish Market/);
  assert.match(reasonText("testing"), /test/i);
  assert.match(reasonText("not-hq"), /46/);
});

const hq = [
  { name: "Ampang", area: "Selangor", region: "klang" },
  { name: "Citta Mall", area: "Selangor", region: "klang" },
  { name: "Bundusan Sabah", area: "Sabah", region: "east" },
  { name: "Kelana Jaya", area: "Selangor", region: "klang" },
];

test("coverage lists every HQ outlet, with the ones that never counted marked", () => {
  const rows = [
    { ok: "AMPANG", iso: "2026-11-20", counted: true },
    { ok: "AMPANG", iso: "2026-11-21", counted: true },
    { ok: "CITTAMALL", iso: "2026-11-20", counted: false },
    { ok: "KELANAJAYA", iso: "2026-11-20", counted: false },
  ];
  const c = coverageOf(hq, rows, { inSpan: () => true, waiting: ["Bundusan Sabah"] });
  assert.equal(c.length, 4);
  assert.deepEqual(c.find((r) => r.name === "Ampang"), { name: "Ampang", area: "Selangor", region: "klang", days: 2, counted: 2, lastCount: "2026-11-21", status: "counted" });
  assert.equal(c.find((r) => r.name === "Citta Mall")!.status, "no-count");
  assert.equal(c.find((r) => r.name === "Bundusan Sabah")!.status, "waiting");
});

test("coverage counts only the days in the dates chosen, but remembers the last count ever", () => {
  const rows = [
    { ok: "AMPANG", iso: "2026-11-01", counted: true },
    { ok: "AMPANG", iso: "2026-11-30", counted: true },
  ];
  const c = coverageOf(hq, rows, { inSpan: (iso) => iso >= "2026-11-20", waiting: [] });
  const a = c.find((r) => r.name === "Ampang")!;
  assert.equal(a.counted, 1);
  assert.equal(a.days, 1);
  assert.equal(a.lastCount, "2026-11-30");
  assert.equal(coverageOf(hq, [], { inSpan: () => true, waiting: [] }).every((r) => r.status === "no-count"), true);
});

test("a waiting outlet stays 'waiting' while it has other files but no stock count, and becomes counted once it has one", () => {
  const withPos = [{ ok: "BUNDUSANSABAH", iso: "2026-11-20", counted: false }];
  const c1 = coverageOf(hq, withPos, { inSpan: () => true, waiting: ["Bundusan Sabah"] });
  assert.equal(c1.find((r) => r.name === "Bundusan Sabah")!.status, "waiting");
  const withCount = [{ ok: "BUNDUSANSABAH", iso: "2026-11-20", counted: true }];
  const c2 = coverageOf(hq, withCount, { inSpan: () => true, waiting: ["Bundusan Sabah"] });
  assert.equal(c2.find((r) => r.name === "Bundusan Sabah")!.status, "counted");
  // counted earlier than the dates chosen: no longer waiting, just no count in these dates
  const old = [{ ok: "BUNDUSANSABAH", iso: "2026-01-02", counted: true }];
  const c3 = coverageOf(hq, old, { inSpan: (iso) => iso >= "2026-11-01", waiting: ["Bundusan Sabah"] });
  assert.equal(c3.find((r) => r.name === "Bundusan Sabah")!.status, "no-count");
});

test("another spelling of an HQ outlet is accepted and saved under the HQ outlet's key", () => {
  const s = buildScope(["Vivacity Kuching", "Lucernce Square", "Mount Austin"], {
    "Kuching Viva City": "Vivacity Kuching",
    "Lucernce Square, Penang": "Lucernce Square",
    Austin: "Mount Austin",
  });
  assert.deepEqual(s.check("US PIZZA - Kuching Viva City [RM]"), { ok: true, key: "VIVACITYKUCHING", name: "Vivacity Kuching" });
  assert.deepEqual(s.check("Lucernce Square, Penang"), { ok: true, key: "LUCERNCESQUARE", name: "Lucernce Square" });
  assert.deepEqual(s.check("AUSTIN"), { ok: true, key: "MOUNTAUSTIN", name: "Mount Austin" });
  assert.equal(s.isHqKey("KUCHINGVIVACITY"), false);
  // an alias never lets another brand in
  assert.deepEqual(s.check("MFM Austin"), { ok: false, reason: "other-brand" });
});
