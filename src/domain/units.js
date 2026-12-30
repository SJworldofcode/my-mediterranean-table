// Units. Storage is always grams; units are entry and display only.

export const GRAMS_PER_OZ = 28.3495;
export const UNIT_OPTIONS = ["g", "oz", "tsp", "tbsp", "cup", "each", "container"];
export const UNIT_LABEL = { g: "g", oz: "oz", tsp: "tsp", tbsp: "tbsp", cup: "cup", each: "each", container: "container" };
export const MASS_UNITS = ["g", "oz"];

// Typical grams for volume units. Items can override with food.unitGrams.
const TYPICAL_GRAMS = { tsp: 5, tbsp: 15, cup: 240 };

export function unitOf(food, fallback = "g") {
  return food?.unit || fallback;
}

// Grams in one of `unit` for this food.
export function gramsPerUnit(food, unit) {
  if (unit === "g") return 1;
  if (unit === "oz") return GRAMS_PER_OZ;
  if (food?.unitGrams > 0) return food.unitGrams;
  if (TYPICAL_GRAMS[unit]) return TYPICAL_GRAMS[unit];
  // each / container with no unitGrams: fall back to the food's default serving
  return food?.defaultGrams > 0 ? food.defaultGrams : 1;
}

export function round2(n) {
  return Math.round(n * 100) / 100;
}

// Display string, e.g. "140 g", "4.9 oz", "2 tbsp", "2 each".
export function formatAmount(grams, food, fallbackUnit = "g") {
  const u = unitOf(food, fallbackUnit);
  const n = Number(grams || 0) / gramsPerUnit(food, u);
  if (u === "g") return `${Math.round(n)} g`;
  if (u === "oz") return `${n.toFixed(1)} oz`;
  return `${round2(n)} ${UNIT_LABEL[u] || u}`;
}

// Value shown in an input box for this unit.
export function toUnitValue(grams, food, unit) {
  const n = Number(grams || 0) / gramsPerUnit(food, unit);
  if (unit === "g") return Math.round(n);
  if (unit === "oz") return Number(n.toFixed(1));
  return round2(n);
}

// Input value back to grams.
export function fromUnitValue(value, food, unit) {
  return Math.max(0, Number(value) || 0) * gramsPerUnit(food, unit);
}
