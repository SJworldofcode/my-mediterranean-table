// Mediterranean Table — local web app on top of src/domain. No framework, no build step.
import { DAYS, SLOTS, kindForSlot, categoriesFor, mealEntries, BOWL_CATS, BREAKFAST_CATS } from "../src/domain/meal.js";
import { rerollMeal, applyRandom, fillGaps, generateMeal } from "../src/domain/planner.js";
import { formatAmount, toUnitValue, fromUnitValue, gramsPerUnit, unitOf, UNIT_OPTIONS, UNIT_LABEL, MASS_UNITS } from "../src/domain/units.js";
import { buyLines, buyText } from "../src/domain/shopping.js";
import { dailyWhyRows, toCsv, recipeText, cronometerText, mealTotals, dayTotals, dayTotalsText } from "../src/domain/exports.js";
import { nutritionFor, sumNutrition, netCarbs } from "../src/domain/nutrition.js";
import { loadState, saveState, seedPool } from "./store.js";
import { initSync } from "./sync.js";

const CATEGORY_LABEL = {
  proteins: "Protein", grains: "Grain", veggies: "Veggies", sauces: "Sauce", finishers: "Finishing Touch",
  base: "Base", fruit: "Fruit", toppings: "Toppings", bread: "Grain", bfinishers: "Finishing Touch",
};
const SLOT_LABEL = { breakfast: "Breakfast", lunch: "Lunch Bowl", dinner: "Dinner Bowl" };
const ALL_CATS = [...BOWL_CATS, "finishers", ...BREAKFAST_CATS, "bfinishers"];
const BLANK_FORM = { name: "", emoji: "", cat: "proteins", qty: "1", unit: "g", unitGrams: "", kcal: "", p: "", c: "", f: "", fib: "", na: "" };

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isoDate = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// ---------- state ----------
const S = {
  ...loadState(),
  view: "planner",
  day: "Mon",
  slot: "lunch",
  exportDate: isoDate(),
  onHand: new Set(),
  pForm: { ...BLANK_FORM },
  glossary: null,
  status: "",
  design: {
    isBfast: false, day: "Mon", slot: "lunch",
    pick: { proteins: "p1", grains: "g3", veggies: "v2", sauces: "s2", finishers: ["f3", "f4"], base: "b1", fruit: "fr1", toppings: "t1", bread: "br1", bfinishers: ["bf1", "bf2"] },
  },
};
const params = new URLSearchParams(location.search);
if (DAYS.includes(params.get("day"))) { S.day = params.get("day"); S.view = "day"; }
if (SLOTS.includes(params.get("slot"))) S.slot = params.get("slot");

const ctx = (kind) => ({ pool: S.pool, coast: S.settings.coast, badPairs: [], rng: Math.random, ...(kind ? { kind } : {}) });
const unitFor = (food) => unitOf(food, S.settings.unit);

let statusTimer = null;
function flash(msg) {
  S.status = msg;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { S.status = ""; render(); }, 2400);
}

function commit(fn) {
  fn();
  saveState(S);
  render();
}

// Change a food everywhere it lives: pantry and every planned meal copy.
function updateFood(id, patch) {
  const apply = arr => arr.map(x => x.id === id ? { ...x, ...patch } : x);
  for (const c of Object.keys(S.pool)) S.pool[c] = apply(S.pool[c]);
  for (const d of DAYS) for (const s of SLOTS) {
    const m = S.week[d][s];
    if (!m) continue;
    for (const c of Object.keys(m.items)) {
      const v = m.items[c];
      if (Array.isArray(v)) m.items[c] = apply(v);
      else if (v?.id === id) m.items[c] = { ...v, ...patch };
    }
  }
}

function copy(text, label) {
  navigator.clipboard?.writeText(text).then(() => flash(`Copied ${label}`), () => flash("Copy blocked by browser"));
}

function download(filename, csv) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8;" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  a.click();
  URL.revokeObjectURL(url);
}

// ---------- shared pieces ----------
const lockBtn = (on, title = "") =>
  `<button class="lock ${on ? "on" : ""}" title="${esc(title)}" data-act="none">${on ? "🔒" : "🔓"}</button>`;

function nutritionBar(totals, unit) {
  const cell = (label, value) => `<div><div class="muted">${label}</div><b>${value}</b></div>`;
  return `<div class="nbar">
    ${cell("Kcal", Math.round(totals.kcal))}
    ${cell("Protein", totals.proteinG.toFixed(1) + "g")}
    ${cell("Carbs", totals.carbsG.toFixed(1) + "g")}
    ${cell("Fat", totals.fatG.toFixed(1) + "g")}
    ${cell("Fiber", totals.fiberG.toFixed(1) + "g")}
    ${cell("Qty", formatAmount(totals.grams, null, unit))}
  </div>`;
}

const coastSelect = () => `
  <select data-field="coast">
    <option value="">All coasts</option>
    ${["N", "E", "S", "W"].map(c => `<option value="${c}" ${S.settings.coast === c ? "selected" : ""}>${{ N: "🟦 North", E: "🟩 East", S: "🟧 South", W: "🟥 West" }[c]}</option>`).join("")}
  </select>`;

// ---------- views ----------
function viewPlanner() {
  const cards = DAYS.map(day => {
    const kcal = SLOTS.reduce((a, s) => a + mealTotals(S.week[day][s]).kcal, 0);
    const slots = SLOTS.map(slot => {
      const m = S.week[day][slot];
      const locked = !!S.week[day].locked[slot];
      const main = m ? (m.items[slot === "breakfast" ? "base" : "proteins"] || m.items[slot === "breakfast" ? "fruit" : "grains"]) : null;
      const active = S.day === day && S.slot === slot;
      return `<div class="tile ${active ? "active" : ""}" data-act="pick" data-day="${day}" data-slot="${slot}">
        <div class="tile-head"><span>${SLOT_LABEL[slot]}</span>
          <button class="lock-pill ${locked ? "on" : ""}" data-act="slotLock" data-day="${day}" data-slot="${slot}">${locked ? "🔒 Locked" : "🔓 Open"}</button></div>
        <div class="small">${m ? `${esc(main?.emoji || "🍽")} ${esc(main?.name || "Meal")}` : '<i class="muted">Empty</i>'}</div>
      </div>`;
    }).join("");
    return `<div class="day ${S.day === day ? "selected" : ""}"><div class="row between"><b>${day}</b><span class="muted small">${Math.round(kcal)} kcal</span></div>${slots}</div>`;
  }).join("");

  const m = S.week[S.day][S.slot];
  const locked = !!S.week[S.day].locked[S.slot];
  const inspect = m
    ? `<div class="row between wrap">
         <div class="row wrap"><button class="btn-out" data-act="copyCron" data-day="${S.day}" data-slot="${S.slot}">Copy Cronometer</button>
         <button class="btn-out" data-act="copyRecipe" data-day="${S.day}" data-slot="${S.slot}">Copy Recipe Text</button></div>
         <div class="row wrap">
           <button class="btn" data-act="reroll" data-day="${S.day}" data-slot="${S.slot}" ${locked ? "disabled" : ""}>🎲 Reroll Slot</button>
           <button class="btn-out" data-act="clearSlot" data-day="${S.day}" data-slot="${S.slot}" ${locked ? "disabled" : ""}>Clear</button>
         </div></div>
       ${nutritionBar(mealTotals(m), S.settings.unit)}
       <ul class="list">${mealEntries(m).map(({ food, grams }) => `<li><span>${esc(food.emoji)} <b>${esc(food.name)}</b></span><span>${formatAmount(grams, food, S.settings.unit)}</span></li>`).join("")}</ul>`
    : `<p class="muted">Slot is empty. Use Reroll, Apply Random, or Design.</p>`;

  return `
    <div class="card row wrap">
      <button class="btn gold" data-act="applyRandom">🎲 Apply Random to Unlocked</button>
      <button class="btn-out" data-act="fillGaps">Fill Empty Slots</button>
      <button class="btn-out" data-act="lockAll" data-on="1">🔒 Lock All</button>
      <button class="btn-out" data-act="lockAll" data-on="">🔓 Unlock All</button>
      <button class="btn-out" data-act="clearUnlocked">🧹 Clear Unlocked</button>
      ${coastSelect()}
      <button class="btn-out" data-act="weekCsv">⬇ Week CSV</button>
    </div>
    <div class="days">${cards}</div>
    <div class="card">
      <div class="row between wrap"><h3>${S.day} — ${SLOT_LABEL[S.slot]}</h3>
        <button class="btn-out small" data-act="view" data-view="day">Open ${S.day} Day Plan →</button></div>
      ${inspect}
    </div>`;
}

function viewDay() {
  const day = S.week[S.day];
  const t = dayTotals(day);
  const slotCards = SLOTS.map(slot => {
    const m = day[slot];
    const isBf = slot === "breakfast";
    const locked = !!day.locked[slot];
    const { extras } = categoriesFor(kindForSlot(slot));
    const rows = m ? mealEntries(m).map(({ cat, food, grams }) => {
      const u = unitFor(food);
      const main = cat !== extras;
      const kept = !!m.keep?.[cat];
      return `<div class="item">
        <div class="row wrap">
          ${main ? `<button class="keep ${kept ? "on" : ""}" data-act="keep" data-day="${S.day}" data-slot="${slot}" data-cat="${cat}" title="Keep this when rerolling">${kept ? "🔒 Keep" : "🔓 Reroll"}</button>` : ""}
          <span>${esc(food.emoji)} <b>${esc(food.name)}</b> <span class="muted small">(${Math.round(nutritionFor(food, grams).kcal)} kcal)</span></span>
          ${GLOSSARY_OK(food.id) ? `<button class="plain" data-act="gloss" data-id="${food.id}">ℹ️</button>` : ""}
        </div>
        <div class="row">
          <input type="number" class="qty" value="${toUnitValue(grams, food, u)}" step="${u === "g" ? 5 : u === "oz" ? 0.5 : u === "each" ? 1 : 0.25}"
            data-field="grams" data-day="${S.day}" data-slot="${slot}" data-id="${food.id}" />
          <select data-field="foodUnit" data-id="${food.id}">${UNIT_OPTIONS.map(x => `<option value="${x}" ${x === u ? "selected" : ""}>${UNIT_LABEL[x]}</option>`).join("")}</select>
        </div>
      </div>`;
    }).join("") : "";
    return `<div class="card">
      <div class="row between wrap">
        <div class="row"><h3>${SLOT_LABEL[slot]}</h3>
          <button class="lock-pill ${locked ? "on" : ""}" data-act="slotLock" data-day="${S.day}" data-slot="${slot}">${locked ? "🔒 Slot locked" : "🔓 Slot open"}</button></div>
        <div class="row wrap">
          <button class="btn gold" data-act="reroll" data-day="${S.day}" data-slot="${slot}" ${locked ? "disabled" : ""}>🎲 Reroll</button>
          <button class="btn-out" data-act="design" data-day="${S.day}" data-slot="${slot}">Design</button>
          ${m ? `<button class="btn-out" data-act="copyRecipe" data-day="${S.day}" data-slot="${slot}">Copy Recipe Text</button>
                 <button class="btn-out" data-act="clearSlot" data-day="${S.day}" data-slot="${slot}" ${locked ? "disabled" : ""}>Clear</button>` : ""}
        </div>
      </div>
      ${m ? `${nutritionBar(mealTotals(m), S.settings.unit)}
             <p class="muted small">🔒 next to an ingredient keeps it when you reroll.</p>
             <div class="items">${rows}</div>` : `<p class="muted">No meal planned yet.</p>`}
    </div>`;
  }).join("");

  return `
    <div class="card">
      <div class="row between wrap">
        <div class="row wrap">${DAYS.map(d => `<button class="${S.day === d ? "btn" : "btn-out"} small" data-act="pickDay" data-day="${d}">${d}</button>`).join("")}</div>
        <div class="row wrap">
          ${coastSelect()}
          <button class="btn-out" data-act="copyPlan">Copy Day Plan</button>
          <button class="btn-out" data-act="copyTotals">Copy Totals</button>
          <input type="date" value="${S.exportDate}" data-field="exportDate" />
          <button class="btn" data-act="exportDaily">Export Daily Why CSV</button>
          <button class="btn gold" data-act="rerollDay">🎲 Reroll Unlocked</button>
        </div>
      </div>
      <div class="small muted" style="margin-top:8px">${S.day} daily totals · ${esc(dayTotalsText(day))}</div>
      ${nutritionBar(t, S.settings.unit)}
    </div>
    ${slotCards}`;
}

function viewDesign() {
  const d = S.design;
  const cats = d.isBfast ? BREAKFAST_CATS : BOWL_CATS;
  const selects = cats.map(cat => {
    const pool = (S.pool[cat] || []).filter(f => !f.outOfStock);
    return `<label class="field"><span class="muted small">${CATEGORY_LABEL[cat]}</span>
      <select data-field="designPick" data-cat="${cat}">
        <option value="">— None —</option>
        ${pool.map(f => `<option value="${f.id}" ${d.pick[cat] === f.id ? "selected" : ""}>${f.favorite ? "⭐ " : ""}${esc(f.emoji)} ${esc(f.name)} (${formatAmount(f.defaultGrams, f, S.settings.unit)})</option>`).join("")}
      </select></label>`;
  }).join("");
  const favs = [];
  for (const [cat, arr] of Object.entries(S.pool)) for (const f of arr) if (f.favorite) favs.push({ cat, f });

  return `
    <div class="card">
      <div class="row between wrap"><h3>Design a Meal</h3>
        <div class="row"><button class="${!d.isBfast ? "btn" : "btn-out"}" data-act="designMode" data-bf="">Bowl</button>
        <button class="${d.isBfast ? "btn gold" : "btn-out"}" data-act="designMode" data-bf="1">Breakfast</button></div></div>
      <p class="muted small">Choose "None" to leave a group out of the meal. Out-of-stock items are hidden.</p>
      <div class="grid-fields">${selects}</div>
      <div class="row wrap" style="margin-top:12px">
        <select data-field="designDay">${DAYS.map(x => `<option ${x === d.day ? "selected" : ""}>${x}</option>`).join("")}</select>
        ${d.isBfast ? "" : `<select data-field="designSlot"><option value="lunch" ${d.slot === "lunch" ? "selected" : ""}>Lunch Bowl</option><option value="dinner" ${d.slot === "dinner" ? "selected" : ""}>Dinner Bowl</option></select>`}
        <button class="btn" data-act="assign">➕ Assign Custom Meal</button>
      </div>
    </div>
    <div class="card">
      <h3>Pull from Favorites (${favs.length})</h3>
      ${favs.length ? `<div class="grid-fields">${favs.map(({ cat, f }) => `<div class="item row between"><span><b>${esc(f.emoji)} ${esc(f.name)}</b><br><span class="muted small">${CATEGORY_LABEL[cat]}</span></span>
        <button class="btn-out small" data-act="useFav" data-cat="${cat}" data-id="${f.id}">Use</button></div>`).join("")}</div>` : `<p class="muted">Star items in Pantry to pull them here.</p>`}
    </div>`;
}

function viewShopping() {
  const lines = buyLines(S.week, { unit: S.settings.unit, checked: S.onHand });
  const all = buyLines(S.week, { unit: S.settings.unit });
  return `
    <div class="card">
      <div class="row between wrap"><h3>Shopping List</h3>
        <div class="row"><button class="btn-out" data-act="copyShopping">Copy List</button>
        <button class="btn-out" data-act="clearChecks">Clear Checks</button></div></div>
      ${all.length === 0 ? `<p class="muted">No meals planned yet.</p>` : all.map(l => {
        const on = S.onHand.has(l.id);
        return `<label class="shop ${on ? "done" : ""}"><span><input type="checkbox" data-field="check" data-id="${l.id}" ${on ? "checked" : ""}/> ${esc(l.name)}</span><b>${esc(buyText(l))}</b></label>`;
      }).join("")}
      ${lines.length !== all.length ? `<p class="muted small">${all.length - lines.length} checked off.</p>` : ""}
    </div>`;
}

function viewPantry() {
  const form = S.pForm;
  const rows = Object.entries(S.pool).map(([cat, items]) => `
    <h4 class="cat">${CATEGORY_LABEL[cat] || cat}</h4>
    <div class="grid-fields">${items.map(food => {
      const u = unitFor(food);
      const mass = MASS_UNITS.includes(u);
      return `<div class="item ${food.outOfStock ? "dim" : ""}">
        <div class="row between"><span>${esc(food.emoji)} ${esc(food.name)}${food.outOfStock ? ' <i class="out">· out of stock</i>' : ""}</span>
          <span class="row">
            <button class="plain ${food.favorite ? "" : "faint"}" data-act="toggleFood" data-id="${food.id}" data-field="favorite" title="Favorite">⭐</button>
            <button class="plain ${food.disliked ? "" : "faint"}" data-act="toggleFood" data-id="${food.id}" data-field="disliked" title="Never pick at random">👎</button>
            <button class="plain del" data-act="delFood" data-id="${food.id}" title="Delete">✕</button></span></div>
        <div class="row wrap">
          <input type="number" class="qty" value="${toUnitValue(food.defaultGrams, food, u)}" data-field="defaultQty" data-id="${food.id}" />
          <select data-field="foodUnit" data-id="${food.id}">${UNIT_OPTIONS.map(x => `<option value="${x}" ${x === u ? "selected" : ""}>${UNIT_LABEL[x]}</option>`).join("")}</select>
          ${mass ? "" : `<span class="muted small">= <input type="number" class="qty" value="${gramsPerUnit(food, u)}" data-field="unitGrams" data-id="${food.id}" /> g</span>`}
        </div>
        <div class="row wrap small">
          <span class="muted">Pack:</span>
          <input type="number" class="qty" placeholder="g" value="${food.packGrams || ""}" data-field="packGrams" data-id="${food.id}" />
          <span class="muted">g per</span>
          <input type="text" class="pack" placeholder="bag, can…" value="${esc(food.packLabel || "")}" data-field="packLabel" data-id="${food.id}" />
          <button class="btn-out small" style="margin-left:auto" data-act="toggleFood" data-id="${food.id}" data-field="outOfStock">${food.outOfStock ? "Back in stock" : "Mark out"}</button>
        </div></div>`;
    }).join("")}</div>`).join("");

  return `
    <div class="card">
      <h3>Add a Food</h3>
      <div class="row wrap">
        <label class="field">Name<input value="${esc(form.name)}" data-form="name" /></label>
        <label class="field">Emoji<input value="${esc(form.emoji)}" data-form="emoji" class="emoji" /></label>
        <label class="field">Category<select data-form="cat">${ALL_CATS.map(c => `<option value="${c}" ${form.cat === c ? "selected" : ""}>${CATEGORY_LABEL[c]}${BREAKFAST_CATS.includes(c) || c === "bfinishers" ? " (breakfast)" : ""}</option>`).join("")}</select></label>
        <label class="field">Default qty<input type="number" value="${form.qty}" data-form="qty" class="qty" /></label>
        <label class="field">Unit<select data-form="unit">${UNIT_OPTIONS.map(x => `<option value="${x}" ${form.unit === x ? "selected" : ""}>${UNIT_LABEL[x]}</option>`).join("")}</select></label>
        ${MASS_UNITS.includes(form.unit) ? "" : `<label class="field">g per 1 ${UNIT_LABEL[form.unit]}<input type="number" value="${form.unitGrams}" data-form="unitGrams" class="qty" /></label>`}
        ${[["kcal", "kcal/100g"], ["p", "Protein g"], ["c", "Carbs g"], ["f", "Fat g"], ["fib", "Fiber g"], ["na", "Sodium mg"]].map(([k, l]) => `<label class="field">${l}<input type="number" value="${form[k]}" data-form="${k}" class="qty" /></label>`).join("")}
        <button class="btn" data-act="addFood">➕ Add</button>
      </div>
      <p class="muted small">Nutrition is per 100 g. Leave blanks at 0 if unknown.</p>
    </div>
    <div class="card"><h3>Pantry</h3>
      <p class="muted small">Quantity and unit per item. "Mark out" keeps an item without it being picked for random meals.</p>
      ${rows}</div>`;
}

function GLOSSARY_OK(id) { return !!SEED_GLOSSARY[id]; }
import { SEED } from "./data/seed.js";
const SEED_GLOSSARY = SEED.glossary;

// ---------- render ----------
function render() {
  const nav = [["planner", "7-Day Planner"], ["day", "Day Plan"], ["design", "Design / Favorites"], ["shopping", "Shopping"], ["pantry", "Pantry"]];
  const view = { planner: viewPlanner, day: viewDay, design: viewDesign, shopping: viewShopping, pantry: viewPantry }[S.view]();
  const glossary = S.glossary && SEED_GLOSSARY[S.glossary]
    ? `<div class="modal" data-act="closeGloss"><div class="sheet" onclick="event.stopPropagation()">
        <div class="row between"><b>${esc(SEED_GLOSSARY[S.glossary] && findFood(S.glossary)?.name)}</b><button class="plain" data-act="closeGloss">✕</button></div>
        <p><b>What:</b> ${esc(SEED_GLOSSARY[S.glossary].what)}</p><p><b>Use:</b> ${esc(SEED_GLOSSARY[S.glossary].use)}</p><p><b>Find:</b> ${esc(SEED_GLOSSARY[S.glossary].find)}</p>
      </div></div>` : "";
  document.getElementById("app").innerHTML = `
    <header>
      <div><h1>🫒 Mediterranean Table</h1><div class="sub">Planner · Locks · Pantry · g / oz / tbsp</div></div>
      <div class="row">${S.status ? `<span class="pill">${esc(S.status)}</span>` : ""}
        <button class="btn-out" data-act="toggleUnit">Default: <b>${S.settings.unit === "g" ? "Grams (g)" : "Ounces (oz)"}</b></button></div>
    </header>
    <nav>${nav.map(([id, label]) => `<button class="${S.view === id ? "active" : ""}" data-act="view" data-view="${id}">${label}</button>`).join("")}</nav>
    <main>${view}</main>${glossary}`;
}

function findFood(id) {
  for (const arr of Object.values(S.pool)) { const f = arr.find(x => x.id === id); if (f) return f; }
  return null;
}

// ---------- actions ----------
function buildDesigned() {
  const d = S.design;
  const kind = d.isBfast ? "breakfast" : "bowl";
  const { cats, extras } = categoriesFor(kind);
  const items = {}, grams = {};
  for (const c of cats) {
    const id = d.pick[c];
    const f = id ? (S.pool[c] || []).find(x => x.id === id) : null;
    items[c] = f || null;
    if (f) grams[f.id] = f.defaultGrams;
  }
  const picked = (d.pick[extras] || []).map(id => (S.pool[extras] || []).find(x => x.id === id)).filter(Boolean);
  items[extras] = picked.length ? picked : [(S.pool[extras] || [])[0]].filter(Boolean);
  items[extras].forEach(f => { grams[f.id] = f.defaultGrams; });
  return { kind, items, grams, keep: {} };
}

function weekCsv() {
  const rows = [["Day", "Slot", "Ingredient", "Grams", "Oz", "Kcal", "Protein_g", "Carbs_g", "Fat_g"]];
  for (const d of DAYS) for (const s of SLOTS) for (const { food, grams } of mealEntries(S.week[d][s])) {
    const t = nutritionFor(food, grams);
    rows.push([d, SLOT_LABEL[s], food.name, Math.round(grams), (grams / 28.3495).toFixed(1), Math.round(t.kcal), t.proteinG.toFixed(1), t.carbsG.toFixed(1), t.fatG.toFixed(1)]);
  }
  download("mediterranean-week.csv", toCsv(rows));
}

const ACTIONS = {
  view: (el) => { S.view = el.dataset.view; },
  pick: (el) => { S.day = el.dataset.day; S.slot = el.dataset.slot; },
  pickDay: (el) => { S.day = el.dataset.day; },
  toggleUnit: () => { S.settings.unit = S.settings.unit === "g" ? "oz" : "g"; },
  applyRandom: () => { const open = DAYS.reduce((n, d) => n + SLOTS.filter(s => !S.week[d].locked[s]).length, 0); S.week = applyRandom(S.week, ctx()); flash(`Rerolled ${open} unlocked slots`); },
  fillGaps: () => { S.week = fillGaps(S.week, ctx()); flash("Filled empty slots"); },
  lockAll: (el) => { const on = el.dataset.on === "1"; for (const d of DAYS) for (const s of SLOTS) S.week[d].locked[s] = on; flash(on ? "Locked all slots" : "Unlocked all slots"); },
  clearUnlocked: () => { if (!confirm("Clear every unlocked slot in the week? Locked slots stay.")) return; for (const d of DAYS) for (const s of SLOTS) if (!S.week[d].locked[s]) S.week[d][s] = null; flash("Cleared unlocked slots"); },
  slotLock: (el) => { const { day, slot } = el.dataset; S.week[day].locked[slot] = !S.week[day].locked[slot]; },
  keep: (el) => { const m = S.week[el.dataset.day][el.dataset.slot]; if (m) m.keep = { ...(m.keep || {}), [el.dataset.cat]: !m.keep?.[el.dataset.cat] }; },
  reroll: (el) => { const { day, slot } = el.dataset; if (S.week[day].locked[slot]) return flash("Slot is locked"); S.week[day][slot] = rerollMeal(S.week[day][slot], ctx(kindForSlot(slot))); },
  clearSlot: (el) => { const { day, slot } = el.dataset; if (S.week[day].locked[slot]) return flash("Slot is locked"); S.week[day][slot] = null; flash("Cleared slot"); },
  rerollDay: () => { for (const s of SLOTS) if (!S.week[S.day].locked[s]) S.week[S.day][s] = rerollMeal(S.week[S.day][s], ctx(kindForSlot(s))); flash(`Rerolled unlocked meals for ${S.day}`); },
  copyCron: (el) => { const { day, slot } = el.dataset; copy(cronometerText(`${day} ${SLOT_LABEL[slot]}`, S.week[day][slot]), "Cronometer breakdown"); },
  copyRecipe: (el) => { const { day, slot } = el.dataset; copy(recipeText(S.week[day][slot], S.settings.unit), "recipe text"); },
  copyPlan: () => {
    const day = S.week[S.day];
    copy(SLOTS.map(s => day[s] ? `${S.day} ${SLOT_LABEL[s]}: ${mealEntries(day[s]).slice(0, 4).map(e => e.food.name).join(" + ")}` : `${SLOT_LABEL[s]}: (unplanned)`).join("\n"), `${S.day} plan`);
  },
  copyTotals: () => copy(dayTotalsText(S.week[S.day]), `${S.day} totals`),
  exportDaily: () => {
    if (!S.exportDate) return flash("Pick a date first");
    download(`daily-why-${S.exportDate}-${S.day}.csv`, toCsv(dailyWhyRows(S.week[S.day], S.exportDate)));
    flash(`Exported ${S.day} for ${S.exportDate}`);
  },
  design: (el) => { S.design.isBfast = el.dataset.slot === "breakfast"; S.design.day = el.dataset.day; S.design.slot = el.dataset.slot === "breakfast" ? "lunch" : el.dataset.slot; S.view = "design"; },
  designMode: (el) => { S.design.isBfast = el.dataset.bf === "1"; },
  assign: () => {
    const { day, slot } = S.design.isBfast ? { day: S.design.day, slot: "breakfast" } : { day: S.design.day, slot: S.design.slot };
    if (S.week[day].locked[slot]) return flash(`${day} ${SLOT_LABEL[slot]} is locked`);
    S.week[day][slot] = buildDesigned();
    flash(`Assigned to ${day} ${SLOT_LABEL[slot]}`);
  },
  useFav: (el) => { S.design.pick[el.dataset.cat] = el.dataset.id; S.design.isBfast = BREAKFAST_CATS.includes(el.dataset.cat) || el.dataset.cat === "bfinishers"; flash("Loaded into Designer"); S.view = "design"; },
  copyShopping: () => copy(buyLines(S.week, { unit: S.settings.unit, checked: S.onHand }).map(l => `- ${l.name}: ${buyText(l)}`).join("\n"), "shopping list"),
  clearChecks: () => { S.onHand = new Set(); flash("Shopping checks cleared"); },
  toggleFood: (el) => { const f = findFood(el.dataset.id); if (f) updateFood(f.id, { [el.dataset.field]: !f[el.dataset.field] }); },
  delFood: (el) => {
    const f = findFood(el.dataset.id);
    if (!f || !confirm(`Delete ${f.name} from the pantry? Meals already planned keep their copy.`)) return;
    for (const c of Object.keys(S.pool)) S.pool[c] = S.pool[c].filter(x => x.id !== f.id);
    flash(`Deleted ${f.name}`);
  },
  addFood: () => {
    const f = S.pForm;
    const name = f.name.trim();
    if (!name) return flash("Give the food a name");
    const unitGrams = Math.max(0, Number(f.unitGrams) || 0);
    if (["each", "container"].includes(f.unit) && !unitGrams) return flash("Enter grams per 1 each / container");
    const food = {
      id: `x${Date.now().toString(36)}`, name, emoji: f.emoji.trim() || "🍽", category: f.cat,
      coast: "G", favorite: false, disliked: false, outOfStock: false, custom: true,
      unit: f.unit, unitGrams, packGrams: 0, packLabel: "",
      defaultGrams: Math.max(0, Number(f.qty) || 0) * gramsPerUnit({ unitGrams }, f.unit),
      nutritionPer100g: { kcal: Number(f.kcal) || 0, proteinG: Number(f.p) || 0, carbsG: Number(f.c) || 0, fatG: Number(f.f) || 0, fiberG: Number(f.fib) || 0, sodiumMg: Number(f.na) || 0 },
    };
    S.pool[f.cat] = [...(S.pool[f.cat] || []), food];
    S.pForm = { ...BLANK_FORM, cat: f.cat };
    flash(`Added ${name}`);
  },
  gloss: (el) => { S.glossary = el.dataset.id; },
  closeGloss: () => { S.glossary = null; },
  weekCsv: () => weekCsv(),
  none: () => {},
};

// Inputs and selects (applied on change so number fields don't lose focus mid-typing)
const FIELDS = {
  coast: (el) => { S.settings.coast = el.value || null; },
  grams: (el) => {
    const { day, slot, id } = el.dataset;
    const m = S.week[day][slot];
    if (!m) return;
    const food = mealEntries(m).find(e => e.food.id === id)?.food;
    m.grams = { ...m.grams, [id]: fromUnitValue(el.value, food, unitOf(food, S.settings.unit)) };
  },
  foodUnit: (el) => updateFood(el.dataset.id, { unit: el.value }),
  defaultQty: (el) => { const f = findFood(el.dataset.id); if (f) updateFood(f.id, { defaultGrams: fromUnitValue(el.value, f, unitOf(f, S.settings.unit)) }); },
  unitGrams: (el) => updateFood(el.dataset.id, { unitGrams: Math.max(0, Number(el.value) || 0) }),
  packGrams: (el) => updateFood(el.dataset.id, { packGrams: Math.max(0, Number(el.value) || 0) }),
  packLabel: (el) => updateFood(el.dataset.id, { packLabel: el.value }),
  check: (el) => { el.checked ? S.onHand.add(el.dataset.id) : S.onHand.delete(el.dataset.id); },
  exportDate: (el) => { S.exportDate = el.value; },
  designPick: (el) => {
    const cat = el.dataset.cat;
    S.design.pick[cat] = el.value || null;
  },
  designDay: (el) => { S.design.day = el.value; },
  designSlot: (el) => { S.design.slot = el.value; },
};
const FORM = {
  name: (el) => { S.pForm.name = el.value; }, emoji: (el) => { S.pForm.emoji = el.value; },
  cat: (el) => { S.pForm.cat = el.value; }, qty: (el) => { S.pForm.qty = el.value; },
  unit: (el) => { S.pForm.unit = el.value; }, unitGrams: (el) => { S.pForm.unitGrams = el.value; },
  kcal: (el) => { S.pForm.kcal = el.value; }, p: (el) => { S.pForm.p = el.value; }, c: (el) => { S.pForm.c = el.value; },
  f: (el) => { S.pForm.f = el.value; }, fib: (el) => { S.pForm.fib = el.value; }, na: (el) => { S.pForm.na = el.value; },
};

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const act = ACTIONS[el.dataset.act];
  if (!act) return;
  if (el.dataset.act === "closeGloss" && e.target !== el) return;
  commit(() => act(el));
});

document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.form) return commit(() => FORM[el.dataset.form](el));
  if (!el.dataset.field) return;
  const fn = FIELDS[el.dataset.field];
  if (fn) commit(() => fn(el));
});

render();
initSync({ onPulled: () => location.reload() });
