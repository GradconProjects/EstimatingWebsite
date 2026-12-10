/**
 * The ONE default order of a quote's elements — the catalogue's own construction sequence.
 *
 * Estimates 2.0 brief, section 12 (10 Dec 2026): a takeoff published to Quotes landed in the
 * order the takeoff happened to list its elements; nothing applied the catalogue's sequence.
 * The order is read off the catalogue, never spelled a second time:
 *   1. package            — the quote's own package order (an element with none comes last)
 *   2. stage / level      — the Tender Quote's fixed stage list (elementStages.js)
 *   3. catalogue category — CATEGORY_ORDER
 *   4. catalogue section  — SECTION_ORDER
 *   5. element type       — its place in ELEMENT_TYPES
 *   6. the element's name — natural numbering (PF2 before PF10)
 * and, last, the place it already had (a stable sort).
 *
 * Pure. Sorting returns a NEW array of the SAME element objects: no id, quantity, rate, margin or
 * total is touched. A quote whose elements were arranged by hand keeps that order — nothing here
 * runs on its own on an existing quote; "Auto-sort" is a button with a preview.
 */
import { ELEMENT_TYPES, CATEGORY_ORDER, SECTION_ORDER } from "../data/catalog.js";
import { elementStage, STAGE_OPTIONS } from "./elementStages.js";
import { packageList } from "./packages.js";

const LAST = 1e6;
const chunksOf = (s) => String(s == null ? "" : s).toLowerCase().replace(/\s+/g, " ").trim().match(/\d+|\D+/g) || [];

/** "PF2" < "PF10" < "PF10a"; letters by text, digit runs by value; case and spacing ignored. */
export function naturalCompare(a, b) {
  const x = chunksOf(a), y = chunksOf(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] === undefined) return -1;
    if (y[i] === undefined) return 1;
    const dx = /^\d/.test(x[i]), dy = /^\d/.test(y[i]);
    if (dx && dy) { const d = Number(x[i]) - Number(y[i]); if (d) return d < 0 ? -1 : 1; continue; }
    const tx = x[i].trim(), ty = y[i].trim();
    if (tx !== ty) return tx < ty ? -1 : 1;
  }
  return 0;
}

/** What the sort reads, built once per sort. `elementTypes` = the built-ins plus any custom types. */
export function orderContext(quote, items, elementTypes = ELEMENT_TYPES) {
  const types = new Map();
  (elementTypes || []).forEach((t, i) => { if (t && t.id && !types.has(t.id)) types.set(t.id, { type: t, index: i }); });
  const cats = [...CATEGORY_ORDER]; const secs = [...SECTION_ORDER];
  (elementTypes || []).forEach((t) => { if (t && t.category && !cats.includes(t.category)) cats.push(t.category); if (t && t.section && !secs.includes(t.section)) secs.push(t.section); });
  return { quote: quote || null, items: Array.isArray(items) ? items : [], types, cats, secs, pkgs: packageList(quote).map((p) => p.id), stages: STAGE_OPTIONS.map((s) => s.key) };
}

const at = (list, v) => { const i = list.indexOf(v); return i < 0 ? LAST : i; };

/** [package, stage, category, section, type] — smaller sorts first. */
export function orderKey(item, ctx) {
  const hit = ctx.types.get(item && item.typeId);
  const category = (hit && hit.type.category) || (item && item.category) || "";
  const section = (hit && hit.type.section) || (item && item.section) || "";
  const pkg = ctx.pkgs.length ? at(ctx.pkgs, item && item.packageId) : 0;
  let stage = LAST;
  try { stage = at(ctx.stages, elementStage(item, ctx.items, ctx.quote).key); } catch { stage = LAST; }
  return [pkg, stage, at(ctx.cats, category), at(ctx.secs, section), hit ? hit.index : LAST];
}

export function compareByOrder(a, b, ctx) {
  const ka = orderKey(a, ctx), kb = orderKey(b, ctx);
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
  return naturalCompare(a && a.label, b && b.label);
}

/** The elements in the default order: a new array of the same objects. */
export function autoSortItems(items, { quote = null, elementTypes = ELEMENT_TYPES } = {}) {
  const list = Array.isArray(items) ? items : [];
  const ctx = orderContext(quote, list, elementTypes);
  return list.map((it, i) => ({ it, i })).sort((a, b) => compareByOrder(a.it, b.it, ctx) || a.i - b.i).map((x) => x.it);
}

/** What "Auto-sort" would do, for the preview: {sorted, changed, moved, rows: [{id, label, from, to, moved}]} (places 1-based). */
export function autoSortPlan(items, opts = {}) {
  const list = Array.isArray(items) ? items : [];
  const sorted = autoSortItems(list, opts);
  const was = new Map(list.map((it, i) => [it, i]));
  const rows = sorted.map((it, to) => ({ id: it.id, label: it.label || "", from: was.get(it) + 1, to: to + 1, moved: was.get(it) !== to }));
  const moved = rows.filter((r) => r.moved).length;
  return { sorted, changed: moved > 0, moved, rows };
}

/** Where a NEW element belongs in a list that keeps its own (possibly hand-made) order: straight after the last
 * element that sorts at or before it, else first. Returns the index to insert at. */
export function insertIndexFor(item, list, ctx) {
  let idx = 0;
  (list || []).forEach((other, i) => { if (compareByOrder(other, item, ctx) <= 0) idx = i + 1; });
  return idx;
}
