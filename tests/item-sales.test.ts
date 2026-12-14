import { test } from "node:test";
import assert from "node:assert/strict";
import { ITEM_CHANNELS, basketsFromRpc, itemSalesFromRpc, mergeItemSales } from "../src/lib/item-sales.ts";
import type { ItemSalesData } from "../src/lib/item-sales.ts";

const file = (months: string[], items: ItemSalesData["items"], outlets = 10): ItemSalesData => ({ generated: "2026-12-11", source: "test", months, outlets, items });
const garlic = (u: number[], n: number[], o: number[]) => ({ name: "X Solo - Garlic Twist", sku: "ZA13015", category: "Solo meals", size: "", u, n, o });

test("one channel is returned as it is", () => {
  const a = file(["2026-01", "2026-02"], [garlic([1, 2], [10, 20], [5, 6])]);
  assert.equal(mergeItemSales([a]), a);
});

test("two channels add the same item month by month and keep the larger outlet count", () => {
  const pos = file(["2026-01", "2026-02"], [garlic([10, 20], [100, 200], [50, 60])], 64);
  const grab = file(["2026-01", "2026-02"], [garlic([1, 2], [11, 22], [30, 70])], 40);
  const m = mergeItemSales([pos, grab]);
  assert.equal(m.items.length, 1);
  assert.deepEqual(m.items[0].u, [11, 22]);
  assert.deepEqual(m.items[0].n, [111, 222]);
  assert.deepEqual(m.items[0].o, [50, 70]);
  assert.equal(m.outlets, 64);
  // The inputs are not changed.
  assert.deepEqual(pos.items[0].u, [10, 20]);
});

test("months are lined up by name when the files do not start in the same month", () => {
  const pos = file(["2026-01", "2026-02", "2026-03"], [garlic([1, 2, 3], [10, 20, 30], [1, 1, 1])]);
  const grab = file(["2026-03", "2026-04"], [garlic([5, 6], [50, 60], [2, 2])]);
  const m = mergeItemSales([pos, grab]);
  assert.deepEqual(m.months, ["2026-01", "2026-02", "2026-03", "2026-04"]);
  assert.deepEqual(m.items[0].u, [1, 2, 8, 6]);
  assert.deepEqual(m.items[0].n, [10, 20, 80, 60]);
});

test("an item only one channel sells stays in the result", () => {
  const pos = file(["2026-01"], [garlic([1], [10], [1])]);
  const grab = file(["2026-01"], [{ name: "Grab Only Deal", sku: "", category: "Combos and deals", size: "", u: [4], n: [40], o: [3] }]);
  const m = mergeItemSales([pos, grab]);
  assert.equal(m.items.length, 2);
});

test("only the POS channel has a platform until another parser is built", () => {
  assert.deepEqual(ITEM_CHANNELS.filter((c) => c.platform).map((c) => c.key), ["pos"]);
});

test("the answer of item_sales_page is turned into the data of the page", () => {
  const d = itemSalesFromRpc({ months: ["2026-01"], outlets: 43, items: [{ name: "Pepsi (Regular)", category: "Drinks", u: [3], n: [8.25], o: [1] }] }, "test", "2026-12-14");
  assert.equal(d.outlets, 43);
  assert.equal(d.items[0].sku, "");
  assert.equal(d.items[0].size, "");
  assert.deepEqual(itemSalesFromRpc(null, "test", "2026-12-14").items, []);
});

test("the answer of item_baskets_page is turned into the basket data, and an empty answer is no data", () => {
  const b = basketsFromRpc({ generated: "2026-12-14", bills: "100", months: ["2026-01"], billsByMonth: [100], itemsPerBill: [2.7], valuePerBill: [40], items: { A: { b: 50, i: 3, v: 30, p: [["B", 20, 1.2]] } } });
  assert.equal(b?.bills, 100);
  assert.deepEqual(b?.items.A.p, [["B", 20, 1.2]]);
  assert.equal(basketsFromRpc({ months: [], items: {} }), null);
  assert.equal(basketsFromRpc(null), null);
});
