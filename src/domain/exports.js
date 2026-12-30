// Export adapters: plan -> text/CSV. Each target is one function; none touch the core state.
import { SLOTS, mealEntries } from "./meal.js";
import { nutritionFor, sumNutrition, netCarbs } from "./nutrition.js";
import { formatAmount } from "./units.js";

export function mealTotals(meal) {
  return sumNutrition(mealEntries(meal).map(({ food, grams }) => nutritionFor(food, grams)));
}

export function dayTotals(day) {
  return sumNutrition(SLOTS.map(s => mealTotals(day?.[s])));
}

// "kcal: 1135, protein: 62.8g, net carbs: 97.8g, fat: 49.6g"
export function dayTotalsText(day) {
  const t = dayTotals(day);
  return `kcal: ${Math.round(t.kcal)}, protein: ${t.proteinG.toFixed(1)}g, net carbs: ${netCarbs(t).toFixed(1)}g, fat: ${t.fatG.toFixed(1)}g`;
}

// Daily Why / Cronometer Daily Summary rows. Macros summed in integer tenths so the
// Total row is exactly the sum of the group rows.
export function dailyWhyRows(day, dateIso) {
  const groups = [["Breakfast", "breakfast"], ["Lunch", "lunch"], ["Dinner", "dinner"]];
  const completed = SLOTS.every(s => day?.[s]) ? "true" : "false";
  const header = ["Date", "Group", "Energy (kcal)", "Protein (g)", "Net Carbs (g)", "Fat (g)", "Completed"];
  const tenths = (t) => (t / 10).toFixed(1);
  const sum = { kcal: 0, protein: 0, net: 0, fat: 0 };
  const body = [];
  for (const [label, slot] of groups) {
    const meal = day?.[slot];
    if (!meal) continue;
    const t = mealTotals(meal);
    const v = {
      kcal: Math.round(t.kcal),
      protein: Math.round(t.proteinG * 10),
      net: Math.round(netCarbs(t) * 10),
      fat: Math.round(t.fatG * 10),
    };
    sum.kcal += v.kcal; sum.protein += v.protein; sum.net += v.net; sum.fat += v.fat;
    body.push([dateIso, label, v.kcal, tenths(v.protein), tenths(v.net), tenths(v.fat), completed]);
  }
  body.push([dateIso, "Total", sum.kcal, tenths(sum.protein), tenths(sum.net), tenths(sum.fat), completed]);
  return [header, ...body];
}

export function toCsv(rows) {
  return rows.map(r => r.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
}

// One ingredient per line in each food's own unit: "140 g Salmon", "2 tbsp Olive Oil".
export function recipeText(meal, fallbackUnit = "g") {
  return mealEntries(meal)
    .map(({ food, grams }) => `${formatAmount(grams, food, fallbackUnit)} ${food.name}`)
    .join("\n");
}

// Cronometer reference breakdown (grams-based, with oz for reading).
export function cronometerText(title, meal) {
  const entries = mealEntries(meal);
  const totals = sumNutrition(entries.map(({ food, grams }) => nutritionFor(food, grams)));
  const lines = [
    `# ${title} (Cronometer Reference)`,
    "Ingredient,Grams,Oz,Kcal,Protein_g,Carbs_g,Fat_g,Fiber_g,Sodium_mg",
  ];
  for (const { food, grams } of entries) {
    const t = nutritionFor(food, grams);
    lines.push(`${food.name},${Math.round(t.grams)},${(t.grams / 28.3495).toFixed(1)},${Math.round(t.kcal)},${t.proteinG.toFixed(1)},${t.carbsG.toFixed(1)},${t.fatG.toFixed(1)},${t.fiberG.toFixed(1)},${Math.round(t.sodiumMg)}`);
  }
  lines.push(`TOTAL,${Math.round(totals.grams)},${(totals.grams / 28.3495).toFixed(1)},${Math.round(totals.kcal)},${totals.proteinG.toFixed(1)},${totals.carbsG.toFixed(1)},${totals.fatG.toFixed(1)},${totals.fiberG.toFixed(1)},${Math.round(totals.sodiumMg)}`);
  return lines.join("\n");
}
