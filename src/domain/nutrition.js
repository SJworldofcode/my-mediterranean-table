// Nutrition math. Per-100 g values on foods, scaled by grams.

export const EMPTY_TOTALS = Object.freeze({
  grams: 0, kcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0, sodiumMg: 0,
});

export function nutritionFor(food, grams) {
  const n = food?.nutritionPer100g || {};
  const g = Number(grams || 0);
  const f = g / 100;
  return {
    grams: g,
    kcal: (n.kcal || 0) * f,
    proteinG: (n.proteinG || 0) * f,
    carbsG: (n.carbsG || 0) * f,
    fatG: (n.fatG || 0) * f,
    fiberG: (n.fiberG || 0) * f,
    sodiumMg: (n.sodiumMg || 0) * f,
  };
}

export function sumNutrition(parts) {
  const total = { ...EMPTY_TOTALS };
  for (const p of parts) {
    for (const k of Object.keys(total)) total[k] += p[k];
  }
  return total;
}

// Net carbs = carbs - fiber, never negative.
export function netCarbs(totals) {
  return Math.max(0, totals.carbsG - totals.fiberG);
}
