// Construction STAGES on the elements themselves (Boma for Grady, 29 Nov 2026: "grady would love to see Retention and
// basement and super structure etc clearly and we must make it easy to place these elements under these categories").
// The stage list is the Tender Quote's own fixed one (TENDER_STAGES — Retention, Basement, Lower Ground, Ground Floor,
// First Floor, Second Floor, Roof, External Works); this module puts it on the element card, the editor column and the
// Quote Summary rail. Pure — no React, no DOM; verify-covered.
//
// ONE record: `item.stage` (a stage key), set from the card's Stage select or the Add bar. Unset = the rule
// (`defaultStageFor`), after any placement already recorded on the tender (`tenderQuote.elementStages`).
// `stageForElement` in tenderQuoteDefaults.js prefers `item.stage`, so the Tender Quote's seed, refresh and reword
// honour the card's placement; a move made ON the tender is written back to the element (`tenderStageSync`).
import { TENDER_STAGES, isStageKey, stageTitle, stageForElement, defaultStageFor, regroupByStage } from "./tenderQuoteDefaults.js";
import { computeElementCost, computeElementSell } from "./costing.js";

export const STAGE_COLOURS = {
  retention: "#b45309", basement: "#475569", lower_ground: "#0f766e", ground: "#1d4ed8",
  first: "#7c3aed", second: "#be185d", roof: "#b91c1c", external: "#15803d",
};
export const stageColour = (key) => STAGE_COLOURS[key] || "#737373";
export const STAGE_OPTIONS = TENDER_STAGES.map((s) => ({ key: s.key, title: s.title }));

const tenderRecord = (quote) => (quote && quote.tenderQuote && quote.tenderQuote.elementStages) || {};

/** Where an element sits: {key, title, source} — "set" (placed on the card / Add bar), "tender" (placed on the Tender
 * Quote before the card carried a stage), "auto" (the rule). */
export function elementStage(item, allItems, quote) {
  const rec = tenderRecord(quote);
  const key = stageForElement(item, allItems, rec);
  const source = item && isStageKey(item.stage) ? "set" : (item && isStageKey(rec[item.id]) ? "tender" : "auto");
  return { key, title: stageTitle(key), source };
}

/** The elements of `group` folded by stage, in the fixed stage order, the quote's own order inside; only stages that
 * hold an element. `allItems` is the whole quote (the rule reads the lowest level any element names). */
export function itemsByStage(quote, group, allItems) {
  const all = allItems || group || [];
  const by = {};
  (group || []).forEach((it) => { const k = elementStage(it, all, quote).key; (by[k] = by[k] || []).push(it); });
  return TENDER_STAGES.filter((s) => by[s.key]).map((s) => ({ key: s.key, title: s.title, items: by[s.key] }));
}

/** Direct cost and sell (at the quote's margins) per stage: [{key, title, count, cost, sell}]; the costs add up to the
 * grand total of `group`. */
export function computeStageTotals(quote, group, rates, scope, allItems) {
  return itemsByStage(quote, group, allItems).map((sg) => {
    let cost = 0, sell = 0;
    sg.items.forEach((it) => { cost += computeElementCost(it, rates, scope).total; sell += computeElementSell(it, rates, quote || {}, scope).sell; });
    return { key: sg.key, title: sg.title, count: sg.items.length, cost, sell };
  });
}

/** Place one element under a stage (a stage key), or back on the rule ("" / anything else). Returns the quote patch:
 * `{items}` and, when the quote has a Tender Quote, `{tenderQuote}` with its record and its stored rows moved to match
 * — prices, titles and wording untouched. An unknown element changes nothing ({}). */
export function stagePatch(quote, itemId, key) {
  const q = quote || {};
  const items = q.items || [];
  const at = items.findIndex((it) => it.id === itemId);
  if (at < 0) return {};
  const next = { ...items[at] };
  if (isStageKey(key)) next.stage = key; else delete next.stage;
  const nextItems = items.map((it, i) => (i === at ? next : it));
  const patch = { items: nextItems };
  const tq = q.tenderQuote;
  if (tq) {
    const rec = { ...(tq.elementStages || {}) };
    if (isStageKey(key)) rec[itemId] = key; else delete rec[itemId];
    const resolved = isStageKey(key) ? key : defaultStageFor(next, nextItems);
    const has = (tq.items || []).some((it) => (it.lines || []).some((l) => l && l.elementId === itemId));
    if (has) {
      const rg = regroupByStage(tq.items, (l) => (l.elementId === itemId ? resolved : null));
      const merged = { ...rg.elementStages, ...rec };
      if (!isStageKey(key)) delete merged[itemId];
      patch.tenderQuote = { ...tq, items: rg.items, elementStages: merged };
    } else {
      patch.tenderQuote = { ...tq, elementStages: rec };
    }
  }
  return patch;
}

/** A move made on the Tender Quote (its row select, the placement review) is the element's stage too: every element
 * whose placement the edit CHANGED takes the new stage on `item.stage`. Returns the same array when nothing moved. */
export function tenderStageSync(prevTq, nextTq, items) {
  const prev = (prevTq && prevTq.elementStages) || {};
  const next = (nextTq && nextTq.elementStages) || {};
  const list = items || [];
  let changed = false;
  const out = list.map((it) => {
    const want = next[it.id];
    if (!isStageKey(want)) return it;
    if (stageForElement(it, list, prev) === want) return it;
    changed = true;
    return { ...it, stage: want };
  });
  return changed ? out : list;
}

// ---- the view: elements grouped by stage, or by type as before -------------------------------------------------------
// Per account, per browser. Grady's account opens on stages (the view is his); every other account on the type view
// until it is switched.
export const GROUP_BY_PREFIX = "gradcon-quote-groupby:";
export const GROUP_BY_VIEWS = ["stage", "type"];
export const defaultGroupBy = (account) => (String(account || "").toLowerCase() === "grady" ? "stage" : "type");
export function readGroupBy(account, storage) {
  try { const v = storage && storage.getItem(GROUP_BY_PREFIX + (account || "")); if (GROUP_BY_VIEWS.includes(v)) return v; } catch { /* no storage */ }
  return defaultGroupBy(account);
}
export function writeGroupBy(account, view, storage) {
  try { if (storage && GROUP_BY_VIEWS.includes(view)) storage.setItem(GROUP_BY_PREFIX + (account || ""), view); } catch { /* no storage */ }
}
