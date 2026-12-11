/**
 * A re-publish from Estimates RECONCILES with the quote — it never replaces its cards.
 *
 * Estimates 2.0 brief, section 13 (10 Dec 2026). Until now a second publish of the same takeoff
 * swapped every Estimates-made card for a freshly built one, so everything typed on those cards in
 * Quotes went with them: crew days, subcontract quote amounts, margins, the package, the stage,
 * provisional ticks, drawings, a renamed card, a quantity corrected by hand.
 *
 * The rule here: ESTIMATES OWNS WHAT IT MEASURED, QUOTES OWNS EVERYTHING ELSE.
 *   - a card is matched by a stable identity (`estimateKey`: the takeoff's card for that element
 *     type), never by its name or its place;
 *   - on a matched card only the quantities and geometry Estimates wrote last time are moved to
 *     what it says now. `item.estQtys` is the record of what Estimates wrote, so a figure the
 *     estimator retyped in Quotes (qty ≠ estQty) is seen, KEPT, and listed as a conflict when
 *     Estimates has moved too;
 *   - every other field of the card — id, crew sheet, rate overrides, margins, package, stage,
 *     scope, provisional, drawings, custom rows, Done, the who-typed trail, a new name — is the
 *     card's own and is carried through untouched;
 *   - a card whose element type has left the takeoff is NOT deleted: it stays, marked, until the
 *     estimator says remove;
 *   - cards added by hand in Quotes are not looked at; the quote's order is kept, and a new card
 *     is slotted in by the catalogue's sequence (elementOrder.js);
 *   - a quote that is finished or has gone out (RATES_LOCKED_STATUSES) is never changed on its
 *     own — the publish waits for a person.
 *
 * Pure: (previous quote, freshly built import) → {quote, report}. Nothing is written here.
 */
import { computeElementCost } from "./costing.js";
import { RATES_LOCKED_STATUSES } from "./rateFreeze.js";
import { normalizeStatus } from "../data/catalog.js";
import { orderContext, insertIndexFor } from "./elementOrder.js";

const MEASURES = ["measureNo", "measureLm", "measureM2"];
const blank = (v) => v === undefined || v === null || v === "";
export const sameQty = (a, b) => (blank(a) && blank(b)) || (!blank(a) && !blank(b) && Math.abs(Number(a) - Number(b)) < 1e-9);

/** The identity a takeoff's card keeps across publishes: one card per element type. Null = not Estimates' card. */
export const estimateKey = (item) => (item && item.fromEstimate ? `est:${(item.source && item.source.typeId) || item.typeId}` : null);

/** "CONCRETE::32 mpa::m3" → {band, name, unit}. */
export function describeKey(key) {
  const [band = "", name = "", unit = ""] = String(key || "").split("::");
  return { band, name, unit };
}

/** What a card carries that only Quotes knows — said in words when a card is about to be removed. */
export function quotesSideWork(item) {
  const out = [];
  if (!item) return out;
  const crew = (item.tasks || []).some((t) => t && t.qtys && Object.values(t.qtys).some((v) => !blank(v)));
  if (crew) out.push("crew days");
  if (item.rateOverrides && Object.keys(item.rateOverrides).length) out.push("quote amounts / rates typed on the card");
  if (item.marginPct !== undefined && item.marginPct !== null && item.marginPct !== "") out.push("its own margin");
  if (item.rowMargins && Object.keys(item.rowMargins).length) out.push("row margins");
  if ((item.additional || []).length) out.push("custom rows");
  if ((item.markups || []).length) out.push("drawings");
  if (item.packageId) out.push("a package");
  if (item.stage) out.push("a stage placement");
  if (item.provisional) out.push("a provisional-sum tick");
  if (item.scope && item.scope !== "inherit") out.push("its own scope");
  if (item.done) out.push("a Done tick");
  const est = item.estQtys;
  if (est && Object.keys({ ...est, ...(item.qtys || {}) }).some((k) => !sameQty((item.qtys || {})[k], est[k]))) out.push("quantities typed in Quotes");
  return out;
}

const costOf = (item, rates, scope) => { if (!rates) return null; try { return computeElementCost(item, rates, scope).total; } catch { return null; } };
export const isLockedQuote = (quote) => RATES_LOCKED_STATUSES.includes(normalizeStatus(quote && quote.status));

/**
 * opts: {rates, scope, elementTypes, now,
 *        takeEstimate: Set("<cardId>|<rateKey>") — conflicts where Estimates' figure is taken,
 *        removeIds:    Set(cardId)               — cards gone from the takeoff that are removed,
 *        skipIds:      Set(cardId | "new:<estimateKey>") — changes left for a later publish}
 */
export function reconcileEstimateImport(prev, fresh, opts = {}) {
  const now = opts.now || new Date().toISOString();
  const take = opts.takeEstimate || new Set(); const removeIds = opts.removeIds || new Set(); const skip = opts.skipIds || new Set();
  const prevItems = Array.isArray(prev && prev.items) ? prev.items : [];
  const freshItems = Array.isArray(fresh && fresh.items) ? fresh.items : [];
  const scope = opts.scope !== undefined ? opts.scope : prev && prev.scope;
  // A project imported before cards were tagged cannot tell Estimates' cards from hand-made ones:
  // every card of an element type the publish carries is treated as that type's card.
  const tagged = prevItems.some((it) => it && it.fromEstimate);
  const keyOfPrev = (it) => (tagged ? estimateKey(it) : (it && it.typeId ? `est:${it.typeId}` : null));

  const report = { at: now, added: [], updated: [], unchanged: [], removed: [], conflicts: [], keptUnknown: [], skipped: [], legacy: 0, locked: isLockedQuote(prev), status: normalizeStatus(prev && prev.status) || "", totals: { before: null, after: null, delta: null } };
  const used = new Set();
  const replaced = new Map(); // prev card → its reconciled self
  const added = [];

  freshItems.forEach((f) => {
    const key = estimateKey(f);
    const p = prevItems.find((it) => !used.has(it) && keyOfPrev(it) === key);
    if (!p) {
      if (skip.has(`new:${key}`)) { report.skipped.push({ id: `new:${key}`, label: f.label }); return; }
      added.push(f);
      report.added.push({ id: f.id, key, label: f.label, typeId: f.typeId, cost: costOf(f, opts.rates, scope) });
      return;
    }
    used.add(p);
    if (skip.has(p.id)) { report.skipped.push({ id: p.id, label: p.label }); return; }
    const legacy = !p.estQtys;
    if (legacy) report.legacy += 1;
    const base = legacy ? (p.qtys || {}) : p.estQtys;
    const qtys = { ...(p.qtys || {}) }; const qtyBasis = { ...(p.qtyBasis || {}) };
    const changes = []; const unknown = [];
    const fq = f.qtys || {};
    new Set([...Object.keys(base), ...Object.keys(fq)]).forEach((k) => {
      const pv = (p.qtys || {})[k], fv = fq[k], bv = base[k];
      const has = !blank(fv);
      if (legacy) {
        // No record of what Estimates wrote: a figure the publish carries is Estimates'; one it does not carry
        // may have been typed in Quotes, so it is kept and listed.
        if (has) { if (!sameQty(pv, fv)) { qtys[k] = fv; changes.push({ key: k, ...describeKey(k), from: blank(pv) ? null : Number(pv), to: Number(fv) }); } if (f.qtyBasis && f.qtyBasis[k]) qtyBasis[k] = f.qtyBasis[k]; }
        else if (!blank(pv)) unknown.push({ key: k, ...describeKey(k), qty: Number(pv) });
        return;
      }
      const manual = !sameQty(pv, bv);
      if (manual && !take.has(`${p.id}|${k}`)) {
        if (!sameQty(fv, bv) && !sameQty(fv, pv)) report.conflicts.push({ id: p.id, label: p.label, key: k, ...describeKey(k), kept: blank(pv) ? null : Number(pv), estimate: has ? Number(fv) : null, was: blank(bv) ? null : Number(bv) });
        return;
      }
      if (has) { if (!sameQty(pv, fv)) { qtys[k] = fv; changes.push({ key: k, ...describeKey(k), from: blank(pv) ? null : Number(pv), to: Number(fv) }); } if (f.qtyBasis && f.qtyBasis[k]) qtyBasis[k] = f.qtyBasis[k]; }
      else if (!blank(pv)) { delete qtys[k]; delete qtyBasis[k]; changes.push({ key: k, ...describeKey(k), from: Number(pv), to: null }); }
    });
    if (unknown.length) report.keptUnknown.push({ id: p.id, label: p.label, rows: unknown });

    const next = { ...p, qtys, fromEstimate: true, source: f.source || p.source, estQtys: { ...fq }, estLabel: f.label, estDescription: f.description || "" };
    if (Object.keys(qtyBasis).length) next.qtyBasis = qtyBasis; else delete next.qtyBasis;
    delete next.estimateRemoved;
    // geometry: Estimates' unless it was retyped in Quotes
    const pm = p.estMeasure || {}; const estMeasure = {};
    MEASURES.forEach((m) => {
      if (!blank(f[m])) estMeasure[m] = f[m];
      const manual = !legacy && !sameQty(p[m], pm[m]);
      if (manual) return;
      if (!blank(f[m])) { if (!sameQty(p[m], f[m])) { next[m] = f[m]; changes.push({ key: m, band: "Geometry", name: m === "measureNo" ? "No." : m === "measureLm" ? "Run" : "Area", unit: m === "measureNo" ? "no." : m === "measureLm" ? "m" : "m²", from: blank(p[m]) ? null : Number(p[m]), to: Number(f[m]) }); } }
      else if (!legacy && !blank(p[m])) { delete next[m]; changes.push({ key: m, band: "Geometry", name: m === "measureNo" ? "No." : m === "measureLm" ? "Run" : "Area", unit: "", from: Number(p[m]), to: null }); }
    });
    next.estMeasure = estMeasure;
    // the name and the description follow Estimates only while they are still Estimates' own
    const nameIsEstimates = legacy ? false : p.label === p.estLabel;
    if (nameIsEstimates && p.label !== f.label) next.label = f.label;
    const descIsEstimates = legacy ? (!p.description || /^Combined from Estimates elements:/.test(p.description)) : (p.description || "") === (p.estDescription || "");
    if (descIsEstimates) next.description = f.description || "";

    replaced.set(p, next);
    if (changes.length) report.updated.push({ id: p.id, label: next.label, changes, costBefore: costOf(p, opts.rates, scope), costAfter: costOf(next, opts.rates, scope) });
    else report.unchanged.push(p.id);
  });

  // Estimates' cards the publish no longer carries: kept (marked) unless the estimator said remove.
  const gone = prevItems.filter((it) => tagged && it && it.fromEstimate && !used.has(it));
  const items = [];
  prevItems.forEach((it) => {
    if (gone.includes(it)) {
      const row = { id: it.id, label: it.label, cost: costOf(it, opts.rates, scope), work: quotesSideWork(it), removed: removeIds.has(it.id) };
      report.removed.push(row);
      if (!row.removed) items.push(it.estimateRemoved ? it : { ...it, estimateRemoved: { at: now } });
      return;
    }
    items.push(replaced.get(it) || it);
  });
  if (added.length) {
    const ctx = orderContext(prev, items, opts.elementTypes);
    added.forEach((f) => { items.splice(insertIndexFor(f, items, ctx), 0, f); });
  }

  if (opts.rates) {
    const sum = (list) => list.reduce((s, it) => s + (costOf(it, opts.rates, scope) || 0), 0);
    const before = sum(prevItems), after = sum(items);
    report.totals = { before, after, delta: after - before };
  }
  const notes = [];
  report.conflicts.forEach((c) => notes.push(`${c.label}: ${c.name} was typed in Quotes (${c.kept === null ? "cleared" : c.kept} ${c.unit}) and Estimates now measures ${c.estimate === null ? "nothing" : c.estimate} ${c.unit} — the Quotes figure was kept. Check which is right.`));
  report.removed.filter((r) => !r.removed).forEach((r) => notes.push(`${r.label}: this element is no longer in the Estimates takeoff. The card was kept${r.work.length ? ` (it carries ${r.work.join(", ")})` : ""} — remove it if it should go.`));
  report.keptUnknown.forEach((k) => notes.push(`${k.label}: ${k.rows.length} quantit${k.rows.length === 1 ? "y is" : "ies are"} on the card and not in this publish (${k.rows.slice(0, 4).map((r) => r.name).join(", ")}${k.rows.length > 4 ? "…" : ""}) — kept as they were. Clear any that Estimates no longer measures.`));
  const quote = {
    ...prev,
    items,
    importFlags: [...(Array.isArray(fresh && fresh.importFlags) ? fresh.importFlags : []), ...notes],
    importMeta: { ...(prev && prev.importMeta), ...(fresh && fresh.importMeta), reconciledAt: now },
    estimateGeometry: (fresh && fresh.estimateGeometry) || (prev && prev.estimateGeometry),
  };
  if (!quote.importFlags.length) delete quote.importFlags;
  report.nothing = !report.added.length && !report.updated.length && !report.removed.length && !report.conflicts.length;
  return { quote, report };
}

/** May this publish be applied with nobody looking? Only on open work, and only when nothing was held back. */
export function publishIsSafe(report) {
  if (!report) return { auto: false, why: "nothing to apply" };
  if (report.locked) return { auto: false, why: `the quote is ${report.status} — a finished or submitted quote is never changed on its own` };
  if (report.conflicts.length) return { auto: false, why: `${report.conflicts.length} quantit${report.conflicts.length === 1 ? "y" : "ies"} typed in Quotes differ from what Estimates now measures` };
  if (report.removed.length) return { auto: false, why: `${report.removed.length} element${report.removed.length === 1 ? " is" : "s are"} no longer in the takeoff` };
  if (report.keptUnknown.length) return { auto: false, why: "this quote was imported before quantities were tracked — check what was kept" };
  return { auto: true, why: "" };
}

/* ---------- a publish waiting for the project to be opened (this browser) ---------- */
export const ESTIMATE_PENDING_KEY = "gradcon-estimate-pending";
const store = (s) => s || (typeof window !== "undefined" ? window.localStorage : null);
// A browser gives one site about 5 MB of storage and every app of the portal shares it. When it will not take a
// waiting publish, the publish is held in this window's memory instead — it must never be dropped silently (the
// Estimates hand-off key is removed once it has been read). A copy held here is lost on a reload; the next
// publish from Estimates brings it back.
const heldInMemory = {};
export function readPendingPublishes(storage) {
  let stored = {};
  try { const v = JSON.parse(store(storage).getItem(ESTIMATE_PENDING_KEY) || "{}"); if (v && typeof v === "object") stored = v; } catch { stored = {}; }
  return storage ? stored : { ...stored, ...heldInMemory };
}
/** → true (stored in the browser), "memory" (the browser's storage refused it: held for this window), false (nothing to keep). */
export function setPendingPublish(projectId, payload, storage, at = new Date().toISOString()) {
  if (!projectId || !payload) return false;
  const entry = { at, payload };
  try {
    let all = {};
    try { const v = JSON.parse(store(storage).getItem(ESTIMATE_PENDING_KEY) || "{}"); if (v && typeof v === "object") all = v; } catch { all = {}; }
    all[projectId] = entry;
    store(storage).setItem(ESTIMATE_PENDING_KEY, JSON.stringify(all));
    if (!storage) delete heldInMemory[projectId];
    return true;
  } catch {
    if (storage) return false;
    heldInMemory[projectId] = entry;
    return "memory";
  }
}
export function clearPendingPublish(projectId, storage) {
  if (!storage) delete heldInMemory[projectId];
  try {
    let all = {};
    try { const v = JSON.parse(store(storage).getItem(ESTIMATE_PENDING_KEY) || "{}"); if (v && typeof v === "object") all = v; } catch { all = {}; }
    if (!(projectId in all)) return;
    delete all[projectId];
    const s = store(storage);
    if (Object.keys(all).length) s.setItem(ESTIMATE_PENDING_KEY, JSON.stringify(all)); else s.removeItem(ESTIMATE_PENDING_KEY);
  } catch { /* nothing more to clear */ }
}
