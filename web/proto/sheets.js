// HTML for the Pantry and Design sheets (prototype). Actions live in proto.js.
import { DAYS, SLOTS, BOWL_CATS, BREAKFAST_CATS } from "../../src/domain/meal.js";
import { formatAmount, toUnitValue, gramsPerUnit, unitOf, UNIT_OPTIONS, UNIT_LABEL, MASS_UNITS } from "../../src/domain/units.js";

export const CAT_LABEL = {
  proteins: "Protein", grains: "Grain", veggies: "Veg", sauces: "Sauce", finishers: "Finish",
  base: "Base", fruit: "Fruit", toppings: "Toppings", bread: "Grain", bfinishers: "Finish",
};
export const ALL_CATS = [...BOWL_CATS, "finishers", ...BREAKFAST_CATS, "bfinishers"];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const unitSelect = (value, attrs) =>
  `<select ${attrs}>${UNIT_OPTIONS.map(x => `<option value="${x}" ${x === value ? "selected" : ""}>${UNIT_LABEL[x]}</option>`).join("")}</select>`;

export function pantrySheet(S) {
  const q = (S.search || "").trim().toLowerCase();
  const f = S.pform;
  const groups = Object.entries(S.pool).map(([cat, items]) => {
    const shown = items.filter(i => !q || i.name.toLowerCase().includes(q));
    if (!shown.length) return "";
    return `<h4>${CAT_LABEL[cat] || cat}</h4>${shown.map(food => {
      const u = unitOf(food, S.settings.unit);
      const mass = MASS_UNITS.includes(u);
      return `<div class="prow ${food.outOfStock ? "out" : ""}">
        <div class="ptop"><span class="nm">${esc(food.emoji)} ${esc(food.name)}${food.outOfStock ? " · out" : ""}</span>
          <span class="pbtns">
            <button class="plain ${food.favorite ? "" : "faint"}" data-act="pflag" data-id="${food.id}" data-flag="favorite" title="Favorite">⭐</button>
            <button class="plain ${food.disliked ? "" : "faint"}" data-act="pflag" data-id="${food.id}" data-flag="disliked" title="Never pick at random">👎</button>
            <button class="plain del" data-act="pdel" data-id="${food.id}" title="Delete">✕</button></span></div>
        <div class="pline">
          <input type="number" class="num" value="${toUnitValue(food.defaultGrams, food, u)}" data-field="pqty" data-id="${food.id}" />
          ${unitSelect(u, `data-field="punit" data-id="${food.id}"`)}
          ${mass ? "" : `<span class="muted">= <input type="number" class="num" value="${gramsPerUnit(food, u)}" data-field="pgram" data-id="${food.id}" /> g</span>`}
          <button class="chip small" data-act="pflag" data-id="${food.id}" data-flag="outOfStock" style="margin-left:auto">${food.outOfStock ? "Back in stock" : "Mark out"}</button>
        </div>
        <div class="pline small muted">Pack <input type="number" class="num" placeholder="g" value="${food.packGrams || ""}" data-field="ppack" data-id="${food.id}" /> g per
          <input type="text" class="txt" placeholder="bag, can…" value="${esc(food.packLabel || "")}" data-field="plabel" data-id="${food.id}" /></div>
      </div>`;
    }).join("")}`;
  }).join("");

  return `<header><h3>Pantry</h3><button class="chip" data-act="closeSheet">Done</button></header>
    <div class="body">
      <input type="search" class="search" placeholder="Search foods" value="${esc(S.search || "")}" data-field="search" />
      <details class="addbox"><summary>+ Add a food</summary>
        <div class="formgrid">
          <label>Name<input type="text" value="${esc(f.name)}" data-form="name" /></label>
          <label>Emoji<input type="text" class="emoji" value="${esc(f.emoji)}" data-form="emoji" /></label>
          <label>Category<select data-form="cat">${ALL_CATS.map(c => `<option value="${c}" ${f.cat === c ? "selected" : ""}>${CAT_LABEL[c]}</option>`).join("")}</select></label>
          <label>Qty<input type="number" class="num" value="${f.qty}" data-form="qty" /></label>
          <label>Unit${unitSelect(f.unit, 'data-form="unit"')}</label>
          ${MASS_UNITS.includes(f.unit) ? "" : `<label>g per 1 ${UNIT_LABEL[f.unit]}<input type="number" class="num" value="${f.unitGrams}" data-form="unitGrams" /></label>`}
          ${[["kcal", "kcal / 100g"], ["p", "Protein g"], ["c", "Carbs g"], ["f", "Fat g"], ["fib", "Fiber g"], ["na", "Sodium mg"]].map(([k, l]) => `<label>${l}<input type="number" class="num" value="${f[k]}" data-form="${k}" /></label>`).join("")}
        </div>
        <button class="btn" data-act="padd">Add to pantry</button>
      </details>
      ${groups || `<p class="empty-panel">No foods match.</p>`}
    </div>`;
}

export function designSheet(S) {
  const d = S.design;
  const cats = d.isBfast ? BREAKFAST_CATS : BOWL_CATS;
  const pickers = cats.map(cat => {
    const pool = (S.pool[cat] || []).filter(x => !x.outOfStock);
    return `<label class="pick"><span>${CAT_LABEL[cat]}</span>
      <select data-field="dpick" data-cat="${cat}">
        <option value="">— None —</option>
        ${pool.map(x => `<option value="${x.id}" ${d.pick[cat] === x.id ? "selected" : ""}>${x.favorite ? "⭐ " : ""}${esc(x.emoji)} ${esc(x.name)} (${formatAmount(x.defaultGrams, x, S.settings.unit)})</option>`).join("")}
      </select></label>`;
  }).join("");
  const favs = [];
  for (const [cat, arr] of Object.entries(S.pool)) for (const x of arr) if (x.favorite) favs.push({ cat, x });

  return `<header><h3>Build a meal</h3><button class="chip" data-act="closeSheet">Done</button></header>
    <div class="body">
      <div class="seg">
        <button class="${!d.isBfast ? "on" : ""}" data-act="dMode" data-bf="">Bowl</button>
        <button class="${d.isBfast ? "on" : ""}" data-act="dMode" data-bf="1">Breakfast</button>
      </div>
      <p class="hint">Choose "None" to leave a group out of the meal.</p>
      <div class="picks">${pickers}</div>
      <div class="target">
        <select data-field="dday">${DAYS.map(x => `<option ${x === d.day ? "selected" : ""}>${x}</option>`).join("")}</select>
        ${d.isBfast ? `<span class="muted">Breakfast</span>` : `<select data-field="dslot"><option value="lunch" ${d.slot === "lunch" ? "selected" : ""}>Lunch</option><option value="dinner" ${d.slot === "dinner" ? "selected" : ""}>Dinner</option></select>`}
        <button class="btn" data-act="dassign">Assign meal</button>
      </div>
      <h4>Favorites (${favs.length})</h4>
      ${favs.length ? `<div class="favs">${favs.map(({ cat, x }) => `<button class="chip" data-act="duse" data-cat="${cat}" data-id="${x.id}">${esc(x.emoji)} ${esc(x.name)}</button>`).join("")}</div>` : `<p class="muted">Star foods in the pantry to pull them here.</p>`}
    </div>`;
}

export const SLOT_OPTIONS = SLOTS;
