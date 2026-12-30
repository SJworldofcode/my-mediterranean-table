// Planner: pure functions. Randomness is injected (rng) so results are testable and repeatable.
import { DAYS, SLOTS, kindForSlot, categoriesFor, mealEntries } from "./meal.js";

// Small seeded PRNG (mulberry32). Returns a function giving numbers in [0, 1).
export function makeRng(seed = Date.now()) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const inCoast = (food, coast) =>
  !coast || (food.coast || "G") === "G" || food.coast === coast;

// Candidate foods for a category: not disliked, in stock, preferably in the chosen coast.
// Falls back to any in-stock food if the coast leaves nothing.
export function candidates(pool, cat, coast) {
  const all = (pool[cat] || []).filter(f => !f.disliked && !f.outOfStock);
  const inC = all.filter(f => inCoast(f, coast));
  return inC.length ? inC : all;
}

// Favorites count three times in the draw.
function pickWeighted(list, rng) {
  const total = list.reduce((sum, f) => sum + (f.favorite ? 3 : 1), 0);
  let r = rng() * total;
  for (const f of list) {
    r -= f.favorite ? 3 : 1;
    if (r < 0) return f;
  }
  return list[list.length - 1];
}

function pickMany(list, rng, n) {
  const pool = [...list];
  const out = [];
  while (out.length < n && pool.length) {
    const f = pickWeighted(pool, rng);
    out.push(f);
    pool.splice(pool.indexOf(f), 1);
  }
  return out;
}

const mealFoods = (meal) => mealEntries(meal).map(e => e.food);

// badPairs: [[idA, idB], ...]. A meal violates if both ids are present.
export function violatesRules(meal, badPairs = []) {
  const ids = new Set(mealFoods(meal).map(f => f.id));
  return badPairs.some(([a, b]) => ids.has(a) && ids.has(b));
}

// Generate one meal. `keep` holds foods to reuse as-is (category -> food, extras -> food[]).
export function generateMeal({
  kind, pool, coast = null, badPairs = [], keep = {}, rng = Math.random,
  extrasCount = 2, maxAttempts = 25,
}) {
  const { cats, extras } = categoriesFor(kind);
  let meal = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const items = {};
    for (const cat of cats) {
      if (keep[cat]) { items[cat] = keep[cat]; continue; }
      const list = candidates(pool, cat, coast);
      items[cat] = list.length ? pickWeighted(list, rng) : null;
    }
    items[extras] = keep[extras] ? keep[extras] : pickMany(candidates(pool, extras, coast), rng, extrasCount);

    const grams = {};
    const candidate = { kind, items, grams, keep: {} };
    for (const f of mealFoods(candidate)) grams[f.id] = f.defaultGrams ?? 0;
    meal = candidate;
    if (!violatesRules(meal, badPairs)) break;
  }
  return meal;
}

// Reroll a meal: kept ingredients and the grams already set stay; everything else is rolled.
export function rerollMeal(meal, ctx) {
  const kind = meal?.kind ?? ctx.kind;
  const { cats, extras } = categoriesFor(kind);
  const flags = meal?.keep || {};
  const keep = {};
  if (meal) {
    for (const cat of cats) if (flags[cat] && meal.items?.[cat]) keep[cat] = meal.items[cat];
    if (flags[extras] && meal.items?.[extras]?.length) keep[extras] = meal.items[extras];
  }
  const next = generateMeal({ ...ctx, kind, keep });
  if (meal) {
    for (const value of Object.values(keep)) {
      for (const f of Array.isArray(value) ? value : [value]) {
        next.grams[f.id] = meal.grams?.[f.id] ?? f.defaultGrams ?? 0;
      }
    }
  }
  next.keep = { ...flags };
  return next;
}

export function emptyWeek() {
  const week = {};
  for (const d of DAYS) {
    week[d] = {
      breakfast: null, lunch: null, dinner: null,
      locked: { breakfast: false, lunch: false, dinner: false },
      // Lunch and dinner can be bowls or breakfast-style bowls. Breakfast is always breakfast-style.
      mode: { lunch: "bowl", dinner: "bowl" },
    };
  }
  return week;
}

// Kind of meal a slot produces: "breakfast" (breakfast-style) or "bowl".
export function slotKind(week, day, slot) {
  if (slot === "breakfast") return "breakfast";
  return week[day]?.mode?.[slot] || kindForSlot(slot);
}

// Pool for one slot. ctx.poolFor(kind, slot) lets the caller pick foods by meal and slot;
// otherwise ctx.pool is used for every slot.
function poolForSlot(ctx, kind, slot) {
  return ctx.poolFor ? ctx.poolFor(kind, slot) : ctx.pool;
}

// Reroll every unlocked slot. Locked slots are returned untouched.
export function applyRandom(week, ctx) {
  const next = structuredClone(week);
  for (const d of DAYS) for (const s of SLOTS) {
    if (week[d].locked?.[s]) continue;
    const kind = slotKind(week, d, s);
    next[d][s] = rerollMeal(week[d][s], { ...ctx, kind, pool: poolForSlot(ctx, kind, s) });
  }
  return next;
}

// Fill only empty slots (locked or not). Existing meals are kept.
export function fillGaps(week, ctx) {
  const next = structuredClone(week);
  for (const d of DAYS) for (const s of SLOTS) {
    if (next[d][s]) continue;
    const kind = slotKind(week, d, s);
    next[d][s] = generateMeal({ ...ctx, kind, pool: poolForSlot(ctx, kind, s) });
  }
  return next;
}
