import { test } from "node:test";
import assert from "node:assert/strict";
import { aliasTarget, keyOfName } from "../src/lib/outlet-aliases.ts";

test("another spelling of an HQ outlet gives the HQ outlet's key and name", () => {
  assert.equal(keyOfName("US PIZZA - Kuching Viva City [RM]"), "VIVACITYKUCHING");
  assert.equal(keyOfName("Lucernce Square, Penang"), "LUCERNCESQUARE");
  assert.equal(keyOfName("AUSTIN"), "MOUNTAUSTIN");
  assert.equal(aliasTarget("Kuching Viva City"), "Vivacity Kuching");
});

test("a name that is not an alias keeps its own key", () => {
  assert.equal(keyOfName("Mount Austin"), "MOUNTAUSTIN");
  assert.equal(keyOfName("Ampang"), "AMPANG");
  assert.equal(aliasTarget("Ampang"), null);
});
