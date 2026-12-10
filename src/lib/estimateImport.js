/**
 * Bridge from the Estimates (Element Takeoff Engine) tool into a Quotes
 * project. Pure functions only — no React, no DOM — so this can be
 * Node-tested the same way lib/costing.js is (see scripts/verify.mjs).
 *
 * The Estimates tool and the Quotes catalog are two independently-authored
 * schemas that were never designed to line up 1:1: Estimates computes
 * generic quantities (a bar diameter + length, a concrete grade + volume,
 * an area of formwork) while the Quotes catalog prices specific named
 * Gradcon SKUs. Where the mapping is unambiguous we prefill the quantity;
 * everywhere it isn't (multiple products could apply, or nothing in the
 * catalog corresponds at all) we DON'T guess a number into the quote — we
 * add a flag describing exactly what was found so the estimator enters it
 * by hand. Silently prefilling a wrong SKU is worse than leaving it blank.
 */
import { ELEMENT_TYPES, FULL_CATALOG } from "../data/catalog.js";
import { newElementItem, rateKey } from "./costing.js";
import { autoSortItems } from "./elementOrder.js";

/** The SAW CUTS & DOWELS row an Estimates "Drill & epoxy" holes line lands on (exact catalog name; verify.mjs checks it exists). */
export const CHEMSET_HOLE_PRODUCT = "ChemSet hole only — drill, clean & inject REO 502 for a bar priced elsewhere, up to N20 × 200 embed (allowance)";

export const ESTIMATE_EXPORT_KEY = "gradcon-estimate-export";

/**
 * Estimates "category" (the def.label shown on every takeoff line, e.g.
 * "Bored Pier") -> Quotes ELEMENT_TYPES id, or null where there's no
 * reasonable equivalent in the Quotes catalog. Deliberately conservative:
 * a wrong element-type match buries a line under the wrong cost category,
 * which is worse than not creating it and flagging the raw numbers instead.
 */
export const ESTIMATE_TYPE_MAP = {
  "Bulk Excavation": "excavation_bulk",
  "Footing Excavation (standalone)": "excavation_trench",
  "Slab Trim / Cut-to-fall": "excavation_bulk",
  "Backfill": "backfill_compaction",
  "Strip Footing": "strip_footings",
  "Pad Footing": "pile_caps_pad",
  "Stump Footing Pad": "stump_footings",
  "Bored Pier": "piles_bored",
  // Estimates' generic "Piles" type (driven/screw/CFA, same circular
  // calculator as Bored Pier) lands on the same Quotes bored-pile element —
  // it's the only piling element Quotes prices by schedule, and Screw Piles
  // is a subcontract line rather than a takeoff target.
  "Piles": "piles_bored",
  "Pile Cap": "pile_caps_pad",
  "Ground Beam": "internal_beam",
  "Capping Beam": "capping_beam",
  "Anchor Block": "anchor_block_strut",
  "Column Base Plate / Grout Pad": "column_base_plate",
  "Raft Slab": "raft_foundation",
  "Waffle Slab": "slab_on_ground",
  "Industrial Slab": "slab_on_ground",
  "Slab on Ground": "slab_on_ground",
  "Basement Slab": "basement_slab",
  "Lift Pit / Shaft": "manhole_pit",
  "Suspended Slab": "suspended_slab",
  "Suspended Beam": "suspended_beam",
  "Column": "rc_columns",
  "Concrete Wall / Core": "core_shear_wall",
  "Retaining Wall": "retaining_wall",
  // 26 Nov 2026: a shotcrete wall crossed as "a type this bridge doesn't know
  // about yet", so none of its lines (shotcrete, mesh, dowels, the wall-face
  // blinding and membrane) reached Quotes.
  "Shotcrete Wall": "shotcrete_wall",
  "Concrete Stair": "staircase",
  "Ramp / External Sloped Slab": "ramp",
  "Basement Ramp": "basement_ramp",
  "Hearth / Fireplace Base (slabs + walls + starters)": "hearth_fireplace_base",
  "Plinth / Machine Base (composite)": "plinth_machine_base",
  "Irregular Concrete Assembly (any mix of slabs, walls, starters)": "irregular_concrete_assembly",
  // Roof group (6 Oct 2026): every roof-level element lands in Quotes' ROOF category.
  "RC Roof Slab (propped)": "roof_slab_propped",
  "Cantilevered Roof Slab / Canopy": "roof_slab_cantilevered",
  "Plant Deck / Plant Platform Slab": "plant_deck_slab",
  "Lift Overrun / Motor Room Slab": "lift_overrun_slab",
  "Roof Beam / Band Beam": "roof_beam",
  "Box Gutter (concrete)": "box_gutter",
  "Parapet / Upstand Wall": "parapet_upstand",
  "Roof Plinth / Plant Kerb / Hob": "roof_plinth",
  // Precast / tilt-up (9 Nov 2026): both panel entries land on the Quotes wall panel; the stitch / grout item on its own type.
  "Precast / Tilt-up Panel (supply-and-fix allowance)": "precast_wall_panel",
  "Precast / Tilt-up Panel (measured — total area, mesh, bars, edge forms)": "precast_wall_panel",
  "Precast Stitch / Grout / Embeds": "precast_stitch_grout",
  "Driveway": "driveway_hardstand",
  "Path": "paths_paving",
  "Hardstand": "driveway_hardstand",
  "Equipment Pad": "plinth_machine_base",
  "Kerb / Channel / Spoon Drain": "kerbs_channels",
  // Estimates' standalone screed: the Quotes type is refined from the screed
  // PRODUCT on its register line (screedQuotesTypeId) — this entry is the
  // fallback when no product line is present.
  "Screed (standalone)": "screed_other",
  // 10 Dec 2026 (Boma, on bars missing downstream: "what else could have been left
  // out"): NO takeoff element is left off the quote any more. A type with no
  // Quotes twin lands on the nearest card (NEAREST_TYPE_LABELS — the flag names
  // the card it was put on), and an alteration / allowance item with no priced
  // rows lands on a Custom item card where its lines are flagged for pricing.
  // Before this a Capping Beam, a Basement Slab, a Ground Beam, a Lift Pit and
  // fifteen more types crossed as a flag only — the element, its concrete and
  // every bar on it never reached the quote.
  "Drill & Dowel": "custom_item",
  "Drill &amp; Dowel": "custom_item",
  "Sawcut / Core Drill": "custom_item",
  "Demolition / Breakout": "custom_item",
  "Scabble / Surface Preparation": "custom_item",
  "Make Good / Patch": "custom_item",
  "Concrete Repair": "custom_item",
  "Crack Repair / Sealing": "custom_item",
  "Temporary Shoring": "prelim_temporary_works",
  "Temporary Propping": "prelim_temporary_works",
  "Falsework (allowance)": "prelim_temporary_works",
  "Access / Scaffold (allowance)": "prelim_temporary_works",
  "Crane / Pump Set-up (allowance)": "prelim_cranage",
  "Headwall / Wingwall": "headwall",
  "Culvert / Drainage Structure": "culvert",
  "Thrust Block": "anchor_block_strut",
  "Barrier / Plinth / Kerb Unit": "kerbs_channels",
  "Turntable Slab (vehicle turntable)": "slab_on_ground",
  "Swimming Pool (concrete shell)": "pool_slab",
  "Concrete Planter / Garden Bed": "planter_wall",
  "Water Tank (in-ground)": "manhole_pit",
  "Sump Pit (drainage)": "manhole_pit",
};

/** Estimates types carried on the NEAREST Quotes card rather than a twin — the import says which card. */
export const NEAREST_TYPE_LABELS = new Set([
  "Slab Trim / Cut-to-fall", "Ground Beam", "Lift Pit / Shaft", "Equipment Pad", "Thrust Block", "Barrier / Plinth / Kerb Unit",
  "Turntable Slab (vehicle turntable)", "Swimming Pool (concrete shell)", "Water Tank (in-ground)",
  "Drill & Dowel", "Drill &amp; Dowel", "Sawcut / Core Drill", "Demolition / Breakout", "Scabble / Surface Preparation", "Make Good / Patch",
  "Concrete Repair", "Crack Repair / Sealing", "Temporary Shoring", "Temporary Propping", "Falsework (allowance)", "Access / Scaffold (allowance)",
  "Crane / Pump Set-up (allowance)",
]);
const STEEL_GROUPS = ["Reinforcement", "Connections", "Joints"];

const QUOTES_TYPE_BY_ID = {};
ELEMENT_TYPES.forEach((t) => { QUOTES_TYPE_BY_ID[t.id] = t; });

const CONCRETE_CAT = FULL_CATALOG.find((c) => c.key === "CONCRETE");
const ACCESSORIES_CAT = FULL_CATALOG.find((c) => c.key === "OTHER ACCESSORIES");
const PRECAST_CAT = FULL_CATALOG.find((c) => c.key === "PRECAST / TILT-UP");
const TRENCH_CAT = FULL_CATALOG.find((c) => c.key === "TRENCH MESH");
/** Quotes prices trench mesh per stock LENGTH; Estimates measures it in lineal metres. */
export const TRENCH_STOCK_M = 6;
const SCREEDS_CAT = FULL_CATALOG.find((c) => c.key === "SCREEDS");
const SCREED_LABEL = "Screed (standalone)";

/** A Finishes line whose material names a SCREEDS catalog product (exactly —
 * Estimates' SCREED_TYPES mirror these names) lands on that product. */
function findScreedProduct(name, unit) {
  if (!SCREEDS_CAT) return null;
  return SCREEDS_CAT.products.find((pr) => pr.name === name && pr.unit === unit) || null;
}
/** Which SCREEDS element type a standalone screed becomes in Quotes, from the
 * product on its screed line (first match wins; "unbonded" before "bonded"). */
const SCREED_TYPE_RULES = [
  [/unbonded/i, "screed_unbonded"], [/\bbonded/i, "screed_bonded"], [/floating/i, "screed_floating"],
  [/to falls — wet/i, "screed_falls_wet"], [/to falls — roof/i, "screed_falls_roof"], [/heated/i, "screed_heated"],
  [/anhydrite|calcium sulphate/i, "screed_anhydrite"], [/flowing|pumped liquid/i, "screed_flowing"],
  [/rapid|fast-set/i, "screed_rapid"], [/lightweight|foamed|bead/i, "screed_lightweight"], [/acoustic/i, "screed_acoustic"],
  [/fibre|polymer/i, "screed_fibre_polymer"], [/self-levelling/i, "self_levelling"],
  [/granolithic/i, "topping_granolithic"], [/epoxy|resin/i, "topping_epoxy"],
];
export function screedQuotesTypeId(group) {
  const line = (group || []).find((l) => l.materialGroup === "Finishes" && findScreedProduct(l.material, "m2") && !/mesh|bonding|fibres|rails|joint|curing/i.test(l.material));
  if (!line) return ESTIMATE_TYPE_MAP[SCREED_LABEL];
  const hit = SCREED_TYPE_RULES.find(([re]) => re.test(line.material));
  return hit ? hit[1] : "screed_other";
}
const PROCESSED_BAR_CAT = FULL_CATALOG.find((c) => c.key === "PROCESSED BAR");
const SQUARE_MESH_CAT = FULL_CATALOG.find((c) => c.key === "SQUARE MESH");
const FORMWORK_CAT = FULL_CATALOG.find((c) => c.key === "FORMWORK");

/** Extracts a grade number (e.g. 32 from "N32 concrete") from free text. */
function extractGrade(text) {
  const m = String(text || "").match(/N?(\d{2})\s*(?:mpa|MPA|concrete)?/);
  return m ? m[1] : null;
}

/** Picks the best concrete product for a grade. Prefers the plain "NN mpa"
 * product over Agilia/walls variants when several exist for that grade, but
 * always reports whether the pick was ambiguous so it can be flagged. */
function pickConcreteProduct(grade) {
  if (!CONCRETE_CAT || !grade) return { product: null, ambiguous: false, candidates: [] };
  const candidates = CONCRETE_CAT.products.filter((p) => {
    const g = p.name.match(/^(\d{2})\s*mpa/i);
    return g && g[1] === grade;
  });
  if (candidates.length === 0) return { product: null, ambiguous: false, candidates: [] };
  const plain = candidates.find((p) => /^\d{2}\s*mpa$/i.test(p.name));
  return { product: plain || candidates[0], ambiguous: candidates.length > 1, candidates };
}

function findBarProduct(dia) {
  if (!PROCESSED_BAR_CAT) return null;
  return PROCESSED_BAR_CAT.products.find((p) => p.name === dia) || null;
}

function findMeshProduct(meshType) {
  if (!SQUARE_MESH_CAT) return null;
  return SQUARE_MESH_CAT.products.find((p) => p.name === meshType) || null;
}

function findWallsFormworkProduct() {
  if (!FORMWORK_CAT) return null;
  return FORMWORK_CAT.products.find((p) => p.name === "Walls" && p.unit === "m2") || null;
}

const INSULATION_CAT = FULL_CATALOG.find((c) => c.key === "INSULATION");
function findFormworkProduct(name, unit) {
  if (!FORMWORK_CAT) return null;
  const p = FORMWORK_CAT.products.find((pr) => pr.name === name && pr.unit === unit);
  return p ? { name: p.name, unit: p.unit } : null;
}
function findInsulationProduct(name, unit) {
  if (!INSULATION_CAT) return null;
  const p = INSULATION_CAT.products.find((pr) => pr.name === name && pr.unit === unit);
  return p ? { name: p.name, unit: p.unit } : null;
}
// The Estimates formwork-system choice travels on every formwork line's spec
// (e.g. "150mm edge · Bondek (permanent metal deck)") — where that names a
// specific priced FORMWORK product, land the area straight on it.
const FORMWORK_SYSTEM_PRODUCTS = [
  [/bondek/i, "Bondek"],
  [/kingflor/i, "KingFlor"],
  [/oregon/i, "Oregon boards"],
  [/walls curved|curved wall/i, "Walls Curved"],
];
// A beam / fold side is an EDGE priced by its depth (22 Oct 2026, the "Beam/fold
// sides" products are retired): up to 400 mm deep by the lineal metre on the
// ground-slab Edgeform row (the m² face ÷ the depth = the metres), over 400 mm
// by the m² on "Edgeform >400mm deep". The depth is read off the line's text
// ("… 450 mm deep", "D=350"); a face with no depth stated goes to the m² row.
const FOLD_RE = /beam \/ fold|beam\/fold|fold sides|beam side/i;
export const EDGE_DEPTH_SPLIT_MM = 400;
export function edgeDepthMm(text) {
  const m = /(\d{2,4})\s*(?:mm)?\s*(?:deep|depth|d\b)/i.exec(String(text || "")) || /\bD\s*=?\s*(\d{2,4})/.exec(String(text || ""));
  const d = m ? Number(m[1]) : 0;
  return d > 0 ? d : null;
}
export function edgeProductForDepth(depthMm) {
  if (depthMm != null && depthMm <= EDGE_DEPTH_SPLIT_MM) return { name: "Edgeform", unit: "m", perMetre: true };
  return { name: "Edgeform >400mm deep", unit: "m2", perMetre: false };
}
// An Estimates line formed by FACE SIZE (formworkLines in estimates-app.html,
// 22 Oct 2026): every face under 400 mm arrives by the lineal metre (unit "m",
// `faceMm`, `m2Equiv`) and lands on the ground-slab "Edgeform" (m) row; a
// footing side, beam side, slab edge or step face of 400 mm or more arrives in
// m² with its `faceMm` and lands on "Edgeform >400mm deep" (m²) — the edge is
// formed over the material's full depth. Walls, columns, soffits and casings
// keep their own products below.
const EDGE_FACE_RE = /edgeform|trench formwork|side formwork|beam formwork|step-down|footing formwork|footing \+ stem|reveal|rebate/i;
export function isEdgeFaceLine(l) {
  return !!l && l.materialGroup === "Formwork" && EDGE_FACE_RE.test(`${l.material || ""} ${l.spec || ""}`) && !/wall formwork|column formwork|soffit|casing/i.test(String(l.material || ""));
}
function findConventionalFormworkProduct() {
  if (!FORMWORK_CAT) return null;
  return FORMWORK_CAT.products.find((p) => p.name === "Conventional" && p.unit === "m2") || null;
}

/**
 * Groups an Estimates export's flat line array by elementId, resolves each
 * group against the Quotes catalog, and returns a blank-quote-shaped
 * project plus a flat list of human-readable flags for anything that
 * couldn't be confidently prefilled.
 *
 * `estimateExport` shape: { project: {name,jobNumber,client,revision},
 * lines: [{elementId, element, category, materialGroup, material, spec,
 * unit, finalQty, ...}, ...] } — i.e. exactly what the Estimates tool's own
 * allLines() produces, plus its PROJECT metadata.
 */
/**
 * Element names normalised for matching a Quotes card against the Estimates
 * elements behind it: case, punctuation, instance numbers ("Strip Footing
 * 1"), the "(x3 combined)" suffix the merge adds, and a trailing plural all
 * drop out, so "Strip Footing 2", "Strip Footings" and "Strip Footings (x2
 * combined)" all reduce to the same key.
 */
export function normalizeElementName(name) {
  return String(name || "")
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")     // "(x2 combined)"
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b\d+\b/g, " ")       // instance numbers
    .trim()
    .replace(/s\b/g, "")            // footings -> footing
    .replace(/\s+/g, "");
}

/**
 * The measured length/area behind a Quotes element, summed across EVERY
 * Estimates element whose name matches it — so a single "Strip Footings"
 * card picks up all the strip footing instances on the takeoff and divides
 * by their combined length. Either name may contain the other (a Quotes
 * card called "Ground Floor - Slab on Ground" still matches the takeoff's
 * "Slab on Ground 1"), which is what lets renamed cards keep matching.
 */
export function geometryForLabel(label, estimateGeometry) {
  const want = normalizeElementName(label);
  if (!want || !Array.isArray(estimateGeometry)) return null;
  const hits = estimateGeometry.filter((g) => {
    const have = normalizeElementName(g.name);
    return have && (have === want || have.includes(want) || want.includes(have));
  });
  if (hits.length === 0) return null;
  const sum = (k) => Math.round(hits.reduce((s, g) => s + (Number(g[k]) || 0), 0) * 100) / 100;
  return { countNo: sum("countNo"), runM: sum("runM"), areaM2: sum("areaM2"), matched: hits.map((h) => h.name) };
}

export function buildImportFromEstimate(estimateExport, opts = {}) {
  const project = estimateExport?.project || {};
  // Only actually-used rows — a line with no quantity yet (an element added to the
  // Workspace but not filled in) shouldn't create a flag or a phantom quantity.
  const lines = (Array.isArray(estimateExport?.lines) ? estimateExport.lines : [])
    .filter((l) => (Number(l.finalQty) || 0) > 0);
  // The Estimates "Project Geometry" table, keyed by elementId:
  // {runM, areaM2} per element. Absent in exports published before that
  // table existed — those elements simply carry no benchmark divisors.
  const elementGeometry = estimateExport?.elementGeometry || {};

  const flags = [];
  const items = [];

  const byElement = new Map();
  lines.forEach((l) => {
    if (!byElement.has(l.elementId)) byElement.set(l.elementId, []);
    byElement.get(l.elementId).push(l);
  });

  byElement.forEach((group, elementId) => {
    const first = group[0];
    const estimateLabel = first.category; // e.g. "Bored Pier"
    const elementLabel = first.element; // e.g. "Bored Pier 1"
    let typeId = Object.prototype.hasOwnProperty.call(ESTIMATE_TYPE_MAP, estimateLabel)
      ? ESTIMATE_TYPE_MAP[estimateLabel]
      : undefined;
    if (estimateLabel === SCREED_LABEL) typeId = screedQuotesTypeId(group);

    if (typeId === undefined) {
      flags.push(
        `${elementLabel}: "${estimateLabel}" is a type this bridge doesn't know about yet — ` +
        `add it to ESTIMATE_TYPE_MAP in lib/estimateImport.js, or add the element manually in Quotes.`
      );
      return;
    }
    if (typeId === null) {
      const totals = summarizeGroup(group);
      flags.push(
        `${elementLabel} (${estimateLabel}): no matching Quotes element type — add it manually. ` +
        `Totals from the estimate: ${totals}`
      );
      return;
    }

    const type = QUOTES_TYPE_BY_ID[typeId];
    if (!type) {
      flags.push(`${elementLabel}: mapped to unknown Quotes type id "${typeId}" — check ESTIMATE_TYPE_MAP.`);
      return;
    }

    const item = newElementItem(type);
    item.label = elementLabel;
    if (NEAREST_TYPE_LABELS.has(estimateLabel)) flags.push(`${elementLabel}: Quotes has no "${String(estimateLabel).replace(/&amp;/g, "&")}" card of its own, so it is carried on a "${type.name}" card — every line of it is on that card or flagged below.`);
    // Measured geometry from the takeoff's Project Geometry table — the
    // divisors behind this element's $/lm and $/m² benchmark rates.
    const geom = elementGeometry[elementId] || {};
    if (Number(geom.countNo) > 0) item.measureNo = Number(geom.countNo);
    if (Number(geom.runM) > 0) item.measureLm = Number(geom.runM);
    if (Number(geom.areaM2) > 0) item.measureM2 = Number(geom.areaM2);
    // Marks this card as owned by the Estimates bridge: a re-publish replaces
    // fromEstimate items wholesale but leaves the estimator's manually added
    // cards on the same project untouched (see the merge in App.jsx).
    item.fromEstimate = true;
    // The card's SOURCE: which takeoff elements it was built from. A re-publish matches the card by this
    // (lib/estimateReconcile.js), never by its name or its place, and each element's own contribution is kept.
    item.source = { kind: "estimate", typeId, elements: [{ id: String(elementId), name: elementLabel }] };

    // `handled` tracks exactly which lines ended up EITHER mapped into
    // item.qtys OR explicitly flagged, so the final sweep below can catch
    // anything neither happened to (e.g. ligature bars, recorded as a bare
    // count with no length line — earlier versions of this bridge dropped
    // those silently because they don't fit the "aggregate by length"
    // pattern every other bar line does). Nothing is allowed to fall
    // through without either a number in the quote or a flag about it.
    const handled = new Set();
    const flag = (l, msg) => { handled.add(l); flags.push(msg); };
    const map = (l, key, qty) => { handled.add(l); item.qtys[key] = (Number(item.qtys[key]) || 0) + qty; };

    // --- Blinding concrete: the Estimates Base/Blinding m³ lines (under a
    // slab, a footing, each raft beam — 22 Oct 2026) land on the CONCRETE
    // "Blinding concrete" row, whose m³ the crew sheet's Blinding row takes.
    // Sand, crushed rock and compacted base material are not concrete and stay
    // flagged below for a manual pick.
    const blindingProduct = CONCRETE_CAT && CONCRETE_CAT.products.find((p) => /^blinding concrete$/i.test(p.name) && p.unit === "m3");
    group.filter((l) => l.materialGroup === "Base/Blinding" && (l.unit === "m³" || l.unit === "m3") && /blinding concrete|mud slab|lean-mix/i.test(l.material || "")).forEach((l) => {
      if (blindingProduct) map(l, rateKey("CONCRETE", blindingProduct.name, blindingProduct.unit), Number(l.finalQty) || 0);
      else flag(l, `${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(2)} m³ of blinding concrete — the CONCRETE "Blinding concrete" row is missing from the catalog, add it manually.`);
    });

    // --- A shotcrete wall is priced on the ALL-IN rate, per m² of wall FACE (29 Nov 2026): its sprayed concrete line
    // lands on CONCRETE "Shotcrete wall — all-in rate" as the face area (the line's own `faceM2`, else the element's
    // published area) and its m³ is NOT priced again on a grade row — the rate covers the mix, the rebound, the
    // shotcrete pump & compressor and the labour. The rate also allows for the wall's reinforcement SUBJECT TO
    // CONFIRMATION, so the measured mesh / bar rows still come across and the flag says they may be bought twice;
    // nothing is removed here. With no face area anywhere the line falls through to the grade rows, as before.
    if (typeId === "shotcrete_wall") {
      const allIn = CONCRETE_CAT && CONCRETE_CAT.products.find((p) => p.allIn === "shotcrete");
      const shotLines = group.filter((l) => l.materialGroup === "Concrete" && (l.unit === "m³" || l.unit === "m3") && /shotcrete/i.test(l.material || ""));
      let geomLeft = Number(geom.areaM2) || 0;
      let faceTotal = 0, mixTotal = 0;
      if (allIn) shotLines.forEach((l) => {
        let face = Number(l.faceM2) || 0;
        if (!(face > 0) && geomLeft > 0) { face = geomLeft; geomLeft = 0; } // a takeoff published before the line carried its face
        if (!(face > 0)) return;
        map(l, rateKey("CONCRETE", allIn.name, allIn.unit), Math.round(face * 100) / 100);
        faceTotal += face; mixTotal += Number(l.finalQty) || 0;
      });
      if (faceTotal > 0) {
        const steel = group.some((l) => l.materialGroup === "Reinforcement");
        flags.push(
          `${elementLabel}: ${faceTotal.toFixed(2)} m² of wall face priced on the ALL-IN shotcrete rate (CONCRETE "${allIn.name}") — it covers the ` +
          `${mixTotal.toFixed(2)} m³ of shotcrete mix (not priced again), the rebound, the shotcrete pump & air compressor and the labour.` +
          (steel ? ` The rate also allows for the wall's mesh and fixing SUBJECT TO CONFIRMATION: the mesh / bar rows came across as measured — delete what the rate covers once that is confirmed, or the wall buys it twice.` : "")
        );
      }
    }
    // --- Pumping stated on the takeoff (a shotcrete wall's own concrete and its blinding to the pile faces, 29 Nov 2026): an
    // Allowances m³ line named after the CONCRETE PUMPING "Pumped volume" row lands on it. Pump HIRE is not added: the blinding to the
    // pile faces is SPRAYED with the wall's own shotcrete pump & air compressor (Boma, 29 Nov 2026: "more like sprayed as the main
    // shotcrete concrete"), so both volumes ride on the one rig the all-in rate allows for.
    const pumpedProduct = (FULL_CATALOG.find((c) => c.key === "CONCRETE PUMPING") || { products: [] }).products.find((p) => p.name === "Pumped volume" && p.unit === "m3");
    group.filter((l) => l.materialGroup === "Allowances" && (l.unit === "m³" || l.unit === "m3") && (l.material || "") === "Pumped volume").forEach((l) => {
      if (!pumpedProduct) { flag(l, `${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(2)} m³ of pumped concrete (${l.spec || "pumping"}) — the CONCRETE PUMPING "Pumped volume" row is missing from the catalog, add it manually.`); return; }
      map(l, rateKey("CONCRETE PUMPING", pumpedProduct.name, pumpedProduct.unit), Math.round((Number(l.finalQty) || 0) * 100) / 100);
      const shot = /shotcrete wall concrete/i.test(l.spec || "");
      const sprayedBlinding = /faces of the piles/i.test(l.spec || "");
      flags.push(`${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(2)} m³ on CONCRETE PUMPING "Pumped volume" (${l.spec || "pumping"}) — the per-m³ charge only. ` +
        (shot ? `The shotcrete pump & air compressor themselves are in the all-in rate, so no pump HIRE hours were added.`
          : sprayedBlinding ? `Sprayed with the wall's own shotcrete pump & air compressor, which the all-in rate allows for, so no separate pump HIRE hours were added.`
          : `No pump HIRE hours were added: add the pump on that band if a separate pump places it.`));
    });

    // --- Concrete: group by grade, aggregate m³ ---
    const concreteLines = group.filter((l) => l.materialGroup === "Concrete" && (l.unit === "m³" || l.unit === "m3") && !handled.has(l));
    const concreteByGrade = {};
    concreteLines.forEach((l) => {
      const grade = extractGrade(l.material) || extractGrade(l.spec) || "?";
      (concreteByGrade[grade] = concreteByGrade[grade] || []).push(l);
    });
    Object.entries(concreteByGrade).forEach(([grade, lines]) => {
      const qty = lines.reduce((s, l) => s + (Number(l.finalQty) || 0), 0);
      if (grade === "?") {
        lines.forEach((l) => flag(l, `${elementLabel}: ${qty.toFixed(2)} m³ of concrete with no readable grade — set manually.`));
        return;
      }
      const { product, ambiguous, candidates } = pickConcreteProduct(grade);
      if (!product) {
        lines.forEach((l) => flag(l, `${elementLabel}: ${qty.toFixed(2)} m³ of N${grade} concrete — no catalog product for that grade, add manually.`));
        return;
      }
      lines.forEach((l) => map(l, rateKey("CONCRETE", product.name, product.unit), Number(l.finalQty) || 0));
      if (ambiguous) {
        flags.push(
          `${elementLabel}: ${qty.toFixed(2)} m³ of N${grade} concrete prefilled against "${product.name}" — ` +
          `${candidates.length} matching products exist (${candidates.map((c) => c.name).join(", ")}), verify the right mix was picked.`
        );
      }
    });

    // --- Reinforcement / Connections / Joints bars: group by diameter, aggregate length (m) ---
    const barLines = group.filter((l) => ["Reinforcement", "Connections", "Joints"].includes(l.materialGroup) && l.unit === "m");
    const barsByDia = {};
    barLines.forEach((l) => { (barsByDia[l.material] = barsByDia[l.material] || []).push(l); });
    Object.entries(barsByDia).forEach(([dia, lines]) => {
      const len = lines.reduce((s, l) => s + (Number(l.finalQty) || 0), 0);
      const product = findBarProduct(dia);
      if (!product) {
        lines.forEach((l) => flag(l, `${elementLabel}: ${len.toFixed(1)} m of ${dia} reinforcement — no matching Processed Bar product, add manually.`));
        return;
      }
      lines.forEach((l) => map(l, rateKey("PROCESSED BAR", product.name, product.unit), Number(l.finalQty) || 0));
    });

    // --- Steel counted in PIECES (ligatures, stirrups, ties, an Additional row in no.) or weighed in kg is still that
    // bar size's steel: it lands on PROCESSED BAR as the metres that weigh the same, so the tonnage and the price are
    // the takeoff's own (10 Dec 2026 — these lines crossed as "no catalog line", and a column's ligatures were never
    // priced). A bare count with no length and no weight is left for the sweep below to flag.
    group.filter((l) => STEEL_GROUPS.includes(l.materialGroup) && (l.unit === "no." || l.unit === "kg") && !handled.has(l)).forEach((l) => {
      const product = findBarProduct(l.material);
      if (!product) return;
      const kgm = Number(product.unitWeight) || 0;
      const kg = l.unit === "kg" ? Number(l.finalQty) || 0 : Number(l.weightKg) || 0;
      const metres = Number(l.lengthM) > 0 ? Number(l.lengthM) : (kgm > 0 && kg > 0 ? kg / kgm : 0);
      if (!(metres > 0)) return;
      map(l, rateKey("PROCESSED BAR", product.name, product.unit), Math.round(metres * 100) / 100);
      flags.push(`${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(l.unit === "kg" ? 1 : 0)} ${l.unit} of ${l.material} (${l.spec || "steel"}) priced on PROCESSED BAR ${product.name} as ${metres.toFixed(1)} m${kg > 0 ? ` — ${kg.toFixed(1)} kg` : ""}.`);
    });

    // --- Square Mesh: Quotes takes m² of coverage directly (it works out the
    // sheet count itself — see areaBasis in data/catalog.js), so any
    // Reinforcement line in m² whose material is a real SL/RL mesh code
    // maps straight across. The one exception is trench mesh: Estimates
    // reuses the same SL/RL codes there for its own mass estimate, but a
    // Quotes Trench Mesh product is a completely different, bar-count-coded
    // SKU ("4 Bar-L12TM") — an SL/RL code there does NOT identify a real
    // Square Mesh sheet, so it's flagged instead of mapped.
    // --- Trench mesh by its catalog NAME (26 Oct 2026): an L-series product
    // ("4 Bar-L12TM") measured in lineal metres — a footing's trench layer, a
    // pad's strips, a joint or step-down dowel laid as trench mesh — is the
    // same SKU in Quotes' TRENCH MESH catalog, priced per 6 m stock length:
    // lm ÷ 6, whole lengths. Only an SL/RL sheet code on a trench line stays
    // flagged (next block) — that code is not a Trench Mesh product.
    group.filter((l) => ["Reinforcement", "Connections", "Joints"].includes(l.materialGroup) && (l.unit === "lm" || l.unit === "m") && !handled.has(l) && TRENCH_CAT && TRENCH_CAT.products.some((p) => p.name === l.material)).forEach((l) => {
      const product = TRENCH_CAT.products.find((p) => p.name === l.material);
      // the Quotes row takes METRES and buys the whole 6 m lengths itself (24 Nov 2026) — marked so on the element
      const tmKey = rateKey("TRENCH MESH", product.name, product.unit);
      map(l, tmKey, Math.round((Number(l.finalQty) || 0) * 100) / 100);
      item.qtys[tmKey] = Math.round(item.qtys[tmKey] * 100) / 100;
      item.qtyBasis = { ...(item.qtyBasis || {}), [tmKey]: "m" };
    });
    group.filter((l) => l.materialGroup === "Reinforcement" && l.spec === "Trench mesh" && !handled.has(l)).forEach((l) => {
      flag(l,
        `${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(2)} m² of ${l.material} trench mesh — Quotes' Trench Mesh ` +
        `catalog is priced by bar-count/length code (e.g. "4 Bar-L12TM"), not by SL/RL sheet type — pick the right product manually.`
      );
    });
    // (a Joints / Connections m² mesh line — sheet-mesh dowel pieces, 26 Oct 2026 — is the same product)
    group.filter((l) =>
      ["Reinforcement", "Connections", "Joints"].includes(l.materialGroup) && (l.unit === "m²" || l.unit === "m2") && !handled.has(l)
    ).forEach((l) => {
      const product = findMeshProduct(l.material);
      if (!product) return; // not a mesh line at all (e.g. a bar-based reo area) — the sweep below flags it
      map(l, rateKey("SQUARE MESH", product.name, product.unit), Number(l.finalQty) || 0);
    });

    // --- Formwork: wall lines map to "Walls"; every other m² formwork line (footings,
    // slabs, beams, stairs, shotcrete, retaining walls, etc. — Estimates always produces
    // formwork in m²) maps to the catalog's generic "Conventional" line, so a quantity
    // always crosses into the quote instead of being left for manual entry. A flag still
    // calls out the non-wall ones so the estimator can swap to Bondek/Edgeform/curved/etc.
    // if a different system actually applies to that line.
    const formworkLines = group.filter((l) => l.materialGroup === "Formwork");
    let wallFormworkArea = 0;
    const wallFormworkLines = [];
    let otherFormworkArea = 0;
    const otherFormworkLines = [];
    formworkLines.forEach((l) => {
      const text = `${l.spec || ""} ${l.material || ""}`;
      const isM2 = l.unit === "m²" || l.unit === "m2";
      const isLm = l.unit === "m" || l.unit === "lm";
      // Formed by face size: a face under 400 mm comes by the metre -> "Edgeform" (m);
      // an edge-type face of 400 mm or more comes in m² -> "Edgeform >400mm deep".
      if (isLm && (l.faceMm != null || /lineal metres|edge|reveal|step-down face/i.test(text))) {
        const product = findFormworkProduct("Edgeform", "m");
        if (product) { map(l, rateKey("FORMWORK", product.name, product.unit), Number(l.finalQty) || 0); return; }
      }
      if (isM2 && Number(l.faceMm) >= EDGE_DEPTH_SPLIT_MM && isEdgeFaceLine(l)) {
        const product = findFormworkProduct("Edgeform >400mm deep", "m2");
        if (product) { map(l, rateKey("FORMWORK", product.name, product.unit), Number(l.finalQty) || 0); return; }
      }
      // A beam / fold side: the depth rows (lineal metres up to 400 mm, m² over).
      if (isM2 && FOLD_RE.test(text)) {
        const depth = edgeDepthMm(text);
        const pick = edgeProductForDepth(depth);
        const product = findFormworkProduct(pick.name, pick.unit);
        if (product) {
          const area = Number(l.finalQty) || 0;
          const qty = pick.perMetre ? area / (depth / 1000) : area;
          map(l, rateKey("FORMWORK", product.name, product.unit), Math.round(qty * 100) / 100);
          if (depth == null) flag(l, `${elementLabel}: ${area.toFixed(2)} m² of beam / fold side formwork with no depth stated — priced on "Edgeform — over 400 mm deep" (m²); move it to the up-to-400 mm row (lineal metres) if the beam is shallower.`);
          return;
        }
      }
      // Named system on the line -> the exact priced FORMWORK product.
      if (isM2) {
        const sys = FORMWORK_SYSTEM_PRODUCTS.find(([re]) => re.test(text));
        if (sys) {
          const product = findFormworkProduct(sys[1], "m2");
          if (product) { map(l, rateKey("FORMWORK", product.name, product.unit), Number(l.finalQty) || 0); return; }
        }
      }
      const isWall = /wall/i.test(l.spec || "") || /wall/i.test(l.material || "");
      if (!isM2) {
        flag(l,
          `${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(2)} ${l.unit} of formwork (${l.material || l.spec}) — ` +
          `no confident catalog match, pick the right formwork system manually.`
        );
        return;
      }
      if (isWall) { wallFormworkArea += Number(l.finalQty) || 0; wallFormworkLines.push(l); }
      else { otherFormworkArea += Number(l.finalQty) || 0; otherFormworkLines.push(l); }
    });
    if (wallFormworkArea > 0) {
      const product = findWallsFormworkProduct();
      if (product) {
        wallFormworkLines.forEach((l) => map(l, rateKey("FORMWORK", product.name, product.unit), Number(l.finalQty) || 0));
      } else {
        wallFormworkLines.forEach((l) => flag(l, `${elementLabel}: ${wallFormworkArea.toFixed(2)} m² of wall formwork — Walls product missing from catalog, add manually.`));
      }
    }
    if (otherFormworkArea > 0) {
      const product = findConventionalFormworkProduct();
      if (product) {
        otherFormworkLines.forEach((l) => {
          map(l, rateKey("FORMWORK", product.name, product.unit), Number(l.finalQty) || 0);
          flag(l,
            `${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(2)} m² of formwork (${l.material || l.spec}) prefilled against ` +
            `"Conventional" — switch to a different Formwork product if a different system applies.`
          );
        });
      } else {
        otherFormworkLines.forEach((l) => flag(l, `${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(2)} m² of formwork (${l.material || l.spec}) — no confident catalog match, pick the right formwork system manually.`));
      }
    }

    // --- Insulation: Estimates emits the Quotes catalog product names
    // verbatim (see INSULATION_TYPES in the Estimates app), so an exact
    // name+unit match lands the quantity straight on the priced product. ---
    group.filter((l) => l.materialGroup === "Insulation").forEach((l) => {
      const unit = (l.unit === "m²" || l.unit === "m2") ? "m2" : l.unit;
      const product = findInsulationProduct(l.material, unit);
      if (product) { map(l, rateKey("INSULATION", product.name, product.unit), Number(l.finalQty) || 0); return; }
      flag(l, `${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(2)} ${l.unit} of insulation (${l.material}) — no matching Insulation catalog product, add manually.`);
    });

    // --- Vapour barrier: Estimates' Base/Blinding membrane lines (m², laps
    // included in finalQty) land on the dedicated OTHER ACCESSORIES "Vapour
    // barrier" product — distinct from Insulation. ---
    group.filter((l) => (l.materialGroup === "Base/Blinding" || l.materialGroup === "Vapour Barrier") && /vapour|membrane/i.test(l.material || "") && (l.unit === "m²" || l.unit === "m2")).forEach((l) => {
      // A membrane NAMED after its own OTHER ACCESSORIES row (the Voltex
      // waterproofing sheets, 26 Nov 2026) lands on that row; every other
      // vapour barrier on the one "Vapour barrier" product.
      const named = ACCESSORIES_CAT && ACCESSORIES_CAT.products.find((p) => p.name === l.material && p.unit === "m2");
      map(l, rateKey("OTHER ACCESSORIES", named ? named.name : "Vapour barrier", "m2"), Number(l.finalQty) || 0);
    });

    // --- Drilled & epoxied starters: an Estimates starter run fixed "Drill &
    // epoxy into existing" emits the bar metres (mapped with the bars above,
    // to PROCESSED BAR) AND a "Drill & epoxy" Connections line counting the
    // holes. The holes land on the SAW CUTS & DOWELS hole-only allowance —
    // drill, clean, inject REO 502 — so the detail "N16 STARTER BARS @ 400
    // CTS, COG 300, DRILL & RAMSET CHEMSET REO 502, 150 EMBEDMENT" prices
    // bar + hole, never bar alone (6 Oct 2026). ---
    group.filter((l) => l.materialGroup === "Connections" && /^drill & epoxy$/i.test(l.material || "") && l.unit === "no.").forEach((l) => {
      map(l, rateKey("SAW CUTS & DOWELS", CHEMSET_HOLE_PRODUCT, "each"), Number(l.finalQty) || 0);
    });

    // --- Precast erection items (9 Nov 2026): the Estimates panel's lifting
    // inserts (Connections), props / braces (Temporary Works) and grout bags
    // (Joints) are counted lines NAMED after the PRECAST / TILT-UP catalog rows
    // — each lands on its row by exact name. Anything else in those groups
    // keeps its own path (drill & epoxy above, the sweep below). ---
    group.filter((l) => ["Connections", "Temporary Works", "Joints"].includes(l.materialGroup) && !handled.has(l) && (l.unit === "no." || l.unit === "each")).forEach((l) => {
      const product = PRECAST_CAT && PRECAST_CAT.products.find((pr) => pr.name === l.material && pr.unit === "each");
      if (product) map(l, rateKey("PRECAST / TILT-UP", product.name, "each"), Number(l.finalQty) || 0);
    });

    // --- The dig (Grady, 12 Nov 2026: "add bulk excavation in the quotes and
    // estimation levels"): an Excavation line dug by Gradcon's own plant —
    // bulk / trench / rock excavation, a slab trim — lands on the element's
    // OTHER ALLOWANCES "Excavation" row (a quantity only: it drives the
    // excavator and crew days on the crew sheet), and the bulked spoil
    // carted away lands on "Soil removal" (priced per m³). A drilled or
    // bored pier's spoil is the piling rig's — it and its disposal stay
    // flagged, as does backfill, which Quotes has no row for. Before this
    // every dig crossed as a flag and the estimator retyped the m³. ---
    {
      const excLines = group.filter((l) => l.materialGroup === "Excavation" && (l.unit === "m³" || l.unit === "m3") && !handled.has(l));
      const isDig = (l) => /excavation|slab trim|cut-to-fall/i.test(l.material || "") && !/backfill/i.test(l.material || "");
      const digs = excLines.filter(isDig);
      if (digs.length) {
        const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
        digs.forEach((l) => {
          map(l, rateKey("OTHER ALLOWANCES", "Excavation", "m3"), r2(l.finalQty));
          if (/rock/i.test(l.material || "")) flags.push(`${elementLabel}: ${r2(l.finalQty).toFixed(2)} m³ of the dig is ROCK — it is counted on the Excavation row with the rest; allow the breaking / ripping on the crew sheet or as an allowance.`);
        });
        excLines.filter((l) => /spoil disposal/i.test(l.material || "")).forEach((l) => map(l, rateKey("OTHER ALLOWANCES", "Soil removal", "m3"), r2(l.finalQty)));
      }
    }

    // --- Finishes (the standalone screed): every line named after a SCREEDS
    // catalog product lands on it — the screed itself by the m², the bonding
    // coat, galvanised mesh, fibres (kg), rails and joints (m), curing. An
    // SL sheet mesh in the screed is a Reinforcement line and took the mesh
    // path above. Anything else under Finishes is flagged by the sweep. ---
    group.filter((l) => l.materialGroup === "Finishes").forEach((l) => {
      const unit = (l.unit === "m²" || l.unit === "m2") ? "m2" : l.unit;
      const product = findScreedProduct(l.material, unit);
      if (product) map(l, rateKey("SCREEDS", product.name, product.unit), Number(l.finalQty) || 0);
    });

    // --- Sweep: anything not yet mapped or flagged gets one now, so nothing
    // is ever silently lost. A "— mass" line is a pure informational
    // duplicate of its non-mass sibling line ONLY when both describe the
    // exact same bars under matching spec text (true for e.g. "Vertical
    // cage bars" / "Vertical cage bars — mass") — there it's silently
    // dropped once its sibling is mapped or flagged. Some element
    // calculators don't keep the two specs aligned (ligatures are recorded
    // as "Circular ligatures (...)" / "Circular ligatures — mass", which
    // don't share a prefix), so this pairing can't always be recognised —
    // in that case both lines get their own flag rather than either being
    // silently combined or dropped. Slightly redundant is an acceptable
    // outcome here; losing a real quantity silently is not.
    const specOf = (l) => (l.spec || "").replace(/ — mass$/, "");
    const massSiblingOf = (l) => group.find((o) => o.spec === `${specOf(l)} — mass` && o !== l);
    group.forEach((l) => {
      if (handled.has(l)) return;
      const isMass = / — mass$/.test(l.spec || "");
      if (isMass) {
        const sibling = group.find((o) => specOf(o) === specOf(l) && o.spec !== l.spec);
        if (sibling && handled.has(sibling)) { handled.add(l); return; } // redundant with mapped/flagged data
        flag(l, `${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(2)} ${l.unit} of ${l.materialGroup} (${l.material} — ${specOf(l)}) — Quotes has no catalog line for this, cost it via labour/other allowances manually.`);
        return;
      }
      const sibling = massSiblingOf(l);
      if (sibling && !handled.has(sibling)) return; // let the mass sibling (more informative) carry the flag instead
      flag(l, `${elementLabel}: ${(Number(l.finalQty) || 0).toFixed(2)} ${l.unit} of ${l.materialGroup} (${l.material || l.spec}) — Quotes has no catalog line for this, cost it via labour/other allowances manually.`);
    });

    item.source.elements[0].qtys = { ...item.qtys };
    ["measureNo", "measureLm", "measureM2"].forEach((k) => { if (Number(item[k]) > 0) item.source.elements[0][k] = Number(item[k]); });
    items.push(item);
  });

  // --- Combine same-type elements into ONE Quotes element ---
  // Three ground slabs in the takeoff should land as a single "Ground
  // Bearing Slabs" card with summed quantities, not three near-identical
  // cards — the Quotes catalog is priced per product, so the sums are
  // exactly equivalent, and the quote stays readable. The source element
  // names are kept in the merged label so nothing loses its audit trail.
  const byType = new Map();
  const mergedItems = [];
  items.forEach((item) => {
    const prior = byType.get(item.typeId);
    if (!prior) {
      byType.set(item.typeId, { item, labels: [item.label] });
      mergedItems.push(item);
      return;
    }
    Object.entries(item.qtys).forEach(([key, qty]) => {
      prior.item.qtys[key] = (Number(prior.item.qtys[key]) || 0) + (Number(qty) || 0);
    });
    if (item.qtyBasis) prior.item.qtyBasis = { ...(prior.item.qtyBasis || {}), ...item.qtyBasis }; // metres add up as metres
    // Quantities combine, so their geometry must too: three strip footings
    // merged into one card divide by the three strips' TOTAL length/area.
    ["measureNo", "measureLm", "measureM2"].forEach((k) => {
      if (Number(item[k]) > 0) {
        prior.item[k] = Math.round(((Number(prior.item[k]) || 0) + Number(item[k])) * 100) / 100;
      }
    });
    prior.item.source.elements.push(...item.source.elements);
    prior.labels.push(item.label);
    const typeName = QUOTES_TYPE_BY_ID[item.typeId]?.name || prior.labels[0];
    prior.item.label = `${typeName} (×${prior.labels.length} combined)`;
    prior.item.description = `Combined from Estimates elements: ${prior.labels.join(", ")}.`;
  });

  // What Estimates wrote on each card, kept beside the card's live figures: a later publish moves only what is
  // still Estimates' own, and a figure retyped in Quotes (qty ≠ estQty) is seen and kept (estimateReconcile.js).
  mergedItems.forEach((it) => {
    it.estQtys = { ...it.qtys };
    it.estMeasure = {};
    ["measureNo", "measureLm", "measureM2"].forEach((k) => { if (Number(it[k]) > 0) it.estMeasure[k] = it[k]; });
    it.estLabel = it.label;
    it.estDescription = it.description || "";
  });
  // A NEW import lands in the catalogue's construction order (elementOrder.js) — until 10 Dec 2026 it kept the
  // order the takeoff happened to list its elements in. An existing quote's order is never touched by this.
  const orderedItems = autoSortItems(mergedItems, { quote: null, elementTypes: opts.elementTypes || ELEMENT_TYPES });

  const quote = {
    projectName: project.name ? `${project.name} (from Estimates)` : "Imported from Estimates",
    projectDate: new Date().toISOString().slice(0, 10),
    gfa: undefined,
    overheadPct: 0.08,
    contingencyPct: 0.05,
    items: orderedItems,
    importMeta: {
      jobNumber: project.jobNumber || "",
      client: project.client || "",
      revision: project.revision || "",
      importedAt: new Date().toISOString(),
    },
    importFlags: flags,
    // Every takeoff element's measured geometry WITH its name, kept so the
    // Quotes project can re-match by name later (see geometryForLabel) —
    // after a card is renamed, added by hand, or split.
    estimateGeometry: Object.entries(elementGeometry).map(([id, g]) => ({
      id,
      name: (lines.find((l) => l.elementId === id) || {}).element || "",
      countNo: Number(g.countNo) || 0,
      runM: Number(g.runM) || 0,
      areaM2: Number(g.areaM2) || 0,
    })).filter((g) => g.name && (g.countNo > 0 || g.runM > 0 || g.areaM2 > 0)),
  };

  return { quote, flags };
}

function summarizeGroup(group) {
  const concrete = group.filter((l) => l.materialGroup === "Concrete").reduce((s, l) => s + (Number(l.finalQty) || 0), 0);
  const formwork = group.filter((l) => l.materialGroup === "Formwork").reduce((s, l) => s + (Number(l.finalQty) || 0), 0);
  const reoKg = group
    .filter((l) => ["Reinforcement", "Connections", "Joints"].includes(l.materialGroup) && l.unit === "kg")
    .reduce((s, l) => s + (Number(l.finalQty) || 0), 0);
  const parts = [];
  if (concrete > 0) parts.push(`${concrete.toFixed(2)} m³ concrete`);
  if (formwork > 0) parts.push(`${formwork.toFixed(2)} m² formwork`);
  if (reoKg > 0) parts.push(`${reoKg.toFixed(1)} kg reo`);
  return parts.length ? parts.join(", ") : "(see the Estimates Quantity Register for this element)";
}
