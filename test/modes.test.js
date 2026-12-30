import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyWeek, slotKind, applyRandom, makeRng } from "../src/domain/planner.js";

const food = (id, category, extra = {}) => ({ id, name: id, category, defaultGrams: 100, favorite: false, disliked: false, outOfStock: false, nutritionPer100g: { kcal: 100, proteinG: 1, carbsG: 1, fatG: 1, fiberG: 0, sodiumMg: 0 }, ...extra });
const pool = {
  proteins: [food("p1", "proteins")], grains: [food("g1", "grains")], veggies: [food("v1", "veggies")], sauces: [food("s1", "sauces")],
  finishers: [food("f1", "finishers"), food("f2", "finishers")],
  base: [food("b1", "base")], fruit: [food("fr1", "fruit")], toppings: [food("t1", "toppings")], bread: [food("br1", "bread")],
  bfinishers: [food("bf1", "bfinishers"), food("bf2", "bfinishers")],
};

test("slot kind follows the per-slot mode; breakfast is always breakfast-style", () => {
  const week = emptyWeek();
  assert.equal(slotKind(week, "Mon", "lunch"), "bowl");
  week.Mon.mode.lunch = "breakfast";
  assert.equal(slotKind(week, "Mon", "lunch"), "breakfast");
  assert.equal(slotKind(week, "Mon", "breakfast"), "breakfast");
});

test("random roll honours a breakfast-style lunch", () => {
  const week = emptyWeek();
  week.Mon.mode.lunch = "breakfast";
  const next = applyRandom(week, { pool, rng: makeRng(1) });
  assert.equal(next.Mon.lunch.kind, "breakfast");
  assert.ok(next.Mon.lunch.items.base, "breakfast base present");
  assert.equal(next.Mon.dinner.kind, "bowl");
});
