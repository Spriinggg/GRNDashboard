import { test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { detect, ingestCountWorkbook, notPostedText, takeNotPosted, takeSkipped } from "../src/lib/parse.ts";
import type { Store } from "../src/lib/types.ts";

// One stock count sheet in the layout of a Codemax "Raw Material Stock Count Details" export: a header block, then the item table.
// `status` is the document status; null leaves the Status line out, as an older export may.
const countSheet = (date: string, branch: string, doc: string, codes: string[], status: string | null = "POSTED") =>
  XLSX.utils.aoa_to_sheet([
    ["Raw Material Stock Count Details"],
    ["Document No.", doc],
    ["Document Date", date],
    ...(status === null ? [] : [["Status", status]]),
    ["Branch Name", branch],
    [],
    ["No.", "Item Code", "Description", "Category", "Sub Category", "Inventory Balance", "Inventory Balance UOM", "Count Quantity", "Count Quantity UOM", "Inventory Value (RM)", "Variance (Quantity)", "Variance (UOM)", "Variance Percentage (%)", "Variance Value (RM)"],
    ...codes.map((c, i) => [i + 1, c, "Item " + c, "FOOD", null, 10, "PC", 8, "PC", 5, -2, "PC", -20, -1]),
  ]);

const book = (sheets: [string, XLSX.WorkSheet][]) => {
  const wb = XLSX.utils.book_new();
  for (const [name, ws] of sheets) XLSX.utils.book_append_sheet(wb, ws, name);
  return wb;
};

test("a workbook with one stock count sheet for each day loads every day, not only the first", () => {
  const wb = book([
    ["01072026", countSheet("01/07/2026", "ANGGUN CITY", "doc-1", ["USRW00345", "USRW00274"])],
    ["06072026", countSheet("06/07/2026", "ANGGUN CITY", "doc-2", ["USRW00345", "USRW00274", "USRW00255"])],
  ]);
  assert.equal(detect(wb), "stockcount");
  const store: Store = {};
  const keys = ingestCountWorkbook(store, wb);
  assert.deepEqual(keys.sort(), ["ANGGUNCITY|01/07/2026", "ANGGUNCITY|06/07/2026"]);
  assert.equal(store["ANGGUNCITY|01/07/2026"].items?.length, 2);
  assert.equal(store["ANGGUNCITY|06/07/2026"].items?.length, 3);
  assert.equal(store["ANGGUNCITY|06/07/2026"].closeDoc, "doc-2");
});

test("a sheet that is not a stock count (a summary page) is ignored and does not hide the days", () => {
  const wb = book([
    ["Summary", XLSX.utils.aoa_to_sheet([["Stock Count Summary"], ["Total days", 1]])],
    ["01072026", countSheet("01/07/2026", "ANGGUN CITY", "doc-1", ["USRW00345"])],
  ]);
  const store: Store = {};
  assert.deepEqual(ingestCountWorkbook(store, wb), ["ANGGUNCITY|01/07/2026"]);
});

test("two sheets of the same day are both kept, and the day is listed once", () => {
  const wb = book([
    ["a", countSheet("01/07/2026", "ANGGUN CITY", "doc-1", ["USRW00345"])],
    ["b", countSheet("01/07/2026", "ANGGUN CITY", "doc-2", ["USRW00274"])],
  ]);
  const store: Store = {};
  assert.deepEqual(ingestCountWorkbook(store, wb), ["ANGGUNCITY|01/07/2026"]);
  assert.equal(store["ANGGUNCITY|01/07/2026"].nCounts, 2);
});

test("a sheet for a branch that is not an HQ outlet is left out and reported, while the other sheets load", () => {
  takeSkipped();
  const wb = book([
    ["01072026", countSheet("01/07/2026", "ANGGUN CITY", "doc-1", ["USRW00345"])],
    ["02072026", countSheet("02/07/2026", "MFM Kota Damansara [RM]", "doc-2", ["USRW00345"])],
  ]);
  const store: Store = {};
  assert.deepEqual(ingestCountWorkbook(store, wb), ["ANGGUNCITY|01/07/2026"]);
  assert.equal(takeSkipped().length, 1);
});

// The flat "All Items" sheet: one row for each item, with document, date, status and branch as columns.
const flatSheet = (rows: { doc: string; date: string; status: string; branch: string; code: string }[]) =>
  XLSX.utils.aoa_to_sheet([
    ["Document No.", "Document Date", "Status", "Branch Name", "No.", "Item Code", "Description", "Category", "Inventory Balance", "Inventory Balance UOM", "Count Quantity", "Variance (Quantity)", "Variance Value (RM)"],
    ...rows.map((r, i) => [r.doc, r.date, r.status, r.branch, i + 1, r.code, "Item " + r.code, "FOOD", 10, "PC", 8, -2, -1]),
  ]);

test("a cancelled count document is skipped and reported, and does not make its day counted", () => {
  takeNotPosted();
  const wb = book([
    ["01072026", countSheet("01/07/2026", "ANGGUN CITY", "doc-1", ["USRW00345"])],
    ["02072026", countSheet("02/07/2026", "ANGGUN CITY", "doc-2", ["USRW00345", "USRW00274"], "CANCELLED")],
  ]);
  const store: Store = {};
  assert.deepEqual(ingestCountWorkbook(store, wb), ["ANGGUNCITY|01/07/2026"]);
  assert.equal(store["ANGGUNCITY|02/07/2026"], undefined);
  assert.deepEqual(takeNotPosted(), [{ status: "CANCELLED", count: 1 }]);
  assert.deepEqual(takeNotPosted(), []); // the list is cleared once it has been taken
});

test("a cancelled document never becomes the closing count of a day, even when its number is the highest", () => {
  takeNotPosted();
  const wb = book([
    ["a", countSheet("01/07/2026", "ANGGUN CITY", "doc-1", ["USRW00345", "USRW00274"])],
    ["b", countSheet("01/07/2026", "ANGGUN CITY", "doc-2", ["USRW00345", "USRW00274", "USRW00255"], "CANCELLED")],
  ]);
  const store: Store = {};
  ingestCountWorkbook(store, wb);
  const day = store["ANGGUNCITY|01/07/2026"];
  assert.equal(day.nCounts, 1);
  assert.equal(day.closeDoc, "doc-1");
  assert.equal(day.items?.length, 2);
  takeNotPosted();
});

test("a sheet with no Status line (an older export) is still read as a count", () => {
  takeNotPosted();
  const store: Store = {};
  assert.deepEqual(ingestCountWorkbook(store, book([["a", countSheet("01/07/2026", "ANGGUN CITY", "doc-1", ["USRW00345"], null)]])), ["ANGGUNCITY|01/07/2026"]);
  assert.deepEqual(takeNotPosted(), []);
});

test("the flat sheet skips the rows of a cancelled document, and a document shown on two sheets is reported once", () => {
  takeNotPosted();
  const wb = book([
    [
      "All Items",
      flatSheet([
        { doc: "doc-1", date: "01/07/2026", status: "POSTED", branch: "ANGGUN CITY", code: "USRW00345" },
        { doc: "doc-9", date: "01/07/2026", status: "CANCELLED", branch: "ANGGUN CITY", code: "USRW00345" },
        { doc: "doc-9", date: "01/07/2026", status: "CANCELLED", branch: "ANGGUN CITY", code: "USRW00274" },
        { doc: "doc-8", date: "02/07/2026", status: "CANCELLED", branch: "ANGGUN CITY", code: "USRW00274" },
      ]),
    ],
    ["doc9", countSheet("01/07/2026", "ANGGUN CITY", "doc-9", ["USRW00345", "USRW00274"], "CANCELLED")],
  ]);
  const store: Store = {};
  assert.deepEqual(ingestCountWorkbook(store, wb), ["ANGGUNCITY|01/07/2026"]);
  assert.equal(store["ANGGUNCITY|01/07/2026"].nCounts, 1);
  assert.equal(store["ANGGUNCITY|02/07/2026"], undefined);
  assert.deepEqual(takeNotPosted(), [{ status: "CANCELLED", count: 2 }]); // doc-9 once, doc-8 once
});

test("the words for the dialog", () => {
  assert.equal(notPostedText([{ status: "CANCELLED", count: 3 }]), "3 cancelled documents");
  assert.equal(notPostedText([{ status: "CANCELLED", count: 1 }, { status: "DRAFT", count: 2 }]), "1 cancelled document, 2 draft documents");
});

// Several documents one under the other in one sheet, each with its own "(n of m)" title, header block and item table.
const docRows = (n: number, of: number, doc: string, date: string, status: string, codes: string[]) => [
  [`Raw Material Stock Count Details (${n} of ${of})`],
  ["Document No.", doc],
  ["Document Date", date],
  ["Status", status],
  ["Branch Name", "DPULZE SHOPPING CENTRE"],
  ["Storage Name", "DPULZE SHOPPING CENTRE [RM]"],
  [],
  ["No.", "Item Code", "Description", "Category", "Sub Category", "Inventory Balance", "Inventory Balance UOM", "Count Quantity", "Count Quantity UOM", "Inventory Value (RM)", "Variance (Quantity)", "Variance (UOM)", "Variance Percentage (%)", "Variance Value (RM)"],
  ...(codes.length ? codes.map((c, i) => [i + 1, c, "Item " + c, "FOOD", null, 10, "PC", 8, "PC", 5, -2, "PC", -20, -1]) : [["Total Row Count", 0]]),
  [],
];
const stacked = (...docs: ReturnType<typeof docRows>[]) => book([["10082026", XLSX.utils.aoa_to_sheet(docs.flat())]]);
const DAY = "DPULZESHOPPINGCENTRE|10/08/2026";

test("a cancelled document above a posted one in the same sheet does not hide the posted one", () => {
  takeNotPosted();
  const store: Store = {};
  const wb = stacked(docRows(1, 2, "doc-1", "10/08/2026", "CANCELLED", []), docRows(2, 2, "doc-2", "10/08/2026", "POSTED", ["USRW00001", "USRW00002", "USRW00003"]));
  assert.deepEqual(ingestCountWorkbook(store, wb), [DAY]);
  assert.equal(store[DAY].nCounts, 1);
  assert.equal(store[DAY].closeDoc, "doc-2");
  assert.equal(store[DAY].items?.length, 3);
  assert.deepEqual(takeNotPosted(), [{ status: "CANCELLED", count: 1 }]);
});

test("a cancelled document below a posted one does not lend its items to the posted one", () => {
  takeNotPosted();
  const store: Store = {};
  const wb = stacked(docRows(1, 2, "doc-1", "10/08/2026", "POSTED", ["USRW00001", "USRW00002"]), docRows(2, 2, "doc-2", "10/08/2026", "CANCELLED", ["USRW00003", "USRW00004", "USRW00005"]));
  ingestCountWorkbook(store, wb);
  assert.equal(store[DAY].nCounts, 1);
  assert.equal(store[DAY].closeDoc, "doc-1");
  assert.equal(store[DAY].items?.length, 2);
  assert.deepEqual(takeNotPosted(), [{ status: "CANCELLED", count: 1 }]);
});

test("two posted documents in one sheet are two counts, and the later one is the closing count", () => {
  takeNotPosted();
  const store: Store = {};
  const wb = stacked(docRows(1, 2, "doc-1", "10/08/2026", "POSTED", ["USRW00001"]), docRows(2, 2, "doc-2", "10/08/2026", "POSTED", ["USRW00002", "USRW00003"]));
  assert.deepEqual(ingestCountWorkbook(store, wb), [DAY]);
  assert.equal(store[DAY].nCounts, 2);
  assert.equal(store[DAY].openDoc, "doc-1");
  assert.equal(store[DAY].closeDoc, "doc-2");
  assert.equal(store[DAY].items?.length, 2);
});

test("documents of different days stacked in one sheet each go to their own day", () => {
  takeNotPosted();
  const store: Store = {};
  const wb = stacked(docRows(1, 2, "doc-1", "10/08/2026", "POSTED", ["USRW00001"]), docRows(2, 2, "doc-2", "11/08/2026", "POSTED", ["USRW00002", "USRW00003"]));
  assert.deepEqual(ingestCountWorkbook(store, wb).sort(), ["DPULZESHOPPINGCENTRE|10/08/2026", "DPULZESHOPPINGCENTRE|11/08/2026"]);
  assert.equal(store["DPULZESHOPPINGCENTRE|10/08/2026"].items?.length, 1);
  assert.equal(store["DPULZESHOPPINGCENTRE|11/08/2026"].items?.length, 2);
});

test("a sheet whose documents are all cancelled makes no day", () => {
  takeNotPosted();
  const store: Store = {};
  const wb = stacked(docRows(1, 2, "doc-1", "10/08/2026", "CANCELLED", []), docRows(2, 2, "doc-2", "10/08/2026", "CANCELLED", ["USRW00001"]));
  assert.deepEqual(ingestCountWorkbook(store, wb), []);
  assert.equal(store[DAY], undefined);
  assert.deepEqual(takeNotPosted(), [{ status: "CANCELLED", count: 2 }]);
});

test("a stock count read against a short copy of the day (no counts) does not crash and still reports the day", () => {
  // day_slim removes items, counts, mv and grns, so a saved day arrives without `counts` until it is loaded in full.
  const slim = { ok: "LUCERNCESQUARE", outlet: "Lucernce Square", date: "01/08/2026", sales: { pizzas: 1, units: 1, net: 100 }, sample: false, _tier: "slim" } as unknown as Store[string];
  const store: Store = { "LUCERNCESQUARE|01/08/2026": slim };
  const wb = book([["01082026", countSheet("01/08/2026", "LUCERNCE SQUARE", "4e07323a-c31b-4c49-a39b-d0a587284368", ["USRW00345"])]]);
  const keys = ingestCountWorkbook(store, wb);
  assert.deepEqual(keys, ["LUCERNCESQUARE|01/08/2026"]);
  assert.equal(store["LUCERNCESQUARE|01/08/2026"].items?.length, 1);
});
