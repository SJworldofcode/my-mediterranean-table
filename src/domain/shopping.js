// Shopping list: aggregate the week, group by store section, then express each line as whole packs when a pack size is known.
import { DAYS, SLOTS, mealEntries } from "./meal.js";
import { formatAmount } from "./units.js";

// Store sections, in the order you walk the shop.
export const SECTIONS = [
  "Produce", "Protein", "Grains & legumes", "Dairy & eggs", "Bakery",
  "Nuts & toppings", "Pantry & sauces", "Spices & finishers", "Other",
];

const SECTION_OF_CAT = {
  veggies: "Produce", fruit: "Produce",
  proteins: "Protein",
  grains: "Grains & legumes",
  base: "Dairy & eggs",
  bread: "Bakery",
  toppings: "Nuts & toppings",
  sauces: "Pantry & sauces",
  finishers: "Spices & finishers", bfinishers: "Spices & finishers",
};

// A food can set its own `section`; otherwise it follows the meal category it was used in.
export function sectionFor(food, cat) {
  return food.section || SECTION_OF_CAT[cat] || "Other";
}

// One line per food across the week: { food, grams, cat }, sorted by name.
export function aggregateWeek(week) {
  const map = new Map();
  for (const d of DAYS) for (const s of SLOTS) {
    for (const { cat, food, grams } of mealEntries(week[d]?.[s])) {
      const prev = map.get(food.id);
      if (prev) prev.grams += Number(grams || 0);
      else map.set(food.id, { food, grams: Number(grams || 0), cat });
    }
  }
  return [...map.values()].sort((a, b) => a.food.name.localeCompare(b.food.name));
}

// Buy list. `checked` is a Set of food ids already bought/on hand (excluded).
export function buyLines(week, { unit = "g", checked = new Set() } = {}) {
  return aggregateWeek(week)
    .filter(({ food }) => !checked.has(food.id))
    .map(({ food, grams, cat }) => {
      const hasPack = food.packGrams > 0;
      return {
        id: food.id,
        name: food.name,
        section: sectionFor(food, cat),
        grams,
        amount: formatAmount(grams, food, unit),
        packs: hasPack ? Math.max(1, Math.ceil(grams / food.packGrams)) : null,
        packLabel: food.packLabel || "pack",
      };
    });
}

// Buy list grouped by section, in shop order. Empty sections are left out.
export function buyLinesBySection(week, opts = {}) {
  const lines = buyLines(week, opts);
  return SECTIONS
    .map(section => ({ section, lines: lines.filter(l => l.section === section) }))
    .filter(g => g.lines.length > 0);
}

// Human text for one line, e.g. "2 bags (need 600 g)" or "140 g".
export function buyText(line) {
  if (line.packs == null) return line.amount;
  const s = line.packs > 1 ? "s" : "";
  return `${line.packs} ${line.packLabel}${s} (need ${line.amount})`;
}
