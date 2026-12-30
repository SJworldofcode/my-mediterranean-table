// Persistence. New keys are _v5 (meals store grams by food id). Existing _v4 data is migrated once.
import { SEED } from "./data/seed.js";
import { DAYS, SLOTS, kindForSlot, categoriesFor } from "../src/domain/meal.js";
import { emptyWeek } from "../src/domain/planner.js";

const KEYS = {
  pantry: "med_table_pantry_v5",
  week: "med_table_week_v5",
  settings: "med_table_settings_v5",
  v4: {
    ingredients: "med_table_ingredients_v4",
    breakfast: "med_table_breakfast_v4",
    weekPlan: "med_table_week_plan_v4",
    unit: "med_table_unit_v4",
    coast: "med_table_coast_v4",
  },
};

const seedById = new Map();
for (const group of [SEED.pantry, SEED.breakfast]) {
  for (const arr of Object.values(group)) for (const f of arr) seedById.set(f.id, f);
}
const coastOf = (id) => seedById.get(id)?.coast || "G";

export function normalizeFood(f) {
  return { ...f, coast: f.coast || coastOf(f.id) };
}

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

// Pantry model: each food lives under exactly one category, with availability checkboxes per meal slot.
//   categories: proteins, grains, veggies, sauces, finishers, base, fruit, toppings
//   slots: { breakfast, lunch, dinner } booleans
// Older data used separate `bread` (breakfast grain) and `bfinishers` lists. Those fold into grains and finishers.
export const POOL_CATS = ["proteins", "grains", "veggies", "sauces", "finishers", "base", "fruit", "toppings"];
const BREAKFAST_ONLY_CATS = ["base", "fruit", "toppings"];

export function normalizePool(old) {
  const out = Object.fromEntries(POOL_CATS.map(c => [c, []]));
  const seen = new Set();
  for (const [key, arr] of Object.entries(old || {})) {
    const cat = key === "bread" ? "grains" : key === "bfinishers" ? "finishers" : key;
    if (!out[cat]) continue;
    const breakfastGrainOrFinish = key === "bread" || key === "bfinishers";
    const defaults = (BREAKFAST_ONLY_CATS.includes(cat) || breakfastGrainOrFinish)
      ? { breakfast: true, lunch: false, dinner: false }
      : { breakfast: false, lunch: true, dinner: true };
    for (const f of arr || []) {
      if (seen.has(f.id)) continue;
      seen.add(f.id);
      out[cat].push({ ...normalizeFood(f), category: cat, slots: f.slots || defaults });
    }
  }
  return out;
}

export function seedPool() {
  const pool = {};
  for (const group of [SEED.pantry, SEED.breakfast]) {
    for (const [cat, arr] of Object.entries(group)) pool[cat] = structuredClone(arr);
  }
  return pool;
}

// v4 meals: main foods under category keys, grams under category keys, extras under extras keys.
// v5 meals: items under category keys, grams under food ids.
function migrateMeal(old, slot) {
  if (!old) return null;
  const kind = kindForSlot(slot);
  const { cats, extras } = categoriesFor(kind);
  const oldGrams = old.grams || {};
  const items = {};
  const grams = {};
  for (const c of cats) {
    const food = old[c] ? normalizeFood(old[c]) : null;
    items[c] = food;
    if (food) grams[food.id] = oldGrams[c] ?? food.defaultGrams ?? 0;
  }
  items[extras] = (old[extras] || []).map(f => {
    const food = normalizeFood(f);
    grams[food.id] = oldGrams[food.id] ?? food.defaultGrams ?? 0;
    return food;
  });
  return { kind, items, grams, keep: {} };
}

function normalizeMeal(m) {
  if (!m) return null;
  const items = {};
  for (const [k, v] of Object.entries(m.items || {})) {
    items[k] = Array.isArray(v) ? v.map(normalizeFood) : (v ? normalizeFood(v) : null);
  }
  return { ...m, items, keep: m.keep || {} };
}

export function loadState() {
  let pool = read(KEYS.pantry, null);
  let week = read(KEYS.week, null);
  let settings = read(KEYS.settings, null);

  if (!pool) {
    const v4i = read(KEYS.v4.ingredients, null);
    const v4b = read(KEYS.v4.breakfast, null);
    pool = { ...seedPool(), ...(v4i || {}), ...(v4b || {}) };
  }
  pool = normalizePool(pool);

  if (!week) {
    const v4 = read(KEYS.v4.weekPlan, null);
    week = emptyWeek();
    if (v4) {
      for (const d of DAYS) for (const s of SLOTS) {
        week[d][s] = migrateMeal(v4[d]?.[s], s);
        week[d].locked[s] = !!v4[d]?.locked?.[s];
      }
    }
  } else {
    for (const d of DAYS) for (const s of SLOTS) week[d][s] = normalizeMeal(week[d][s]);
  }

  if (!settings) {
    settings = { unit: read(KEYS.v4.unit, "g"), coast: read(KEYS.v4.coast, null) };
  }
  // Baseline for change detection: loading must not look like an edit.
  for (const name of SYNC_NAMES) lastJson[name] = JSON.stringify({ pantry: pool, week, settings }[name]);
  return { pool, week, settings };
}

// ---------- sync bookkeeping ----------
// Each synced value has a local "updated_at" (ms). It only moves when the content really changes,
// so simply opening the app never pushes stale data over a newer copy on the server.
export const SYNC_NAMES = ["pantry", "week", "settings"];
const META_KEY = "med_table_sync_v5";
const lastJson = {};
const listeners = new Set();

export function localMeta() {
  return read(META_KEY, {});
}

export function onLocalChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function saveState(S) {
  const values = { pantry: S.pool, week: S.week, settings: S.settings };
  const storage = { pantry: KEYS.pantry, week: KEYS.week, settings: KEYS.settings };
  const meta = localMeta();
  let changed = false;
  for (const name of SYNC_NAMES) {
    const json = JSON.stringify(values[name]);
    if (json === lastJson[name]) continue;
    lastJson[name] = json;
    meta[name] = Date.now();
    write(storage[name], values[name]);
    changed = true;
  }
  if (changed) {
    write(META_KEY, meta);
    listeners.forEach(fn => fn());
  }
}

// Apply a value from the server (used by sync). Does not count as a local edit.
export function applyRemote(name, value, updatedAt) {
  const storage = { pantry: KEYS.pantry, week: KEYS.week, settings: KEYS.settings }[name];
  write(storage, value);
  lastJson[name] = JSON.stringify(value);
  const meta = localMeta();
  meta[name] = updatedAt;
  write(META_KEY, meta);
}

export function readStored(name) {
  const storage = { pantry: KEYS.pantry, week: KEYS.week, settings: KEYS.settings }[name];
  return read(storage, null);
}
