/**
 * Cost per m² — the easy quote (Boma for Grady, 6 Dec 2026: "rather than run a full estimate, Grady can just at the
 * field input area … and tick some boxes to include some elements and a best educated calculation is done considering
 * rates and elements in the main app"; "i dont want lengths of elements entered, it should just ask what elements are
 * part of the slab … and it will give the rate per sqm with the graded confidence levels"; "i want it as simple as
 * possible"; "cards under 20sqm are one of the main reasons why the easy quote was conceived"; "show both side by
 * side" — the figure at the typed area AND a fixed rate card).
 *
 * PURE: no React, no DOM, no network. Everything here is a reading of three things the main app already holds —
 *   1. Gradcon's own past TAKEOFFS (the Estimates register lines of every past slab, with which parts it had);
 *   2. today's RATES, priced through the SAME costing as a full quote (computeElementCost);
 *   3. Gradcon's own past QUOTES: the labour & plant similar slabs were actually priced with (at today's crew rates),
 *      and what similar slabs came to per m² — the cross-check behind the confidence grade.
 * No quantity, ratio or price in this file comes from memory: a slab with no similar past slab says so and grades Low.
 *
 * The method, in one line: the typical quantities per m² of similar past slabs (same parts ticked, similar size)
 * × the typed area → a real element → the real costing, plus the labour past slabs of that much concrete carried.
 * The minimum charges and the crew are billed at THAT size, which is why a small slab comes out dearer per m² than a
 * large one, as Gradcon's history says it should.
 *
 * Kept self-contained on purpose: stage two is a standalone app for Grady built on this same module.
 */
import { ELEMENT_TYPES, FULL_CATALOG, CREW_TASKS_VER, RESOURCE_COLS } from "../data/catalog.js";
import { newElementItem, rateKey, computeElementCost, computeElementSell, elementScope } from "./costing.js";
import { liveHandover, HANDOVER_LIVE_OFF } from "./handover.js";
import { effectiveRates } from "./rateFreeze.js";

/** The two slab kinds the tab asks about. A raft, a slab on ground and a basement slab are ONE kind — what tells them
 *  apart is the ticks (edge beams, internal beams, thickening), which is exactly what the tab asks. */
export const EASY_GROUPS = [
  { key: "ground", label: "Ground slab", hint: "raft, slab on ground, basement slab" },
  { key: "suspended", label: "Suspended slab", hint: "formed and propped" },
];
/** The yes / no questions (ground slabs only — a suspended slab's history does not record them). */
export const EASY_TICKS = [
  { key: "edge", label: "Edge beams" },
  { key: "internal", label: "Internal beams (strips)" },
  { key: "thicken", label: "Edge thickening" },
];
/** The fixed rate card's sizes, m². */
export const EASY_CARD_SIZES = [5, 10, 20, 50];

const GROUND_CATEGORIES = new Set(["Raft Slab", "Slab on Ground", "Basement Slab", "Waffle Slab"]);
const n = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
const typeById = (id) => ELEMENT_TYPES.find((t) => t.id === id);
const productOf = (catKey, name) => { const c = FULL_CATALOG.find((x) => x.key === catKey); const p = c && c.products.find((x) => (Array.isArray(x) ? x[0] : x.name) === name); return p ? { name, unit: Array.isArray(p) ? p[1] : p.unit, cat: c, raw: p } : null; };
const keyOf = (catKey, name) => { const p = productOf(catKey, name); return p ? rateKey(catKey, name, p.unit) : null; };

export const median = (xs) => quantile(xs, 0.5);
/** Linear-interpolated quantile of a list (null when empty). */
export function quantile(xs, p) {
  const a = (xs || []).filter((x) => Number.isFinite(x)).slice().sort((x, y) => x - y);
  if (!a.length) return null;
  const i = (a.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i);
  return a[lo] + (a[hi] - a[lo]) * (i - lo);
}

/** The measures a past slab is reduced to — each a quantity per m² of slab. */
export const EASY_MEASURES = [
  { key: "concM3", label: "Concrete", unit: "m³" },
  { key: "blindM3", label: "Blinding concrete", unit: "m³" },
  { key: "barKg", label: "Bar reinforcement", unit: "kg" },
  { key: "meshM2", label: "Sheet mesh", unit: "m²" },
  { key: "trenchLm", label: "Trench mesh", unit: "m" },
  { key: "edgeLm", label: "Edge formwork", unit: "m" },
  { key: "formM2", label: "Formwork (faces / soffit)", unit: "m²" },
  { key: "membraneM2", label: "Vapour barrier", unit: "m²" },
  { key: "excM3", label: "Excavation", unit: "m³" },
  { key: "spoilM3", label: "Spoil removal", unit: "m³" },
];

/**
 * One past slab, read off a takeoff instance: its size, which parts it had, and its quantities per m² (the register's
 * FINAL quantities — waste and laps in, as a quote buys them). null for anything that is not a priced slab.
 */
export function slabFact(inst, takeoffName = "") {
  const d = (inst && inst.data) || {};
  const lines = (inst && inst.results && Array.isArray(inst.results.lines) && inst.results.lines) || [];
  if (d.category === undefined || d.thickness === undefined || d.category === "Precast Panel" || !lines.length) return null;
  const group = d.suspended ? "suspended" : GROUND_CATEGORIES.has(d.category) ? "ground" : null;
  if (!group) return null;
  const area = n(d._autoAreaM2) || (d.manualArea ? n(d.areaOverride) : n(d.length) * n(d.width));
  const q = (l) => n(l.finalQty !== undefined ? l.finalQty : l.qty);
  const tot = Object.fromEntries(EASY_MEASURES.map((m) => [m.key, 0]));
  const grades = {}, meshes = {}, trenches = {};
  lines.forEach((l) => {
    const g = l.materialGroup, u = String(l.unit || ""), m = String(l.material || "");
    if (g === "Concrete" && u === "m³") { tot.concM3 += q(l); const gr = (m.match(/N(\d{2})\b/) || [])[1]; if (gr) grades[gr] = (grades[gr] || 0) + q(l); }
    else if (g === "Base/Blinding" && u === "m³" && /blinding concrete|mud slab|lean/i.test(m)) tot.blindM3 += q(l);
    else if (g === "Reinforcement" || g === "Connections" || g === "Joints") {
      if (u === "m²") { tot.meshM2 += q(l); meshes[m] = (meshes[m] || 0) + q(l); }
      else if (u === "lm") { tot.trenchLm += q(l); trenches[m] = (trenches[m] || 0) + q(l); }
      else if (u === "m" || u === "kg") tot.barKg += n(l.weightKg);
    }
    else if (g === "Formwork" && u === "m") tot.edgeLm += q(l);
    else if (g === "Formwork" && u === "m²") tot.formM2 += q(l);
    else if (g === "Vapour Barrier" && u === "m²") tot.membraneM2 += q(l);
    else if (g === "Excavation" && u === "m³") { if (/spoil/i.test(m)) tot.spoilM3 += q(l); else if (!/backfill/i.test(m)) tot.excM3 += q(l); }
  });
  if (!(area > 0) || !(tot.concM3 > 0)) return null;
  const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).map((e) => e[0])[0] || null;
  return {
    takeoff: takeoffName, label: inst.label || "", group, area,
    ticks: { edge: !!d.edgeBeamOn || (d.edgeBeamGroups || []).length > 0, internal: !!d.beamStrips || (d.intBeamGroups || []).length > 0, thicken: !!d.edgeThicken },
    per: Object.fromEntries(EASY_MEASURES.map((m) => [m.key, tot[m.key] / area])),
    grade: top(grades), mesh: top(meshes), trench: top(trenches),
  };
}

/** Every past slab of a set of takeoffs: `takeoffs` = [{name, instances}]. The same slab twice (a copied takeoff) counts once. */
export function slabFacts(takeoffs) {
  const out = [], seen = new Set();
  (takeoffs || []).forEach((t) => ((t && t.instances) || []).forEach((i) => {
    const f = slabFact(i, (t && t.name) || "");
    if (!f) return;
    const sig = `${f.group}|${Math.round(f.area * 10)}|${Math.round(f.per.concM3 * f.area * 100)}|${Math.round(f.per.barKg * f.area)}`;
    if (seen.has(sig)) return;
    seen.add(sig); out.push(f);
  }));
  return out;
}

const sameTicks = (f, ticks, keys) => keys.every((k) => !!f.ticks[k] === !!(ticks && ticks[k]));
const ratio = (a, b) => Math.max(a, b) / Math.max(1e-9, Math.min(a, b));

/**
 * The similar past slabs for a question: same kind, the same parts ticked, similar size. Size first within 2.5× either
 * way (5 or more needed), then 5× (4 or more), then every slab with those parts. With fewer than 3 slabs carrying
 * exactly those parts the thickening tick is let go, then the beams — `relaxed` says which, and the grade is Low.
 */
export function matchSlabs(facts, { group, area, ticks }) {
  const pool = (facts || []).filter((f) => f.group === group);
  const tickKeys = group === "ground" ? EASY_TICKS.map((t) => t.key) : [];
  let byTicks = pool.filter((f) => sameTicks(f, ticks, tickKeys)), relaxed = null;
  if (byTicks.length < 3 && tickKeys.length) { const r = pool.filter((f) => sameTicks(f, ticks, ["edge", "internal"])); if (r.length >= 3) { byTicks = r; relaxed = "thickening"; } }
  if (byTicks.length < 3 && tickKeys.length) { byTicks = pool; relaxed = "parts"; }
  const A = n(area);
  const within = (k) => byTicks.filter((f) => ratio(f.area, A) <= k);
  let matches = within(2.5), window = 2.5;
  if (matches.length < 5) { const w = within(5); if (w.length >= 4 || w.length > matches.length) { matches = w; window = 5; } }
  if (matches.length < 4) { matches = byTicks; window = null; }
  const areas = matches.map((f) => f.area);
  return { matches, relaxed, window, exact: pool.filter((f) => sameTicks(f, ticks, tickKeys)).length, sizeLow: areas.length ? Math.min(...areas) : null, sizeHigh: areas.length ? Math.max(...areas) : null, pool: pool.length };
}

/**
 * The standard products a Quick Quote is priced on (Boma, 6 Dec 2026: "concrete should be N32 and steel should be
 * N16") — whatever grade or bar the past slabs used, their QUANTITIES are what is read; the price is N32 and N16.
 */
export const EASY_GRADE = 32;
export const EASY_BAR = "N16";

/** The quantities per m² of a set of similar slabs at a percentile (0.5 = the typical slab), and the products most of them used. */
export function recipeFrom(matches, p = 0.5) {
  const per = Object.fromEntries(EASY_MEASURES.map((m) => [m.key, quantile(matches.map((f) => f.per[m.key]), p) || 0]));
  const most = (k) => { const c = {}; matches.forEach((f) => { if (f[k]) c[f[k]] = (c[f[k]] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]).map((e) => e[0])[0] || null; };
  return { per, grade: EASY_GRADE, bar: EASY_BAR, mesh: most("mesh"), trench: most("trench"), n: matches.length };
}

const round = (x, dp) => { const k = 10 ** dp; return Math.round(x * k) / k; };

/**
 * The slab as a REAL quote element: the recipe × the area, laid on the catalog's own rows (the same rows the Estimates
 * bridge lands a takeoff on), so the full costing prices it — minimum cartage, the Holcim fees, whole sheets and
 * lengths, and the crew sheet the live prefill plans for that much concrete, steel and dig.
 */
export function easyElement({ group, ticks, area }, recipe) {
  const anyBeam = !!(ticks && (ticks.edge || ticks.internal));
  const type = typeById(group === "suspended" ? "suspended_slab" : anyBeam ? "raft_foundation" : "slab_on_ground");
  const it = newElementItem(type);
  const A = n(area), per = recipe.per, qtys = {}, qtyBasis = {};
  const put = (catKey, name, qty, dp = 2) => { const k = keyOf(catKey, name); if (k && qty > 0.0005) qtys[k] = round(qty, dp); return k; };
  put("CONCRETE", `${EASY_GRADE} mpa`, per.concM3 * A);
  put("CONCRETE", "Blinding concrete", per.blindM3 * A);
  const bar = productOf("PROCESSED BAR", EASY_BAR);
  const kgPerM = bar ? n((Array.isArray(bar.raw) ? bar.raw[2] : bar.raw.unitWeight)) : 0;
  if (kgPerM > 0) put("PROCESSED BAR", EASY_BAR, (per.barKg * A) / kgPerM, 1);
  put("SQUARE MESH", recipe.mesh && productOf("SQUARE MESH", recipe.mesh) ? recipe.mesh : "SL82", per.meshM2 * A, 1);
  const tk = put("TRENCH MESH", recipe.trench && productOf("TRENCH MESH", recipe.trench) ? recipe.trench : "3 Bar-L11TM", per.trenchLm * A, 1);
  if (tk && qtys[tk]) qtyBasis[tk] = "m";
  put("FORMWORK", group === "suspended" ? "Edgeform (suspended)" : "Edgeform", per.edgeLm * A, 1);
  put("FORMWORK", group === "suspended" ? "Conventional" : "Edgeform >400mm deep", per.formM2 * A, 1);
  put("OTHER ACCESSORIES", "Vapour barrier", per.membraneM2 * A, 1);
  put("OTHER ALLOWANCES", "Excavation", per.excM3 * A);
  put("OTHER ALLOWANCES", "Soil removal", per.spoilM3 * A);
  const parts = group === "ground" ? EASY_TICKS.filter((t) => ticks && ticks[t.key]).map((t) => t.label.toLowerCase()) : [];
  return { ...it, id: "easy", label: `${group === "suspended" ? "Suspended slab" : "Ground slab"} ${round(A, 1)} m²${parts.length ? ` — ${parts.join(", ")}` : ""}`, measureM2: A, qtys, qtyBasis, easy: true };
}

/** The row the easy element carries its labour on, when the labour comes from past priced slabs. */
export const EASY_LABOUR_ROW = "easy-labour";

/**
 * The element priced as a full quote prices it — the materials through the costing, and the LABOUR one of two ways:
 *   `labour` given (a $ figure read off what similar past slabs were actually priced with — labourFor): the crew sheet
 *     is left empty and the figure rides on one custom row, so the costing and the margin carry it like any cost;
 *   `labour` null: the live crew prefill plans the crew sheet from the quantities (lib/handover.js). That plan fits
 *     Gradcon's larger elements well and over-states a small slab (on the live quotes, 6 Dec 2026: two to three times
 *     what Grady priced under 20 m²), which is why history is preferred and this is the fallback.
 */
export function priceElement(item, rates, marginPct, labour = null) {
  let priced;
  if (labour !== null && Number.isFinite(labour)) {
    priced = { ...item, labourAuto: false, tasks: [], additional: [{ id: EASY_LABOUR_ROW, name: "Labour & plant — as similar past slabs were priced", unit: "item", qty: 1, rate: Math.round(labour * 100) / 100 }] };
  } else {
    priced = (liveHandover({ status: "Estimating", items: [item] }, rates, "easy").items || [item])[0];
  }
  const cost = computeElementCost(priced, rates, "both");
  const m = Number.isFinite(Number(marginPct)) ? Math.min(0.9, Math.max(0, Number(marginPct))) : 0;
  const sell = computeElementSell(priced, rates, { marginPct: m, overheadPct: 0, contingencyPct: 0 }, "both");
  const lab = labour !== null && Number.isFinite(labour) ? cost.additionalTotal : cost.labourTotal;
  return { item: priced, cost: cost.total, materials: cost.total - lab, labour: lab, sell: sell.sell, margin: m };
}

/**
 * Past priced slabs from the quotes (drawing-free summaries are enough): each slab element with an area, at the rates
 * its quote was priced with, full scope only, a copy of the same slab counted once.
 */
export function pricedSlabs(quotes, liveRates) {
  const GROUND = new Set(["raft_foundation", "slab_on_ground", "basement_slab"]);
  const out = [], seen = new Set();
  (quotes || []).forEach((q) => {
    if (!q || !Array.isArray(q.items)) return;
    let rates; try { rates = effectiveRates(q, liveRates); } catch { rates = liveRates; }
    q.items.forEach((it) => {
      if (!it || it.easy) return;
      const group = GROUND.has(it.typeId) ? "ground" : it.typeId === "suspended_slab" ? "suspended" : null;
      const m2 = n(it.measureM2);
      if (!group || !(m2 > 0) || elementScope(it, q.scope) !== "both") return;
      let c; try { c = computeElementCost(it, rates, q.scope); } catch { return; }
      if (!(c.total > 0)) return;
      const sig = `${group}|${Math.round(m2 * 10)}|${Math.round(c.concreteQty * 10)}`;
      if (seen.has(sig)) return;
      // its crew sheet at TODAY's crew and plant rates — the days Grady priced, at what a day costs now
      let labour = c.labourTotal; try { labour = computeElementCost(it, liveRates, q.scope).labourTotal; } catch { /* keep the quote's own */ }
      seen.add(sig); out.push({ group, m2, m3: c.concreteQty, total: c.total, perM2: c.total / m2, labour, project: q.projectName || "", label: it.label || "" });
    });
  });
  return out;
}

/** The priced slabs of similar size (2.5× either way, else 5×): count, median and range of their direct cost per m². */
export function historyNear(priced, group, area) {
  const pool = (priced || []).filter((r) => r.group === group);
  let rows = pool.filter((r) => ratio(r.m2, n(area)) <= 2.5), window = 2.5;
  if (rows.length < 3) { const w = pool.filter((r) => ratio(r.m2, n(area)) <= 5); if (w.length > rows.length) { rows = w; window = 5; } }
  const xs = rows.map((r) => r.perM2);
  return { n: rows.length, window, median: median(xs), low: xs.length ? Math.min(...xs) : null, high: xs.length ? Math.max(...xs) : null };
}

/** At least this many priced slabs before the size trend of their labour is trusted. */
export const LABOUR_FIT_MIN = 6;

/**
 * How past slabs' labour grows with their concrete: the slope b of ln(labour $) on ln(m³) across the kind's priced
 * slabs (on the live quotes about 0.4–0.5: ten times the concrete is about three times the labour — a small slab still
 * needs its truck, pump and crew). FITTED from Gradcon's own quotes, never assumed; null under LABOUR_FIT_MIN slabs.
 */
export function labourFit(priced, group) {
  const pts = (priced || []).filter((r) => r.group === group && r.labour > 0 && r.m3 > 0);
  if (pts.length < LABOUR_FIT_MIN) return null;
  const xs = pts.map((r) => Math.log(r.m3)), ys = pts.map((r) => Math.log(r.labour));
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const sxx = xs.reduce((s, x) => s + (x - mx) ** 2, 0), sxy = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  if (!(sxx > 0)) return null;
  return { b: Math.min(1, Math.max(0, sxy / sxx)), n: pts.length };
}

/**
 * The labour & plant for a slab of `m3` concrete, read off what past slabs of similar volume were priced with (2.5×
 * either way, else 5×, else every priced slab of the kind — 3 needed): each one's labour moved to this volume along
 * the fitted trend (with no trend: taken as it is), then the typical one. `at(p)` gives another percentile. null with
 * fewer than 3 priced slabs — the caller falls back to the crew plan and says so.
 */
export function labourFor(priced, group, m3) {
  const pool = (priced || []).filter((r) => r.group === group && r.labour > 0 && r.m3 > 0);
  const V = n(m3);
  if (!(V > 0)) return null;
  let rows = pool.filter((r) => ratio(r.m3, V) <= 2.5), window = 2.5;
  if (rows.length < 3) { rows = pool.filter((r) => ratio(r.m3, V) <= 5); window = 5; }
  if (rows.length < 3) { rows = pool; window = null; }
  if (rows.length < 3) return null;
  const fit = labourFit(priced, group), b = fit ? fit.b : 0;
  const xs = rows.map((r) => r.labour * (V / r.m3) ** b);
  return { labour: median(xs), at: (p) => quantile(xs, p), n: rows.length, window, slope: fit ? fit.b : null };
}

/** The thresholds behind the grade — stated, so the tab can print them. */
export const EASY_GRADE_RULES = {
  high: { slabs: 8, priced: 5, within: 0.15 },
  medium: { slabs: 4, priced: 3, within: 0.35 },
};

/**
 * High / Medium / Low, with the reason in words. High: many similar past slabs AND enough similar priced slabs AND the
 * figure sits within 15% of what those were priced at. Medium: fewer, or within 35%. Low: anything else — few similar
 * slabs, the ticks had to be let go, or the figure and the history disagree.
 */
export function gradeEasy({ nMatch, relaxed, hist, costPerM2, labourPlanned = false }) {
  const dev = hist && hist.n > 0 && hist.median > 0 ? (costPerM2 - hist.median) / hist.median : null;
  const R = EASY_GRADE_RULES, a = dev === null ? Infinity : Math.abs(dev);
  const grade = labourPlanned ? "Low"
    : !relaxed && nMatch >= R.high.slabs && hist && hist.n >= R.high.priced && a <= R.high.within ? "High"
    : !relaxed && nMatch >= R.medium.slabs && hist && hist.n >= R.medium.priced && a <= R.medium.within ? "Medium" : "Low";
  const bits = [`${nMatch} similar past slab${nMatch === 1 ? "" : "s"}${relaxed === "thickening" ? " (edge thickening not matched — too few with it)" : relaxed === "parts" ? " (parts not matched — too few slabs like it)" : ""}`];
  if (!hist || !hist.n) bits.push("no priced slab of this size to check against");
  else bits.push(`${hist.n} priced slab${hist.n === 1 ? "" : "s"} of this size, typically $${Math.round(hist.median).toLocaleString("en-AU")}/m² direct — this is ${a < 0.005 ? "level with" : `${Math.round(a * 100)}% ${dev > 0 ? "above" : "below"}`} that`);
  if (labourPlanned) bits.push("labour from the automatic crew plan — too few priced slabs to read it from");
  return { grade, deviation: dev, reason: `${grade}: ${bits.join("; ")}.` };
}

/**
 * One answer: the slab at an area. `ctx` = {facts, priced, rates, marginPct}. Returns null-safe figures — a kind with
 * no past slab at all answers `ok: false` with why, never a made-up figure.
 */
export function easyQuoteAt(input, ctx) {
  const area = n(input && input.area);
  const group = input && input.group === "suspended" ? "suspended" : "ground";
  const ticks = group === "ground" ? (input && input.ticks) || {} : {};
  if (!(area > 0)) return { ok: false, why: "Type the slab's area." };
  const m = matchSlabs(ctx.facts, { group, area, ticks });
  if (!m.matches.length) return { ok: false, why: `No past ${group === "suspended" ? "suspended" : "ground"} slab has been taken off yet, so there is nothing to base a rate on.` };
  // the labour follows the slab's CONCRETE (so the ticks reach it through the recipe), read off similar priced slabs
  const lab = labourFor(ctx.priced, group, recipeFrom(m.matches, 0.5).per.concM3 * area);
  const at = (p) => { const r = recipeFrom(m.matches, p); return { recipe: r, ...priceElement(easyElement({ group, ticks, area }, r), ctx.rates, ctx.marginPct, lab ? lab.at(p) : null) }; };
  const mid = at(0.5), lo = at(0.25), hi = at(0.75);
  const hist = historyNear(ctx.priced, group, area);
  const g = gradeEasy({ nMatch: m.matches.length, relaxed: m.relaxed, hist, costPerM2: mid.cost / area, labourPlanned: !lab });
  return {
    ok: true, group, area, ticks, margin: mid.margin,
    cost: mid.cost, sell: mid.sell, costPerM2: mid.cost / area, sellPerM2: mid.sell / area, materials: mid.materials, labour: mid.labour,
    lowSellPerM2: Math.min(lo.sell, mid.sell) / area, highSellPerM2: Math.max(hi.sell, mid.sell) / area,
    grade: g.grade, reason: g.reason, deviation: g.deviation, history: hist, labourFrom: lab ? { n: lab.n, window: lab.window, slope: lab.slope } : null,
    recipe: mid.recipe, item: mid.item, matches: m.matches, relaxed: m.relaxed, window: m.window, sizeLow: m.sizeLow, sizeHigh: m.sizeHigh,
  };
}

/** The whole tab: the figure at the typed area, and the fixed rate card beside it (the same question at each standard size). */
export function easyQuote(input, ctx) {
  return {
    at: easyQuoteAt(input, ctx),
    card: EASY_CARD_SIZES.map((size) => ({ size, ...easyQuoteAt({ ...input, area: size }, ctx) })),
    // the second figure, from first principles — it needs no past job (see easyFirstPrinciples)
    fp: easyFirstPrinciples(input, ctx),
    fpCard: EASY_CARD_SIZES.map((size) => ({ size, ...easyFirstPrinciples({ ...input, area: size }, ctx) })),
  };
}

/** The recipe as rows the tab prints: what a m² of this slab is made of, in the units an estimator thinks in. */
export function recipeRows(recipe) {
  const p = recipe.per, rows = [];
  if (p.concM3 > 0) rows.push({ label: `Concrete${recipe.grade ? ` (N${recipe.grade})` : ""}`, value: `${Math.round(p.concM3 * 1000)} mm`, note: "equivalent thickness, beams included" });
  if (p.blindM3 > 0) rows.push({ label: "Blinding concrete", value: `${Math.round(p.blindM3 * 1000)} mm` });
  if (p.barKg > 0) rows.push({ label: `Bar reinforcement (${recipe.bar || EASY_BAR})`, value: `${round(p.barKg, 1)} kg/m²` });
  if (p.meshM2 > 0) rows.push({ label: `Sheet mesh${recipe.mesh ? ` (${recipe.mesh})` : ""}`, value: `${round(p.meshM2, 2)} m²/m²` });
  if (p.trenchLm > 0) rows.push({ label: `Trench mesh${recipe.trench ? ` (${recipe.trench})` : ""}`, value: `${round(p.trenchLm, 2)} m/m²` });
  if (p.edgeLm > 0) rows.push({ label: "Edge formwork", value: `${round(p.edgeLm, 2)} m/m²` });
  if (p.formM2 > 0) rows.push({ label: "Formwork (faces / soffit)", value: `${round(p.formM2, 2)} m²/m²` });
  if (p.membraneM2 > 0) rows.push({ label: "Vapour barrier", value: `${round(p.membraneM2, 2)} m²/m²` });
  if (p.excM3 > 0) rows.push({ label: "Excavation", value: `${Math.round(p.excM3 * 1000)} mm`, note: "dug depth, averaged over the slab" });
  if (p.spoilM3 > 0) rows.push({ label: "Spoil removal", value: `${Math.round(p.spoilM3 * 1000)} mm` });
  return rows;
}

// ---------------------------------------------------------------------------------------------------------------------
// Saving a budget, and turning one into a full quote (Boma, 6 Dec 2026: "i want to add it: Saving or printing a
// budget, and turning one into a full quote"). Pure: the list and the quote are built here; the tab's host stores them.
// ---------------------------------------------------------------------------------------------------------------------

/** The shared row the saved budgets live in (an id-keyed list — merged per entry by the storage hook). */
export const EASY_BUDGETS_KEY = "gradcon-easy-budgets";

/** "Ground slab 20 m² — edge beams, internal beams (strips)". */
export function budgetTitle({ group, area, ticks }) {
  const parts = group === "suspended" ? [] : EASY_TICKS.filter((t) => ticks && ticks[t.key]).map((t) => t.label.toLowerCase());
  return `${group === "suspended" ? "Suspended slab" : "Ground slab"} ${round(n(area), 1).toLocaleString("en-AU")} m²${parts.length ? ` — ${parts.join(", ")}` : ""}`;
}

/**
 * One saved budget: the question as asked, and the answer AS IT STOOD that day (the figures are a snapshot — opening
 * the budget asks the question again at today's rates, and the saved figure stays beside it).
 */
export function budgetRecord({ name, group, area, ticks }, at, { id, by = null, now, marginPct = null, quoteProjectId = null, fp = null, fpOverrides = null } = {}) {
  return {
    id, name: String(name || "").trim(), group: group === "suspended" ? "suspended" : "ground", area: n(area),
    ticks: group === "suspended" ? {} : Object.fromEntries(EASY_TICKS.map((t) => [t.key, !!(ticks && ticks[t.key])])),
    marginPct: marginPct === null || marginPct === undefined ? null : Number(marginPct), savedAt: now, savedBy: by, quoteProjectId,
    figures: at && at.ok ? { sellPerM2: at.sellPerM2, sell: at.sell, cost: at.cost, costPerM2: at.costPerM2, low: at.lowSellPerM2, high: at.highSellPerM2, margin: at.margin, grade: at.grade, reason: at.reason } : null,
    // the second figure as it stood, and the assumptions that were typed over the defaults (so Open puts them back)
    firstPrinciples: fp && fp.ok ? { sellPerM2: fp.sellPerM2, sell: fp.sell, cost: fp.cost } : null,
    fpOverrides: fpOverrides && Object.keys(fpOverrides).length ? { ...fpOverrides } : null,
  };
}

/** The list with a budget saved: the same id is replaced in place, a new one goes on top. */
export function saveBudgetPatch(list, record) {
  const xs = Array.isArray(list) ? list : [];
  return xs.some((b) => b && b.id === record.id) ? xs.map((b) => (b && b.id === record.id ? record : b)) : [record, ...xs];
}
/** The list without one budget. */
export function dropBudgetPatch(list, id) {
  return (Array.isArray(list) ? list : []).filter((b) => b && b.id !== id);
}

/**
 * A budget as a FULL QUOTE: one project with the slab as a real element, priced to the cent as the budget was.
 *   - the quantities are the recipe × the area on the catalog's rows (to be replaced from the drawings — it says so);
 *   - the labour & plant read off past slabs rides on ONE custom row, the crew sheet is blank, the element's own auto
 *     crew days are off and the project's live crew prefill is switched off — or the labour would be counted twice
 *     (a budget whose labour came from the crew plan keeps that crew sheet instead, and the prefill stays on);
 *   - overheads and contingency are 0 and the margin is the budget's, because that is how the budget was sold;
 *   - the element is tagged `easy`, so a quote made from a budget is never read back as priced history.
 * `quote.importFlags` tells the estimator all of this once, on the project.
 */
export function easyProjectQuote(at, { name = "", status, by = null, today, now, budgetId = null, newId } = {}) {
  if (!at || !at.ok) return null;
  const title = budgetTitle(at);
  const lump = !!at.labourFrom;
  const fresh = newElementItem(typeById(at.item.typeId));
  const item = lump
    ? { ...fresh, id: newId || fresh.id, label: title, measureM2: at.area, qtys: { ...at.item.qtys }, qtyBasis: { ...(at.item.qtyBasis || {}) }, labourAuto: false, tasksVer: CREW_TASKS_VER, easy: true,
        additional: [{ id: EASY_LABOUR_ROW, name: "Labour & plant — as similar past slabs were priced (budget)", unit: "item", qty: 1, rate: round(at.labour, 2) }] }
    : { ...at.item, id: newId || fresh.id, label: title, easy: true };
  const slabs = at.matches.length;
  item.description = `From a Quick Quote budget: the typical quantities of ${slabs} similar past slab${slabs === 1 ? "" : "s"} × ${round(at.area, 1)} m². Replace them from the drawings.`;
  const dollars = Math.round(at.labour).toLocaleString("en-AU");
  const flags = [
    `Every quantity on "${title}" is the typical past slab × ${round(at.area, 1)} m² — a budget, not a takeoff. Replace them from the drawings.`,
    lump ? `Labour & plant is ONE lump row (${"$"}${dollars}), as similar past slabs were priced. The crew sheet is blank and the live crew prefill is off — fill the crew sheet and delete the lump row, or keep the lump.`
      : "Labour & plant is the automatic crew plan's — there were too few priced slabs to read it from. Check the crew sheet.",
    `Overheads and contingency are set to 0 and the margin to ${round(at.margin * 100, 1)}%, as the budget was sold. Set them as you price the job.`,
    `The budget graded ${at.grade} confidence. ${at.reason.replace(/^(High|Medium|Low): /, "")}`,
    "Not in the budget: base course, footings, piers and walls, special finishes, and anything the site adds.",
  ];
  return {
    projectName: String(name || "").trim() || `Budget — ${title}`, clientName: "", projectDate: today, gfa: undefined,
    overheadPct: 0, contingencyPct: 0, marginPct: at.margin, status, items: [item], ...(lump ? HANDOVER_LIVE_OFF : {}),
    easyBudget: { id: budgetId, at: now, by, group: at.group, area: at.area, ticks: at.ticks, sellPerM2: at.sellPerM2, sell: at.sell, cost: at.cost, grade: at.grade },
    importFlags: flags,
  };
}

/* =====================================================================================================================
 * FIRST PRINCIPLES — the second figure (Boma, 6 Dec 2026: "i want two values, the one referenced from the tenders and
 * estimates we have worked on and then secondly, another system that calculates from first principles in the
 * background"; "use a default slab thickness of 175mm").
 *
 * It reads NO past job. The slab is built up from its area and a stated set of assumptions, laid on the catalog's rows
 * and priced by the same costing, with the labour & plant planned by the app's own crew production rates (the live
 * handover bands). Nothing here is a remembered figure — each default is one of:
 *   - Boma's instruction (175 mm slab; N32 concrete and N16 bar — EASY_GRADE / EASY_BAR);
 *   - the Estimates slab calculator's own starting figures (slabDefaults in portal/estimates-app.html: SL82 mesh one
 *     layer, edge beam 300 wide × 300 below the slab, internal beam 300 × 150 below, 4 bars per beam, N10 ligatures at
 *     300, edge thickening 300 × 150 triangular, bars at 200 on a suspended slab);
 *   - the Estimates allowances (concrete waste 2.5% on slabs, steel waste 5%, bar lap 8%, mesh lap 5%), membrane laps
 *     10% (the calculators' lap);
 *   - or an ASSUMPTION that says so: the plan is taken as a SQUARE of the typed area (no length is asked), and the
 *     internal beams run both ways at `intBeamSpacingM` (4 m — no published figure was read for it; it is the box to
 *     change to the engineer's grid).
 * Every one is editable on the screen (`fpAssumptions` lays the typed values over these).
 * =================================================================================================================== */
export const EASY_FP_DEFAULTS = {
  thicknessMm: 175,
  meshLayers: 1,
  edgeBeamWidthMm: 300, edgeBeamBelowMm: 300,
  intBeamWidthMm: 300, intBeamBelowMm: 150, intBeamSpacingM: 4,
  beamBars: 4, ligSpacingMm: 300,
  thickenWidthMm: 300, thickenBelowMm: 150,
  suspBarSpacingMm: 200,
  concreteWastePct: 2.5, reoWastePct: 5, barLapPct: 8, meshLapPct: 5, membraneLapPct: 10,
};
export const EASY_FP_MESH = "SL82";
export const EASY_FP_LIG = "N10";

/** The assumptions as the screen lists them: which slab kind and tick each belongs to, and where the default is from. */
export const EASY_FP_FIELDS = [
  { key: "thicknessMm", label: "Slab thickness", unit: "mm", on: "both", from: "set by Boma, 6 Dec 2026" },
  { key: "meshLayers", label: "Mesh layers (SL82)", unit: "no.", on: "ground", from: "takeoff calculator default" },
  { key: "edgeBeamWidthMm", label: "Edge beam width", unit: "mm", on: "ground", tick: "edge", from: "takeoff calculator default" },
  { key: "edgeBeamBelowMm", label: "Edge beam depth below the slab", unit: "mm", on: "ground", tick: "edge", from: "takeoff calculator default" },
  { key: "intBeamWidthMm", label: "Internal beam width", unit: "mm", on: "ground", tick: "internal", from: "takeoff calculator default" },
  { key: "intBeamBelowMm", label: "Internal beam depth below the slab", unit: "mm", on: "ground", tick: "internal", from: "takeoff calculator default" },
  { key: "intBeamSpacingM", label: "Internal beam spacing, each way", unit: "m", on: "ground", tick: "internal", from: "assumed — change to the engineer's grid" },
  { key: "beamBars", label: "N16 bars along each beam", unit: "no.", on: "ground", tick: "beam", from: "takeoff calculator default" },
  { key: "ligSpacingMm", label: "N10 ligature spacing", unit: "mm", on: "ground", tick: "beam", from: "takeoff calculator default" },
  { key: "thickenWidthMm", label: "Edge thickening width", unit: "mm", on: "ground", tick: "thicken", from: "takeoff calculator default" },
  { key: "thickenBelowMm", label: "Edge thickening depth below the slab", unit: "mm", on: "ground", tick: "thicken", from: "takeoff calculator default" },
  { key: "suspBarSpacingMm", label: "N16 bar spacing, top and bottom, each way", unit: "mm", on: "suspended", from: "takeoff calculator default" },
  { key: "concreteWastePct", label: "Concrete waste", unit: "%", on: "both", from: "Estimates allowance for slabs" },
  { key: "reoWastePct", label: "Steel waste", unit: "%", on: "both", from: "Estimates allowance" },
  { key: "barLapPct", label: "Bar laps", unit: "%", on: "both", from: "Estimates allowance" },
  { key: "meshLapPct", label: "Mesh laps", unit: "%", on: "ground", from: "Estimates allowance" },
  { key: "membraneLapPct", label: "Vapour barrier laps", unit: "%", on: "ground", from: "takeoff calculator default" },
];

/** The defaults with the typed values laid over them: a typed value counts only when it is a number of 0 or more. */
export function fpAssumptions(overrides) {
  const out = { ...EASY_FP_DEFAULTS };
  Object.keys(EASY_FP_DEFAULTS).forEach((k) => {
    const v = overrides ? overrides[k] : undefined;
    if (v === "" || v === null || v === undefined) return;
    const x = Number(v);
    if (Number.isFinite(x) && x >= 0) out[k] = x;
  });
  return out;
}

/** The fields that apply to this question (slab kind and ticks) — what the screen offers to change. */
export function fpFieldsFor({ group, ticks } = {}) {
  const t = group === "suspended" ? {} : ticks || {};
  return EASY_FP_FIELDS.filter((f) => (f.on === "both" || f.on === (group === "suspended" ? "suspended" : "ground"))
    && (!f.tick || (f.tick === "beam" ? !!(t.edge || t.internal) : !!t[f.tick])));
}

/**
 * The build-up itself: quantities from the area and the assumptions, with the arithmetic of each in words.
 * The plan is a square of the typed area (side √A, perimeter 4√A).
 */
export function fpBuildUp(input, overrides) {
  const group = input && input.group === "suspended" ? "suspended" : "ground";
  const ticks = group === "ground" ? (input && input.ticks) || {} : {};
  const A = n(input && input.area), a = fpAssumptions(overrides);
  const side = Math.sqrt(Math.max(A, 0)), perim = 4 * side;
  const t = a.thicknessMm / 1000, lines = [];
  const waste = 1 + a.reoWastePct / 100, lap = 1 + a.barLapPct / 100;
  const q = { slabM3: A * t, beamM3: 0, concM3: 0, meshM2: 0, barM: 0, ligM: 0, edgeLm: 0, formM2: 0, soffitM2: 0, membraneM2: 0, excM3: 0, beamRunM: 0 };
  const f1 = (x) => round(x, 1), f2 = (x) => round(x, 2);
  lines.push({ key: "plan", label: "Plan", value: `${f1(side)} × ${f1(side)} m`, how: `a square of ${f1(A)} m² — perimeter ${f1(perim)} m (no length is asked, so the shape is assumed)` });
  lines.push({ key: "slab", label: "Slab concrete", value: `${f2(q.slabM3)} m³`, how: `${f1(A)} m² × ${a.thicknessMm} mm` });
  const beam = (key, label, run, wMm, dMm, how) => {
    const w = wMm / 1000, d = dMm / 1000, vol = run * w * d;
    q.beamM3 += vol; q.excM3 += vol; q.beamRunM += run;
    lines.push({ key, label: `${label} concrete`, value: `${f2(vol)} m³`, how: `${how} × ${wMm} × ${dMm} mm below the slab` });
    const bars = a.beamBars * run * lap * waste;
    const ligs = a.ligSpacingMm > 0 ? (Math.ceil(run / (a.ligSpacingMm / 1000)) + 1) : 0, ligEach = 2 * (w + t + d);
    q.barM += bars; q.ligM += ligs * ligEach * waste;
    if (a.beamBars > 0) lines.push({ key: `${key}-bars`, label: `${label} bars`, value: `${f1(bars)} m of ${EASY_BAR}`, how: `${a.beamBars} bars × ${f1(run)} m, + ${a.barLapPct}% laps and ${a.reoWastePct}% waste` });
    if (ligs > 0) lines.push({ key: `${key}-ligs`, label: `${label} ligatures`, value: `${f1(ligs * ligEach * waste)} m of ${EASY_FP_LIG}`, how: `${ligs} at ${a.ligSpacingMm} mm × ${f2(ligEach)} m each (round the full section), + ${a.reoWastePct}% waste` });
  };
  if (group === "ground") {
    if (ticks.edge) beam("edge", "Edge beam", perim, a.edgeBeamWidthMm, a.edgeBeamBelowMm, `${f1(perim)} m of perimeter`);
    if (ticks.internal) {
      const each = Math.max(1, Math.ceil(side / Math.max(a.intBeamSpacingM, 0.1)) - 1), run = 2 * each * side;
      beam("internal", "Internal beam", run, a.intBeamWidthMm, a.intBeamBelowMm, `${each} each way at ${a.intBeamSpacingM} m × ${f1(side)} m = ${f1(run)} m`);
    }
    if (ticks.thicken) {
      const vol = perim * 0.5 * (a.thickenWidthMm / 1000) * (a.thickenBelowMm / 1000);
      q.beamM3 += vol; q.excM3 += vol;
      lines.push({ key: "thicken", label: "Edge thickening concrete", value: `${f2(vol)} m³`, how: `${f1(perim)} m × ½ × ${a.thickenWidthMm} × ${a.thickenBelowMm} mm (triangular)` });
    }
    q.meshM2 = A * a.meshLayers * (1 + a.meshLapPct / 100) * waste;
    if (q.meshM2 > 0) lines.push({ key: "mesh", label: `Mesh (${EASY_FP_MESH})`, value: `${f1(q.meshM2)} m²`, how: `${f1(A)} m² × ${a.meshLayers} layer${a.meshLayers === 1 ? "" : "s"}, + ${a.meshLapPct}% laps and ${a.reoWastePct}% waste — bought in whole sheets` });
    const faceMm = a.thicknessMm + (ticks.edge ? a.edgeBeamBelowMm : 0);
    if (faceMm >= 400) { q.formM2 = perim * faceMm / 1000; lines.push({ key: "form", label: "Edge formwork", value: `${f1(q.formM2)} m²`, how: `${f1(perim)} m × ${faceMm} mm face (400 mm or deeper is measured by area)` }); }
    else { q.edgeLm = perim; lines.push({ key: "form", label: "Edge formwork", value: `${f1(q.edgeLm)} m`, how: `the perimeter, ${faceMm} mm face` }); }
    q.membraneM2 = A * (1 + a.membraneLapPct / 100);
    lines.push({ key: "membrane", label: "Vapour barrier", value: `${f1(q.membraneM2)} m²`, how: `${f1(A)} m² + ${a.membraneLapPct}% laps` });
    if (q.excM3 > 0) lines.push({ key: "dig", label: "Beam trenches dug", value: `${f2(q.excM3)} m³`, how: "the beams and thickening below the slab — it drives the excavator and crew days; spoil removal is not included" });
  } else {
    const perM2 = a.suspBarSpacingMm > 0 ? (1000 / a.suspBarSpacingMm) * 2 * 2 : 0;
    q.barM = A * perM2 * lap * waste;
    if (q.barM > 0) lines.push({ key: "bars", label: "Slab bars", value: `${f1(q.barM)} m of ${EASY_BAR}`, how: `${f1(A)} m² × ${f1(perM2)} m/m² (top and bottom, each way at ${a.suspBarSpacingMm} mm), + ${a.barLapPct}% laps and ${a.reoWastePct}% waste` });
    q.soffitM2 = A; q.edgeLm = perim;
    lines.push({ key: "soffit", label: "Soffit formwork", value: `${f1(A)} m²`, how: "the whole underside" });
    lines.push({ key: "form", label: "Edge formwork", value: `${f1(perim)} m`, how: "the perimeter" });
  }
  q.concM3 = (q.slabM3 + q.beamM3) * (1 + a.concreteWastePct / 100);
  lines.push({ key: "conc", label: `Concrete in all (N${EASY_GRADE})`, value: `${f2(q.concM3)} m³`, how: `${f2(q.slabM3 + q.beamM3)} m³ + ${a.concreteWastePct}% waste — ${Math.round((q.concM3 / Math.max(A, 1e-9)) * 1000)} mm average` });
  return { group, ticks, area: A, side, perim, assumptions: a, qty: q, lines };
}

/** The build-up as a real quote element on the catalog's rows (the same rows the history figure uses). */
export function fpElement(input, overrides) {
  const b = fpBuildUp(input, overrides), q = b.qty;
  const anyBeam = !!(b.ticks.edge || b.ticks.internal);
  const it = newElementItem(typeById(b.group === "suspended" ? "suspended_slab" : anyBeam ? "raft_foundation" : "slab_on_ground"));
  const qtys = {};
  const put = (catKey, name, qty, dp = 2) => { const k = keyOf(catKey, name); if (k && qty > 0.0005) qtys[k] = round(qty, dp); };
  put("CONCRETE", `${EASY_GRADE} mpa`, q.concM3);
  put("PROCESSED BAR", EASY_BAR, q.barM, 1);
  put("PROCESSED BAR", EASY_FP_LIG, q.ligM, 1);
  put("SQUARE MESH", EASY_FP_MESH, q.meshM2, 1);
  put("FORMWORK", b.group === "suspended" ? "Edgeform (suspended)" : "Edgeform", q.edgeLm, 1);
  put("FORMWORK", "Edgeform >400mm deep", q.formM2, 1);
  put("FORMWORK", "Conventional", q.soffitM2, 1);
  put("OTHER ACCESSORIES", "Vapour barrier", q.membraneM2, 1);
  put("OTHER ALLOWANCES", "Excavation", q.excM3);
  return { item: { ...it, label: budgetTitle(b), measureM2: b.area, qtys }, build: b };
}

/**
 * The first-principles figure: the build-up priced through the real costing, the labour & plant from the app's own
 * crew plan (never from a past job). Needs only an area and the rates.
 */
export function easyFirstPrinciples(input, ctx) {
  const area = n(input && input.area);
  if (!(area > 0)) return { ok: false, why: "Type the slab's area." };
  const { item, build } = fpElement(input, ctx && ctx.fp);
  const p = priceElement(item, ctx.rates, ctx.marginPct, null);
  // the crew and plant the app's own plan books for it — whole days, which is why a small slab is dear this way
  const totals = computeElementCost(p.item, ctx.rates, "both").resourceTotals || {};
  const crew = RESOURCE_COLS.filter((r) => n(totals[r.key]) > 0).map((r) => ({ key: r.key, name: r.name, unit: r.unit, qty: round(n(totals[r.key]), 2) }));
  return { ok: true, crew, group: build.group, area, ticks: build.ticks, build, item: p.item, cost: p.cost, sell: p.sell, margin: p.margin, materials: p.materials, labour: p.labour,
    costPerM2: p.cost / area, sellPerM2: p.sell / area, concM3: build.qty.concM3 };
}

/** How the two figures compare: first principles against past jobs, as a fraction (0.12 = 12% above). */
export function fpAgainstHistory(fp, at) {
  if (!fp || !fp.ok || !at || !at.ok || !(at.sellPerM2 > 0)) return null;
  return fp.sellPerM2 / at.sellPerM2 - 1;
}
