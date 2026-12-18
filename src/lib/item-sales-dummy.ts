import type { ItemRow, ItemSalesData } from "@/lib/item-sales";

// Made-up item sales for looking at the layout on the local-only server, where Supabase is not connected. Used only outside production and only when
// there is no Supabase; the page then carries the Sample data marker. Not real figures.
const MONTHS = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"];

// name, category (as the POS files it), size, price, base units a month
const ITEMS: [string, string, string, number, number][] = [
  ["Pepperoni Pizza", "Pizza", "Regular", 29, 5200],
  ["Hawaiian Pizza", "Pizza", "Regular", 28, 3900],
  ["Meat Lovers Pizza", "Pizza", "Large", 39, 3100],
  ["Cheesy Veggie Pizza", "Pizza", "Regular", 26, 1800],
  ["Chicken Supreme Pizza", "Pizza", "Personal", 19, 2600],
  ["Spaghetti Bolognese", "Pasta", "", 17, 2100],
  ["Creamy Carbonara", "Pasta", "", 18, 1700],
  ["Aglio Olio", "Pasta", "", 15, 900],
  ["Garlic Bread", "Sides", "", 9, 3800],
  ["Chicken Wings 6 pcs", "Sides", "", 14, 2900],
  ["Potato Wedges", "Sides", "", 10, 2200],
  ["Mushroom Soup", "Drinks", "", 8, 1500],
  ["Iced Lemon Tea", "Drinks", "", 6, 3300],
  ["Cola", "Drinks", "", 5, 2800],
  ["Chocolate Lava Cake", "Desserts", "", 11, 1200],
  ["Couple Combo", "Combos and deals", "", 49, 1900],
  ["Family Combo", "Combos and deals", "", 79, 1100],
  ["Lunch Set", "Combos and deals", "", 22, 2400],
];

const items: ItemRow[] = ITEMS.map(([name, category, size, price, base], k) => {
  // A gentle trend and a wobble that differ by item, so the months are not identical.
  const u = MONTHS.map((_, i) => Math.round(base * (0.85 + i * 0.02 + 0.08 * Math.sin(i * 1.3 + k))));
  return { name, sku: `D${String(k + 1).padStart(3, "0")}`, category, size, u, n: u.map((x) => Math.round(x * price * 0.93)), o: MONTHS.map(() => 38 + (k % 8)) };
});

export const DUMMY_ITEM_SALES: ItemSalesData = { generated: "dummy", source: "made-up sample figures", sample: true, months: MONTHS, outlets: 46, items };
