import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultOutletResolver } from "../src/lib/outlet-directory";

// The app orders export writes this store with ", Cheras" and a trailing tab.
test("app orders: Taman Connaught is found under both of its written names", () => {
  for (const name of ["US PIZZA - Taman Connaught", "US PIZZA - Taman Connaught, Cheras\t"]) {
    assert.deepEqual(defaultOutletResolver("Apps", name), { status: "mapped", grnName: "Taman Connaught" }, name);
  }
});
