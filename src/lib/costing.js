/**
 * Costing engine. Pure functions only — no React, no DOM, no storage.
 * Import this directly in Node (see scripts/verify.mjs) to sanity-check
 * the maths after any change, without spinning up a browser.
 *
 * Read CLAUDE.md → "Costing rules" before editing computeElementCost.
 */
import { FULL_CATALOG, RESOURCE_COLS, LABOUR_TEMPLATES, GST_RATE, PRODUCTION_RATES, DEFAULT_MARGIN, MARGIN_STEPS, MIN_CARTAGE_THRESHOLD_M3, TRUCK_LOAD_M3, SPECIALIST_CONCRETE_KEY, ELEMENT_TYPES, CREW_TASKS_VER, LEGACY_TASK_RENAMES, GRADY_CREW_TASKS } from "../data/catalog.js";

// Shared with portal-shell.html's Settings modal (same localStorage key, same
// origin — the portal embeds this app via a blob: URL created from its own
// page, which inherits that page's origin) — lets a user preference set
// outside this app's own React tree still reach these plain formatter
// functions, which are called all over the component tree via a simple
// import rather than a hook.
function readPrefs() {
  try {
    const raw = localStorage.getItem("gradcon-preferences");
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export const money = (n) =>
  (n || 0).toLocaleString("en-AU", { style: "currency", currency: "AUD", maximumFractionDigits: 0 });

export const money2 = (n) => {
  const p = readPrefs();
  const dp = Number.isFinite(p.moneyDecimals) ? p.moneyDecimals : 2;
  return (n || 0).toLocaleString("en-AU", { style: "currency", currency: "AUD", minimumFractionDigits: dp, maximumFractionDigits: dp });
};

/** GST rate as a fraction — the Settings preference (entered as a whole %,
 * e.g. 10) overrides the catalog's GST_RATE; absent/invalid falls back. */
export function getGstRate() {
  const p = readPrefs();
  return Number.isFinite(p.gstRatePct) ? p.gstRatePct / 100 : GST_RATE;
}

/** Default margin as a fraction — Settings preference (whole %, e.g. 30)
 * over the catalog's DEFAULT_MARGIN. Bounded to <95% so the margin ladder's
 * divide-by-(1-margin) can never blow up on a bad saved value. */
export function getDefaultMargin() {
  const p = readPrefs();
  if (Number.isFinite(p.defaultMarginPct) && p.defaultMarginPct >= 0 && p.defaultMarginPct < 95) {
    return p.defaultMarginPct / 100;
  }
  return DEFAULT_MARGIN;
}

/** The margin ladder's rungs, as fractions. The Settings preference
 * `marginStepsPct` — a comma-separated list of whole percents, e.g.
 * "10,20,30,40" — replaces the catalog's MARGIN_STEPS; anything unparseable,
 * empty or out of range (0 to <95, so the divide-by-(1−margin) can never blow
 * up) falls back to the catalog list. The default margin is always merged in
 * and the result sorted, so the Dashboard/QuoteSummary "default" highlight
 * always has a row to land on. */
export function getMarginSteps() {
  const def = getDefaultMargin();
  const p = readPrefs();
  let steps = MARGIN_STEPS;
  if (typeof p.marginStepsPct === "string" && p.marginStepsPct.trim()) {
    const parsed = p.marginStepsPct
      .split(",")
      .map((x) => Number(String(x).trim()))
      .filter((n) => Number.isFinite(n) && n >= 0 && n < 95)
      .map((n) => n / 100);
    if (parsed.length) steps = [...new Set(parsed)];
  }
  const withDef = steps.includes(def) ? steps : [...steps, def];
  return [...withDef].sort((a, b) => a - b);
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

/** Key used both to look up a rate and to store a quantity against a product. */
export const rateKey = (cat, name, unit) => `${cat}::${name}::${unit}`;

/**
 * Builds the default rates object (every catalog product + every labour
 * resource) from src/data/catalog.js. This is the seed for a fresh
 * install; a user's live edits in the Rates panel are persisted
 * separately (see lib/storage.js) and layered on top.
 */
export function defaultRates() {
  const r = {};
  FULL_CATALOG.forEach((cat) => {
    cat.products.forEach((p) => {
      r[rateKey(cat.key, p.name, p.unit)] = catalogRate(p);
    });
  });
  RESOURCE_COLS.forEach((res) => {
    r[rateKey("LABOUR", res.name, res.unit)] = { unitCost: res.rate, unitWeight: null };
  });
  PRODUCTION_RATES.forEach((pr) => {
    r[rateKey("PRODUCTION", pr.name, pr.unit)] = { unitCost: pr.rate, unitWeight: null };
  });
  return r;
}

/**
 * A rate lookup that ALWAYS falls back to the catalog's own default if the
 * key is missing from `rates` (e.g. a saved rates object from before the
 * catalog was extended). Never let a missing key render as blank/undefined
 * pricing — use this helper (or the same fallback pattern) anywhere a rate
 * is read, rather than indexing into `rates` directly.
 */
export function lookupRate(rates, key, fallback) {
  return rates[key] || fallback;
}

/**
 * The catalog's own rate for a product — the ONE fallback every per-row rate
 * read passes. It carries EVERY field a row is priced by: the $, the weight,
 * the sheet area, the bar length and the contract minimum. Before 12 Nov 2026
 * each call site spelled its own subset, and they had drifted:
 * `computeElementCost` left out `barLength`, so a stock bar the saved rates
 * row did not list yet (the R8 ligatures, added that day) priced on the card's
 * ROW as whole 6 m bars (13 × $4.33 = $56.29) and in the element TOTAL as
 * metres × $/bar (72.53 × $4.33 = $314.05) — 41 Wildcoast Road; and none of
 * them carried `minQty`, so a pump's "4 hr min" was never billed on an install
 * whose saved rates predate the pumping rows. Never spell this object inline.
 */
export function catalogRate(p) {
  if (!p) return { unitCost: 0 };
  return { unitCost: p.unitCost ?? 0, unitWeight: p.unitWeight, sheetArea: p.sheetArea, barLength: p.barLength, minQty: p.minQty };
}

/**
 * The rate ONE ROW on ONE ELEMENT prices at: the shared rate (lookupRate),
 * with anything the element carries in `item.rateOverrides[key]` laid over
 * it. This is how a subcontract "quote" row keeps its own figure per project
 * — before 29 Sep 2026 typing a received quote onto such a row wrote the
 * amount into the SHARED rate, so every project carrying that product (three
 * of them carried "Screw Piling") silently took the last figure typed
 * anywhere. Every per-row costing path (computeElementCost, the auto fee
 * rows, CategoryBlock, the print report, the export) reads through here.
 */
export function rowRate(item, rates, key, fallback) {
  if (isQuantityOnlyKey(key)) return { ...(fallback || {}), unitCost: 0 }; // a quantity-only row (Excavation) never prices — the crew sheet carries the dig
  const base = lookupRate(rates, key, fallback);
  const ov = item && item.rateOverrides && item.rateOverrides[key];
  let merged = ov && typeof ov === "object" ? { ...base, ...ov } : base;
  // A stock-length band (TRENCH MESH): the quantity is metres and the row buys whole lengths — the band's own stock
  // length, whatever the saved rates row carries (it predates the field).
  const stockM = stockLengthOf(key);
  if (stockM) merged = { ...merged, barLength: stockM };
  // Subcontract quotes are per job, full stop: no shared figure, no library
  // figure — only what was typed on this element, else nothing.
  if (isManualQuoteKey(key)) return { ...merged, unitCost: ov && ov.unitCost != null ? Number(ov.unitCost) || 0 : 0 };
  return merged;
}

/* ---- Stock-length bands: typed in metres, bought in whole lengths (TRENCH MESH, 24 Nov 2026) ----
 * Boma: "rates are for single bar lengths and was quoted as lm. check this doesnt affecct all projects" — the band's
 * price is per 6 m length, its unit read "length", and 42 of the 57 trench rows on the 21 live projects that carried
 * any held lineal metres (105.84 × $41.19 = $4,359.55 where 18 whole lengths are $741.42). The band now takes METRES,
 * like STOCK BAR, and — Boma, same day: "apply to all the projects with trench mesh" — EVERY row is read that way, the
 * saved ones included. A saved figure that really was a count of lengths cannot be told from metres (15 of the 57 were
 * whole numbers), so a row is CONFIRMED by a mark: `item.qtyBasis[key] === "m"`, written when a blank row is typed, by
 * the Estimates bridge and by the two answers below. A row with a quantity and no mark is priced as metres like every
 * other and the card asks once: metres (keep), or a count of lengths (× the stock length). */
const STOCK_LENGTH_BANDS = Object.fromEntries(FULL_CATALOG.filter((c) => c.metresEntry && c.stockLengthM > 0).map((c) => [c.key, c.stockLengthM]));
/** The stock length (m) of the band a rate key belongs to, or null for every other band. */
export function stockLengthOf(key) {
  const k = String(key || ""), i = k.indexOf("::");
  return (i > 0 && STOCK_LENGTH_BANDS[k.slice(0, i)]) || null;
}
/** A row saved before metres entry (a quantity, no mark): read as metres, still to be confirmed. */
export function isUnconfirmedStockRow(item, key) {
  return !!(stockLengthOf(key) && item && Number(item.qtys && item.qtys[key]) > 0 && !(item.qtyBasis && item.qtyBasis[key] === "m"));
}
/** How many whole stock lengths a row's metres buy; null off a stock-length band. */
export function stockLengthsFor(item, key) {
  const m = stockLengthOf(key); if (!m) return null;
  return Math.ceil((Number(item && item.qtys && item.qtys[key]) || 0) / m - 1e-9);
}
/** The unit a row's quantity is IN: "m" on a stock-length band, else the catalog unit (the rate KEY keeps "length"). */
export function rowUnit(item, cat, p) {
  return cat && cat.metresEntry ? "m" : p.unit;
}
/** " — 18 × 6 m lengths" after a stock-length row's label on the print report and the exports; "" for every other row. */
export function stockNote(item, cat, key) {
  if (!cat || !cat.metresEntry) return "";
  const n = stockLengthsFor(item, key);
  return ` — ${n} × ${cat.stockLengthM} m length${n === 1 ? "" : "s"}`;
}
const withBasis = (item, key, on) => {
  const next = { ...(item.qtyBasis || {}) };
  if (on) next[key] = "m"; else delete next[key];
  return Object.keys(next).length ? next : undefined;
};
/** The typing rule, for the ONE place a quantity is typed (ElementCard.setQty): a blank stock-length row that takes a
 * figure is confirmed metres; a cleared row forgets its mark; an unconfirmed row being retyped stays unconfirmed until
 * it is answered. Every other band: the quantity alone. */
export function typedQtyItem(item, key, value) {
  const next = { ...item, qtys: { ...(item.qtys || {}), [key]: value } };
  if (!stockLengthOf(key)) return next;
  const had = Number(item.qtys && item.qtys[key]) > 0, has = Number(value) > 0;
  if (!has) return { ...next, qtyBasis: withBasis(item, key, false) };
  if (!had) return { ...next, qtyBasis: withBasis(item, key, true) };
  return next;
}
/** "Yes, metres": the figure stands and the question goes. */
export function confirmMetresPatch(item, key) {
  if (!isUnconfirmedStockRow(item, key)) return item;
  return { ...item, qtyBasis: withBasis(item, key, true) };
}
/** "It was a count of lengths": the quantity becomes its metres (× the stock length), so it prices as it did before. */
export function lengthsToMetresPatch(item, key) {
  if (!isUnconfirmedStockRow(item, key)) return item;
  const m = stockLengthOf(key), qty = Number(item.qtys[key]) || 0;
  return { ...item, qtys: { ...item.qtys, [key]: Math.round(qty * m * 100) / 100 }, qtyBasis: withBasis(item, key, true) };
}
/** Every unconfirmed stock-length row of a quote, with what it was priced at as a count of lengths and what it is now
 * as metres: [{itemId, element, key, name, qty, stockM, rate, before, now, lengths, whole}]. */
export function unconfirmedStockRows(items, rates) {
  const out = [];
  (items || []).forEach((item) => {
    FULL_CATALOG.forEach((cat) => {
      if (!cat.metresEntry || !categoryAppliesTo(cat, item)) return;
      cat.products.forEach((p) => {
        const key = rateKey(cat.key, p.name, p.unit);
        if (!isUnconfirmedStockRow(item, key)) return;
        const qty = Number(item.qtys[key]) || 0, rate = rowRate(item, rates, key, catalogRate(p));
        const unitCost = Number(rate.unitCost) || 0, lengths = stockLengthsFor(item, key);
        out.push({ itemId: item.id, element: item.label || "", key, name: p.label || p.name, qty, stockM: cat.stockLengthM, rate: unitCost, before: qty * unitCost, now: lengths * unitCost, lengths, whole: Number.isInteger(qty) });
      });
    });
  });
  return out;
}

/** A subcontract row — every "quote"-unit product — whose amount is ONLY
 * ever the quote received for the job (Grady, 29 Sep 2026: "remove all unit
 * rates for sub contractors … I have seen this replacing manually entered
 * actual live quotes"). Such a row never reads the shared rate or the Rates
 * Library, never appears in the Rates modal, and a blank row costs nothing —
 * the card says so. */
export function isManualQuoteKey(key) {
  return String(key || "").endsWith("::quote");
}

/**
 * The ONE place that turns a catalog row's quantity into a dollar figure —
 * computeElementCost, CategoryBlock.jsx and PrintQuoteReport.jsx all call
 * this rather than recomputing it themselves, so the three can never
 * silently disagree. See CLAUDE.md "Costing rules" and the areaBasis/
 * weightBasis comment above FULL_CATALOG in data/catalog.js.
 */
export function computeRowTotal(cat, rate, qty, ctx) {
  // Contract MINIMUMS (a "4 hour min" pump bills 4 hours for a 1-hour job).
  // Applied first so every basis below prices the billed quantity, and only
  // to a row that has a quantity — a blank row still costs nothing.
  if (qty > 0 && rate.minQty > 0 && qty < rate.minQty) qty = rate.minQty;
  // Reinforcement entered as a RATE: qty is kg of steel per m³ of concrete,
  // so the tonnage comes from the element's own poured volume (carried in
  // ctx, built by rowContext). No concrete entered = no steel, no cost.
  if (cat.volumeRateBasis) {
    return ((qty * ((ctx && ctx.concreteM3) || 0)) / 1000) * rate.unitCost;
  }
  if (cat.weightBasis && rate.unitWeight) {
    return ((qty * rate.unitWeight) / 1000) * rate.unitCost;
  }
  if (cat.areaBasis && rate.sheetArea) {
    return Math.ceil(qty / rate.sheetArea) * rate.unitCost;
  }
  if ((cat.lengthBasis || cat.metresEntry) && rate.barLength) {
    return Math.ceil(qty / rate.barLength - 1e-9) * rate.unitCost;
  }
  return qty * rate.unitCost;
}

/**
 * What a band's weight and price columns are PER — the ONE reading the card's
 * column heads use (13 Nov 2026, Boma, on the STOCK BAR row "N12 - 6.0m length ·
 * m · 112 · $9.96": "this cost doesnt add up". The row was right — 112 m is 19
 * whole 6 m bars, 19 × $9.96 = $189.24 — but the head read "Unit $" beside a
 * unit of "m", so it looked like 112 m × $9.96 = $1,115.52). Mirrors the bases
 * `computeRowTotal` prices by; a new basis there gets its words here.
 */
export function columnBasis(cat) {
  const c = cat || {};
  if (c.metresEntry) return { per: c.stockName || "length", weight: `kg / ${c.stockName || "length"}`, price: `$ / ${c.stockName || "length"}`, priceNote: `Priced per WHOLE ${c.stockLengthM} m length: the metres typed are rounded up to whole lengths (the Lengths column) and Total $ = lengths × $ / length` };
  if (c.lengthBasis) return { per: "bar", weight: "kg / bar", price: "$ / bar", priceNote: "Priced per WHOLE bar: the metres typed are rounded up to whole bars (the Bars column) and Total $ = bars × $ / bar" };
  if (c.areaBasis) return { per: "sheet", weight: "kg / sheet", price: "$ / sheet", priceNote: "Priced per WHOLE sheet: the m² typed is rounded up to whole sheets (the Sheets column) and Total $ = sheets × $ / sheet" };
  if (c.weightBasis) return { per: "tonne", weight: "kg / m", price: "$ / tonne", priceNote: "Priced by weight: Total $ = Total (t) × $ / tonne" };
  if (c.volumeRateBasis) return { per: "tonne", weight: "Wt (kg)", price: "$ / tonne", priceNote: "Priced by weight: Total $ = Steel (t) × $ / tonne" };
  return { per: "unit", weight: "Wt (kg)", price: "Unit $", priceNote: undefined };
}

const MIN_CARTAGE_PRODUCT_MATCH = /minimum cartage|small load/i;   // legacy name still matches
// Per-m³ fees charged on EVERY delivered m³, with no threshold.
const SURCHARGE_PRODUCT_MATCH = /transport surcharge/i;
const LEVY_PRODUCT_MATCH = /environment levy/i;
/** Rows that are FEES on the concrete rather than concrete itself — never
 * counted as poured volume, and never charged on each other. */
const CONCRETE_CHARGE_MATCH = (name) =>
  MIN_CARTAGE_PRODUCT_MATCH.test(name) || SURCHARGE_PRODUCT_MATCH.test(name) ||
  LEVY_PRODUCT_MATCH.test(name);
/** …plus additives, whose m³ mirrors the mix and would double-count volume. */
const CONCRETE_FEE_MATCH = (name) => CONCRETE_CHARGE_MATCH(name) || /additive/i.test(name);

/** A CONCRETE-band row measured in m³ is concrete poured; a row in any other unit (the all-in shotcrete wall rate, per
 * m² of wall face) is a price, never a volume — no delivery fee, no crew pour and no kg/m³ steel is worked off it. */
export const isPouredM3 = (p) => !!p && p.unit === "m3";

/** The element's real poured volume: concrete mixes and blinding, with the
 * fee rows and additives (whose m³ mirrors the mix) excluded. */
function pouredVolume(item) {
  const cat = FULL_CATALOG.find((c) => c.key === "CONCRETE");
  let vol = 0;
  cat.products.forEach((p) => {
    if (CONCRETE_FEE_MATCH(p.name)) return;
    if (!isPouredM3(p)) return; // an all-in $/m² row (the shotcrete wall rate) is not poured volume
    if (isBlindingProduct(cat, p) && !blindingIncluded(item)) return; // left out on the crew sheet — no cartage, surcharge or levy on it
    const typed = item.qtys[rateKey(cat.key, p.name, p.unit)];
    if (isBlindingProduct(cat, p) && (typed === undefined || typed === "")) { const bu = blindingBuildUp(item); vol += bu.m3; return; } // the crew sheet's build-up is poured blinding too
    vol += Number(typed) || 0;
  });
  return vol;
}

/**
 * The per-element context computeRowTotal needs for any basis that depends on
 * quantities OUTSIDE the row's own category — currently just volumeRateBasis
 * (REINFORCEMENT BY RATE), which prices kg/m³ against the element's poured
 * concrete. Build it once per element and pass it to every computeRowTotal
 * call, so all four callers (computeElementCost, CategoryBlock,
 * PrintQuoteReport, exportQuote) read the same volume.
 */
/**
 * Does this catalog band belong on this element? Every band is on every card
 * (CLAUDE.md rule 1) EXCEPT one carrying `visibleFor`: that band renders and
 * costs only on elements whose element category is listed. Costing, the
 * card, the print report, the Excel export and the Cost Planner publish all
 * ask this, so a hidden band can never carry invisible money.
 */
export function categoryAppliesTo(cat, item) {
  if (!cat || !Array.isArray(cat.visibleFor)) return true;
  return cat.visibleFor.includes(item && item.category);
}

export function rowContext(item) {
  return { concreteM3: pouredVolume(item) + specialistVolume(item) };
}

/* ---- SPECIALIST FINISHING CONCRETE (VicMix) ----
 * Its m³ rows are poured concrete like any other (crew days, kg/m³ steel),
 * but they are NOT Holcim volume: the Holcim minimum cartage / surcharge /
 * levy stay on the CONCRETE band only. VicMix's own charges live here. */
const SPECIALIST_WASHOUT_MATCH = /pigment washout/i;
const SPECIALIST_SHORT_LOAD_MATCH = /short-load charge/i;
const SPECIALIST_FEE_MATCH = (name, unit) => SPECIALIST_WASHOUT_MATCH.test(name) || SPECIALIST_SHORT_LOAD_MATCH.test(name) || /delivery beyond/i.test(name) || unit === "quote";
/** A pigmented mix: charcoal / half black / black backgrounds and oxide colours. Off-white ("Ivory") is a cement, not a pigment. */
const PIGMENTED_MIX_MATCH = /half black|black|charcoal|oxide|colou?red concrete/i;
function specialistCategory() { return FULL_CATALOG.find((c) => c.key === SPECIALIST_CONCRETE_KEY); }
/** m³ of specialist mix on the element (m³ rows only, never the charge rows). */
export function specialistVolume(item) {
  const cat = specialistCategory(); if (!cat || !categoryAppliesTo(cat, item)) return 0;
  let vol = 0;
  cat.products.forEach((p) => {
    if (p.unit !== "m3" || SPECIALIST_FEE_MATCH(p.name, p.unit)) return;
    vol += Number(item.qtys[rateKey(cat.key, p.name, p.unit)]) || 0;
  });
  return vol;
}
/** m³ of PIGMENTED specialist mix — what the washout charge is counted on. */
export function pigmentedVolume(item) {
  const cat = specialistCategory(); if (!cat || !categoryAppliesTo(cat, item)) return 0;
  let vol = 0;
  cat.products.forEach((p) => {
    if (p.unit !== "m3" || SPECIALIST_FEE_MATCH(p.name, p.unit) || !PIGMENTED_MIX_MATCH.test(p.name)) return;
    vol += Number(item.qtys[rateKey(cat.key, p.name, p.unit)]) || 0;
  });
  return vol;
}
/** VicMix pigment washout: $40 (+ GST) per TRUCK of pigmented mix — trucks =
 * ceil(pigmented m³ / "VicMix Maxi truck load size"). Typed Qty wins. */
export function autoPigmentWashout(item, rates) {
  const cat = specialistCategory(); const fee = cat && cat.products.find((p) => SPECIALIST_WASHOUT_MATCH.test(p.name));
  if (!fee) return null;
  const key = rateKey(cat.key, fee.name, fee.unit);
  const typed = item.qtys[key];
  if (typed !== undefined && typed !== "") return null;
  const pig = pigmentedVolume(item);
  if (!(pig > 0)) return null;
  const truck = prodRate(rates, "VicMix Maxi truck load size", "m³/load", 7);
  if (!(truck > 0)) return null;
  const trucks = Math.ceil(pig / truck - 1e-9);
  const rate = rowRate(item, rates, key, { unitCost: fee.unitCost ?? 0 });
  return { key, qty: trucks, unitCost: rate.unitCost ?? 0, total: trucks * (rate.unitCost ?? 0), pigmentedM3: round2(pig), truckM3: truck };
}
/** VicMix short load: the published price needs a 4 m³ minimum delivery — a
 * specialist pour under it flags one short-load charge (amount editable;
 * VicMix does not publish it, so it seeds at $0). Typed Qty wins. */
export function autoSpecialistShortLoad(item, rates) {
  const cat = specialistCategory(); const fee = cat && cat.products.find((p) => SPECIALIST_SHORT_LOAD_MATCH.test(p.name));
  if (!fee) return null;
  const key = rateKey(cat.key, fee.name, fee.unit);
  const typed = item.qtys[key];
  if (typed !== undefined && typed !== "") return null;
  const vol = specialistVolume(item);
  const minimum = prodRate(rates, "VicMix minimum delivery (Maxi truck)", "m³/load", 4);
  if (!(vol > 0) || !(minimum > 0) || vol >= minimum - 1e-9) return null;
  const rate = rowRate(item, rates, key, { unitCost: fee.unitCost ?? 0 });
  return { key, qty: 1, unitCost: rate.unitCost ?? 0, total: rate.unitCost ?? 0, volumeM3: round2(vol), minimumM3: minimum, shortByM3: round2(minimum - vol) };
}
/** The specialist band's auto rows, in display order (null entries dropped). */
export function autoSpecialistFees(item, rates) {
  return [autoPigmentWashout(item, rates), autoSpecialistShortLoad(item, rates)].filter(Boolean);
}

/**
 * MINIMUM CARTAGE, applied automatically. The poured volume is divided by
 * the editable "Minimum cartage load size" production rate (4 m³ by default,
 * MIN_CARTAGE_THRESHOLD_M3) into whole loads, and the minimum-cartage
 * rule is applied to the REMAINDER of that division: a remainder is a part
 * load, so it is charged (4 − remainder) × $80/m³ for the concrete it is
 * short of a full 4 m³. A volume that divides evenly by 4 leaves no remainder
 * and attracts nothing.
 *
 *   11 m³ → 2 × 4 = 8, remainder 3 → 1 m³ short → $80
 *   12 m³ → 3 × 4 = 12, remainder 0 → nothing
 *    5 m³ → 1 × 4 = 4, remainder 1 → 3 m³ short → $240
 *    3 m³ → 0 × 4 = 0, remainder 3 → 1 m³ short → $80
 *
 * This replaces the earlier reading, which split the volume into 8 m³ TRUCK
 * loads and charged only the last part load — that left anything whose final
 * truck already carried 4 m³ or more (5 m³ in one load, say) with no charge
 * at all. Dividing by 4 charges every part load, which is the rule Grady
 * asked for; TRUCK_LOAD_M3 and the "Concrete truck load size" production rate
 * no longer feed this calculation.
 *
 * Typing anything into the Minimum cartage row's Qty takes the row fully
 * manual — that's how a known delivery split is priced exactly.
 * Returns { key, qty (m³ short), unitCost ($/m³ short), total, loads,
 * remainder, lastLoad } or null.
 */
export function autoMinimumCartage(item, rates) {
  const cat = FULL_CATALOG.find((c) => c.key === "CONCRETE");
  const mc = cat && cat.products.find((p) => MIN_CARTAGE_PRODUCT_MATCH.test(p.name));
  if (!mc) return null;
  const key = rateKey(cat.key, mc.name, mc.unit);
  const typed = item.qtys[key];
  if (typed !== undefined && typed !== "") return null; // the estimator's own entry wins
  const vol = pouredVolume(item);
  if (!(vol > 0)) return null;
  // Editable in the Rates modal like every other production figure; the
  // catalog constant is only the fallback when nothing is saved.
  const threshold = prodRate(rates, "Minimum cartage load size", "m³/load", MIN_CARTAGE_THRESHOLD_M3);
  if (!(threshold > 0)) return null;
  const wholeLoads = Math.floor(vol / threshold + 1e-9);
  const remainder = round2(Math.max(0, vol - wholeLoads * threshold));
  if (!(remainder > 0)) return null; // divides evenly — every load is a full one
  const short = round2(threshold - remainder);
  if (!(short > 0)) return null;
  const rate = rowRate(item, rates, key, { unitCost: mc.unitCost ?? 0 });
  return {
    key, qty: short, unitCost: rate.unitCost ?? 0, total: short * (rate.unitCost ?? 0),
    loads: wholeLoads + 1, remainder, lastLoad: remainder, threshold,
  };
}
/** Kept so older imports keep working. */
export const autoSmallLoadCharge = autoMinimumCartage;

/**
 * Soil removal follows the Excavation line (Grady, 22 Oct 2026: "excavation
 * values entered … should automatically fill in the right cells … also
 * autofill the soil removal fields realtime"): with nothing typed on the
 * OTHER ALLOWANCES "Soil removal" row, the row costs itself as the bank m³ on
 * the "Excavation" row bulked by the "Soil removal — bulking" production rate
 * (loose m³ carted). A typed Qty takes the row manual, exactly like the
 * Holcim fee rows; the auto figure also feeds the crew sheet's Remove soil row
 * through labourQuantities. ONE implementation — computeElementCost,
 * CategoryBlock, PrintQuoteReport and exportQuote all call it.
 */
const productName = (p) => (p && typeof p === "object" && !Array.isArray(p) ? p.name : p && p.name);
export const SOIL_REMOVAL_PRODUCT_MATCH = /^soil removal$/i;
/**
 * Quantity-only rows (catalog `quantityOnly: true` — today the OTHER
 * ALLOWANCES "Excavation" row): the figure typed is a DRIVER for the crew
 * sheet (excavator and bobcat days, the soil removal, the Excavation & prep
 * base Qty), never money on the band — the dig is costed on the crew sheet
 * alone. `rowRate` answers $0 for such a key whatever the shared or pinned
 * rates hold (a figure saved earlier, or typed in the Rates modal, cannot
 * double-count it), the band shows "crew sheet" in place of a unit rate and
 * the Rates modal does not list it. `isQuantityOnlyKey(key)` is the ONE test.
 */
export const isQuantityOnlyProduct = (p) => !!(p && p.quantityOnly);
export const QUANTITY_ONLY_KEYS = new Set(FULL_CATALOG.flatMap((cat) => cat.products.filter(isQuantityOnlyProduct).map((p) => rateKey(cat.key, p.name, p.unit))));
export const isQuantityOnlyKey = (key) => QUANTITY_ONLY_KEYS.has(key);
export const EXCAVATION_PRODUCT_MATCH = /^excavation$/i;
/**
 * Spoil removal from the dig is OPTIONAL (Boma, 6 Dec 2026: "spoil removal should be optional going forward and not
 * automatically added"). `item.soilAuto` is the element's switch — the tick on the OTHER ALLOWANCES "Soil removal" row:
 * `false` = the row prices only what is typed on it; `true` = it follows the Excavation line, bulked. A NEW element is
 * created with `false` (newElementItem), so nothing is added until it is ticked; an element saved before the switch
 * existed carries no value and keeps the figure it was priced with (unset = on) — a quote that went out never moves on
 * its own. `soilAutoOn(item)` is the ONE reading, `soilRemovalOffer` the ONE arithmetic (what the tick WOULD add) and
 * `autoSoilRemoval` the ONE auto row every caller prices.
 */
export const soilAutoOn = (item) => !!item && item.soilAuto !== false;
export const soilAutoPatch = (item, on) => ({ ...item, soilAuto: !!on });
export function autoSoilRemoval(item, rates) {
  return soilAutoOn(item) ? soilRemovalOffer(item, rates) : null;
}
export function soilRemovalOffer(item, rates) {
  const cat = FULL_CATALOG.find((c) => c.key === "OTHER ALLOWANCES");
  const soil = cat && cat.products.find((p) => SOIL_REMOVAL_PRODUCT_MATCH.test(productName(p)));
  const exc = cat && cat.products.find((p) => EXCAVATION_PRODUCT_MATCH.test(productName(p)));
  if (!soil || !exc || !item) return null;
  const key = rateKey(cat.key, productName(soil), soil.unit);
  const typed = (item.qtys || {})[key];
  if (typed !== undefined && typed !== "") return null; // the estimator's own entry wins
  const dug = Number((item.qtys || {})[rateKey(cat.key, productName(exc), exc.unit)]) || 0;
  if (!(dug > 0)) return null;
  const pct = prodRate(rates, "Soil removal — bulking of the dug m³ (%)", "%", 15);
  const qty = round2(dug * (1 + Math.max(0, pct) / 100));
  const rate = rowRate(item, rates, key, { unitCost: soil.unitCost ?? 0 });
  return { key, qty, unitCost: rate.unitCost ?? 0, total: qty * (rate.unitCost ?? 0), excavationM3: dug, bulkingPct: pct };
}

/** A per-m³ concrete fee charged on the WHOLE poured volume with no
 * threshold (the production & transport surcharge and the environment
 * levy both work this way). A typed Qty on the row takes it fully manual. */
function autoConcreteFee(item, rates, match) {
  const cat = FULL_CATALOG.find((c) => c.key === "CONCRETE");
  const fee = cat && cat.products.find((p) => match.test(p.name));
  if (!fee) return null;
  const key = rateKey(cat.key, fee.name, fee.unit);
  const typed = item.qtys[key];
  if (typed !== undefined && typed !== "") return null;
  const vol = pouredVolume(item);
  if (!(vol > 0)) return null;
  const rate = rowRate(item, rates, key, { unitCost: fee.unitCost ?? 0 });
  return { key, qty: vol, unitCost: rate.unitCost ?? 0, total: vol * (rate.unitCost ?? 0) };
}
/** Holcim production & transport surcharge — $/m³ on every delivered m³. */
export function autoConcreteSurcharge(item, rates) {
  return autoConcreteFee(item, rates, SURCHARGE_PRODUCT_MATCH);
}
/** Holcim environment levy — $/m³ on every delivered m³. */
export function autoEnvironmentLevy(item, rates) {
  return autoConcreteFee(item, rates, LEVY_PRODUCT_MATCH);
}

/** Creates a fresh quote line item for the given element type. */
export function newElementItem(type) {
  return {
    id: uid(),
    typeId: type.id,
    category: type.category,
    section: type.section,
    label: type.name,
    collapsed: false,
    description: "", // free-text spec notes ("R2.5 XPS insulation under slab", etc.)
    markups: [], // [{id, name, type, rotation, path}] — markup drawings in the gradcon-files bucket (lib/markupStore.js); dataURL only while in flight
    labourAuto: true, // crew days auto-derived from quantities (rate-of-work); typed cells override
    soilAuto: false, // spoil removal is NOT added from the Excavation line unless the Soil removal row's tick says so (6 Dec 2026)
    labourVer: 2, // crew-engine era marker — elements without it get their labour cells cleared once (see ElementCard), so values baked in by the old write-in prefill can't shadow the live engine
    qtys: {}, // rateKey(category, product, unit) -> number
    tasks: LABOUR_TEMPLATES[type.labour].map((name) => ({ id: uid(), name, qtys: {} })), // qtys: resourceKey -> number
    additional: [], // [{id, name, unit, qty, rate, cat?}] — cat = a FULL_CATALOG key when the row was added UNDER that category
  };
}

/**
 * Custom rows (item.additional) cost as qty × rate, nothing else — no weight,
 * area or length basis, no catalog rate lookup: the rate typed on the row is
 * the rate. A row added under a catalog category carries `cat` (that
 * category's key) and is costed INTO that category's total, so "Certification"
 * added under FORMWORK shows in the Formwork band and in materialsTotal;
 * rows without `cat` are the element's free-standing Other Allowances and
 * stay in additionalTotal. One row is never in both.
 */
export function additionalRowTotal(a) {
  return (Number(a.qty) || 0) * (Number(a.rate) || 0);
}
export function additionalRowsFor(item, catKey) {
  return (item.additional || []).filter((a) => (catKey ? a.cat === catKey : !a.cat));
}

/**
 * Computes every cost figure for one quote line item.
 *
 * Costing rules (see CLAUDE.md for the full explanation):
 *  - Every category in FULL_CATALOG is walked; a product only contributes
 *    if its quantity is > 0. Blank rows are free — that's what lets every
 *    tab show the WHOLE catalog without inflating totals.
 *  - weightBasis categories (currently only PROCESSED BAR) cost as
 *    (qty * unitWeight / 1000) * unitCost  — i.e. Total Weight (tonnes) *
 *    $/tonne.
 *  - areaBasis categories (currently only SQUARE MESH) cost as
 *    ceil(qty / sheetArea) * unitCost — qty is m² of coverage, sheets are
 *    bought whole so the count always rounds up.
 *  - lengthBasis categories (currently only STOCK BAR) cost as
 *    ceil(qty / barLength) * unitCost — qty is metres of bar needed, bars
 *    are bought whole (fixed stock lengths) so the count always rounds up.
 *  - volumeRateBasis categories (currently only REINFORCEMENT BY RATE) cost
 *    as (qty * concreteM3 / 1000) * unitCost — qty is kg of steel per m³ and
 *    the volume is this element's own poured concrete (rowContext), so these
 *    rows are free until concrete is entered.
 *  - All other categories cost as qty * unitCost directly, even if the
 *    product also carries a unitWeight (Trench Mesh shows tonnage for
 *    information only — do not switch it to weight-based costing, its
 *    catalog price is per length). See computeRowTotal, the single
 *    implementation of all four rules above.
 *  - Labour: for each task row, quantities are entered per resource
 *    (day-count or hour-count). Resource totals are summed across all task
 *    rows, then each resource total is multiplied by that resource's
 *    day/hour rate. The element's labour total is the sum of all resource
 *    costs.
 *  - Custom rows added under a category (item.additional with `cat`) cost
 *    qty × rate into that category's total and materialsTotal; custom rows
 *    without a category are additionalTotal (see additionalRowTotal).
 *  - `total` = materialsTotal + labourTotal + additionalTotal. Nothing
 *    else feeds into an element's total cost.
 */
/* ---------- Quote scope (labour only / materials only / both) ----------
 * `elementScope(item, projectScope)` is the ONE resolution: the element's
 * own `scope` when it is set to something other than "inherit", else the
 * project's `quote.scope`, else "both". `categoryChargedUnder(cat, scope)`
 * is the ONE test of whether a catalog band is money under that scope
 * (catalog.js `scopeBucket`: material bands drop out of a labour-only quote,
 * the pumping band drops out of a materials-only quote, "always" bands stay).
 * The labour matrix drops out of a materials-only quote. Quantities are
 * never touched — they still drive the crew days and the register — the
 * excluded money is reported beside the total (`excludedMaterials`,
 * `excludedLabour`, `excludedTotals[cat]`) so nothing vanishes silently. */
export const SCOPE_KEYS = ["both", "labour", "materials"];
export function elementScope(item, projectScope) {
  const p = SCOPE_KEYS.includes(projectScope) ? projectScope : "both";
  const s = item && item.scope;
  return s && s !== "inherit" && SCOPE_KEYS.includes(s) ? s : p;
}
export function categoryChargedUnder(cat, scope) {
  const b = (cat && cat.scopeBucket) || "material";
  if (scope === "labour") return b !== "material";
  if (scope === "materials") return b !== "labour";
  return true;
}
export function scopeLabel(scope) {
  return scope === "labour" ? "Labour only" : scope === "materials" ? "Materials only" : "Labour + materials";
}

export function computeElementCost(item, rates, projectScope) {
  const categoryTotals = {};
  const excludedTotals = {};
  const scope = elementScope(item, projectScope);
  const blindingIn = blindingIncluded(item);
  let excludedBlinding = 0; // the blinding material and crew money left out by the tick
  let materialsTotal = 0;
  let excludedMaterials = 0;
  let concreteQty = 0;
  const ctx = rowContext(item); // poured m³, for the kg/m³ reinforcement rows
  // money a band earns lands in categoryTotals when the scope charges it, else in excludedTotals
  const land = (cat, amount) => {
    if (categoryChargedUnder(cat, scope)) { categoryTotals[cat.key] = (categoryTotals[cat.key] || 0) + amount; materialsTotal += amount; }
    else { excludedTotals[cat.key] = (excludedTotals[cat.key] || 0) + amount; excludedMaterials += amount; }
  };

  FULL_CATALOG.forEach((cat) => {
    categoryTotals[cat.key] = 0;
    if (!categoryAppliesTo(cat, item)) return; // a band this element does not carry costs nothing
    let catTotal = 0;
    cat.products.forEach((p) => {
      const qKey = rateKey(cat.key, p.name, p.unit);
      const qty = Number(item.qtys[qKey]) || 0;
      if (qty > 0) {
        const rate = rowRate(item, rates, qKey, catalogRate(p));
        const rowTotal = computeRowTotal(cat, rate, qty, ctx);
        if (isBlindingProduct(cat, p) && !blindingIn) { excludedBlinding += rowTotal; return; } // blinding left out on the crew sheet: typed, not charged
        catTotal += rowTotal;
        if (cat.key === "CONCRETE" && !CONCRETE_CHARGE_MATCH(p.name) && isPouredM3(p)) concreteQty += qty; // the delivery fees are $/m³ charges, not poured volume; nor is a $/m² all-in row
        if (cat.key === SPECIALIST_CONCRETE_KEY && p.unit === "m3" && !SPECIALIST_FEE_MATCH(p.name, p.unit)) concreteQty += qty; // VicMix mix is poured concrete too
      }
    });
    // custom rows the estimator added under this category ("Certification"
    // after the last Formwork product, say) — plain qty × rate, same band
    additionalRowsFor(item, cat.key).forEach((a) => { catTotal += additionalRowTotal(a); });
    land(cat, catTotal);
  });
  const concreteCat = FULL_CATALOG.find((c) => c.key === "CONCRETE");
  const specialistCat = FULL_CATALOG.find((c) => c.key === SPECIALIST_CONCRETE_KEY);

  // Holcim service fees, applied automatically to the poured volume:
  // minimum cartage on a last load under 4 m³, then the per-m³ production &
  // transport surcharge and environment levy. None of them count as poured
  // volume (concreteQty), and a typed Qty on any of their rows takes that
  // row manual — see the auto* functions above.
  [autoMinimumCartage(item, rates), autoConcreteSurcharge(item, rates), autoEnvironmentLevy(item, rates)]
    .forEach((fee) => {
      if (!fee) return;
      land(concreteCat, fee.total);
    });
  // Soil removal bulked off the Excavation line when nothing is typed on its row
  { const soil = autoSoilRemoval(item, rates); if (soil) land(FULL_CATALOG.find((c) => c.key === "OTHER ALLOWANCES"), soil.total); }
  // Blinding concrete from the BLINDING band's build-up when nothing is typed on the CONCRETE row (left out with the
  // tick, like a typed figure). It lands under the band's OWN key, BLINDING_BAND_KEY — never on the CONCRETE band
  // (Grady, 6 Nov 2026: "blinding concrete should not be automatically entered anymore under the concrete as we have a
  // separate row for blinding"); the scope rule is the CONCRETE band's (a supply).
  { const bl = autoBlindingConcrete(item, rates); if (bl) { if (!blindingIn) excludedBlinding += bl.total; else if (categoryChargedUnder(concreteCat, scope)) { categoryTotals[BLINDING_BAND_KEY] = (categoryTotals[BLINDING_BAND_KEY] || 0) + bl.total; materialsTotal += bl.total; } else { excludedTotals[BLINDING_BAND_KEY] = (excludedTotals[BLINDING_BAND_KEY] || 0) + bl.total; excludedMaterials += bl.total; } } }
  // VicMix charges on the specialist band: pigment washout per truck, short load under the minimum
  autoSpecialistFees(item, rates).forEach((fee) => {
    land(specialistCat, fee.total);
  });

  // Seamless labour: with labourAuto on, empty matrix cells are driven live
  // by the rate-of-work engine (autoLabourQtys) — quantities entered above
  // flow straight into crew days at the rates-library production rates. A
  // typed cell always wins; nothing is ever written back into the tasks.
  // Crew columns price PER PERSON per day; each ROW carries its own
  // per-crew / per-person toggle and its own men-per-crew (taskCrewMen):
  // a per-crew row's cells are crew-days costed as cells × men × man-day
  // rate, a per-person row's cells are man-days costed directly. Plant
  // columns ignore the toggle. resourceTotals stays the raw cell sum for
  // display; the weighting only enters the cost.
  const autoQtys = item.labourAuto !== false ? autoLabourQtys(item, rates) : null;
  const resourceTotals = {};
  const resourceManDays = {};
  RESOURCE_COLS.forEach((res) => { resourceTotals[res.key] = 0; resourceManDays[res.key] = 0; });
  let excludedBlindingLabour = 0;
  item.tasks.forEach((task) => {
    const blindingRowOut = !blindingIn && BLINDING_TASK_MATCH.test(task.name || "");
    RESOURCE_COLS.forEach((res) => {
      const manual = task.qtys[res.key];
      const eff = manual !== undefined && manual !== "" ? Number(manual) || 0
        : (autoQtys && autoQtys[task.id] && autoQtys[task.id][res.key]) || 0;
      if (blindingRowOut) { excludedBlindingLabour += (res.crew || res.key === "pump_m3" ? eff : Math.ceil(eff - 1e-9)) * taskCrewMen(task, res) * labourResourceRate(rates, res); return; }
      // Crew columns keep their decimals (0.5 crew-days is half a day's
      // crew, not a booked whole crew — the whole-crew rounding is gone);
      // plant days/hours still book whole, pump m³ is a measured volume.
      const cell = res.crew || res.key === "pump_m3" ? eff : Math.ceil(eff - 1e-9);
      resourceTotals[res.key] += cell;
      resourceManDays[res.key] += cell * taskCrewMen(task, res);
    });
  });

  let labourTotal = 0;
  const resourceCosts = {};
  RESOURCE_COLS.forEach((res) => {
    const rate = labourResourceRate(rates, res);
    const cost = resourceManDays[res.key] * rate;
    resourceCosts[res.key] = cost;
    labourTotal += cost;
  });
  // A materials-only quote supplies and does not place: the crew sheet is
  // still shown (the days are information for the client's own crew) but
  // earns nothing here.
  let excludedLabour = 0;
  if (scope === "materials") { excludedLabour = labourTotal; labourTotal = 0; }

  const additionalTotal = additionalRowsFor(item, null).reduce((s, a) => s + additionalRowTotal(a), 0);

  return {
    scope,
    categoryTotals,
    excludedTotals,
    materialsTotal,
    excludedMaterials,
    resourceTotals,
    resourceCosts,
    labourTotal,
    excludedLabour,
    excludedBlinding: excludedBlinding + excludedBlindingLabour, // the blinding money left out by the crew sheet's tick (material + crew)
    blindingIncluded: blindingIn,
    additionalTotal,
    concreteQty,
    total: materialsTotal + labourTotal + additionalTotal,
  };
}

/**
 * Total reinforcement weight (tonnes) across every weight-carrying category
 * in one element — mirrors CategoryBlock.jsx's per-row "Total (t)" column,
 * summed across the whole element. Used by suggestedLabourPrefill to size
 * steel-fixing hours; kept separate from computeElementCost's own totals
 * (which only ever COST Processed Bar by weight — see CLAUDE.md rule 2).
 */
export function computeElementReinforcementTonnes(item, rates) {
  let totalKg = 0;
  const ctx = rowContext(item);
  FULL_CATALOG.forEach((cat) => {
    if (!categoryAppliesTo(cat, item)) return;
    cat.products.forEach((p) => {
      // Reinforcement entered as kg/m³ carries no unitWeight — its tonnage is
      // the rate against the poured volume. Counted here so a rate-priced
      // element still drives steel-fixing crew days like a bar-listed one.
      if (cat.volumeRateBasis) {
        const q = Number(item.qtys[rateKey(cat.key, p.name, p.unit)]) || 0;
        if (q > 0) totalKg += q * ctx.concreteM3;
        return;
      }
      if (p.unitWeight == null) return;
      const qKey = rateKey(cat.key, p.name, p.unit);
      const qty = Number(item.qtys[qKey]) || 0;
      if (qty <= 0) return;
      const rate = rowRate(item, rates, qKey, catalogRate(p));
      if (rate.unitWeight == null) return;
      const sheets = cat.areaBasis && rate.sheetArea ? Math.ceil(qty / rate.sheetArea) : null;
      const bars = (cat.lengthBasis || cat.metresEntry) && rate.barLength ? Math.ceil(qty / rate.barLength - 1e-9) : null;
      const units = sheets != null ? sheets : bars != null ? bars : qty;
      totalKg += units * rate.unitWeight;
    });
  });
  return totalKg / 1000;
}

const CONCRETE_POUR_TASK_MATCH = /pour/i;                     // "Pour / place / vibrate concrete", legacy "Pour concrete (pump)"
const STEEL_FIXING_TASK_MATCH = /tie (steel|reinforcement|reo)/i; // "Tie reo", legacy "Tie reinforcement" / "Tie steel"
const FINISH_TASK_MATCH = /finish concrete/i;                 // "Finish concrete surfaces"
const EXCAVATE_TASK_MATCH = /excavat/i;                       // "Excavation & prep base", legacy "Excavate & prepare base"
const SPOIL_TASK_MATCH = /spoil|soil removal|remove soil|cart away|cartage/i; // "Remove soil", legacy "Remove / cart away spoil"
const BLINDING_TASK_MATCH = /blinding/i;                      // "Blinding concrete" — behind the element's "add blinding" tick
const BOXING_TASK_MATCH = /boxing/i;                          // "Boxing" — everything entered on the FORMWORK band
export const TASK_MATCHERS = { pour: CONCRETE_POUR_TASK_MATCH, steel: STEEL_FIXING_TASK_MATCH, finish: FINISH_TASK_MATCH, excavate: EXCAVATE_TASK_MATCH, spoil: SPOIL_TASK_MATCH, blinding: BLINDING_TASK_MATCH, boxing: BOXING_TASK_MATCH };
const FORMWORK_TASK_MATCH = /formwork|box out|prop & form/i;  // legacy per-type templates only
const STRIP_TASK_MATCH = /^strip/i;
const GENERAL_TASK_MATCH = /washout|tidy|clean|patch/i;       // "Washout / clean / tidy"

/** The quantities each crew-sheet row draws on, read DIRECTLY from the
 * element's entered line items: concrete m³ from the CONCRETE rows, formwork
 * m² from the FORMWORK rows, finish m² from the mesh coverage entered
 * (mesh area ≈ finished slab surface). Pure qty scan — no costing — so the
 * labour engine can run inside computeElementCost without recursion. */
/**
 * Blinding is decided on the crew sheet (Grady, 22 Oct 2026: "for blinding,
 * we should be able to click, add blinding or not … if not checked to be
 * added, both blinding material and labour should not form part of the
 * overall amounts"): `item.blindingIncluded` — undefined / true = the entered
 * blinding is in (its material row, its crew row, its share of the Holcim
 * fees), false = all of it is left out while the quantities stay typed.
 * `blindingIncluded(item)` is the ONE test; `isBlindingProduct(cat, p)` the
 * ONE reading of which catalog row is the blinding.
 */
export const blindingIncluded = (item) => !(item && item.blindingIncluded === false);

/**
 * The blinding BUILD-UP on the crew sheet (Grady, 22 Oct 2026: "clearly
 * differentiate blinding for beams internally and edge beams and then the
 * overall slab. these elements should have their individual checkboxes …
 * when lengths are entered, user should be able to enter the depth of
 * blinding and width then this autofills the volume"): `item.blinding =
 * {slab: {on, areaM2, tMm}, edge: {on, lengthM, widthMm, tMm}, internal:
 * {on, lengthM, widthMm, tMm}}`. A part counts while its tick is not off
 * (`on` undefined / true = in, false = out — the same reading as the master
 * "Blinding added" tick) and it has figures. `blindingBuildUp(item)` is the
 * ONE arithmetic — slab = area × depth, a beam = length × width × depth —
 * and `autoBlindingConcrete(item, rates)` the ONE auto row: the CONCRETE
 * "Blinding concrete" row costs itself as the build-up's m³ while nothing is
 * typed on it (a typed Qty takes it manual, like every auto row), so the
 * crew sheet's Blinding row, the Holcim fees and the pour all see the m³.
 */
export const BLINDING_PARTS = [
  { key: "slab", label: "Slab", kind: "area", hint: "the slab's plan area × the blinding depth" },
  { key: "edge", label: "Edge beams", kind: "run", hint: "the edge beams' total run × the blinding width × depth" },
  { key: "internal", label: "Internal beams", kind: "run", hint: "the internal beams' total run × the blinding width × depth" },
  { key: "footing", label: "Footing", kind: "run", hint: "the footing's total run × the blinding width × depth" },
  { key: "pad", label: "Pad / cap", kind: "area", hint: "the pads' or caps' total plan area × the blinding depth" },
  { key: "base", label: "Base", kind: "area", hint: "the base's plan area × the blinding depth" },
  { key: "kerb", label: "Kerb run", kind: "run", hint: "the kerb's total run × the blinding width × depth" },
];
const BP = Object.fromEntries(BLINDING_PARTS.map((p) => [p.key, p]));
/**
 * The blinding parts an element ALLOWS (Grady, 22 Oct 2026: "strips dont
 * have slabs … blinding should be applied according to what that element
 * allows. columns shouldnt have blinding"): a ground slab or raft blinds
 * under its slab, its edge beams and its internal beams; a strip, ground,
 * edge, internal or capping beam, a retaining, boundary or planter wall's
 * footing, a headwall or abutment under its footing run; a pad, stump or
 * pile cap, an anchor block, a hearth, plinth, culvert or pit under its
 * plan area; a kerb under its run; a column, a wall, a pile, anything
 * suspended, a roof, stairs, screeds, toppings, finishes, heating and the
 * preliminaries have none — the BLINDING band does not show on them. Read
 * off the element type (ELEMENT_TYPES by typeId, else the category and
 * section an element carries, so a custom type follows its family).
 */
/**
 * Finishing has a METHOD by element (Grady, 22 Oct 2026: "finish concrete
 * should have a method to it and not just adding up all areas. for slabs it
 * should be the total area of slabs. slabs with beams should have the slabs
 * plus the area of formwork to the edge beams etc. do not add up all faces of
 * beams but only the exposed faces same with all other elements. if beams
 * form part of a complete system with the overlying slab, dont add beam
 * faces"). `finishBuildUp(item)` is the ONE arithmetic for the crew sheet's
 * "Finish concrete surfaces" Qty (editable, as every prefill):
 *   slab family — the slab's plan area (Project Geometry m², else the
 *     BLINDING band's slab area, else the mesh area) PLUS the exposed edge
 *     faces = the FORMWORK band's edgeform rows: the m² rows as they are,
 *     the lineal-metre rows × the exposed edge depth typed on the Finish row
 *     (`item.finish.edgeDepthMm`; blank → those metres are listed, not
 *     counted). Internal beams and the beams' inner faces are part of the
 *     slab system and never counted;
 *   footings, ground beams, caps, kerbs — the top surface (Project Geometry
 *     m², else the BLINDING band's plan area);
 *   walls, columns, retention and civil walls — the formed faces (the
 *     FORMWORK band's Walls / Walls Curved m² — the exposed faces after
 *     stripping; else Project Geometry m²);
 *   stairs, suspended and roof work — Project Geometry m², else the
 *     suspended formwork m² (soffit) — no edge faces;
 *   everything else — Project Geometry m², else the mesh area.
 */
const SLAB_FINISH = /slab|raft|driveway|paths|paving|hardstand|ramp/;
const FOOTING_FINISH = /strip_footings|edge_beam|internal_beam|capping_beam|ground_beam|pile_cap|pad|stump|anchor_block|base_plate|kerb|hearth|plinth|irregular|culvert|manhole|pit/;
const EDGE_M2_RE = /^edgeform >400mm deep$/i, EDGE_LM_RE = /^edgeform( \(suspended\))?$/i, WALL_FORM_RE = /^walls( curved)?$/i, SOFFIT_FORM_RE = /^(conventional|bondek)$/i;
const qtyOf = (item, cat, p) => Number((item.qtys || {})[rateKey(cat.key, p.name, p.unit)]) || 0;
export function finishBuildUp(item) {
  if (!item) return { parts: [], m2: 0, method: "" };
  const type = ELEMENT_TYPES.find((t) => t.id === item.typeId) || null;
  const id = String(item.typeId || "");
  const category = type ? type.category : item.category || "";
  const labour = type ? type.labour : item.labour || "";
  const geomM2 = Number(item.measureM2) || 0;
  const form = FULL_CATALOG.find((c) => c.key === "FORMWORK"), mesh = FULL_CATALOG.find((c) => c.key === "SQUARE MESH");
  const sum = (cat, re, unit) => (cat ? cat.products.filter((p) => re.test(p.name) && (!unit || p.unit === unit)).reduce((t, p) => t + qtyOf(item, cat, p), 0) : 0);
  const meshM2 = mesh ? mesh.products.reduce((t, p) => t + qtyOf(item, mesh, p), 0) : 0;
  const bu = blindingBuildUp(item);
  const part = (key, label, m2, note) => ({ key, label, m2: round2(m2), note });
  const parts = [];
  let method;
  const isSlab = labour === "slab_ground" || (labour === "slab_suspended" && /slab/.test(id)) || SLAB_FINISH.test(id);
  if (isSlab && category !== "ROOF" && labour !== "slab_suspended") {
    const slabBlind = bu.parts.find((p) => p.key === "slab");
    const area = geomM2 > 0 ? geomM2 : slabBlind && Number(slabBlind.fields.areaM2) > 0 ? Number(slabBlind.fields.areaM2) : meshM2;
    parts.push(part("slab", "Slab top surface", area, geomM2 > 0 ? "Project Geometry area" : slabBlind && Number(slabBlind.fields.areaM2) > 0 ? "the BLINDING band's slab area" : "the mesh area"));
    const edgeM2 = sum(form, EDGE_M2_RE, "m2"), edgeLm = sum(form, EDGE_LM_RE, "m");
    const depth = Number(item.finish && item.finish.edgeDepthMm) || 0;
    if (edgeM2 > 0) parts.push(part("edgeM2", "Exposed edge faces (edgeform m²)", edgeM2, "the FORMWORK band's edgeform m² rows"));
    if (edgeLm > 0) parts.push(part("edgeLm", `Exposed edge faces (${round2(edgeLm)} lm of edgeform${depth > 0 ? ` × ${depth} mm` : " — enter the exposed edge depth"})`, depth > 0 ? edgeLm * depth / 1000 : 0, depth > 0 ? "the FORMWORK band's edgeform metres × the exposed edge depth" : "the exposed edge depth is blank — those metres are not counted"));
    method = "slab area + the exposed edge faces (edgeform); internal beams and inner beam faces are part of the slab system and are not counted";
  } else if (isSlab || labour === "slab_suspended" || labour === "stairs" || category === "ROOF" || category === "SUSPENDED STRUCTURE") {
    const soffit = sum(form, SOFFIT_FORM_RE, "m2");
    parts.push(part("top", "Top surface", geomM2 > 0 ? geomM2 : soffit > 0 ? soffit : meshM2, geomM2 > 0 ? "Project Geometry area" : soffit > 0 ? "the suspended formwork (soffit) m²" : "the mesh area"));
    method = "the top surface only — no edge or beam faces";
  } else if (FOOTING_FINISH.test(id) || labour === "footing") {
    let planM2 = 0, note = "";
    const run = bu.parts.find((p) => p.key === "footing" || p.key === "kerb"), pad = bu.parts.find((p) => p.key === "pad" || p.key === "base");
    if (geomM2 > 0) { planM2 = geomM2; note = "Project Geometry area"; }
    else if (pad && Number(pad.fields.areaM2) > 0) { planM2 = Number(pad.fields.areaM2); note = "the BLINDING band's plan area"; }
    else if (run && Number(run.fields.lengthM) > 0 && Number(run.fields.widthMm) > 0) { planM2 = Number(run.fields.lengthM) * Number(run.fields.widthMm) / 1000; note = "the BLINDING band's run × width"; }
    parts.push(part("top", "Top surface", planM2, note || "enter the area in Project Geometry"));
    method = "the top surface only — the sides are against the ground or formed and not finished";
  } else if (category === "PRECAST / TILT-UP") {
    // A precast panel is finished on the bed, one face (the off-form face is the mould): the panel area from Project Geometry (9 Nov 2026).
    parts.push(part("face", "Panel face (one side)", geomM2 > 0 ? geomM2 : meshM2, geomM2 > 0 ? "Project Geometry area (the panel area)" : "the mesh area"));
    method = "one face of the panels — the exposed face finished on the casting bed; edges and the mould face are not counted";
  } else if (labour === "wall" || /column/.test(id) || category === "VERTICAL STRUCTURE") {
    const walls = sum(form, WALL_FORM_RE, "m2");
    parts.push(part("faces", "Exposed formed faces", geomM2 > 0 ? geomM2 : walls, geomM2 > 0 ? "Project Geometry area" : "the FORMWORK band's Walls m² (the faces exposed after stripping)"));
    method = "the formed faces — exposed after stripping";
  } else {
    parts.push(part("area", "Finished area", geomM2 > 0 ? geomM2 : meshM2, geomM2 > 0 ? "Project Geometry area" : "the mesh area"));
    method = "the element's area";
  }
  const m2 = round2(parts.reduce((t, p) => t + p.m2, 0));
  return { parts, m2, method };
}

export function blindingPartsFor(item) {
  if (!item) return [];
  const type = ELEMENT_TYPES.find((t) => t.id === item.typeId) || null;
  const id = String(item.typeId || "");
  const category = type ? type.category : item.category || "";
  const section = type ? type.section : item.section || "";
  const labour = type ? type.labour : item.labour || "";
  const keys = (...k) => k.map((x) => BP[x]);
  if (["PRELIMINARIES", "EARTHWORKS", "VERTICAL STRUCTURE", "PRECAST / TILT-UP", "SUSPENDED STRUCTURE", "ROOF", "SCREEDS", "TOPPINGS", "HYDRONIC HEATING", "SPECIALIST FINISHING CONCRETE", "CUSTOM ITEMS"].includes(category)) return [];
  if (section === "PILING & PIERS") return [];
  if (labour === "slab_ground" || /slab|raft|driveway|paths|paving|hardstand|ramp/.test(id)) return id === "pool_slab" ? keys("slab", "edge") : keys("slab", "edge", "internal");
  if (/pile_cap|pad|stump|anchor_block|base_plate/.test(id)) return keys("pad");
  if (/hearth|plinth|irregular|culvert|manhole|pit/.test(id) || category === "IRREGULAR CONCRETE CONSTRUCTIONS") return keys("base");
  if (/kerb/.test(id)) return keys("kerb");
  if (/shotcrete|secant|soldier|pool_wall|spa/.test(id)) return [];
  if (section === "FOOTINGS" || labour === "footing" || /retaining|boundary|planter|headwall|abutment/.test(id) || (category === "EXTERNAL & LANDSCAPE CONCRETE" && labour === "wall")) return keys("footing");
  return [];
}
const numOr0 = (v) => (v === "" || v === undefined || v === null ? 0 : Number(v) || 0);
export function blindingPartM3(part, p) {
  if (!p || p.on === false) return 0;
  const t = numOr0(p.tMm) / 1000;
  if (part.kind === "area") return round2(numOr0(p.areaM2) * t);
  return round2(numOr0(p.lengthM) * (numOr0(p.widthMm) / 1000) * t);
}
/** The custom blinding rows an element carries (Grady, 6 Nov 2026: "add another custom blinding where i manually enter
 * another row instead of having just the default one"): `item.blinding["custom:<id>"] = {name, kind: "area" | "run",
 * areaM2 | lengthM + widthMm, tMm, on}` — the same cells as a default part, under a key the element's type never owns.
 * `customBlindingParts(item)` is the ONE reading; they count only on an element that blinds at all. */
export const CUSTOM_BLINDING_PREFIX = "custom:";
export function customBlindingParts(item) {
  const b = (item && item.blinding) || {};
  return Object.keys(b).filter((k) => k.startsWith(CUSTOM_BLINDING_PREFIX) && b[k] && typeof b[k] === "object").map((key) => {
    const p = b[key];
    const kind = p.kind === "run" ? "run" : "area";
    return { key, label: String(p.name || "").trim() || "Custom blinding", kind, custom: true, hint: kind === "area" ? "a plan area × the blinding depth, typed by hand" : "a run × the blinding width × depth, typed by hand" };
  });
}
export function blindingBuildUp(item) {
  const b = (item && item.blinding) || {};
  const allowed = blindingPartsFor(item);
  const parts = (allowed.length ? allowed.concat(customBlindingParts(item)) : []).map((part) => {
    const p = b[part.key] || {};
    const on = p.on !== false;
    const m3 = blindingPartM3(part, p);
    const typed = part.kind === "area" ? numOr0(p.areaM2) > 0 || numOr0(p.tMm) > 0 : numOr0(p.lengthM) > 0 || numOr0(p.widthMm) > 0 || numOr0(p.tMm) > 0;
    return { ...part, on, m3, typed, fields: p };
  });
  return { parts, m3: round2(parts.reduce((t, p) => t + (p.on ? p.m3 : 0), 0)), any: parts.some((p) => p.typed) };
}
/** The key the BLINDING band's build-up money carries in `categoryTotals` / `excludedTotals` — a band of the card, not a catalog category. */
export const BLINDING_BAND_KEY = "BLINDING";
export function autoBlindingConcrete(item, rates) {
  const cat = FULL_CATALOG.find((c) => c.key === "CONCRETE");
  const prod = cat && cat.products.find((p) => isBlindingProduct(cat, p));
  if (!prod || !item) return null;
  const key = rateKey(cat.key, prod.name, prod.unit);
  const typed = (item.qtys || {})[key];
  if (typed !== undefined && typed !== "") return null; // the estimator's own entry wins
  const bu = blindingBuildUp(item);
  if (!(bu.m3 > 0)) return null;
  const rate = rowRate(item, rates, key, { unitCost: prod.unitCost ?? 0 });
  return { key, qty: bu.m3, unitCost: rate.unitCost ?? 0, total: bu.m3 * (rate.unitCost ?? 0), parts: bu.parts.filter((p) => p.on && p.m3 > 0) };
}
export const isBlindingProduct = (cat, p) => !!(cat && p && cat.key === "CONCRETE" && /^blinding/i.test(p.name));

export function labourQuantities(item, rates) {
  let concreteM3 = 0, formworkM2 = 0, formworkLm = 0, finishM2 = 0, excavationM3 = 0, soilRemovalM3 = 0, blindingM3 = 0;
  const blindingIn = blindingIncluded(item);
  FULL_CATALOG.forEach((cat) => {
    if (cat.key !== "CONCRETE" && cat.key !== "FORMWORK" && cat.key !== "SQUARE MESH" && cat.key !== "OTHER ALLOWANCES" && cat.key !== SPECIALIST_CONCRETE_KEY) return;
    if (!categoryAppliesTo(cat, item)) return;
    cat.products.forEach((p) => {
      const qty = Number(item.qtys[rateKey(cat.key, p.name, p.unit)]) || 0;
      if (qty <= 0) return;
      if (isBlindingProduct(cat, p)) { if (blindingIn) { blindingM3 += qty; concreteM3 += qty; } }
      else if (cat.key === "CONCRETE" && !isPouredM3(p)) { /* an all-in $/m² row (the shotcrete wall rate): priced, never poured by the crew sheet */ }
      else if (cat.key === "CONCRETE" && !SURCHARGE_PRODUCT_MATCH.test(p.name)) concreteM3 += qty; // the surcharge row is a fee, not poured volume
      else if (cat.key === SPECIALIST_CONCRETE_KEY) { if (p.unit === "m3" && !SPECIALIST_FEE_MATCH(p.name, p.unit)) concreteM3 += qty; } // VicMix mix pours like any concrete
      else if (cat.key === "FORMWORK" && p.unit === "m2") formworkM2 += qty;
      else if (cat.key === "FORMWORK" && p.unit === "m") formworkLm += qty;
      else if (cat.key === "SQUARE MESH") finishM2 += qty; // the mesh area — finishBuildUp below replaces it with the element's method
      else if (cat.key === "OTHER ALLOWANCES" && /^excavation$/i.test(p.name)) excavationM3 += qty;   // bank m³ dug → the Excavate row
      else if (cat.key === "OTHER ALLOWANCES" && /soil removal/i.test(p.name)) soilRemovalM3 += qty;   // loose m³ carted → the spoil row
    });
  });
  // Excavation and soil removal are separate rows with separate drivers. A
  // quote entered before the Excavation line existed only has Soil removal,
  // so the Excavate row falls back to that volume rather than going blank;
  // a Soil removal row left blank follows the Excavation line, bulked.
  // The spoil of the dig is always KNOWN (Boma, 10 Dec 2026: "include the spoil when excavation is entered as before but it
  // shouldnt add up to the pricing") — `spoilShownM3` is the quantity the row and the crew sheet SHOW; `soilRemovalM3` is what
  // is priced and carted (nothing until the Soil removal row's tick is on, or a figure is typed), and it alone drives the crew
  // days and the trucks.
  let spoilShownM3 = soilRemovalM3;
  if (soilRemovalM3 <= 0) {
    const auto = autoSoilRemoval(item, rates); if (auto) soilRemovalM3 = auto.qty;
    const offer = auto || soilRemovalOffer(item, rates); spoilShownM3 = offer ? offer.qty : 0;
  }
  if (excavationM3 <= 0) excavationM3 = soilRemovalM3;
  // finishing by the element's method (slab area + exposed edge faces, a footing's top, a wall's formed faces)
  finishM2 = finishBuildUp(item).m2;
  // a blank blinding row follows the crew sheet's build-up (slab / edge beams / internal beams)
  if (blindingIn && blindingM3 <= 0) { const bu = autoBlindingConcrete(item, rates); if (bu) { blindingM3 += bu.qty; concreteM3 += bu.qty; } }
  // the pour row's m³: the blinding has its own crew row when the sheet carries one
  const hasBlindingRow = (item.tasks || []).some((t) => BLINDING_TASK_MATCH.test(t.name || ""));
  const pourM3 = round2(Math.max(0, concreteM3 - (hasBlindingRow ? blindingM3 : 0)));
  const fb = finishBuildUp(item);
  return { concreteM3, pourM3, blindingM3, formworkM2, formworkLm, formworkMeasure: round2(formworkM2 + formworkLm), finishM2, finishMethod: `${fb.method}: ${fb.parts.map((p) => `${p.label} ${p.m2} m²`).join(" + ")}`, excavationM3, soilRemovalM3, spoilShownM3, reinfTonnes: computeElementReinforcementTonnes(item, rates) };
}

/**
 * Bring an element's crew sheet onto Grady's task names (CREW_TASKS_VER 3):
 * the earlier names are renamed in place (ids and every cell kept — the
 * handover record and typed figures survive), the rows the new sheet has and
 * this element lacks are added before its spare rows, the preliminaries
 * sheet is left alone. Returns the SAME item when nothing moves.
 */
export function upgradeCrewTasks(item) {
  if (!item || item.tasksVer >= CREW_TASKS_VER) return item;
  const type = ELEMENT_TYPES.find((t) => t.id === item.typeId);
  const prelim = (type && type.labour === "prelims") || (item.tasks || []).some((t) => /traffic management/i.test(t.name || ""));
  if (prelim) return { ...item, tasksVer: CREW_TASKS_VER };
  let tasks = (item.tasks || []).map((t) => {
    const hit = LEGACY_TASK_RENAMES.find(([re]) => re.test(String(t.name || "").trim()));
    return hit ? { ...t, name: hit[1] } : t;
  });
  const canon = (t) => GRADY_CREW_TASKS.findIndex((n) => n.toLowerCase() === String(t.name || "").trim().toLowerCase() && !/^additional labour/i.test(n));
  const has = (name) => tasks.some((t) => String(t.name || "").trim().toLowerCase() === name.toLowerCase());
  const missing = GRADY_CREW_TASKS.filter((name) => !/^additional labour/i.test(name) && !has(name)).map((name) => ({ id: uid(), name, qtys: {} }));
  // Grady's order: his rows in the canonical sequence, then any row the
  // estimator named themselves (original order), the spare rows last
  const all = [...tasks, ...missing];
  const known = all.filter((t) => canon(t) >= 0).sort((a, b) => canon(a) - canon(b));
  const custom = all.filter((t) => canon(t) < 0 && !/^additional labour \/ plant$/i.test(String(t.name || "").trim()));
  const spares = all.filter((t) => /^additional labour \/ plant$/i.test(String(t.name || "").trim()));
  tasks = [...known, ...custom, ...spares];
  return { ...item, tasksVer: CREW_TASKS_VER, tasks };
}

/**
 * Benchmark unit rates for one element — the "$/lm · $/m² · $/m³" summary
 * shown beside its row. Each is the element's WHOLE cost (materials +
 * labour/plant + custom items) over one measure, so a strip footing's $/lm
 * is genuinely everything that footing costs divided by the total length of
 * the strips.
 *
 * The two measures a price list can't imply — the total run and the
 * plan/footprint area — are measured in the Estimates app's Project
 * Geometry table and travel here on publish (item.measureLm /
 * item.measureM2, see lib/estimateImport.js). The third, m³, is the
 * element's own poured concrete volume, so it never needs recording.
 *
 * There is deliberately NO per-element-type logic here: a line appears if
 * and only if its measure exists, in the fixed order no. → lm → m² → m³. An
 * element with no recorded geometry and no concrete simply has no rates.
 * The COUNT (item.measureNo, "no.") is the number of the element on the job
 * — 12 screw piles, 4 pad footings — so the card shows a cost per pile or
 * per footing beside the per-metre and per-square-metre figures (2 Oct 2026).
 */
export function computeElementUnitRates(item, rates, projectScope) {
  const { total, concreteQty } = computeElementCost(item, rates, projectScope);
  if (total <= 0) return [];
  const measures = [
    ["no.", Number(item.measureNo) || 0],
    ["lm", Number(item.measureLm) || 0],
    ["m²", Number(item.measureM2) || 0],
    ["m³", concreteQty],
  ];
  return measures
    .filter(([, qty]) => qty > 0)
    .map(([unit, qty]) => ({ unit, qty: round2(qty), rate: total / qty }));
}

/**
 * The element row's SELL rates (Boma for Grady, 6 Dec 2026: "on the line items rows, grady want to see the sell rate
 * for each of the items and their measurements as entered in the geometry section"). A READING, never a second
 * pricing: the element's sell is `computeElementSell` (its own margins, on-costs loaded — the figure the Margin
 * Register, the tender and the exports carry) and the measures are `computeElementUnitRates`' own — the No., lm and
 * m² typed in Project Geometry, then the element's poured m³ — so the sell rate is sell ÷ the same measure the cost
 * rate is cost ÷. Returns {cost, sell, margin, rates: [{unit, qty, costRate, sellRate}]}; an element with no cost has
 * no sell and no rates.
 */
export function computeElementSellRates(item, rates, quote, projectScope) {
  const s = computeElementSell(item, rates, quote, projectScope);
  if (!(s.cost > 0)) return { cost: 0, sell: 0, margin: s.margin, rates: [] };
  return {
    cost: s.cost, sell: s.sell, margin: s.margin,
    rates: computeElementUnitRates(item, rates, projectScope).map((u) => ({ unit: u.unit, qty: u.qty, costRate: u.rate, sellRate: s.sell / u.qty })),
  };
}

/**
 * The same benchmark rates for the WHOLE project: every element's cost over
 * the project's total run, area and poured concrete. Same shape and same
 * fixed lm -> m² -> m³ order as computeElementUnitRates, so the Project
 * Geometry header can print the project's $/lm, $/m² and $/m³ beside its
 * measured totals.
 */
export function computeProjectUnitRates(items, rates, projectScope) {
  let cost = 0, no = 0, lm = 0, m2 = 0, m3 = 0;
  (items || []).forEach((item) => {
    const c = computeElementCost(item, rates, projectScope);
    cost += c.total;
    m3 += c.concreteQty;
    no += Number(item.measureNo) || 0;
    lm += Number(item.measureLm) || 0;
    m2 += Number(item.measureM2) || 0;
  });
  if (cost <= 0) return [];
  return [["no.", no], ["lm", lm], ["m²", m2], ["m³", m3]]
    .filter(([, qty]) => qty > 0)
    .map(([unit, qty]) => ({ unit, qty: round2(qty), rate: cost / qty }));
}

/** Crew-sheet row metadata: the unit each task is measured in and which
 * element quantity fills its Qty column automatically. The Excavate row
 * draws on the element's "Excavation" (m³) line and the spoil row on its
 * "Soil removal" (m³) line — two rows, two quantities, never merged. */
export function taskRowMeta(taskName, lq) {
  if (BLINDING_TASK_MATCH.test(taskName)) return { unit: "m³", autoQty: lq ? lq.blindingM3 : undefined, source: "the CONCRETE blinding row" };
  if (BOXING_TASK_MATCH.test(taskName)) return { unit: "m²/lm", autoQty: lq ? lq.formworkMeasure : undefined, source: "everything entered on the FORMWORK band (m² + lineal metres)" };
  if (CONCRETE_POUR_TASK_MATCH.test(taskName)) return { unit: "m³", autoQty: lq ? (lq.pourM3 != null ? lq.pourM3 : lq.concreteM3) : undefined, source: "the poured concrete (less the blinding, which has its own row)" };
  if (STEEL_FIXING_TASK_MATCH.test(taskName)) return { unit: "t", autoQty: lq ? round2(lq.reinfTonnes) : undefined, source: "the reinforcement tonnage" };
  if (FINISH_TASK_MATCH.test(taskName)) return { unit: "m²", autoQty: lq ? lq.finishM2 : undefined, source: lq && lq.finishMethod ? lq.finishMethod : "the element's finished surfaces (finishBuildUp)" };
  if (EXCAVATE_TASK_MATCH.test(taskName)) return { unit: "m³", autoQty: lq ? lq.excavationM3 : undefined, source: "the Excavation line" };
  // `shownQty`: the spoil of the dig while it is NOT priced — a figure to read, never one the crew days are worked from
  if (SPOIL_TASK_MATCH.test(taskName)) return { unit: "m³", autoQty: lq ? lq.soilRemovalM3 : undefined, shownQty: lq && !(lq.soilRemovalM3 > 0) && lq.spoilShownM3 > 0 ? lq.spoilShownM3 : undefined, source: "the Soil removal line" };
  if (STRIP_TASK_MATCH.test(taskName)) return { unit: "m²", autoQty: lq ? lq.formworkM2 : undefined, source: "the formed m²" };
  if (FORMWORK_TASK_MATCH.test(taskName)) return { unit: "m²", autoQty: lq ? lq.formworkM2 : undefined, source: "the formed m²" };
  return { unit: "", autoQty: undefined };
}

const prodRate = (rates, name, unit, fallback) =>
  lookupRate(rates, rateKey("PRODUCTION", name, unit), { unitCost: fallback }).unitCost;
const round2 = (v) => Math.round(v * 100) / 100;

/** Labour rate for a resource column — always the rate saved in the rates
 * library, falling back to the catalog default (CLAUDE.md rule 6). Crew
 * columns price PER PERSON per day under a "man-day" unit key — deliberately
 * different from both the original per-person "day" keys and the crew-era
 * "crew-day" keys, so neither generation of stale overrides applies. */
export function labourResourceRate(rates, res) {
  return lookupRate(rates, rateKey("LABOUR", res.name, res.unit), { unitCost: res.rate }).unitCost;
}

/** Which mode a crew-sheet row is in: "person" (cells are man-days — the
 * default, until the estimator switches the row) or "crew" (cells are
 * crew-days × that row's own men-per-crew). */
export const taskCrewMode = (task) => (task && task.crewMode === "crew" ? "crew" : "person");

/** The per-person multiplier a row's cells carry in a given column: a
 * per-crew row on a crew column multiplies by that row's own men-per-crew
 * (its crewSize, blank → the column's catalog default `men`); a per-person
 * row, and every plant column, multiplies by 1. */
export function taskCrewMen(task, res) {
  if (!res.crew || taskCrewMode(task) === "person") return 1;
  const n = Number(task && task.crewSize);
  return Number.isFinite(n) && n >= 1 ? Math.round(n) : res.men || 1;
}

/**
 * The seamless labour engine — one row per crew-sheet task. Each row's Qty
 * draws DIRECTLY from the element's entered line items (concrete m³,
 * reinforcement t, finish m²); crew-days follow as
 *
 *   crew-days = qty / block   (decimals kept — 36 m³ at 10 m³/day is 3.6)
 *
 * where `block` is how much ONE crew-day covers (rates library
 * PRODUCTION_RATES). Each ROW carries its own per-crew / per-person toggle
 * and men-per-crew (see taskCrewMen): a per-person row's suggestions are
 * converted to man-days (crews × men). Pump m³ stays the real measured
 * volume (priced per m³ pumped), and pump hours book a flat whole-pour
 * booking (6 hrs) whenever concrete is poured.
 *
 * Typing into a row's Qty cell overrides what that row draws on; typing
 * into a crew cell overrides the derived crew-days outright. Returns
 * {taskId: {resourceKey: qty}} covering only cells the estimator hasn't
 * filled — nothing is ever written back into the tasks.
 */
export function autoLabourQtys(item, rates) {
  const lq = labourQuantities(item, rates);
  const pourM3Block = prodRate(rates, "Concrete pour — m³ per crew-day", "m³/day", 10);
  const steelTBlock = prodRate(rates, "Rebar fixing — tonnes per crew-day", "t/day", 1);
  const finishM2Block = prodRate(rates, "Surface finishing — m² per crew-day", "m²/day", 300);
  const generalM3Block = prodRate(rates, "General labour — m³ per crew-day", "m³/day", 60);
  const pumpHrsPour = prodRate(rates, "Concrete pump — hours per pour", "hrs", 6);

  // qty → crew-days, decimals kept: 36 m³ at 10 m³/crew-day is 3.6
  // crew-days, 2.99 t of steel is 2.99 — the old whole-crew rounding
  // (ceil + minimum one crew) is gone; the estimator rounds if they want.
  const crewDays = (qty, block) =>
    qty > 0 ? round2(qty / Math.max(block, 1e-9)) : 0;

  const hasFinishTask = (item.tasks || []).some((t) => FINISH_TASK_MATCH.test(t.name));
  const colByKey = {};
  RESOURCE_COLS.forEach((r) => { colByKey[r.key] = r; });
  const suggestions = {};
  const put = (task, key, qty) => {
    if (qty <= 0) return;
    if (task.qtys[key] !== undefined && task.qtys[key] !== "") return; // typed cells win
    // a per-person row (the default) shows man-days: the same crew booking
    // expressed as crews × that row's men (crewSize, blank → column default)
    const res = colByKey[key];
    if (res && res.crew && taskCrewMode(task) === "person") {
      const n = Number(task.crewSize);
      qty = round2(qty * (Number.isFinite(n) && n >= 1 ? Math.round(n) : res.men || 1));
    }
    (suggestions[task.id] = suggestions[task.id] || {})[key] = key === "pump_m3" ? round2(qty) : qty;
  };
  (item.tasks || []).forEach((task) => {
    const meta = taskRowMeta(task.name, lq);
    // the row's driving quantity: a typed Qty overrides the drawn-in one
    const q = task.qty !== undefined && task.qty !== "" ? Number(task.qty) || 0 : (meta.autoQty || 0);
    if (BLINDING_TASK_MATCH.test(task.name)) {
      put(task, "concreter_day", crewDays(q, pourM3Block)); // a blinding pour books concreters like any pour; no pump
    } else if (CONCRETE_POUR_TASK_MATCH.test(task.name)) {
      // legacy templates had no separate finish row — finishing rode on the pour task
      put(task, "concreter_day", crewDays(q, pourM3Block) + (hasFinishTask ? 0 : crewDays(lq.finishM2, finishM2Block)));
      if (q > 0) {
        put(task, "pump_hr", pumpHrsPour); // a pour books the pump for the whole pour (6 hrs)
        put(task, "pump_m3", q); // real measured volume — priced per m³ pumped, never rounded up
      }
    } else if (STEEL_FIXING_TASK_MATCH.test(task.name)) {
      put(task, "steelfixer_day", crewDays(q, steelTBlock)); // 1 t = a 5-man crew's day
    } else if (FINISH_TASK_MATCH.test(task.name)) {
      put(task, "concreter_day", crewDays(q, finishM2Block));
    } else if (GENERAL_TASK_MATCH.test(task.name)) {
      put(task, "labourer_day", crewDays(task.qty !== undefined && task.qty !== "" ? Number(task.qty) || 0 : lq.concreteM3, generalM3Block));
    }
    // Formwork ("prop & form"), Excavation and spoil-removal rows deliberately
    // get NO auto crew/plant fill — propping effort varies by system,
    // excavator days by ground conditions and truck days by haul distance, so
    // those cells stay blank and are entered manually. Their Qty columns still
    // prefill as a guide (taskRowMeta: formwork m² from the FORMWORK rows,
    // excavation m³ from the Excavation line, spoil m³ from Soil removal).
  });
  return suggestions;
}

export function suggestedLabourPrefill(item, rates) {
  return autoLabourQtys(item, rates);
}

/** Grand total across every quote item. */
export function computeGrandTotal(items, rates, projectScope) {
  return items.reduce((s, it) => s + computeElementCost(it, rates, projectScope).total, 0);
}
/**
 * Provisional items (Grady, 22 Oct 2026: "in the quotes section, we should be
 * able to list items as provisional"): an element flagged `provisional`
 * is a PROVISIONAL SUM — priced and carried in the total like any other
 * element (the quote includes it), but named as such everywhere it is
 * listed (card, summary rail, print report, exports, the tender's line
 * item "Provisional Sum — …") and totalled apart, so the firm work and the
 * provisional sums can be stated side by side. `isProvisional(item)` is the
 * ONE test; `computeProvisionalTotals` the ONE split.
 */
/** What a product row is CALLED on a card / in the modal / on a report:
 * `label` when the catalog gives one (the `name` is the rate key and never
 * changes), else the name. */
export function productLabel(p) {
  return (p && (p.label || p.name)) || "";
}
/** A retired product: it still costs on an element that carries a quantity
 * on it (nothing already quoted loses money) but is shown nowhere else. */
export function isLegacyProduct(p) {
  return !!(p && p.legacy);
}
/** The products a band SHOWS for this element: every current product, plus a
 * retired one only while the element still holds a quantity on it. */
export function visibleProducts(cat, item) {
  const held = (p) => !!(item && item.qtys && item.qtys[rateKey(cat.key, p.name, p.unit)] !== "" && item.qtys[rateKey(cat.key, p.name, p.unit)] != null);
  const list = (cat.products || []).filter((p) => (!isLegacyProduct(p) && productAppliesTo(p, item)) || held(p));
  // a row made for this kind of element heads its band (the all-in shotcrete rate on a shotcrete wall's CONCRETE band)
  return list.some((p) => p.onlyFor) ? [...list.filter((p) => p.onlyFor), ...list.filter((p) => !p.onlyFor)] : list;
}
/** A row made for ONE kind of element (`onlyFor` on the catalog row — today "shotcrete": the all-in shotcrete wall
 * rate under CONCRETE) is listed only on that kind; every other row is on every element (rule 1). A row that already
 * holds a quantity is always listed (visibleProducts), so it can never carry money nobody sees. */
const ONLY_FOR = {
  shotcrete: (item) => /shotcrete/i.test(`${(item && item.typeId) || ""} ${(item && item.label) || ""}`),
};
export function productAppliesTo(p, item) {
  if (!p || !p.onlyFor) return true;
  const test = ONLY_FOR[p.onlyFor];
  return test ? test(item) : true;
}
export const isShotcreteElement = (item) => ONLY_FOR.shotcrete(item);

/** The all-in shotcrete wall rate on this element: its row, quantity and money, and what ELSE the element prices that
 * the rate already allows for (`overlap`) — concrete mix m³ (never the blinding or a fee), sheet mesh, steel by rate,
 * bar and trench-mesh rows. Mix and mesh are plainly inside the rate; bars may be the dowels and starters the rate
 * leaves out, so they are named apart (`bars`) for the estimator to judge. Null when the row holds nothing. */
export function shotcreteAllIn(item, rates) {
  const cat = FULL_CATALOG.find((c) => c.key === "CONCRETE");
  const prod = cat && cat.products.find((p) => p.allIn === "shotcrete");
  if (!prod || !item) return null;
  const key = rateKey(cat.key, prod.name, prod.unit);
  const qty = Number((item.qtys || {})[key]) || 0;
  if (!(qty > 0)) return null;
  const rate = rowRate(item, rates, key, catalogRate(prod));
  const sumOf = (catKey, keep) => { const c = FULL_CATALOG.find((x) => x.key === catKey); let t = 0; if (c) c.products.forEach((p) => { if (keep && !keep(c, p)) return; t += Number(item.qtys[rateKey(c.key, p.name, p.unit)]) || 0; }); return t; };
  const mixM3 = sumOf("CONCRETE", (c, p) => isPouredM3(p) && !CONCRETE_FEE_MATCH(p.name) && !isBlindingProduct(c, p));
  const meshM2 = sumOf("SQUARE MESH");
  const rateSteel = sumOf("REINFORCEMENT BY RATE") > 0;
  const bars = sumOf("PROCESSED BAR") > 0 || sumOf("STOCK BAR") > 0 || sumOf("TRENCH MESH") > 0;
  return { key, qty, unitCost: rate.unitCost ?? 0, total: qty * (rate.unitCost ?? 0), overlap: { mixM3, meshM2, rateSteel, bars, any: mixM3 > 0 || meshM2 > 0 || rateSteel || bars } };
}
export function isProvisional(item) {
  return !!(item && item.provisional);
}
export function computeProvisionalTotals(items, rates, projectScope) {
  return (items || []).reduce((acc, it) => {
    const t = computeElementCost(it, rates, projectScope).total;
    if (isProvisional(it)) { acc.provisional += t; acc.count += 1; } else acc.firm += t;
    return acc;
  }, { provisional: 0, firm: 0, count: 0 });
}
/** The money every scope leaves out, across the quote — shown beside the
 * total so a labour-only quote states what the materials would have been. */
export function computeExcludedTotals(items, rates, projectScope) {
  return items.reduce((acc, it) => {
    const c = computeElementCost(it, rates, projectScope);
    return { materials: acc.materials + c.excludedMaterials, labour: acc.labour + c.excludedLabour };
  }, { materials: 0, labour: 0 });
}

/**
 * Overheads/contingency/margin ladder. `overheadPct` and `contingencyPct`
 * are fractions (0.08, not 8). Returns the on-cost subtotal plus a row per
 * margin step with ex/inc-GST sell price and $/m² GFA.
 */
export function computeMarginLadder(directCost, overheadPct, contingencyPct, gfa, marginSteps) {
  const subtotal = directCost * (1 + (Number(overheadPct) || 0) + (Number(contingencyPct) || 0));
  const gfaNum = Number(gfa) || 0;
  const gstRate = getGstRate();
  const rows = marginSteps.map((margin) => {
    const sellExGst = subtotal / (1 - margin);
    const sellIncGst = sellExGst * (1 + gstRate);
    return {
      margin,
      sellExGst,
      sellIncGst,
      // The markup on COST that lands this margin on the SELL price — the
      // two are different numbers and confusing them is the classic way a
      // job comes in under. A 25% margin needs 33.33% added to cost; adding
      // 25% only earns 20%. Shown beside every rung so the ladder states
      // both rather than leaving the reader to convert.
      markupOnCost: margin < 1 ? margin / (1 - margin) : 0,
      perM2: gfaNum > 0 ? sellExGst / gfaNum : 0,
    };
  });
  return { subtotal, rows };
}

/**
 * Client-facing scope lines for the External Quote (see
 * components/ExternalQuoteReport.jsx) — one line per element, priced as
 * that element's share of the actual sell price, so the dollar figures
 * always tie exactly to the real costed total (computeMarginLadder is the
 * one place that turns cost into a sell price — reused here, never
 * reimplemented). Elements with nothing entered (total === 0) are dropped;
 * an element with a total contributes proportionally to its own direct
 * cost's share of the whole quote's direct cost.
 */
export function computeExternalScopeLines(items, rates, overheadPct, contingencyPct, marginPct, projectScope, quote) {
  // Since 1 Nov 2026 each element sells at ITS OWN resolved margin
  // (computeElementSell — the element's pinned rate, a subcontract quote
  // row's pinned rate, else `marginPct`, the project margin). With nothing
  // pinned this is exactly the old proportional share of one ladder sell.
  // the 7th argument is the quote itself, for its PACKAGES (lib/packages.js): a package's own margin reaches these
  // lines only through it — a caller that omits it prices at the project / element / row margins alone
  const q = { overheadPct, contingencyPct, marginPct, packages: quote && Array.isArray(quote.packages) ? quote.packages : undefined };
  const costed = items.map((item) => computeElementSell(item, rates, q, projectScope)).filter((e) => e.cost > 0);
  const totalExGst = costed.reduce((s, e) => s + e.sell, 0);
  const lines = costed.map((e) => ({ id: e.id, label: e.label, sellExGst: e.sell }));
  return { lines, totalExGst };
}

/* ===================== VARIABLE MARGINS =====================
 * Grady, 1 Nov 2026: "variable application of margins especially for
 * contractor quote items and also the final quote margin register so we can
 * adjust and determine what rate to apply per line and also the possibility
 * of changing the overall rate". Three levels, each a FRACTION (0.25 = 25%,
 * rule 3), each blank = inherit the one above:
 *   quote.marginPct            — the project margin, typed on the ladder
 *                                (blank = the Settings default, getDefaultMargin)
 *   item.marginPct             — an element pinned at its own rate
 *   item.rowMargins[rateKey]   — a SUB CONTRACTORS quote row pinned at its own
 *                                rate (the piler passed through at 8% while the
 *                                element's own work stays at 25%)
 * `rowMargin` / `elementMargin` / `projectMargin` are the ONE resolution;
 * `computeElementSell` the ONE pricing of an element (its own work at the
 * element's rate + each subcontract quote row at its rate, every line loaded
 * with the project's overheads and contingency first, sell = loaded ÷ (1 −
 * margin) — margin on the SELL price, as computeMarginLadder); the Tender
 * Quote, the External Quote, the Quote Summary, the print, the exports, the
 * Dashboard and the Margin Register all price through it. Margins are
 * commercial figures: they live on the quote, never in the rates pin or the
 * Rates Library. */
export const SUBCONTRACT_CATEGORY_KEY = "SUB CONTRACTORS / TEMPORARY WORKS";
/** A typed margin, or null for "inherit" — blank / undefined / anything that is not a fraction in [0, 1). */
export function pinnedMargin(v) {
  if (v === "" || v === null || v === undefined) return null;
  const m = Number(v);
  return Number.isFinite(m) && m >= 0 && m < 1 ? m : null;
}
export function projectMargin(quote) {
  const p = pinnedMargin(quote && quote.marginPct);
  return p == null ? getDefaultMargin() : p;
}
export function elementMargin(item, project) {
  const p = pinnedMargin(item && item.marginPct);
  return p == null ? project : p;
}
export function rowMargin(item, key, project) {
  const p = pinnedMargin(item && item.rowMargins && item.rowMargins[key]);
  return p == null ? elementMargin(item, project) : p;
}
/** The margin the element's PACKAGE pins (lib/packages.js — `quote.packages[].marginPct`, 4 Nov 2026), else null. */
export function packageMarginFor(quote, item) {
  const pkgs = quote && Array.isArray(quote.packages) ? quote.packages : null;
  const pk = pkgs && item && item.packageId ? pkgs.find((p) => p && p.id === item.packageId) : null;
  return pk ? pinnedMargin(pk.marginPct) : null;
}
/** What an element inherits when it pins nothing: its package's margin, else the project's. The chain is row → element → package → project. */
export function inheritedMargin(quote, item) {
  const p = packageMarginFor(quote, item);
  return p == null ? projectMargin(quote) : p;
}
/** Where a line's rate comes from: "row" (a pinned quote row), "element" (a pinned element), "package" (the element's package pins one) or "project". */
export function marginSource(item, key, quote) {
  if (key && pinnedMargin(item && item.rowMargins && item.rowMargins[key]) != null) return "row";
  if (pinnedMargin(item && item.marginPct) != null) return "element";
  if (quote && packageMarginFor(quote, item) != null) return "package";
  return "project";
}
/** Direct cost with the project's overheads and contingency on it — the ladder's "subtotal", per line. */
export function loadCost(cost, overheadPct, contingencyPct) {
  return (Number(cost) || 0) * (1 + (Number(overheadPct) || 0) + (Number(contingencyPct) || 0));
}
export function sellAtMargin(loaded, margin) {
  const m = Number(margin) || 0;
  return m < 1 ? loaded / (1 - m) : loaded;
}
/** The key a custom row added under the SUB CONTRACTORS band is pinned and priced by (`item.rowMargins[customSubKey(row.id)]`). */
export const customSubKey = (rowId) => `add:${rowId}`;
/** The element's subcontract quote lines that carry money under the scope: `[{key, name, cost, custom?, rowId?}]` — the SUB
 * CONTRACTORS quote rows and (Boma, 23 Nov 2026: "post tension works wasnt seperated right here") every custom row added
 * UNDER that band ("Post Tensioning Quote from Contractor"), each its own line with its own margin. */
export function subcontractQuoteLines(item, rates, projectScope) {
  const cat = FULL_CATALOG.find((c) => c.key === SUBCONTRACT_CATEGORY_KEY);
  if (!cat || !item || !categoryAppliesTo(cat, item)) return [];
  if (!categoryChargedUnder(cat, elementScope(item, projectScope))) return [];
  const ctx = rowContext(item);
  const out = [];
  cat.products.forEach((p) => {
    if (p.unit !== "quote") return;
    const key = rateKey(cat.key, p.name, p.unit);
    const qty = Number(item.qtys && item.qtys[key]) || 0;
    if (!(qty > 0)) return;
    const cost = computeRowTotal(cat, rowRate(item, rates, key, catalogRate(p)), qty, ctx);
    if (cost > 0) out.push({ key, name: productLabel(p), cost });
  });
  additionalRowsFor(item, cat.key).forEach((a) => {
    const cost = additionalRowTotal(a);
    if (cost > 0) out.push({ key: customSubKey(a.id), name: String(a.name || "").trim() || "Custom subcontract item", cost, custom: true, rowId: a.id });
  });
  return out;
}
/**
 * A CUSTOM LINE (Boma, 23 Nov 2026: "we should be able to add custom margin input there with editable costs"): a lump
 * sum typed in the Margin Register — a real element of type `custom_item` flagged `customLine`, whose cost is ONE
 * RATE ITEMS row marked `lump` (qty 1 × the figure). Being an element it is in the grand total, the tender, the
 * exports and the packages, and its margin is the element's own pin. The register edits its name and cost in place.
 */
export const CUSTOM_ITEM_TYPE_ID = "custom_item";
export const CUSTOM_LINE_CAT = "RATE ITEMS";
export function isCustomLine(item) { return !!(item && item.customLine); }
const lumpRowOf = (item) => ((item && item.additional) || []).find((a) => a && a.lump) || null;
/** The lump sum a custom line carries (0 when none is typed). */
export function customLineCost(item) { const r = lumpRowOf(item); return r ? additionalRowTotal(r) : 0; }
export function newCustomLine(type, { name = "", cost } = {}) {
  const label = String(name || "").trim() || "Custom item";
  const n = Number(cost);
  return { ...newElementItem(type), label, customLine: true, collapsed: true, additional: [{ id: uid(), cat: CUSTOM_LINE_CAT, lump: true, name: label, unit: "item", qty: 1, rate: Number.isFinite(n) && n > 0 ? n : undefined }] };
}
/** Rename a custom line and / or set its lump sum (blank clears the figure — the line stays, at $0). */
export function customLinePatch(item, change = {}) {
  if (!isCustomLine(item)) return item;
  const next = { ...item };
  let rows = (item.additional || []).slice();
  let i = rows.findIndex((a) => a && a.lump);
  if (i < 0) { rows.push({ id: uid(), cat: CUSTOM_LINE_CAT, lump: true, name: item.label || "Custom item", unit: "item", qty: 1 }); i = rows.length - 1; }
  if ("name" in change) { next.label = String(change.name == null ? "" : change.name); rows[i] = { ...rows[i], name: next.label }; }
  if ("cost" in change) { const n = Number(change.cost); rows[i] = { ...rows[i], qty: 1, rate: change.cost === undefined || change.cost === "" || !Number.isFinite(n) ? undefined : n }; }
  next.additional = rows;
  return next;
}
/** Set the cost of a custom row added under a band (the register's Cost cell on a custom subcontract line): qty kept (1 when blank), rate = cost ÷ qty. */
export function customRowCostPatch(item, rowId, cost) {
  const n = Number(cost);
  return { ...item, additional: (item.additional || []).map((a) => {
    if (!a || a.id !== rowId) return a;
    if (cost === undefined || cost === "" || !Number.isFinite(n)) return { ...a, rate: undefined };
    const q = Number(a.qty) > 0 ? Number(a.qty) : 1;
    return { ...a, qty: q, rate: n / q };
  }) };
}
/** One element priced at its resolved margins: `{id, label, cost, loaded, sell, margin (blended), elementMargin, lines: [{kind: "own" | "sub", key, name, cost, loaded, margin, source, sell}]}`. */
export function computeElementSell(item, rates, quote, projectScope) {
  const q = quote || {};
  const oh = q.overheadPct, ct = q.contingencyPct;
  const cost = computeElementCost(item, rates, projectScope).total;
  const subs = subcontractQuoteLines(item, rates, projectScope);
  const subCost = subs.reduce((s, l) => s + l.cost, 0);
  const own = Math.max(0, cost - subCost);
  const base = inheritedMargin(q, item); // the package's margin when it pins one, else the project's
  const em = elementMargin(item, base);
  const lines = [];
  if (own > 0 || !subs.length) {
    const loaded = loadCost(own, oh, ct);
    lines.push({ kind: "own", key: null, name: item.label, cost: own, loaded, margin: em, source: marginSource(item, null, q), sell: sellAtMargin(loaded, em) });
  }
  subs.forEach((l) => {
    const m = rowMargin(item, l.key, base);
    const loaded = loadCost(l.cost, oh, ct);
    lines.push({ kind: "sub", key: l.key, name: l.name, cost: l.cost, loaded, margin: m, source: marginSource(item, l.key, q), sell: sellAtMargin(loaded, m), ...(l.custom ? { custom: true, rowId: l.rowId } : {}) });
  });
  const loaded = lines.reduce((s, l) => s + l.loaded, 0);
  const sell = lines.reduce((s, l) => s + l.sell, 0);
  return { id: item.id, label: item.label, packageId: (item && item.packageId) || null, cost, loaded, sell, margin: sell > 0 ? 1 - loaded / sell : em, elementMargin: em, inherited: base, lines };
}
/** The Margin Register: every priced line with its rate and source, the per-class subtotals and the blended whole. */
export function computeMarginRegister(items, rates, quote, projectScope) {
  const q = quote || {};
  const pm = projectMargin(q);
  const elements = (items || []).map((it) => computeElementSell(it, rates, q, projectScope)).filter((e) => e.cost > 0);
  const lines = elements.flatMap((e) => e.lines.filter((l) => l.cost > 0).map((l) => ({ ...l, elementId: e.id, element: e.label, packageId: e.packageId, inherited: e.inherited })));
  const sum = (arr, k) => arr.reduce((s, l) => s + (l[k] || 0), 0);
  const cls = (kind) => {
    const ls = lines.filter((l) => l.kind === kind);
    const loaded = sum(ls, "loaded"), sell = sum(ls, "sell");
    return { count: ls.length, cost: sum(ls, "cost"), loaded, sell, margin: sell > 0 ? 1 - loaded / sell : null };
  };
  const cost = sum(elements, "cost"), loaded = sum(elements, "loaded"), sell = sum(elements, "sell");
  return {
    projectMargin: pm,
    elements,
    lines,
    pinned: lines.filter((l) => l.source !== "project").length,
    byClass: { own: cls("own"), sub: cls("sub") },
    totals: { cost, loaded, sell, sellIncGst: sell * (1 + getGstRate()), blended: sell > 0 ? 1 - loaded / sell : pm },
  };
}
/**
 * The margin breakdown behind the Quote Summary's pie (Boma, 6 Dec 2026: "remove the old margin ladder but rather make a
 * pie chart from the new margin breakdown"). A READING of the register, never a second pricing — the slices add up to
 * the register's sell (ex GST):
 *   "makeup"  what the price is made of: the direct cost, the on-costs (overheads + contingency = loaded − cost) and
 *             ONE margin slice at the register's blended rate;
 *   "parts"   who carries it: the sell of each package (a packaged project) or each element, largest first, at most
 *             MARGIN_PIE_MAX slices with the rest folded into "Other" (a hue is never generated or reused).
 * A slice of nothing is left out. Every slice: {key, label, value, share, cost, margin}.
 */
export const MARGIN_PIE_MAX = 8;
export function marginBreakdown(reg, { by = "makeup", packages = [] } = {}) {
  const r = reg || {};
  const total = (r.totals && r.totals.sell) || 0;
  const done = (list) => {
    const kept = list.filter((x) => x.value > 0.005);
    return { by, total, slices: kept.map((x) => ({ ...x, share: total > 0 ? x.value / total : 0 })) };
  };
  if (!(total > 0)) return { by, total: 0, slices: [] };
  if (by === "parts") {
    const els = r.elements || [];
    const named = new Map((packages || []).map((p) => [p.id, p.name || "Package"]));
    const groups = new Map();
    els.forEach((e) => {
      const usePkg = named.size > 0;
      const key = usePkg ? (named.has(e.packageId) ? `pkg:${e.packageId}` : "pkg:") : `el:${e.id}`;
      const label = usePkg ? (named.get(e.packageId) || "Unassigned") : (e.label || "Element");
      const g = groups.get(key) || { key, label, value: 0, cost: 0, loaded: 0 };
      g.value += e.sell || 0; g.cost += e.cost || 0; g.loaded += e.loaded || 0;
      groups.set(key, g);
    });
    let list = Array.from(groups.values()).sort((a, b) => b.value - a.value);
    if (list.length > MARGIN_PIE_MAX) {
      const rest = list.slice(MARGIN_PIE_MAX - 1);
      list = list.slice(0, MARGIN_PIE_MAX - 1).concat([{ key: "other", label: `Other (${rest.length})`, value: rest.reduce((t, x) => t + x.value, 0), cost: rest.reduce((t, x) => t + x.cost, 0), loaded: rest.reduce((t, x) => t + x.loaded, 0) }]);
    }
    return done(list.map((g) => ({ key: g.key, label: g.label, value: g.value, cost: g.cost, margin: g.value > 0 ? 1 - g.loaded / g.value : null })));
  }
  // the SELL pie: the direct cost, the on-costs laid on it, and ONE margin slice at the register's BLENDED rate
  // (Boma, 6 Dec 2026: "the margin should be the blended margin from the margin register")
  const t = r.totals || { cost: 0, loaded: 0, sell: 0, blended: null };
  return done([
    { key: "cost", label: "Direct cost", value: t.cost, cost: t.cost, margin: null },
    { key: "oncosts", label: "Overheads & contingency", value: t.loaded - t.cost, cost: 0, margin: null },
    { key: "margin", label: "Margin — blended", value: t.sell - t.loaded, cost: 0, margin: t.blended },
  ]);
}
/**
 * What the DIRECT COST is made of — the pie beside the sell pie (Boma, 6 Dec 2026: "the two pie charts should be side by
 * side direct cost and sell cost"). A READING of `computeElementCost` over the elements the register prices (cost > 0),
 * so its total IS the register's cost: materials & supplies (every charged band less the subcontract quotes), labour &
 * plant (the crew sheet), subcontract quotes (`subcontractQuoteLines`) and other items (custom rows under no band).
 * A slice of nothing is left out. {total, slices: [{key, label, value, share}]}.
 */
export function directCostBreakdown(items, rates, projectScope) {
  let materials = 0, labour = 0, sub = 0, other = 0;
  (items || []).forEach((it) => {
    const c = computeElementCost(it, rates, projectScope);
    if (!(c.total > 0)) return;
    const s = subcontractQuoteLines(it, rates, projectScope).reduce((a, l) => a + l.cost, 0);
    sub += s; labour += c.labourTotal || 0; other += c.additionalTotal || 0;
    materials += c.total - s - (c.labourTotal || 0) - (c.additionalTotal || 0);
  });
  const total = materials + labour + sub + other;
  const list = [
    { key: "materials", label: "Materials & supplies", value: materials },
    { key: "labour", label: "Labour & plant", value: labour },
    { key: "sub", label: "Subcontract quotes", value: sub },
    { key: "other", label: "Other items", value: other },
  ].filter((x) => x.value > 0.005);
  return { total, slices: list.map((x) => ({ ...x, share: total > 0 ? x.value / total : 0 })) };
}
/** The ladder's rungs with the project margin among them — the rail no longer lists rungs (6 Dec 2026); kept for a caller that wants them. */
/** Markup on COST ↔ margin on SELL (rule 4): a 33.3% markup is a 25% margin. Typed either way, stored as the margin. */
export function markupFromMargin(margin) { const m = Number(margin) || 0; return m < 1 ? m / (1 - m) : 0; }
export function marginFromMarkup(markup) { const k = Number(markup); return Number.isFinite(k) && k >= 0 ? k / (1 + k) : null; }
export function marginStepsAround(project, steps) {
  const base = (steps || getMarginSteps()).slice();
  if (!base.some((s) => Math.abs(s - project) < 1e-9)) base.push(project);
  return base.sort((a, b) => a - b);
}
export function elementMarginPatch(item, pct) {
  const p = pinnedMargin(pct);
  const next = { ...item };
  if (p == null) delete next.marginPct; else next.marginPct = p;
  return next;
}
export function rowMarginPatch(item, key, pct) {
  const p = pinnedMargin(pct);
  const rm = { ...((item && item.rowMargins) || {}) };
  if (p == null) delete rm[key]; else rm[key] = p;
  const next = { ...item };
  if (Object.keys(rm).length) next.rowMargins = rm; else delete next.rowMargins;
  return next;
}
export function projectMarginPatch(quote, pct) {
  const p = pinnedMargin(pct);
  const next = { ...quote };
  if (p == null) delete next.marginPct; else next.marginPct = p;
  return next;
}
