// App: "This week" home, slot panel, and sheets (Shop, Pantry, Design). Data lives in localStorage (_v5 keys).
import { DAYS, SLOTS, kindForSlot, categoriesFor, mealEntries } from "../src/domain/meal.js";
import { rerollMeal, applyRandom, fillGaps, generateMeal, slotKind } from "../src/domain/planner.js";
import { formatAmount, toUnitValue, fromUnitValue, gramsPerUnit, unitOf } from "../src/domain/units.js";
import { buyLines, buyText, SECTIONS } from "../src/domain/shopping.js";
import { mealTotals, cronometerText, recipeText, dailyWhyRows, toCsv } from "../src/domain/exports.js";
import { loadState, saveState } from "./store.js";
import { initSync } from "./sync.js";
import { pantrySheet, designSheet, CAT_LABEL } from "./sheets.js";

const SLOT_NAME = { breakfast: "Breakfast", lunch: "Lunch", dinner: "Dinner" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const isoDate = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const BLANK_PFORM = { name: "", emoji: "", cat: "proteins", qty: "1", unit: "g", unitGrams: "", kcal: "", p: "", c: "", f: "", fib: "", na: "", slots: { breakfast: false, lunch: true, dinner: true } };
const DEFAULT_PICK = { proteins: "p1", grains: "g3", veggies: "v2", sauces: "s2", finishers: ["f3", "f4"], base: "b1", fruit: "fr1", toppings: "t1", bread: "br1", bfinishers: ["bf1", "bf2"] };

const S = {
  ...loadState(),
  open: null,            // slot panel { day, slot }
  view: "week",          // "week" | "day"
  dayView: "Mon",        // day shown in the day view
  sheet: null,           // null | "shop" | "pantry" | "design"
  checked: new Set(),    // shopping: ids bought/on hand
  search: "",
  pform: { ...BLANK_PFORM },
  design: { isBfast: false, day: "Mon", slot: "lunch", pick: { ...DEFAULT_PICK } },
  toast: "",
};
let toastTimer = null;

function toast(msg) {
  S.toast = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { S.toast = ""; render(); }, 2200);
}
// Foods a meal can draw from. Breakfast-style meals use breakfast checkboxes (any slot);
// bowls use the checkbox for their own slot. Breakfast-style grains and finishers come from the Grain and Finish lists.
function viewPool(kind, slot) {
  const key = kind === "breakfast" ? "breakfast" : slot;
  const ok = (cat) => (S.pool[cat] || []).filter(f => !!f.slots?.[key]);
  if (kind === "breakfast") {
    return { proteins: [], grains: [], veggies: [], sauces: [], finishers: [], base: ok("base"), fruit: ok("fruit"), toppings: ok("toppings"), bread: ok("grains"), bfinishers: ok("finishers") };
  }
  return { proteins: ok("proteins"), grains: ok("grains"), veggies: ok("veggies"), sauces: ok("sauces"), finishers: ok("finishers"), base: [], fruit: [], toppings: [], bread: [], bfinishers: [] };
}

const ctx = (kind, slot = "lunch") => ({
  pool: viewPool(kind || "bowl", slot), poolFor: viewPool, coast: S.settings.coast, badPairs: [], rng: Math.random, ...(kind ? { kind } : {}),
});

// Move a food to another category (one category per food).
function moveFood(id, to) {
  const f = findFood(id);
  if (!f || f.category === to) return;
  for (const c of Object.keys(S.pool)) S.pool[c] = S.pool[c].filter(x => x.id !== id);
  S.pool[to] = [...(S.pool[to] || []), { ...f, category: to }];
}
const unitFor = (food) => unitOf(food, S.settings.unit);
const persist = (fn) => { fn(); saveState(S); render(); };

function findFood(id) {
  for (const arr of Object.values(S.pool)) { const f = arr.find(x => x.id === id); if (f) return f; }
  return null;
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
  navigator.clipboard?.writeText(text).then(() => toast(`Copied ${label}`), () => toast("Copy blocked"));
}

function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8;" }));
  Object.assign(document.createElement("a"), { href: url, download: filename }).click();
  URL.revokeObjectURL(url);
}

// ---------- week + slot panel ----------
function slotCard(day, slot) {
  const m = S.week[day][slot];
  const locked = !!S.week[day].locked[slot];
  const isOpen = S.open && S.open.day === day && S.open.slot === slot;
  const bf = m?.kind === "breakfast";
  const main = m ? (m.items[bf ? "base" : "proteins"] || m.items[bf ? "fruit" : "grains"]) : null;
  const second = m ? (m.items[bf ? "fruit" : "grains"] || m.items[bf ? "toppings" : "veggies"]) : null;
  const kcal = m ? Math.round(mealTotals(m).kcal) : 0;
  const cls = ["slot", m ? "filled" : "", locked ? "locked" : "", isOpen ? "open-now" : ""].join(" ");
  return `<button class="${cls}" data-act="openSlot" data-day="${day}" data-slot="${slot}">
    <div class="label"><span>${SLOT_NAME[slot]}</span>
      <span class="lockbadge ${locked ? "" : "off"}" data-act="lockSlot" data-day="${day}" data-slot="${slot}">${locked ? "🔒 Locked" : "🔓"}</span></div>
    ${m
      ? `<div class="name">${esc(main?.emoji || "🍽")} ${esc(main?.name || "Meal")}${second ? `<br><span style="color:var(--muted)">+ ${esc(second.name)}</span>` : ""}</div><div class="kcal">${kcal} kcal</div>`
      : `<span class="empty">Empty — tap to build</span>`}
  </button>`;
}

function week() {
  return DAYS.map(day => {
    const kcal = SLOTS.reduce((a, s) => a + mealTotals(S.week[day][s]).kcal, 0);
    return `<section class="day"><h2><button class="daylink" data-act="openDay" data-day="${day}">${day} ›</button><span>${Math.round(kcal)} kcal</span></h2>${SLOTS.map(s => slotCard(day, s)).join("")}</section>`;
  }).join("");
}

function panel() {
  const o = S.open;
  const m = o ? S.week[o.day][o.slot] : null;
  const locked = o ? !!S.week[o.day].locked[o.slot] : false;
  let body = `<p class="empty-panel">Pick a slot to see its meal.</p>`;
  let title = "Slot";
  let footer = "";
  if (o) {
    title = `${o.day} · ${SLOT_NAME[o.slot]}`;
    const dis = locked ? "disabled" : "";
    const designBtn = `<button class="btn ghost" data-act="openDesign" data-day="${o.day}" data-slot="${o.slot}">Design</button>`;
    if (m) {
      const t = mealTotals(m);
      const extras = m.kind === "breakfast" ? "bfinishers" : "finishers";
      body = `
        <div class="totals">
          <div>Kcal<b>${Math.round(t.kcal)}</b></div><div>Protein<b>${t.proteinG.toFixed(1)}g</b></div>
          <div>Carbs<b>${t.carbsG.toFixed(1)}g</b></div><div>Fat<b>${t.fatG.toFixed(1)}g</b></div>
        </div>
        ${mealEntries(m).map(({ cat, food, grams }) => {
          const u = unitFor(food);
          const main = cat !== extras;
          const kept = !!m.keep?.[cat];
          const step = u === "g" ? 5 : u === "oz" ? 0.5 : u === "each" ? 1 : 0.25;
          return `<div class="ing">
            ${main ? `<button class="keep ${kept ? "on" : ""}" data-act="keep" data-cat="${cat}" data-day="${o.day}" data-slot="${o.slot}">${kept ? "🔒 Keep" : "Reroll"}</button>` : `<span></span>`}
            <div><div class="nm">${esc(food.emoji)} ${esc(food.name)}</div><div class="sub">${CAT_LABEL[cat] || ""}</div></div>
            <div class="amt">
              <input type="number" value="${toUnitValue(grams, food, u)}" step="${step}" data-field="grams" data-id="${food.id}" data-day="${o.day}" data-slot="${o.slot}" />
              <select data-field="unit" data-id="${food.id}">${["g", "oz", "tsp", "tbsp", "cup", "each", "container"].map(x => `<option value="${x}" ${x === u ? "selected" : ""}>${x}</option>`).join("")}</select>
            </div></div>`;
        }).join("")}
        <p class="hint">🔒 Keep an ingredient to reroll the rest of the meal around it.</p>`;
      footer = `
        <button class="btn" data-act="reroll" data-day="${o.day}" data-slot="${o.slot}" ${dis}>🎲 Reroll</button>
        ${designBtn}
        <button class="btn ghost" data-act="copyRecipe" data-day="${o.day}" data-slot="${o.slot}">Copy recipe</button>
        <button class="btn ghost" data-act="copyCron" data-day="${o.day}" data-slot="${o.slot}">Cronometer</button>
        <button class="btn ghost" data-act="dailyWhy" data-day="${o.day}">Daily Why CSV</button>
        <button class="btn ghost" data-act="clear" data-day="${o.day}" data-slot="${o.slot}" ${dis}>Clear</button>`;
    } else {
      body = `<p class="empty-panel">Nothing planned here yet.</p>`;
      footer = `<button class="btn" data-act="reroll" data-day="${o.day}" data-slot="${o.slot}" ${dis}>🎲 Generate meal</button>${designBtn}`;
    }
  }
  return `<div class="scrim ${o ? "on" : ""}" data-act="closePanel"></div>
    <aside class="panel ${o ? "open" : ""}">
      <header><div><div class="sub" style="color:var(--muted);font-size:12px">${locked ? "🔒 Locked — random rolls skip this slot" : "🔓 Open"}</div><h3>${esc(title)}</h3></div>
        <button class="chip" data-act="closePanel">Done</button></header>
      <div class="body">${o ? modeSeg(o.day, o.slot) : ""}${body}</div>
      ${footer ? `<footer>${footer}</footer>` : ""}
    </aside>`;
}

// Bowl / Breakfast-style choice. Lunch and dinner can be either; breakfast is always breakfast-style.
function modeSeg(day, slot) {
  if (slot === "breakfast") return `<div class="modeline muted small">Breakfast-style</div>`;
  const kind = slotKind(S.week, day, slot);
  const locked = !!S.week[day].locked[slot];
  const dis = locked ? "disabled" : "";
  return `<div class="seg mode">
    <button class="${kind === "bowl" ? "on" : ""}" data-act="setMode" data-day="${day}" data-slot="${slot}" data-kind="bowl" ${dis}>Bowl</button>
    <button class="${kind === "breakfast" ? "on" : ""}" data-act="setMode" data-day="${day}" data-slot="${slot}" data-kind="breakfast" ${dis}>Breakfast-style</button>
  </div>`;
}

// ---------- day view ----------
function mealRows(day, slot) {
  const m = S.week[day][slot];
  const locked = !!S.week[day].locked[slot];
  const dis = locked ? "disabled" : "";
  const extras = (m?.kind || slotKind(S.week, day, slot)) === "breakfast" ? "bfinishers" : "finishers";
  const head = `<div class="slot-head"><h3>${SLOT_NAME[slot]}</h3>
    <span class="lockbadge ${locked ? "" : "off"}" data-act="lockSlot" data-day="${day}" data-slot="${slot}">${locked ? "🔒 Locked" : "🔓 Open"}</span></div>
    ${modeSeg(day, slot)}`;
  if (!m) {
    return `<section class="dcard">${head}<p class="empty-panel">Nothing planned yet.</p>
      <div class="dactions">
        <button class="btn" data-act="reroll" data-day="${day}" data-slot="${slot}" ${dis}>🎲 Generate</button>
        <button class="btn ghost" data-act="openDesign" data-day="${day}" data-slot="${slot}">Design</button>
      </div></section>`;
  }
  const t = mealTotals(m);
  return `<section class="dcard">${head}
    <div class="totals">
      <div>Kcal<b>${Math.round(t.kcal)}</b></div><div>Protein<b>${t.proteinG.toFixed(1)}g</b></div>
      <div>Carbs<b>${t.carbsG.toFixed(1)}g</b></div><div>Fat<b>${t.fatG.toFixed(1)}g</b></div>
    </div>
    ${mealEntries(m).map(({ cat, food, grams }) => {
      const u = unitFor(food);
      const main = cat !== extras;
      const kept = !!m.keep?.[cat];
      const step = u === "g" ? 5 : u === "oz" ? 0.5 : u === "each" ? 1 : 0.25;
      return `<div class="ing">
        ${main ? `<button class="keep ${kept ? "on" : ""}" data-act="keep" data-cat="${cat}" data-day="${day}" data-slot="${slot}">${kept ? "🔒 Keep" : "Reroll"}</button>` : `<span></span>`}
        <div><div class="nm">${esc(food.emoji)} ${esc(food.name)}</div><div class="sub">${CAT_LABEL[cat] || ""}</div></div>
        <div class="amt">
          <input type="number" value="${toUnitValue(grams, food, u)}" step="${step}" data-field="grams" data-id="${food.id}" data-day="${day}" data-slot="${slot}" />
          <select data-field="unit" data-id="${food.id}">${["g", "oz", "tsp", "tbsp", "cup", "each", "container"].map(x => `<option value="${x}" ${x === u ? "selected" : ""}>${x}</option>`).join("")}</select>
        </div></div>`;
    }).join("")}
    <div class="dactions">
      <button class="btn" data-act="reroll" data-day="${day}" data-slot="${slot}" ${dis}>🎲 Reroll</button>
      <button class="btn ghost" data-act="openDesign" data-day="${day}" data-slot="${slot}">Design</button>
      <button class="btn ghost" data-act="copyRecipe" data-day="${day}" data-slot="${slot}">Copy recipe</button>
      <button class="btn ghost" data-act="clear" data-day="${day}" data-slot="${slot}" ${dis}>Clear</button>
    </div></section>`;
}

function dayView() {
  const day = S.dayView;
  const t = SLOTS.reduce((acc, s) => {
    const x = mealTotals(S.week[day][s]);
    acc.kcal += x.kcal; acc.proteinG += x.proteinG; acc.carbsG += x.carbsG; acc.fatG += x.fatG;
    return acc;
  }, { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 });
  return `<div class="dayview">
    <div class="dnav">
      <button class="chip" data-act="closeDay">← Week</button>
      <button class="chip" data-act="dayStep" data-dir="-1" aria-label="Previous day">‹</button>
      <h2>${day}</h2>
      <button class="chip" data-act="dayStep" data-dir="1" aria-label="Next day">›</button>
      <button class="btn ghost" data-act="dailyWhy" data-day="${day}" style="margin-left:auto">Daily Why CSV</button>
    </div>
    <div class="totals daytotals">
      <div>Kcal<b>${Math.round(t.kcal)}</b></div><div>Protein<b>${t.proteinG.toFixed(1)}g</b></div>
      <div>Carbs<b>${t.carbsG.toFixed(1)}g</b></div><div>Fat<b>${t.fatG.toFixed(1)}g</b></div>
    </div>
    ${SLOTS.map(s => mealRows(day, s)).join("")}
  </div>`;
}

// ---------- sheets ----------
function shopBody() {
  const all = buyLines(S.week, { unit: S.settings.unit });
  const todo = all.filter(l => !S.checked.has(l.id));
  const done = all.filter(l => S.checked.has(l.id));
  const line = (l, isDone) => `<label class="buy ${isDone ? "done" : ""}">
      <input type="checkbox" data-act="check" data-id="${l.id}" ${isDone ? "checked" : ""} />
      <span class="nm">${esc(l.name)}</span>
      <span class="qty"><b>${l.packs ? `${l.packs} ${esc(l.packLabel)}${l.packs > 1 ? "s" : ""}` : esc(l.amount)}</b>${l.packs ? `<small>need ${esc(l.amount)}</small>` : ""}</span></label>`;
  return `<div class="grab"></div>
    <header><h3 style="font-weight:normal;font-size:18px">Shopping · ${todo.length} to get</h3>
      <div style="display:flex;gap:6px"><button class="chip" data-act="copyShop">Copy</button><button class="chip" data-act="clearChecks">Reset</button><button class="chip" data-act="closeSheet">Done</button></div></header>
    <div class="body">
      ${all.length === 0 ? `<p class="empty-panel">Nothing planned for the week yet.</p>` : ""}
      ${SECTIONS.map(section => ({ section, lines: todo.filter(l => l.section === section) }))
        .filter(g => g.lines.length)
        .map(g => `<h4>${g.section}</h4>${g.lines.map(l => line(l, false)).join("")}`).join("")}
      ${done.length ? `<h4>Got it</h4>${done.map(l => line(l, true)).join("")}` : ""}
    </div>`;
}

function sheetBody() {
  if (S.sheet === "shop") return shopBody();
  if (S.sheet === "pantry") return pantrySheet(S);
  if (S.sheet === "design") return designSheet(S, viewPool(S.design.isBfast ? "breakfast" : "bowl", S.design.slot));
  return "";
}

// ---------- render ----------
function render() {
  // keep <details> open/closed state and scroll positions across re-renders
  const detailsOpen = [...document.querySelectorAll("details")].map(d => d.open);
  const sheetBodyEl = () => document.querySelector(".shop-sheet .body");
  const panelBodyEl = () => document.querySelector(".panel .body");
  const scroll = { win: window.scrollY, sheet: sheetBodyEl()?.scrollTop ?? 0, panel: panelBodyEl()?.scrollTop ?? 0 };
  const toBuy = buyLines(S.week, { unit: S.settings.unit }).filter(l => !S.checked.has(l.id)).length;
  document.getElementById("app").innerHTML = `
    <header class="top">
      <div><h1>🫒 Mediterranean Table</h1><div class="sub">this week</div></div>
      <div style="display:flex;gap:8px;align-items:center">
        ${S.toast ? `<span class="toast">${esc(S.toast)}</span>` : ""}
        <button class="chip" data-act="openSheet" data-sheet="pantry">🥫 Pantry</button>
      </div>
    </header>
    <div class="bar">
      ${["", "N", "E", "S", "W"].map(c => `<button class="chip ${(S.settings.coast || "") === c ? "on" : ""}" data-act="coast" data-coast="${c}">${{ "": "All", N: "🟦 North", E: "🟩 East", S: "🟧 South", W: "🟥 West" }[c]}</button>`).join("")}
      <details class="menu"><summary class="chip">⋯ Week actions</summary>
        <div class="pop">
          <button data-act="applyRandom">🎲 Apply random to unlocked</button>
          <button data-act="fillGaps">Fill empty slots</button>
          <button data-act="clearUnlocked">🧹 Clear unlocked</button>
          <button data-act="lockAll" data-on="1">🔒 Lock all</button>
          <button data-act="lockAll" data-on="">🔓 Unlock all</button>
          <button data-act="unit">Units: ${S.settings.unit === "g" ? "switch to oz" : "switch to g"}</button>
        </div>
      </details>
    </div>
    ${S.view === "day" ? dayView() : `<div class="week">${week()}</div>`}
    ${panel()}
    <div class="scrim ${S.sheet ? "on" : ""}" data-act="closeSheet"></div>
    <section class="shop-sheet ${S.sheet ? "open" : ""}">${sheetBody()}</section>
    <button class="fab" data-act="openSheet" data-sheet="shop">🛒 Shop (${toBuy})</button>`;
  document.querySelectorAll("details").forEach((d, i) => { if (i < detailsOpen.length) d.open = detailsOpen[i]; });
  window.scrollTo(0, scroll.win);
  if (sheetBodyEl()) sheetBodyEl().scrollTop = scroll.sheet;
  if (panelBodyEl()) panelBodyEl().scrollTop = scroll.panel;
}

// ---------- actions ----------
function designBuild() {
  const d = S.design;
  const kind = d.isBfast ? "breakfast" : "bowl";
  const { cats, extras } = categoriesFor(kind);
  const items = {}, grams = {};
  for (const c of cats) {
    const id = d.pick[c];
    const f = id ? findFood(id) : null;
    items[c] = f || null;
    if (f) grams[f.id] = f.defaultGrams;
  }
  const picked = (d.pick[extras] || []).map(id => findFood(id)).filter(Boolean);
  items[extras] = picked.length ? picked : [viewPool(kind, d.slot)[extras]?.[0]].filter(Boolean);
  items[extras].forEach(f => { grams[f.id] = f.defaultGrams; });
  return { kind, items, grams, keep: {} };
}

const ACT = {
  openSlot: (el) => { S.open = { day: el.dataset.day, slot: el.dataset.slot }; },
  openDay: (el) => { S.view = "day"; S.dayView = el.dataset.day; S.open = null; },
  closeDay: () => { S.view = "week"; },
  dayStep: (el) => { const i = DAYS.indexOf(S.dayView); S.dayView = DAYS[(i + Number(el.dataset.dir) + 7) % 7]; },
  closePanel: () => { S.open = null; },
  lockSlot: (el) => { const { day, slot } = el.dataset; S.week[day].locked[slot] = !S.week[day].locked[slot]; },
  coast: (el) => { S.settings.coast = el.dataset.coast || null; },
  applyRandom: () => { S.week = applyRandom(S.week, ctx()); toast("Rerolled unlocked slots"); },
  fillGaps: () => { S.week = fillGaps(S.week, ctx()); toast("Filled empty slots"); },
  clearUnlocked: () => { if (!confirm("Clear every unlocked slot? Locked slots stay.")) return; for (const d of DAYS) for (const s of SLOTS) if (!S.week[d].locked[s]) S.week[d][s] = null; toast("Cleared unlocked"); },
  lockAll: (el) => { for (const d of DAYS) for (const s of SLOTS) S.week[d].locked[s] = el.dataset.on === "1"; },
  unit: () => { S.settings.unit = S.settings.unit === "g" ? "oz" : "g"; },
  keep: (el) => { const m = S.week[el.dataset.day][el.dataset.slot]; if (m) m.keep = { ...(m.keep || {}), [el.dataset.cat]: !m.keep?.[el.dataset.cat] }; },
  reroll: (el) => {
    const { day, slot } = el.dataset;
    if (S.week[day].locked[slot]) return toast("Slot is locked");
    S.week[day][slot] = rerollMeal(S.week[day][slot], ctx(slotKind(S.week, day, slot), slot));
  },
  setMode: (el) => {
    const { day, slot, kind } = el.dataset;
    if (S.week[day].locked[slot]) return toast("Slot is locked");
    S.week[day].mode = { ...(S.week[day].mode || {}), [slot]: kind };
    if (S.week[day][slot]) S.week[day][slot] = generateMeal({ kind, pool: viewPool(kind, slot), coast: S.settings.coast, rng: Math.random });
    toast(kind === "breakfast" ? "Breakfast-style bowl" : "Bowl");
  },
  clear: (el) => { const { day, slot } = el.dataset; if (S.week[day].locked[slot]) return toast("Slot is locked"); S.week[day][slot] = null; },
  copyRecipe: (el) => { const { day, slot } = el.dataset; copy(recipeText(S.week[day][slot], S.settings.unit), "recipe"); },
  copyCron: (el) => { const { day, slot } = el.dataset; copy(cronometerText(`${day} ${SLOT_NAME[slot]}`, S.week[day][slot]), "Cronometer breakdown"); },
  dailyWhy: (el) => {
    const day = el.dataset.day;
    const date = isoDate();
    download(`daily-why-${date}-${day}.csv`, toCsv(dailyWhyRows(S.week[day], date)));
    toast(`Exported ${day} for ${date}`);
  },
  // sheets
  openSheet: (el) => { S.sheet = el.dataset.sheet; },
  closeSheet: () => { S.sheet = null; },
  check: (el) => { el.checked ? S.checked.add(el.dataset.id) : S.checked.delete(el.dataset.id); },
  clearChecks: () => { S.checked = new Set(); },
  copyShop: () => copy(buyLines(S.week, { unit: S.settings.unit }).map(l => `- ${l.name}: ${buyText(l)}`).join("\n"), "shopping list"),
  pflag: (el) => {
    const f = findFood(el.dataset.id);
    if (f) updateFood(f.id, { [el.dataset.flag]: !f[el.dataset.flag] });
  },
  pdel: (el) => {
    const f = findFood(el.dataset.id);
    if (!f || !confirm(`Delete ${f.name} from the pantry? Meals already planned keep their copy.`)) return;
    for (const c of Object.keys(S.pool)) S.pool[c] = S.pool[c].filter(x => x.id !== f.id);
    toast(`Deleted ${f.name}`);
  },
  padd: () => {
    const f = S.pform;
    const name = f.name.trim();
    if (!name) return toast("Give the food a name");
    const unitGrams = Math.max(0, Number(f.unitGrams) || 0);
    if (["each", "container"].includes(f.unit) && !unitGrams) return toast("Enter grams per 1 each / container");
    const food = {
      id: `x${Date.now().toString(36)}`, name, emoji: f.emoji.trim() || "🍽", category: f.cat, slots: { breakfast: !!f.slots.breakfast, lunch: !!f.slots.lunch, dinner: !!f.slots.dinner },
      coast: "G", favorite: false, disliked: false, outOfStock: false, custom: true,
      unit: f.unit, unitGrams, packGrams: 0, packLabel: "",
      defaultGrams: Math.max(0, Number(f.qty) || 0) * gramsPerUnit({ unitGrams }, f.unit),
      nutritionPer100g: { kcal: Number(f.kcal) || 0, proteinG: Number(f.p) || 0, carbsG: Number(f.c) || 0, fatG: Number(f.f) || 0, fiberG: Number(f.fib) || 0, sodiumMg: Number(f.na) || 0 },
    };
    S.pool[f.cat] = [...(S.pool[f.cat] || []), food];
    S.pform = { ...BLANK_PFORM, cat: f.cat };
    toast(`Added ${name}`);
  },
  // design
  openDesign: (el) => {
    const { day, slot } = el.dataset;
    S.design.isBfast = slotKind(S.week, day, slot) === "breakfast";
    S.design.day = day;
    S.design.slot = slot;
    S.open = null;
    S.sheet = "design";
  },
  dMode: (el) => { S.design.isBfast = el.dataset.bf === "1"; },
  duse: (el) => {
    const f = findFood(el.dataset.id);
    if (!f) return;
    const breakfastOnly = f.slots?.breakfast && !f.slots?.lunch && !f.slots?.dinner;
    const bfast = breakfastOnly || ["base", "fruit", "toppings"].includes(f.category);
    S.design.isBfast = bfast;
    const key = bfast ? ({ grains: "bread", finishers: "bfinishers" }[f.category] || f.category) : f.category;
    S.design.pick[key] = f.id;
  },
  dassign: () => {
    const d = S.design;
    const slot = d.slot;
    // Breakfast slot is always breakfast-style; lunch and dinner follow the Bowl / Breakfast-style choice.
    const kind = slot === "breakfast" || d.isBfast ? "breakfast" : "bowl";
    d.isBfast = kind === "breakfast";
    if (S.week[d.day].locked[slot]) return toast(`${d.day} ${SLOT_NAME[slot]} is locked`);
    if (slot !== "breakfast") S.week[d.day].mode = { ...(S.week[d.day].mode || {}), [slot]: kind };
    S.week[d.day][slot] = designBuild();
    S.sheet = null;
    S.open = { day: d.day, slot };
    toast(`Assigned to ${d.day} ${SLOT_NAME[slot]}`);
  },
};

const FIELD = {
  grams: (el) => {
    const { day, slot, id } = el.dataset;
    const m = S.week[day][slot];
    const food = mealEntries(m).find(e => e.food.id === id)?.food;
    if (!food) return;
    m.grams = { ...m.grams, [id]: fromUnitValue(el.value, food, unitOf(food, S.settings.unit)) };
  },
  unit: (el) => updateFood(el.dataset.id, { unit: el.value }),
  pqty: (el) => { const f = findFood(el.dataset.id); if (f) updateFood(f.id, { defaultGrams: fromUnitValue(el.value, f, unitOf(f, S.settings.unit)) }); },
  punit: (el) => updateFood(el.dataset.id, { unit: el.value }),
  pgram: (el) => updateFood(el.dataset.id, { unitGrams: Math.max(0, Number(el.value) || 0) }),
  ppack: (el) => updateFood(el.dataset.id, { packGrams: Math.max(0, Number(el.value) || 0) }),
  plabel: (el) => updateFood(el.dataset.id, { packLabel: el.value }),
  search: (el) => { S.search = el.value; },
  dpick: (el) => { S.design.pick[el.dataset.cat] = el.value || null; },
  pcategory: (el) => moveFood(el.dataset.id, el.value),
  pslot: (el) => {
    const f = findFood(el.dataset.id);
    if (f) updateFood(f.id, { slots: { ...(f.slots || {}), [el.dataset.slot]: el.checked } });
  },
  dday: (el) => { S.design.day = el.value; },
  dslot: (el) => {
    S.design.slot = el.value;
    if (el.value === "breakfast") S.design.isBfast = true;
  },
};
const FORM = {
  name: (el) => { S.pform.name = el.value; }, emoji: (el) => { S.pform.emoji = el.value; },
  cat: (el) => { S.pform.cat = el.value; }, qty: (el) => { S.pform.qty = el.value; },
  unit: (el) => { S.pform.unit = el.value; }, unitGrams: (el) => { S.pform.unitGrams = el.value; },
  kcal: (el) => { S.pform.kcal = el.value; }, p: (el) => { S.pform.p = el.value; }, c: (el) => { S.pform.c = el.value; },
  f: (el) => { S.pform.f = el.value; }, fib: (el) => { S.pform.fib = el.value; }, na: (el) => { S.pform.na = el.value; },
  slot_breakfast: (el) => { S.pform.slots = { ...S.pform.slots, breakfast: el.checked }; },
  slot_lunch: (el) => { S.pform.slots = { ...S.pform.slots, lunch: el.checked }; },
  slot_dinner: (el) => { S.pform.slots = { ...S.pform.slots, dinner: el.checked }; },
};

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  if (el.tagName === "INPUT") return; // checkboxes handled on change
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  persist(() => fn(el));
  if (el.closest("details.menu")) document.querySelectorAll("details.menu").forEach(d => d.open = false);
});

document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.act === "check") return persist(() => ACT.check(el));
  if (el.dataset.form) return persist(() => FORM[el.dataset.form](el));
  const fn = FIELD[el.dataset.field];
  if (fn) persist(() => fn(el));
});

render();
initSync({ onPulled: () => location.reload() });
