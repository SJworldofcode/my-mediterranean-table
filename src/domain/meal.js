// Meal shape:
//   { kind: "bowl" | "breakfast",
//     items:  { [category]: food | null, [extrasKey]: food[] },
//     grams:  { [foodId]: grams },     // grams keyed by food id everywhere
//     keep:   { [category | extrasKey]: true } }  // ingredient locks used on reroll

export const BOWL_CATS = ["proteins", "grains", "veggies", "sauces"];
export const BOWL_EXTRAS = "finishers";
export const BREAKFAST_CATS = ["base", "fruit", "toppings", "bread"];
export const BREAKFAST_EXTRAS = "bfinishers";

export const SLOTS = ["breakfast", "lunch", "dinner"];
export const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function kindForSlot(slot) {
  return slot === "breakfast" ? "breakfast" : "bowl";
}

export function categoriesFor(kind) {
  return kind === "breakfast"
    ? { cats: BREAKFAST_CATS, extras: BREAKFAST_EXTRAS }
    : { cats: BOWL_CATS, extras: BOWL_EXTRAS };
}

// Every food in the meal as { cat, food, grams }, in display order.
export function mealEntries(meal) {
  if (!meal) return [];
  const { cats, extras } = categoriesFor(meal.kind);
  const grams = meal.grams || {};
  const out = [];
  for (const cat of cats) {
    const food = meal.items?.[cat];
    if (food) out.push({ cat, food, grams: grams[food.id] ?? food.defaultGrams ?? 0 });
  }
  for (const food of meal.items?.[extras] || []) {
    out.push({ cat: extras, food, grams: grams[food.id] ?? food.defaultGrams ?? 0 });
  }
  return out;
}
