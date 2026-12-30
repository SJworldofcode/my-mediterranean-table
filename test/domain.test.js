import { test } from "node:test";
import assert from "node:assert/strict";
import { formatAmount, gramsPerUnit, toUnitValue, fromUnitValue } from "../src/domain/units.js";
import { makeRng, generateMeal, rerollMeal, applyRandom, fillGaps, emptyWeek } from "../src/domain/planner.js";
import { mealEntries } from "../src/domain/meal.js";
import { aggregateWeek, buyLines, buyText } from "../src/domain/shopping.js";
import { dailyWhyRows, recipeText, dayTotalsText, cronometerText } from "../src/domain/exports.js";
import { netCarbs, nutritionFor } from "../src/domain/nutrition.js";

const food = (id, name, category, extra = {}) => ({
  id, name, category, defaultGrams: 100, favorite: false, disliked: false, outOfStock: false,
  nutritionPer100g: { kcal: 100, proteinG: 10, carbsG: 10, fatG: 5, fiberG: 2, sodiumMg: 50 },
  ...extra,
});

const salmon = food("p5", "Salmon", "proteins", { defaultGrams: 140, coast: "N" });
const chicken = food("p1", "Grilled Chicken", "proteins", { defaultGrams: 130, coast: "G" });
const farro = food("g3", "Farro", "grains", { defaultGrams: 120 });
const quinoa = food("g9", "Quinoa", "grains", { defaultGrams: 120 });
const cucumber = food("v2", "Cucumber", "veggies", { defaultGrams: 80 });
const hummus = food("s2", "Hummus", "sauces", { defaultGrams: 45 });
const tzatziki = food("s1", "Tzatziki", "sauces", { defaultGrams: 45 });
const lemon = food("f3", "Fresh Lemon", "finishers", { defaultGrams: 15 });
const oil = food("f4", "Good Olive Oil", "finishers", { defaultGrams: 10, unit: "tbsp" });
const yogurt = food("b1", "Greek Yogurt", "base", { defaultGrams: 170 });
const berries = food("fr1", "Berries", "fruit", { defaultGrams: 90 });
const walnuts = food("t1", "Walnuts", "toppings", { defaultGrams: 20 });
const pita = food("br2", "Whole Wheat Pita", "bread", { defaultGrams: 60 });
const mint = food("bf1", "Mint", "bfinishers", { defaultGrams: 3 });

const pool = {
  proteins: [salmon, chicken], grains: [farro], veggies: [cucumber], sauces: [hummus],
  finishers: [lemon, oil], base: [yogurt], fruit: [berries], toppings: [walnuts], bread: [pita], bfinishers: [mint],
};

// ---- units ----
test("tbsp uses typical grams and formats as tbsp", () => {
  assert.equal(gramsPerUnit(oil, "tbsp"), 15);
  assert.equal(formatAmount(30, oil, "g"), "2 tbsp");
  assert.equal(toUnitValue(30, oil, "tbsp"), 2);
  assert.equal(fromUnitValue(2, oil, "tbsp"), 30);
});

test("each uses food.unitGrams and formats as each", () => {
  const egg = food("p9", "Egg", "proteins", { unit: "each", unitGrams: 50 });
  assert.equal(formatAmount(100, egg, "g"), "2 each");
});

test("oz formats with one decimal", () => {
  assert.equal(formatAmount(140, salmon, "oz"), "4.9 oz");
});

// ---- nutrition ----
test("net carbs never go negative", () => {
  assert.equal(netCarbs({ carbsG: 3, fiberG: 8 }), 0);
  assert.equal(netCarbs({ carbsG: 20, fiberG: 5 }), 15);
});

test("nutritionFor scales per-100g values by grams", () => {
  const t = nutritionFor(salmon, 200);
  assert.equal(t.kcal, 200);
  assert.equal(t.proteinG, 20);
});

// ---- planner ----
test("generation is repeatable for the same seed", () => {
  const a = generateMeal({ kind: "bowl", pool, rng: makeRng(42) });
  const b = generateMeal({ kind: "bowl", pool, rng: makeRng(42) });
  assert.deepEqual(a, b);
});

test("bad pair is avoided when an alternative exists", () => {
  const p = { ...pool, proteins: [salmon] };
  for (let seed = 1; seed <= 20; seed++) {
    const m = generateMeal({ kind: "bowl", pool: { ...p, grains: [farro, quinoa] }, badPairs: [["p5", "g3"]], rng: makeRng(seed) });
    assert.equal(m.items.grains.id, "g9", `seed ${seed} picked the bad pair`);
  }
});

test("out-of-stock and disliked foods are never picked", () => {
  const p = { ...pool, sauces: [{ ...hummus, outOfStock: true }, { ...tzatziki, disliked: true }, tzatziki] };
  for (let seed = 1; seed <= 20; seed++) {
    const m = generateMeal({ kind: "bowl", pool: p, rng: makeRng(seed) });
    assert.notEqual(m.items.sauces.id, "s2");
    assert.equal(m.items.sauces.id, "s1");
  }
});

test("coast filter prefers the coast, with Global always eligible", () => {
  // salmon is North-only; with coast E only chicken (Global) and east foods qualify
  for (let seed = 1; seed <= 20; seed++) {
    const m = generateMeal({ kind: "bowl", pool, coast: "E", rng: makeRng(seed) });
    assert.equal(m.items.proteins.id, "p1");
  }
});

test("reroll keeps locked ingredients and the grams already set", () => {
  const base = generateMeal({ kind: "bowl", pool, rng: makeRng(7) });
  base.keep = { proteins: true };
  base.grams[base.items.proteins.id] = 200;
  const kept = base.items.proteins;
  const next = rerollMeal(base, { pool, rng: makeRng(99) });
  assert.equal(next.items.proteins.id, kept.id);
  assert.equal(next.grams[kept.id], 200);
  assert.deepEqual(next.keep, { proteins: true });
});

test("applyRandom leaves locked slots untouched", () => {
  const week = emptyWeek();
  week.Mon.lunch = generateMeal({ kind: "bowl", pool, rng: makeRng(1) });
  week.Mon.locked.lunch = true;
  const before = week.Mon.lunch;
  const next = applyRandom(week, { pool, rng: makeRng(2) });
  assert.deepEqual(next.Mon.lunch, before);
  assert.ok(next.Mon.dinner, "unlocked empty slot got a meal");
  assert.ok(next.Tue.breakfast, "unlocked slot got a meal");
});

test("fillGaps only fills empty slots", () => {
  const week = emptyWeek();
  week.Mon.lunch = generateMeal({ kind: "bowl", pool, rng: makeRng(1) });
  const next = fillGaps(week, { pool, rng: makeRng(2) });
  assert.deepEqual(next.Mon.lunch, week.Mon.lunch);
  assert.ok(next.Mon.dinner);
});

// ---- shopping ----
test("shopping aggregates the same food across the week", () => {
  const week = emptyWeek();
  week.Mon.lunch = generateMeal({ kind: "bowl", pool: { ...pool, proteins: [salmon] }, rng: makeRng(1) });
  week.Tue.lunch = generateMeal({ kind: "bowl", pool: { ...pool, proteins: [salmon] }, rng: makeRng(2) });
  const salmonLine = aggregateWeek(week).find(l => l.food.id === "p5");
  assert.equal(salmonLine.grams, 280);
});

test("pack size rounds up to whole packs", () => {
  const lentils = food("g7", "Lentils", "grains", { packGrams: 454, packLabel: "bag", defaultGrams: 120 });
  const week = emptyWeek();
  week.Mon.lunch = { kind: "bowl", items: { proteins: null, grains: lentils, veggies: null, sauces: null, finishers: [] }, grams: { g7: 300 }, keep: {} };
  week.Tue.lunch = { kind: "bowl", items: { proteins: null, grains: lentils, veggies: null, sauces: null, finishers: [] }, grams: { g7: 300 }, keep: {} };
  const [line] = buyLines(week, { unit: "g" });
  assert.equal(line.grams, 600);
  assert.equal(line.packs, 2);
  assert.equal(buyText(line), "2 bags (need 600 g)");
});

test("checked items are excluded from the buy list", () => {
  const week = emptyWeek();
  week.Mon.lunch = generateMeal({ kind: "bowl", pool, rng: makeRng(3) });
  const all = buyLines(week);
  const first = all[0].id;
  const rest = buyLines(week, { checked: new Set([first]) });
  assert.equal(rest.length, all.length - 1);
  assert.ok(!rest.some(l => l.id === first));
});

// ---- exports ----
test("Daily Why Total row equals the sum of the group rows", () => {
  const day = {
    breakfast: generateMeal({ kind: "breakfast", pool, rng: makeRng(5) }),
    lunch: generateMeal({ kind: "bowl", pool, rng: makeRng(6) }),
    dinner: null,
  };
  const rows = dailyWhyRows(day, "2026-12-29");
  const body = rows.slice(1);
  const total = body.at(-1);
  const groups = body.slice(0, -1);
  assert.equal(total[1], "Total");
  for (const col of [2, 3, 4, 5]) {
    const sum = groups.reduce((s, r) => s + Number(r[col]), 0);
    assert.equal(Number(total[col]).toFixed(1), sum.toFixed(1), `column ${col}`);
  }
  assert.equal(total[6], "false", "dinner unplanned means Completed=false");
});

test("Completed is true only when all three slots are planned", () => {
  const meal = generateMeal({ kind: "bowl", pool, rng: makeRng(8) });
  const day = { breakfast: generateMeal({ kind: "breakfast", pool, rng: makeRng(9) }), lunch: meal, dinner: meal };
  const rows = dailyWhyRows(day, "2026-12-29");
  assert.ok(rows.slice(1).every(r => r[6] === "true"));
});

test("recipe text uses each food's own unit", () => {
  const meal = { kind: "bowl", items: { proteins: salmon, grains: farro, veggies: cucumber, sauces: hummus, finishers: [oil] },
    grams: { p5: 140, g3: 120, v2: 80, s2: 45, f4: 15 }, keep: {} };
  const lines = recipeText(meal, "g").split("\n");
  assert.equal(lines[0], "140 g Salmon");
  assert.equal(lines.at(-1), "1 tbsp Good Olive Oil");
});

test("day totals text includes net carbs, not plain carbs", () => {
  const meal = generateMeal({ kind: "bowl", pool, rng: makeRng(4) });
  assert.match(dayTotalsText({ lunch: meal, breakfast: null, dinner: null }), /net carbs: /);
});

test("cronometer text has header, rows, and a TOTAL line", () => {
  const meal = generateMeal({ kind: "bowl", pool, rng: makeRng(4) });
  const lines = cronometerText("Lunch", meal).split("\n");
  assert.match(lines[0], /Cronometer Reference/);
  assert.match(lines.at(-1), /^TOTAL,/);
  assert.equal(mealEntries(meal).length + 3, lines.length);
});
