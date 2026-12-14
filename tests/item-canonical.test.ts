import { test } from "node:test";
import assert from "node:assert/strict";
import { buildItemResolver, canonicalKey } from "../src/lib/item-canonical.ts";

const catalog = [
  "US Favourite Beef Pizza (Large)",
  "US Favourite Beef Pizza (Regular)",
  "US Favourite (Beef) Pizza （Regular - 9”)",
  "KJ US Favourite Beef Pizza (Regular)",
  "Pepsi (Regular)",
  "7Up (Regular)",
  "Creamy Mushroom Soup",
  "Extra Topping - Mozzarella Cheese (Large)",
  "Cheese Boat Pizza (Regular)",
  "Marshalls Original Burger (Beef)",
  "Crazi Garlic Twist (4 pcs)",
];
const r = buildItemResolver(catalog);

test("spellings of one size and dish join the plain catalog name", () => {
  for (const n of ['US Favourite (Beef) Pizza (Large - 13")', "US Favourite (Beef) (Large )", "US Favourite (Beef) Pizza (Large )", "NP-US Favourite (Beef) Pizza (Large)"])
    assert.deepEqual(r(n), { name: "US Favourite Beef Pizza (Large)", how: "rule" }, n);
});

test("an exact catalog name is kept, also an odd one", () => {
  assert.deepEqual(r("US Favourite Beef Pizza (Regular)"), { name: "US Favourite Beef Pizza (Regular)", how: "exact" });
  assert.equal(r("US Favourite (Beef) Pizza （Regular - 9”)").how, "exact");
});

test("when two catalog names share a key, an unknown spelling goes to the plain one", () => {
  assert.equal(r('US Favourite (Beef) (Regular - 9")').name, "US Favourite Beef Pizza (Regular)");
  assert.equal(r("US Favourite (Beef) (Regular )").name, "US Favourite Beef Pizza (Regular)");
});

test("KJ items stay apart from the plain ones", () => {
  assert.equal(r("KJ US Favourite Chicken (Regular)").name, null);
  assert.equal(r("KJ US Favourite (Beef) Pizza (Regular - 9\")").name, "KJ US Favourite Beef Pizza (Regular)");
});

test("drinks, extra toppings and notes in brackets", () => {
  assert.equal(r("Pepsi Regular").name, "Pepsi (Regular)");
  assert.equal(r("7 Up Regular Size").name, "7Up (Regular)");
  assert.equal(r("Creamy Mushroom Soup (best seller👍)").name, "Creamy Mushroom Soup");
  assert.equal(r("Extra Topping (L) - Mozzarella Cheese").name, "Extra Topping - Mozzarella Cheese (Large)");
  assert.equal(r("Crazi Garlic Twist(4pcs)").name, "Crazi Garlic Twist (4 pcs)");
});

test("written aliases join what no rule can", () => {
  assert.deepEqual(r("Cheeseboat Pizza (Regular)"), { name: "Cheese Boat Pizza (Regular)", how: "alias" });
  assert.equal(r("Marshall's Original Burger (Beef)").name, "Marshalls Original Burger (Beef)");
});

test("packaging and crust choices are excluded, unknown items are not guessed", () => {
  for (const n of ["Takeaway Packaging", "Takeaway Packaging (Pizza)", "Take Away Box", "Original Hand-Tossed (P)", "Original Hand-tossed (Regular)"]) assert.equal(r(n).how, "excluded", n);
  assert.deepEqual(r("US Pizza Drinking Tumbler"), { name: null, how: "none" });
  assert.deepEqual(r("Delivery Fee"), { name: null, how: "none" });
});

test("the key takes out size, the word pizza and the notes, and keeps KJ", () => {
  assert.equal(canonicalKey('Aloha Pizza (Large - 13")'), "aloha|large");
  assert.equal(canonicalKey("Aloha Pizza Pizza (L)"), "aloha|large");
  assert.equal(canonicalKey("KJ Aloha Pizza (Regular - 9\")"), "kj aloha|regular");
  assert.equal(canonicalKey("KJ \t Bolognese Pizza (Regular)"), "kj bolognese|regular");
});
