import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyWeek, generateMeal, makeRng } from "../src/domain/planner.js";
import { buyLinesBySection, sectionFor } from "../src/domain/shopping.js";

const food = (id, name, extra = {}) => ({ id, name, defaultGrams: 100, favorite: false, disliked: false, outOfStock: false, nutritionPer100g: { kcal: 1, proteinG: 1, carbsG: 1, fatG: 1, fiberG: 0, sodiumMg: 0 }, ...extra });

test("foods group by the category they were used in, with an override", () => {
  assert.equal(sectionFor(food("v2", "Cucumber"), "veggies"), "Produce");
  assert.equal(sectionFor(food("p5", "Salmon"), "proteins"), "Protein");
  assert.equal(sectionFor(food("x", "Honey"), "toppings"), "Nuts & toppings");
  assert.equal(sectionFor(food("x", "Honey", { section: "Pantry & sauces" }), "toppings"), "Pantry & sauces");
});

test("buy list is grouped and ordered by store section", () => {
  const pool = {
    proteins: [food("p5", "Salmon")], veggies: [food("v2", "Cucumber")], grains: [food("g3", "Farro")],
    finishers: [food("f3", "Lemon")], sauces: [food("s2", "Hummus")],
  };
  pool.finishers.push(food("f4", "Oil"));
  const week = emptyWeek();
  week.Mon.lunch = generateMeal({ kind: "bowl", pool: { ...pool, proteins: [pool.proteins[0]], veggies: [pool.veggies[0]], grains: [pool.grains[0]], sauces: [pool.sauces[0]] }, rng: makeRng(3) });
  const groups = buyLinesBySection(week);
  const order = groups.map(g => g.section);
  const expected = ["Produce", "Protein", "Grains & legumes", "Pantry & sauces", "Spices & finishers"].filter(s => order.includes(s));
  assert.deepEqual(order, expected);
});
