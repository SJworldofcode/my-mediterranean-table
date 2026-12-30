# Mediterranean Table — Design (draft 1)

Working design for a web + phone version. Layout is deliberately left open.

## Purpose
Plan a week of Mediterranean-style bowls and breakfasts from a pantry the user actually has, shop for it efficiently, cook from it, and hand the day's numbers to tracking apps (Cronometer, Daily Why, another app) without merging them.

## Core model
- **Food** — name, category, nutrition per 100 g, units with gram conversions, pack size + label, stock level, favorite / disliked, coast tag, optional barcode, custom flag.
- **Meal** — slots filled with foods (protein, grain, veg, sauce, finisher; breakfast: base, fruit, toppings, bread, finisher), grams per food, per-food `keep` flags, source (generated / designed / copied).
- **Week** — 7 days × 3 slots. Each slot has a state: `open`, `locked`, `cooked`, `eaten`.
- **Rules** — bad pairs, good pairs, repeat limits (e.g. same protein not two days running), macro targets, coast/cuisine preferences.
- **Pantry** — foods with stock (quantity in pack units), out-of-stock flag, and lead time for things bought fresh.

Storage stays in grams internally. Units are display and entry only.

## Planning engine
1. Build the candidate pool: available foods, minus disliked, out-of-stock, and rule violations.
2. Honour locks first (slot lock, per-food keep), then roll the rest.
3. Modes:
   - *Reroll slot* / *Reroll unlocked* / *Apply to week* (skips locked).
   - *Fill the gaps* — user sets some slots, engine completes the rest.
   - *Pantry-first* — prefer stocked or soon-to-spoil foods.
   - *Batch cook* — one grain or protein cooked once, spread across meals; shopping quantity reflects cooked amount.
4. Pure function: `plan(week, pantry, rules, seed) → week`. Easy to test, easy to share between web and phone.

## Shopping
- Aggregate across the week, subtract stock on hand, round up to whole packs, group by store aisle.
- Check-off persists per shopping run, not per session.
- Purchasing updates stock; cooking decrements it.

## Logging and learning
- "Ate it" with a 1–5 rating per meal. Ratings feed favorites and suggestions.
- Start with plain counts and averages. Only add smarter ranking if the simple version isn't enough.

## Phone
- Offline-first: plan, shop, and cook with no signal; sync when back.
- Barcode scan to add a food from its label, and to tick items off in store.
- Cook mode: step-by-step view with timers and the next ingredient.
- Home-screen widget: today's three meals and what's left to prep.
- Notifications: prep reminders and "running low" alerts. Opt-in.

## Web
- Full-week planning, bulk edit, keyboard shortcuts.
- Pantry and food editing, CSV import.
- Weekly nutrition trends (macros, fiber, sodium) and planned-vs-eaten.

## Exports and integrations
- **Cronometer** — no write API; export CSV / recipe text for manual import.
- **Daily Why** — Daily Summary CSV per day (Total row equals sum of group rows).
- **Other app** — TBD; one-way export.
- Each target is an adapter: `(plan) → file`. New targets don't touch the core.

## Architecture (proposed)
- One domain module (pure JS) shared by web and phone.
- Local database on each device (IndexedDB), synced to Postgres (Neon) via Vercel serverless functions.
- Sync: per-record `updated_at`; newest edit wins. Single-user first, so no sharing model yet.
- Auth: Google sign-in; server accepts only the owner's account.
- Hosting: Vercel for web; phone as a PWA first (installable, offline), native wrapper later only if needed.

## Build order (proposed)
1. **Domain module + tests** — food/meal/week types, planner, shopping aggregation, export adapters. No UI.
2. **Local web app on the domain module** — port the current planner behaviour and check it against v7.
3. **Persistence + Google sign-in + Neon sync.**
4. **PWA shell** — offline, install, phone layout.
5. **Stock tracking + logging** — purchase/cook decrements, eaten ratings.
6. **Barcode scan, cook mode, widget, notifications.**

## Decisions
- Phone and PC are used about equally, so both get first-class layouts from the start (responsive web, installable as a PWA).
- "Other app" is a personal app that takes CSV. Export adapter only; details can wait.

- Stock tracking is optional and later. The first version is planner, shopping, and export only. The stock fields in the model are a future option, not a requirement.

## Open questions
- None blocking. Ready to start build step 1 (domain module + tests) when you are.
