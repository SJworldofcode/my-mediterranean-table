// Shopping list: aggregate the week, then express each line as whole packs when a pack size is known.
import { DAYS, SLOTS, mealEntries } from "./meal.js";
import { formatAmount } from "./units.js";

// One line per food across the week: { food, grams }, sorted by name.
export function aggregateWeek(week) {
  const map = new Map();
  for (const d of DAYS) for (const s of SLOTS) {
    for (const { food, grams } of mealEntries(week[d]?.[s])) {
      const prev = map.get(food.id);
      if (prev) prev.grams += Number(grams || 0);
      else map.set(food.id, { food, grams: Number(grams || 0) });
    }
  }
  return [...map.values()].sort((a, b) => a.food.name.localeCompare(b.food.name));
}

// Buy list. `checked` is a Set of food ids already bought/on hand (excluded).
export function buyLines(week, { unit = "g", checked = new Set() } = {}) {
  return aggregateWeek(week)
    .filter(({ food }) => !checked.has(food.id))
    .map(({ food, grams }) => {
      const hasPack = food.packGrams > 0;
      return {
        id: food.id,
        name: food.name,
        grams,
        amount: formatAmount(grams, food, unit),
        packs: hasPack ? Math.max(1, Math.ceil(grams / food.packGrams)) : null,
        packLabel: food.packLabel || "pack",
      };
    });
}

// Human text for one line, e.g. "2 bags (need 600 g)" or "140 g".
export function buyText(line) {
  if (line.packs == null) return line.amount;
  const s = line.packs > 1 ? "s" : "";
  return `${line.packs} ${line.packLabel}${s} (need ${line.amount})`;
}
