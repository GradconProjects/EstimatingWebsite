/**
 * Gradcon catalog data.
 *
 * Plain data only — no React, no side effects. This file (and lib/costing.js,
 * which consumes it) is deliberately kept importable by plain Node so the
 * costing logic can be unit-tested without a browser (see scripts/verify.mjs).
 *
 * See CLAUDE.md at the project root for the business rules this data
 * encodes before changing anything here.
 */

/* ---------- Resource / labour catalog ---------- */
// Crew-sheet columns, in the order they read on Gradcon's labour sheet:
// the three 3+-person crews first, then plant, pump (hr AND m³ — distinct
// keys, see CLAUDE.md rule 5), crane. `crew: true` marks the minimum-crew
// columns; they count CREW-days (a whole crew booked for a day), so their
// rates are PER CREW: Concrete Crew 3 men, Steel Crew 5 men, General Labour
// 3 men. Plant stays per unit-day; pumping is $10/m³ plus $250/hr.
// The crew units are "crew-day" (not "day") ON PURPOSE: the per-crew rates
// replaced per-person rates saved in existing installs under the old
// name+"day" keys, and the changed unit retires those stale overrides —
// lookupRate falls back to these new catalog defaults (CLAUDE.md rule 6).
// A concrete order under this volume (per element/pour) attracts the
// catalog's "Minimum cartage" automatically — see autoMinimumCartage in
// lib/costing.js. Typed values on the Minimum cartage row always win.
//
// MINIMUM CARTAGE. The poured volume is divided by this minimum load size
// into whole loads and the REMAINDER of that division — a part load — is
// charged $80 for every m³ it falls short of it: 11 m³ is 2 loads + 3 m³,
// so 1 m³ short, $80; 12 m³ divides evenly and costs nothing. This figure
// is BOTH the divisor and the minimum.
//
// It is only the fallback: the live value is the editable "Minimum cartage
// load size" production rate (see PRODUCTION_RATES below), so a supplier
// working to a different minimum is a rate edit, not a code change. The
// $/m³ is editable on the row itself, and typing a quantity on the row
// takes it fully manual for a known delivery split.
export const MIN_CARTAGE_THRESHOLD_M3 = 4;
// Kept as an alias so saved code/tests referring to the old name still read.
export const SMALL_LOAD_THRESHOLD_M3 = MIN_CARTAGE_THRESHOLD_M3;
export const TRUCK_LOAD_M3 = 8;

// Crew columns are priced PER PERSON per day ("man-day" unit — a fresh key
// that retires both the original per-person "day" overrides and the
// crew-era "crew-day" ones). Each crew-sheet ROW chooses its own mode:
// per-crew cells are crew-days costed as cells × that row's men-per-crew ×
// this man-day rate (row's men blank → the column's `men` default below);
// per-person cells are man-days costed directly. Defaults reproduce the
// old crew pricing exactly (3 × $500 = $1,500 concrete crew-day, 5 × $650
// = $3,250 steel crew-day, …).
export const RESOURCE_COLS = [
  { key: "concreter_day", name: "Concrete Crew", unit: "man-day", rate: 500, crew: true, men: 3 },
  { key: "steelfixer_day", name: "Steel Crew", unit: "man-day", rate: 650, crew: true, men: 5 },
  // Formwork crew-days are always entered MANUALLY — the engine never
  // auto-fills this column (propping effort varies too much by system).
  { key: "formwork_day", name: "Formwork Crew", unit: "man-day", rate: 500, crew: true, men: 3 },
  { key: "labourer_day", name: "General Labour Crew", unit: "man-day", rate: 400, crew: true, men: 3 },
  { key: "excavator_day", name: "Excavator", unit: "day", rate: 900 },
  { key: "bobcat_day", name: "Bobcat", unit: "day", rate: 900 },
  { key: "truck_day", name: "Trucks", unit: "day", rate: 900 },
  { key: "pump_hr", name: "Pump", unit: "hr", rate: 250 },
  { key: "pump_m3", name: "Pump", unit: "m³", rate: 10 },
  { key: "crane_day", name: "Crane", unit: "day", rate: 1600 },
];

/* ---------- Production rates ----------
 * Labour-productivity rates (hours per m³ / per tonne) used to suggest
 * — never force — labour hours in an element's Labour/Equipment matrix
 * from quantities already entered in its material rows. Mirrors Rates
 * Library's own concreteLabour.placingHrsPerM3/finishingHrsPerM3 and
 * steel fixingLabourHrsPerT fields (same real-world numbers), kept as
 * Quotes' own separate, independently-editable copy — Quotes has always
 * had its own rates system rather than reading Rates Library's live data,
 * see CLAUDE.md. Suggestions only ever fill a genuinely empty cell; see
 * suggestedLabourPrefill in lib/costing.js.
 */
// Crew-block rules: how much work ONE crew-day (or one plant-day) covers.
// The engine works in whole crews: the transferred quantity is rounded UP to
// a whole unit in the background (0.13 t books a full tonne's crew) and then
// to whole crew-days — the Qty column still DISPLAYS the true quantity.
// All editable in the Rates modal like every other rate.
export const PRODUCTION_RATES = [
  { key: "pour_m3_crewday", name: "Concrete pour — m³ per crew-day", unit: "m³/day", rate: 10 },
  { key: "steel_t_crewday", name: "Rebar fixing — tonnes per crew-day", unit: "t/day", rate: 1 },
  { key: "finish_m2_crewday", name: "Surface finishing — m² per crew-day", unit: "m²/day", rate: 300 },
  { key: "general_m3_crewday", name: "General labour — m³ per crew-day", unit: "m³/day", rate: 60 },
  // Soil removal follows the Excavation line on its own (Grady, 22 Oct 2026:
  // "autofill the soil removal fields realtime"): loose m³ carted = bank m³
  // dug × (1 + bulking) — the same 15% the Estimates takeoff bulks spoil by.
  { key: "soil_bulking_pct", name: "Soil removal — bulking of the dug m³ (%)", unit: "%", rate: 15 },
  // No formwork or excavation blocks: those crew/plant cells are NOT
  // auto-derived (propping effort varies by system, excavator days by ground
  // conditions) — entered manually, always. Their Qty columns still prefill.
  { key: "pump_hrs_pour", name: "Concrete pump — hours per pour", unit: "hrs", rate: 6 },
  // The load size the minimum-cartage split divides by. The poured volume is
  // divided by this into whole loads and the remainder is charged the
  // minimum-cartage rate for every m³ it falls short of it — so this one
  // figure is both the divisor and the minimum. Edit it if a supplier works
  // to a different minimum load.
  { key: "min_cartage_m3", name: "Minimum cartage load size", unit: "m³/load", rate: 4 },
  // ---- Handover prefill bands (lib/handover.js) ----
  // What Grady enters on the crew sheet once estimating is marked complete,
  // fitted to 25 submitted elements (8 Oct 2026). Every figure is a whole
  // man-day the way he types them; each band is editable here like any
  // production rate, and every prefilled cell stays an ordinary typed cell.
  { key: "ho_setup_days", name: "Handover: site setup — man-days per element", unit: "days", rate: 1 },
  { key: "ho_setup_big_m3", name: "Handover: site setup — 2 man-days from (m³ concrete)", unit: "m³", rate: 100 },
  { key: "ho_setup_min_m3", name: "Handover: site setup — only on elements over (m³ concrete)", unit: "m³", rate: 20 },
  { key: "ho_exc_base_days", name: "Handover: excavate & prepare — base man-days", unit: "days", rate: 3 },
  { key: "ho_exc_m3_per_day", name: "Handover: excavate & prepare — m³ concrete per extra man-day", unit: "m³/day", rate: 30 },
  { key: "ho_excavator_band1_m3", name: "Handover: excavator & bobcat — 1 day up to (m³ dug, else concrete)", unit: "m³", rate: 45 },
  { key: "ho_excavator_band2_m3", name: "Handover: excavator & bobcat — 2 days up to (m³ dug, else concrete)", unit: "m³", rate: 150 },
  { key: "ho_excavator_m3_per_day", name: "Handover: excavator & bobcat — m³ (dug, else concrete) per day beyond", unit: "m³/day", rate: 75 },
  { key: "ho_steel_base_days", name: "Handover: steel crew — base man-days", unit: "days", rate: 1 },
  { key: "ho_steel_days_per_t", name: "Handover: steel crew — man-days per tonne", unit: "days/t", rate: 2.3 },
  { key: "ho_steel_min_days", name: "Handover: steel crew — minimum man-days", unit: "days", rate: 2 },
  { key: "ho_concreters_tie_max_t", name: "Handover: concreters tie the steel up to (t)", unit: "t", rate: 1 },
  { key: "ho_conc_tie_base_days", name: "Handover: concreters tie — base man-days", unit: "days", rate: 2 },
  { key: "ho_conc_tie_days_per_t", name: "Handover: concreters tie — man-days per tonne", unit: "days/t", rate: 2.2 },
  { key: "ho_pour_base_days", name: "Handover: pour crew — base man-days", unit: "days", rate: 4 },
  { key: "ho_pour_m3_per_day", name: "Handover: pour crew — m³ per extra man-day", unit: "m³/day", rate: 15 },
  { key: "ho_pump_hrs_pour", name: "Handover: pump — hours booked per pour", unit: "hrs", rate: 8 },
  { key: "ho_pump_min_m3", name: "Handover: pump — booked on pours from (m³)", unit: "m³", rate: 25 },
  { key: "ho_material_dc_days", name: "Handover: Material D+C — man-days", unit: "days", rate: 2 },
  { key: "ho_tool_dc_days", name: "Handover: Tool D+C — man-days", unit: "days", rate: 1 },
  { key: "ho_boxing_days", name: "Handover: Boxing and Rebates — man-days", unit: "days", rate: 2 },
  // The agitator size. Informational since minimum cartage moved to dividing
  // by the minimum itself — kept so no saved override is orphaned, and so a
  // job that wants to reason about truck counts still has the figure.
  { key: "truck_load_m3", name: "Concrete truck load size", unit: "m³/load", rate: 8 },
  // VicMix (SPECIALIST FINISHING CONCRETE): published prices apply to a
  // minimum 4 m³ delivery in a Maxi truck within 25 km of the plant. The
  // truck size sets how many washout charges a pigmented pour attracts.
  { key: "vicmix_min_m3", name: "VicMix minimum delivery (Maxi truck)", unit: "m³/load", rate: 4 },
  { key: "vicmix_truck_m3", name: "VicMix Maxi truck load size", unit: "m³/load", rate: 7 },
  { key: "vicmix_radius_km", name: "VicMix published-price delivery radius", unit: "km", rate: 25 },
];
export const SPECIALIST_CONCRETE_KEY = "SPECIALIST FINISHING CONCRETE";

/* ---------- Labour task templates, keyed by the element's `labour` field ---------- */
// ONE fixed crew-sheet task structure for every element type (matching the
// paper labour sheet: setup, excavate, tie, pour, finish, washout, plus two
// free additional rows). The template keys survive because every
// ELEMENT_TYPES entry references one. Elements saved before this change
// keep the task rows they were created with.
/* The crew sheet in Grady's own words (22 Oct 2026: "add and use Grady
 * specific tones on the uploaded labour sections of each line item"). Every
 * row is matched by NAME in lib/costing.js (taskRowMeta) so its Qty prefills
 * from the element's own fields — excavation and soil removal from the OTHER
 * ALLOWANCES lines, blinding from the CONCRETE "Blinding concrete" row (behind
 * the row's own "add blinding" tick), tie reo from the tonnage, the pour from
 * the poured m³ (less the blinding, which has its own row), finishing from the
 * mesh area, stripping from the formed m², BOXING from everything entered on
 * the FORMWORK band (m² and lineal metres) — and every cell stays editable.
 * `CREW_TASKS_VER` / `LEGACY_TASK_RENAMES`: an element saved with the earlier
 * names is brought onto these once (lib/costing.js upgradeCrewTasks), its
 * cells kept. */
const CREW_SHEET_TASKS = [
  "Site setup",
  "Delivery of materials (yard works)",
  "Excavation & prep base",
  "Remove soil",
  "Blinding concrete",
  "Tie reo",
  "Pour concrete",
  "Finish concrete surfaces",
  "Site clean and tidy",
  "Stripping (formwork)",
  "Collection of materials",
  "Yard works",
  "Boxing",
  "Additional labour / plant",
];
export const CREW_TASKS_VER = 3;
export const LEGACY_TASK_RENAMES = [
  [/^site setup \/ mobilisation$/i, "Site setup"],
  [/^excavate & prepare base$/i, "Excavation & prep base"],
  [/^remove \/ cart away spoil$/i, "Remove soil"],
  [/^tie reinforcement$/i, "Tie reo"],
  [/^pour \/ place \/ vibrate concrete$/i, "Pour concrete"],
  [/^washout \/ clean \/ tidy$/i, "Site clean and tidy"],
  [/^material d\+c$/i, "Delivery of materials (yard works)"],
  [/^boxing and rebates$/i, "Boxing"],
  [/^tool d\+c$/i, "Collection of materials"],
];
export const GRADY_CREW_TASKS = CREW_SHEET_TASKS;
// Preliminaries have no pour: their crew sheet lists the site-management
// work instead (the only template whose task sequence genuinely differs).
const PRELIM_TASKS = [
  "Site establishment / mobilisation",
  "Traffic management / control",
  "Temporary access, protection & hoarding",
  "Site services, amenities & cleaning",
  "Supervision, safety & compliance",
  "Demobilisation / make good",
  "Additional labour / plant",
  "Additional labour / plant",
];
export const LABOUR_TEMPLATES = {
  prelims: PRELIM_TASKS,
  excavation: CREW_SHEET_TASKS,
  footing: CREW_SHEET_TASKS,
  wall: CREW_SHEET_TASKS,
  slab_ground: CREW_SHEET_TASKS,
  slab_suspended: CREW_SHEET_TASKS,
  stairs: CREW_SHEET_TASKS,
  // Floor finishes laid on a structure: same crew sheet, own keys so a
  // future screed/topping-specific task list can be swapped in per family.
  screed: CREW_SHEET_TASKS,
  topping: CREW_SHEET_TASKS,
  hydronic: CREW_SHEET_TASKS,
  finishing: CREW_SHEET_TASKS,
  // Irregular concrete constructions (hearths, plinths, composite assemblies): full crew sheet.
  composite: CREW_SHEET_TASKS,
  // Precast / tilt-up (9 Nov 2026): the same crew sheet for now — set out, erect, prop, grout, strip props — own key so a
  // precast-specific task list can be swapped in per family.
  precast: CREW_SHEET_TASKS,
};

/* ---------- Full material catalog ----------
 * weightBasis: true means Total Cost = (Qty * Unit Weight / 1000) * Unit Cost
 *              (Unit Cost is $/tonne). Only PROCESSED BAR is genuinely
 *              priced this way in Gradcon's supplier pricing.
 * areaBasis: true means Qty is entered in m² of coverage and Total Cost =
 *            ceil(Qty / Sheet Area) * Unit Cost (Unit Cost is $/sheet).
 *            Only SQUARE MESH works this way — sheets are bought whole, so
 *            the estimator enters the area to cover and the tool works out
 *            how many sheets that requires, rather than making them count
 *            sheets by hand.
 * weightBasis: false, areaBasis: false (the default) means Total Cost =
 *              Qty * Unit Cost, even for products that also carry a Unit
 *              Weight for informational tonnage (Trench Mesh is priced per
 *              length, not per tonne).
 * lengthBasis: true means Qty is entered in metres of bar needed and Total
 *              Cost = ceil(Qty / Bar Length) * Unit Cost (Unit Cost is
 *              $/bar, Bar Length is the fixed stock length in metres —
 *              6.0m for every current STOCK BAR product). Only STOCK BAR
 *              works this way — bars are bought as whole fixed-length
 *              sticks, so the estimator enters the run of metres needed and
 *              the tool works out how many whole bars that requires, the
 *              same idea as areaBasis/SQUARE MESH but by length instead of
 *              area.
 * volumeRateBasis: true means Qty is entered as a REINFORCEMENT RATE in
 *              kg of steel per m³ of concrete, and Total Cost =
 *              (Qty * the element's poured m³ / 1000) * Unit Cost (Unit Cost
 *              is $/tonne, as for weightBasis). This is the one basis whose
 *              cost depends on ANOTHER category's quantities — the concrete
 *              rows — so computeRowTotal takes a 4th `ctx` argument
 *              ({concreteM3}) that every caller builds with rowContext(item).
 *              Only REINFORCEMENT BY RATE works this way. An element with no
 *              concrete entered costs nothing here, however high the rate.
 * See CLAUDE.md → "Costing rules" before changing any of these flags on any
 * category, and lib/costing.js → computeRowTotal, the ONE place that
 * implements this — never recompute a row total inline elsewhere.
 */
export const FULL_CATALOG = [
  /* The full L-series trench mesh grid: every bar width from 3 to 8 in each
   * of the four wire gauges, so a schedule calling up a 7 Bar-L11TM has a
   * product to hit instead of forcing the nearest wrong size. Bars sit at
   * 100mm centres, so bar count also reads as the strip width.
   *
   * The 3-6 bar L8/L11/L12 sizes and 7 Bar-L12TM / 3-4 Bar-L16TM are
   * Gradcon's own supplier-confirmed prices and are untouched. The sizes
   * added to complete the grid carry a mass extrapolated from that family's
   * own per-bar increment (L8TM +2.4, L11TM +4.5, L12TM +5.5, L16TM +9.6 kg
   * per 6m sheet) and a price at that family's own average $/kg — DERIVED,
   * not quoted, so confirm them with the supplier before relying on one. As
   * with every catalog price these are only what a fresh install seeds; the
   * Rates modal overrides win (see lookupRate). */
  /* metresEntry (24 Nov 2026 — Boma, on "4 Bar-L12TM · length · 105.84 · $41.19 = $4,359.55": "rates are for single bar
   * lengths and was quoted as lm"): the price and the weight are per 6 m LENGTH, and the quantity is METRES like a stock
   * bar — Total = ceil(metres ÷ stockLengthM) × $/length, on every row, saved ones included ("apply to all the projects
   * with trench mesh"). See stockLengthOf / rowRate in lib/costing.js. The unit in the rate KEY stays "length" (keys are
   * never renamed); the card, the print and the exports show "m". */
  { key: "TRENCH MESH", weightBasis: false, metresEntry: true, stockLengthM: 6, stockName: "length",
    note: "Type the lineal METRES needed. Trench mesh is bought in whole 6 m lengths: the Lengths column is the metres rounded up, and the price and the weight are per 6 m length.", products: [
    ["3 Bar-L8TM", "length", 6.8, 14.39], ["4 Bar-L8TM", "length", 9.2, 18.58], ["5 Bar-L8TM", "length", 11.6, 25.87], ["6 Bar-L8TM", "length", 13.9, 31.05], ["7 Bar-L8TM", "length", 16.3, 35.05], ["8 Bar-L8TM", "length", 18.7, 40.21],
    ["3 Bar-L11TM", "length", 13.3, 24.43], ["4 Bar-L11TM", "length", 17.7, 33.79], ["5 Bar-L11TM", "length", 22.3, 41.3], ["6 Bar-L11TM", "length", 26.8, 50.66], ["7 Bar-L11TM", "length", 31.3, 58.59], ["8 Bar-L11TM", "length", 35.8, 67.02],
    ["3 Bar-L12TM", "length", 16.3, 30.07], ["4 Bar-L12TM", "length", 21.8, 41.19], ["5 Bar-L12TM", "length", 27.3, 50.66], ["6 Bar-L12TM", "length", 32.8, 61.84], ["7 Bar-L12TM", "length", 38.75, 103.5], ["8 Bar-L12TM", "length", 44.25, 82.7],
    ["3 Bar-L16TM", "length", 28.9, 91.08], ["4 Bar-L16TM", "length", 38.5, 92.89], ["5 Bar-L16TM", "length", 48.1, 133.86], ["6 Bar-L16TM", "length", 57.7, 160.58], ["7 Bar-L16TM", "length", 67.3, 187.29], ["8 Bar-L16TM", "length", 76.9, 214.01],
  ]},
  /* areaBasis: qty is entered in m² of coverage, not sheet count — a
   * standard AU mesh sheet is 6.0m x 2.4m = 14.4m², so cost is
   * ceil(qty / sheetArea) * unitCost (you can't buy a fraction of a
   * sheet). unitCost is still genuinely $/sheet. See computeRowTotal in
   * lib/costing.js — this mirrors the weightBasis pattern (Processed Bar)
   * but converts by sheet coverage instead of by weight. */
  { key: "SQUARE MESH", weightBasis: false, areaBasis: true, products: [
    ["SL52", "m2", 21, 50.64, 14.4], ["SL62", "m2", 33, 61.84, 14.4], ["SL72", "m2", 41, 74.62, 14.4], ["SL82", "m2", 52, 98.12, 14.4], ["SL92", "m2", 66, 116.54, 14.4],
    ["SL102", "m2", 80, 141.18, 14.4], ["SL81", "m2", 105, 185.27, 14.4], ["RL718", "m2", 67, 168.71, 14.4], ["RL818", "m2", 79, 196, 14.4], ["RL918", "m2", 93, 230.73, 14.4],
    ["RL1018", "m2", 109, 255.85, 14.4], ["RL1118", "m2", 130.53, 231.12, 14.4], ["RL1218", "m2", 157, 328.1, 14.4],
  ]},
  // Stock Bar's unitCost is derived from a flat $1825/tonne (GRADCON_STOCK_BAR_RATE_PER_TONNE)
  // × each bar's own unitWeight — same "one real steel rate, converted per product" approach
  // Processed Bar already uses below. It's still priced $/bar (lengthBasis), not by weight —
  // see rule 2 in CLAUDE.md — this only changes where the $/bar number comes from.
  { key: "STOCK BAR", weightBasis: false, lengthBasis: true, products: [
    ["N10 Ligatures - 6.0m length", "m", 3.79, 6.92, null, 6],
    // Plain round ligature bar in stock lengths (Grady, 12 Nov 2026, looking for R8 on this band: "i cant find the R8
    // previously asked to add" — it had gone onto PROCESSED BAR only). Weight = d²/162 kg/m × 6 m, the same nominal mass
    // the PROCESSED BAR R rows carry; $/bar = that weight × the band's flat $1825/tonne, as every row here.
    ["R6 Ligatures - 6.0m length", "m", 1.332, 2.43, null, 6], ["R8 Ligatures - 6.0m length", "m", 2.37, 4.33, null, 6], ["R10 Ligatures - 6.0m length", "m", 3.702, 6.76, null, 6],
    ["N12 - 6.0m length", "m", 5.46, 9.96, null, 6], ["N16 - 6.0m length", "m", 9.6, 17.52, null, 6], ["N20 - 6.0m length", "m", 15.19, 27.72, null, 6],
    ["N24 - 6.0m length", "m", 21.83, 39.84, null, 6], ["N28 - 6.0m length", "m", 29.71, 54.22, null, 6], ["N32 - 6.0m length", "m", 38.81, 70.83, null, 6],
  ]},
  // Uniform $1925/tonne (GRADCON_PROCESSED_BAR_RATE_PER_TONNE, matching Rates Library's own
  // constant) across every diameter — Processed Bar has always been priced this way, a single
  // flat mill rate rather than a per-diameter price.
  { key: "PROCESSED BAR", label: "PROCESSED BAR (unit cost $/tonne, applied to Total Weight)", weightBasis: true, products: [
    ["N10", "m", 0.632, 1925], ["N12", "m", 0.91, 1925], ["N16", "m", 1.6, 1925], ["N20", "m", 2.532, 1925], ["N24", "m", 3.639, 1925],
    ["N28", "m", 4.951, 1925], ["N32", "m", 6.468, 1925], ["N36", "m", 8.19, 1925], ["N40", "m", 10.107, 1925],
    // Plain round bar for ligatures and ties (Grady, 9 Nov 2026: "include R8 ligatures"): the kg/m is d²/162, the
    // same nominal mass Estimates prices every bar at, so an R-bar line bridges onto this row at the flat mill rate.
    ["R6", "m", 0.222, 1925], ["R8", "m", 0.395, 1925], ["R10", "m", 0.617, 1925],
  ]},
  /* Reinforcement priced off a RATE rather than a schedule — the way a job is
   * costed before anyone has bar-listed it ("call it 90 kg/m³"). Qty is the
   * rate in kg per m³ of concrete; the tonnage follows from the concrete rows
   * entered on this same element, so raising the pour raises the steel with
   * it. Unit cost is $/tonne, the same real steel rates the schedule
   * categories above are built from ($1925/t processed, $1825/t stock), and
   * editable in the Rates modal like any other product.
   *
   * These rows are an ALTERNATIVE to bar-listing, not an addition to it — an
   * element with both a schedule and a rate entered is buying its steel
   * twice. Left as the estimator's call (blank costs nothing, exactly like
   * every other row) rather than being enforced, but that's why the rate
   * lines say so on their face. */
  { key: "REINFORCEMENT BY RATE", label: "REINFORCEMENT BY RATE (kg per m³ of concrete — use INSTEAD OF a bar schedule)", weightBasis: false, volumeRateBasis: true, products: [
    ["Reinforcement rate — processed bar (cut & bent)", "kg/m3", null, 1925],
    ["Reinforcement rate — stock bar (straight lengths)", "kg/m3", null, 1825],
    ["Reinforcement rate — mesh & bar combined", "kg/m3", null, 1925],
  ]},
  { key: "REINFORCING ACCESSORIES", weightBasis: false, products: [
    ["Delivery fee", "each", null, 300], ["Poly", "roll", null, 89.4],
    // Same product Poly already covers (a roll of polythene sheeting), but named explicitly so
    // it's findable by name rather than only recognisable to someone who already knows "Poly" is
    // it — kept as a SEPARATE product rather than renaming Poly, since Poly is an existing,
    // rateKey-identified product a live quote could already have a quantity saved against;
    // renaming it would silently orphan that entry from the UI (see CLAUDE.md rule 6).
    ["Vapour Barrier / DPM membrane", "m2", null, 2.5],
    ["Duct Tape", "roll", null, 4.2], ["Abelflex 100mm", "roll", null, 36],
    ["Abelflex 150mm", "roll", null, 54], ["CP 25/40 Bar chairs", "bag", null, 17.4], ["CP 50/65 Bar chairs", "bag", null, 18],
    ["CP 75/90 Bar chairs", "bag", null, 22.2], ["CP 85/100 Bar chairs", "bag", null, 25.2], ["BCPT 30 Bar chairs", "bag", null, 20.4],
    ["BCPT 100 Bar chairs", "bag", null, 48], ["Base 152", "bag", null, 38.4], ["BP1.6 Tie wire", "roll", null, 4.8],
  ]},
  { key: "CONCRETE", weightBasis: false, products: [
    ["25 mpa Agilia", "m3", null, 318], ["32 mpa Agilia", "m3", null, 317], ["40 mpa Agilia", "m3", null, 339], ["40 mpa Agilia (walls)", "m3", null, 339],
    ["15 mpa", "m3", null, 197], ["20 mpa", "m3", null, 199], ["25 mpa", "m3", null, 204], ["32 mpa", "m3", null, 213], ["40 mpa", "m3", null, 225],
    ["50 mpa", "m3", null, 264.2], ["Exposed Agg", "m3", null, 400],
    // Holcim service fees. Minimum cartage is $/m³ SHORT of a 4 m³ load (see
    // MIN_CARTAGE_THRESHOLD_M3); the levy and surcharge are $/m³ delivered.
    ["Minimum cartage (load under 4 m3)", "m3", null, 80],
    ["Production & transport surcharge", "m3", null, 9.17],
    ["Environment levy", "m3", null, 2.8],
    ["Penetron (Xypex) additive", "m3", null, 100],
    // Blinding is normally a low-strength unreinforced mix — seeded at the same rate as 15 mpa
    // (the lowest plain mix already in this catalog) rather than inventing a new price point.
    ["Blinding concrete", "m3", null, 196.5],
    // The ALL-IN shotcrete wall rate (Boma for Grady, 29 Nov 2026: "lets code in this rate under concrete for shotcrete
    // only as it seems to cover everything shotcrete"). Per m² of wall FACE, pre margin; shown ONLY on shotcrete
    // elements (`onlyFor`, read by visibleProducts) — a row that still carries a quantity is shown wherever it sits. It is the LAST catalog row (code that reads the band's first rows as mixes is
    // unaffected) and visibleProducts lists it FIRST on a shotcrete card.
    // Grady's range is $300–350; seeded at the TOP (the standing rule). What it covers — the $325 build-up for a
    // 150 mm wall, the inclusions and the exclusions — is SHOTCRETE_ALLIN below, printed on the card under the row.
    // It is m², never poured m³: no Holcim fee, no crew pour, no kg/m³ steel is worked off it.
    { name: "Shotcrete wall — all-in rate", unit: "m2", unitCost: 350, onlyFor: "shotcrete", allIn: "shotcrete",
      label: "Shotcrete wall — ALL-IN rate per m² of wall face (typ. $300–350 pre margin; build-up $325 for a 150 mm wall)" },
  ]},
  /* J. King concrete pumping schedule. `minQty` is the contract MINIMUM
   * billed quantity — a 4-hour-minimum pump costs 4 hours even if it's on
   * site for one, so computeRowTotal bills max(qty, minQty). Every rate and
   * every minimum is editable in the Rates modal like any other product.
   * The two "quote only" lines carry no rate: price them from the supplier's
   * quote by typing the total on the row. */
  /* Specialist finishing concrete — VicMix exposed / decorative mixes at
   * their PUBLISHED $/m³ (ex GST; VicMix's list applies to minimum 4 m³
   * deliveries in a Maxi truck within 25 km of the plant, and prices change —
   * every figure is editable in the Rates modal and the Rates Library), other
   * decorative finishes priced per m², and the supplier charges: pigment
   * mixes attract a $40 per truck (+ GST) washout charge, auto-applied per
   * truck of pigmented mix (autoPigmentWashout, editable "VicMix Maxi truck
   * load size" production rate), and a delivery under the 4 m³ minimum
   * flags a short-load charge (autoSpecialistShortLoad — VicMix does not
   * publish the amount, so it seeds at $0 until entered). This concrete is
   * poured volume for crew days and kg/m³ reinforcement, but NOT for the
   * Holcim delivery fees on the CONCRETE band (different supplier). */
  // Band titles are SHORT (Grady, 22 Oct 2026: "too much words"); the
  // explanation is `note`, shown on the header's hover and inside the band.
  { key: "SPECIALIST FINISHING CONCRETE", label: "SPECIALIST FINISHING CONCRETE", note: "VicMix exposed / decorative mixes, $/m³ published — min 4 m³ Maxi within 25 km, prices may change; pigment mixes + $40/truck washout", weightBasis: false,
    // The ONE band that is not on every card (rule 1 exception, by request):
    // it appears — and is costed — only on elements of the matching element
    // category (categoryAppliesTo), i.e. the Specialist Finishing Concrete
    // elements in the Add-Element dropdown. Every other band stays everywhere.
    visibleFor: ["SPECIALIST FINISHING CONCRETE"], products: [
    ["VicMix Fusion Ash — grey cement, grey granite/dark aggregate", "m3", null, 330],
    ["VicMix Meridian 37 Ash — grey cement, predominantly dark stone", "m3", null, 340],
    ["VicMix Meridian 55 Ash — grey cement, light grey/brown/black aggregate", "m3", null, 340],
    ["VicMix Himalayas Ash — grey cement, small dark stone", "m3", null, 340],
    ["VicMix Cobram 91 Ash — grey cement, light grey/brown/black", "m3", null, 365],
    ["VicMix Sienna Ash — grey cement, light grey/brown aggregate", "m3", null, 365],
    ["VicMix Baltic 91 Ash — grey cement, red/brown/black", "m3", null, 370],
    ["VicMix Amber Ash — grey cement, red/brown aggregate", "m3", null, 390],
    ["VicMix Fusion Half Black — charcoal, grey granite/dark aggregate", "m3", null, 395],
    ["VicMix Cobram 28 Half Black — charcoal, large dark + light stone", "m3", null, 405],
    ["VicMix Bahrain Half Black — charcoal, light grey/brown rounded aggregate", "m3", null, 405],
    ["VicMix Lipari Ivory — off-white cement with black stone", "m3", null, 425],
    ["VicMix Meridian 37 Half Black — charcoal, dark stone/brown aggregate", "m3", null, 430],
    ["VicMix Panuba 55 Ivory — off-white, light grey/brown rounded aggregate", "m3", null, 450],
    ["VicMix Blizzard 19 Half Black — charcoal, dark stone + white quartz", "m3", null, 455],
    ["VicMix Lipari Black — black background, large dark stone", "m3", null, 455],
    ["VicMix Bahrain Ivory — off-white, light grey/brown rounded aggregate", "m3", null, 465],
    ["VicMix Cobram 91 Ivory — off-white, light grey/brown/black", "m3", null, 465],
    ["VicMix Meridian 82 Ivory — off-white, light grey/brown/black", "m3", null, 465],
    ["VicMix Sienna Ivory — off-white, grey/brown aggregate", "m3", null, 465],
    ["VicMix Baltic 91 Ivory — off-white, red/brown/black aggregate", "m3", null, 470],
    ["VicMix Amber Ivory — off-white, red/brown aggregate", "m3", null, 490],
    ["VicMix Amber Ash + Cappuccino Oxide — cappuccino coloured base, red/brown aggregate", "m3", null, 490],
    ["VicMix Walsh 118 Black — black, large dark + brown/white stone", "m3", null, 495],
    ["VicMix Ares 46 Ivory — off-white, red/brown/light aggregate", "m3", null, 505],
    ["VicMix Rio 28 Half Black — charcoal, dark stone + white quartz", "m3", null, 530],
    ["VicMix Alpine Ivory — off-white, predominantly white quartz", "m3", null, 625],
    // Other decorative finishes and treatments (finishing work per m² unless stated)
    ["Exposed aggregate — retarder wash-off finish (finishing only)", "m2", null, 18],
    ["Exposed aggregate — seeded decorative aggregate (supply & seed)", "m2", null, 38],
    ["Honed / ground exposed aggregate finish", "m2", null, 65],
    ["Polished concrete — mechanical grind & polish", "m2", null, 95],
    ["Burnished / power-trowel finish", "m2", null, 14],
    ["Broom / non-slip finish", "m2", null, 4],
    ["Salt finish", "m2", null, 12],
    ["Stamped / stencilled pattern finish", "m2", null, 55],
    ["Acid-wash / etched finish", "m2", null, 10],
    ["Sandblasted finish", "m2", null, 25],
    ["Coloured concrete — oxide pigment surcharge (per m³, other supplier)", "m3", null, 65],
    ["Off-white / white cement base surcharge (per m³, other supplier)", "m3", null, 110],
    ["Decorative sealer — penetrating, 2 coats", "m2", null, 12],
    ["Decorative sealer — acrylic gloss / matt, 2 coats", "m2", null, 10],
    ["Concrete densifier / hardener", "m2", null, 8],
    ["Sample panel / mock-up", "each", null, 650],
    // Supplier charges and catch-alls
    ["VicMix pigment washout charge — per truck (+ GST, pigmented mixes)", "truck", null, 40],
    ["VicMix short-load charge — delivery under the 4 m³ Maxi minimum", "load", null, 0],
    ["VicMix delivery beyond 25 km of plant — per load", "load", null, 0],
    ["Specialist finishing concrete (subcontract quote)", "quote", null, 0],
    ["Specialist finish (other — specify in description)", "m2", null, 60],
  ]},
  { key: "CONCRETE PUMPING", weightBasis: false, scopeBucket: "labour", products: [
    ["Line pump — up to 70m of line (4 hr min)", "hr", null, 200, null, null, 4],
    ["Line pump — 70-90m of line (4 hr min)", "hr", null, 240, null, null, 4],
    ["Line pump — over 90m of line (quote only)", "quote", null, 0],
    ["Boom pump — 28-32m boom (4 hr min)", "hr", null, 220, null, null, 4],
    ["Boom pump — 37m boom (4 hr min)", "hr", null, 230, null, null, 4],
    ["Boom pump — 42m boom (4 hr min)", "hr", null, 240, null, null, 4],
    ["Boom pump — 47m boom and above (quote only)", "quote", null, 0],
    ["Travel charge (1 hr min, at the pump's hourly rate)", "hr", null, 220, null, null, 1],
    ["Pumped volume", "m3", null, 10],
    ["Washout bag", "each", null, 200],
    ["Offsite washout", "each", null, 250],
    ["Extra labourer / hose hand (6 hr min)", "hr", null, 100, null, null, 6],
    ["Saturday work (6 hr min, at the pump's hourly rate)", "hr", null, 220, null, null, 6],
    ["Cancellation (5 hr min, at the pump's hourly rate)", "hr", null, 220, null, null, 5],
  ]},
  { key: "RATE ITEMS", weightBasis: false, scopeBucket: "always", products: [
    ["Hobbs", "m", null, 105], ["Plinths", "m2", null, 610], ["0-50mm set downs", "m", null, 20], ["51-100mm set downs", "m", null, 45],
    ["101mm-150mm setdown", "m", null, 80], ["Steps", "m", null, 200], ["Screeds", "m2", null, 120], ["Screeds (decorative)", "m2", null, 140],
    ["Insitu Walls", "m2", null, 760], ["Stair (floor-floor)", "l/m risers", null, 682],
    // Shotcrete (Grady, 29 Nov 2026): "This uses special pump with air compressor etc…. So the rates are quite
    // different. A typical shotcrete wall costs approximately $300 - $350 per m2 pre margin." His own figure for the
    // sprayed wall per m² of face, before margin — seeded at the TOP of his range (the standing rule for an allowance
    // stated as a range); it was $300. The name is the rate key and stays "Shotcrete".
    // RETIRED the same day: the rate now sits under CONCRETE on shotcrete elements ("Shotcrete wall — all-in rate").
    // A quantity already on this row still costs and still shows there, marked retired.
    { name: "Shotcrete", unit: "m2", unitCost: 350, legacy: true, label: "Shotcrete wall — sprayed with a shotcrete pump & air compressor (typ. $300–350 per m² of wall face, pre margin)" },
  ]},
  /* Finished pavements & concrete finishes, $/m² supply & install — Grady,
   * 13 Oct 2026, from published Melbourne contractor guides for 2026 and his
   * own cost build-up: preliminary ESTIMATING ALLOWANCES ex GST, not
   * confirmed subcontractor quotations (the guides vary in GST treatment and
   * scope; where a guide states incl. GST the ex-GST figure is seeded). The
   * recommended preliminary rate for a standard 100 mm reinforced carport
   * pavement is $180/m² — a budget allowance with estimating contingency,
   * subject to structural confirmation. The "Build-up:" rows are the
   * components that sum to the indicative direct cost ($116–172/m²; edge
   * formwork and movement joints are better measured in lm). Every row is a
   * live rate: the Rates Library's "Finished pavements & concrete finishes"
   * section lists the same names (verify-covered) and governs them. Scope
   * "always": an installed rate is typed deliberately, like RATE ITEMS.
   * PERMEABLE PAVING (Boma, 20 Nov 2026, from a finishes schedule: EF 03
   * driveway / carport "Permeable Paving, sealer TBC, min. P4 slip rating")
   * is seeded from two published 2026 Melbourne guides read that day:
   * Antonio PrimeScape's "Paving Prices Melbourne 2026" (updated Nov 2026) —
   * permeable pavers, resin bound and permeable concrete $170–230/m²
   * supplied and laid INCLUDING GST (typ. $200 ≈ $182 ex GST); Quartz
   * Coatings' "Permeable Paving Guide 2026" — resin-bound $150–200,
   * modular pavers $120–180, gravel grids $90–130 per m² (GST basis not
   * stated, so the names say "confirm"). No guide publishes a rate for a
   * P4 slip-resistant treatment, so that row seeds $0 and says so.
   * RECOMMENDED TENDER ALLOWANCES for that schedule (Boma, 21 Nov 2026 — his
   * own build-up, ex GST, direct construction allowances with a small
   * contingency, before overhead and margin; NOT a published rate and not a
   * subcontractor quotation):
   *   EF 03 permeable paving, driveway / carport — materials $85, labour &
   *   installation $65, bedding / base preparation $40, sealer & P4 $15,
   *   waste, plant & sundries $10 = $215 + $15 contingency = $230/m²
   *   (indicative $180–280); assumes vehicle-rated permeable pavers.
   *   EF 04 exposed aggregate concrete, crossover — $65 + $65 + $30 + $15 +
   *   $10 = $185 + $10 contingency = $195/m² (indicative $150–230); assumes
   *   forming, placement, finishing and sealing; the crossover's thickness
   *   and reinforcement are the council's to confirm.
   * Both exclude major excavation, spoil, subgrade remediation, drainage,
   * permits and traffic management; the P4 result depends on the product
   * and sealer chosen.
   * EVERY RATE SITS AT THE TOP OF ITS RANGE (Boma, 21 Nov 2026: "i want you
   * to always adopt the higher range"): a row whose name states a range is
   * seeded at the range's upper figure (a "+" ceiling at the figure before
   * it; a range stated incl. GST at its top ÷ 1.1), the honed row between
   * the burnished and polished tops, the six build-up rows at their tops
   * (they sum to $172, the top of the indicative direct cost), and the two
   * recommended tender allowances at the top of their indicative ranges
   * ($280 and $230 — the build-ups of $230 and $195 stay in their labels).
   * The $180 carport headline has no range and stands. A `name` is the rate
   * KEY and is never renamed, so a row whose name quotes the old "typ."
   * figure carries a `label` with the new one. `librarySection` /
   * `libraryAnchor` name the Rates Library section that governs the band:
   * the card's Unit $ is typed in place and written to that section. */
  { key: "FINISHED PAVEMENTS & CONCRETE FINISHES", label: "FINISHED PAVEMENTS & CONCRETE FINISHES", librarySection: "finishRates", libraryAnchor: "sec-finish-rates", note: "$/m² supply & install — preliminary estimating allowances ex GST, each seeded at the TOP of its published 2026 Melbourne range (or Gradcon's build-up), not subcontractor quotes; $180/m² recommended for a standard 100 mm reinforced carport pavement. These are the Rates Library's figures: a Unit $ typed here updates the library", weightBasis: false, scopeBucket: "always", products: [
    ["Exposed aggregate pavement, 100 mm reinforced — RECOMMENDED preliminary estimate rate (budget allowance incl. estimating contingency; structural confirmation required)", "m2", null, 180],
    ["Exposed aggregate — standard, supply & install (2026 Melbourne guide $130–185/m²)", "m2", null, 185],
    ["Exposed aggregate — premium (2026 Melbourne guide $180–220/m²)", "m2", null, 220],
    ["Exposed aggregate — difficult access (2026 Melbourne guide $180–240+/m²)", "m2", null, 240],
    { name: "Exposed aggregate concrete, sealed, P4 slip rating — crossover — RECOMMENDED tender allowance (build-up Nov 2026: $185 + $10 contingency; indicative $150–230/m²; council thickness & reinforcement to confirm)", unit: "m2", unitCost: 230, label: "Exposed aggregate concrete, sealed, P4 slip rating — crossover — RECOMMENDED tender allowance (top of the indicative $150–230/m²; build-up Nov 2026 $185 + $10 contingency = $195; council thickness & reinforcement to confirm)" },
    ["Ordinary grey concrete pavement, broom finish (2026 Melbourne guide $85–120/m²)", "m2", null, 120],
    { name: "Coloured concrete pavement (2026 Melbourne guide $100–210/m² incl. GST, typ. $145 ≈ $132 ex GST)", unit: "m2", unitCost: 190.91, label: "Coloured concrete pavement (2026 Melbourne guide $100–210/m² incl. GST — top of range $210 ≈ $190.91 ex GST)" },
    { name: "Stamped / stencilled concrete pavement (2026 Melbourne guide $125–210/m² incl. GST, typ. $165 ≈ $150 ex GST)", unit: "m2", unitCost: 190.91, label: "Stamped / stencilled concrete pavement (2026 Melbourne guide $125–210/m² incl. GST — top of range $210 ≈ $190.91 ex GST)" },
    ["Polished concrete — grind & polish of a placed slab, excl. slab & prep (2026 Melbourne guide $50–120/m²)", "m2", null, 120],
    ["Burnished concrete finish — mechanical trowel burnish of a placed slab (guide $30–85/m²)", "m2", null, 85],
    ["Honed concrete finish — light grind & seal of a placed slab (no 2026 Melbourne guide found; seeded between burnished and polished — confirm)", "m2", null, 102.5],
    ["Sealer only — reseal of an existing pavement (indicative $6–16/m²; confirm with supplier)", "m2", null, 16],
    { name: "Permeable paving, vehicle-rated, sealed, P4 slip rating — driveway / carport — RECOMMENDED tender allowance (build-up Nov 2026: $215 + $15 contingency; indicative $180–280/m²; excl. major excavation, drainage, permits & traffic management)", unit: "m2", unitCost: 280, label: "Permeable paving, vehicle-rated, sealed, P4 slip rating — driveway / carport — RECOMMENDED tender allowance (top of the indicative $180–280/m²; build-up Nov 2026 $215 + $15 contingency = $230; excl. major excavation, drainage, permits & traffic management)" },
    { name: "Permeable paving — permeable pavers or permeable concrete, supply & install incl. open-graded base (2026 Melbourne guide $170–230/m² incl. GST, typ. $200 ≈ $182 ex GST)", unit: "m2", unitCost: 209.09, label: "Permeable paving — permeable pavers or permeable concrete, supply & install incl. open-graded base (2026 Melbourne guide $170–230/m² incl. GST — top of range $230 ≈ $209.09 ex GST)" },
    ["Permeable paving — resin-bound stone, supply & install (2026 Melbourne guide $150–200/m²; GST basis not stated — confirm)", "m2", null, 200],
    ["Permeable paving — gravel grid (2026 Melbourne guide $90–130/m²; GST basis not stated — confirm)", "m2", null, 130],
    ["Slip-resistant finish to P4 — sealer additive / surface treatment and slip test (no published rate found — enter the supplier's quote per m²)", "m2", null, 0],
    ["Build-up: concrete supply incl. decorative aggregate ($40–55/m²)", "m2", null, 55],
    ["Build-up: reinforcement mesh, chairs & installation ($15–22/m²)", "m2", null, 22],
    ["Build-up: edge formwork, per m² of pavement ($8–15/m²; ideally measured in lm)", "m2", null, 15],
    ["Build-up: placement, screeding & exposed finish ($35–50/m²)", "m2", null, 50],
    ["Build-up: movement / control joints allowance ($8–15/m²; ideally measured in lm)", "m2", null, 15],
    ["Build-up: curing, cleaning & sealing ($10–15/m²)", "m2", null, 15],
  ]},
  /* FORMWORK follows Grady's 22 Oct 2026 sheet: every product carries its
   * APPLICATION (`group` — Ground slabs / Suspended / Vertical / Other, the
   * order the band, the Rates modal and the Rates Library show), its unit and
   * ONE rate. Edgeform splits by DEPTH on ground slabs (up to 400 mm by the
   * lineal metre, over 400 mm by the m²); suspended work keeps its three
   * rates — conventional soffit, Bondek and the suspended edgeform by the
   * lineal metre. The two "Beam/fold sides" rows are gone from the sheet:
   * a beam or fold side prices through the depth rows like a slab edge.
   * A `name` is the rate KEY (never renamed — a saved quote carries its
   * quantities under it); `label` is what the card shows; `legacy: true`
   * keeps a retired product costing on the elements that still hold a
   * quantity on it (hidden everywhere else, never in the library). */
  { key: "FORMWORK", weightBasis: false, products: [
    { name: "Edgeform", unit: "m", unitCost: 25, group: "Ground slabs", label: "Edgeform — up to 400 mm deep" },
    { name: "Edgeform >400mm deep", unit: "m2", unitCost: 250, group: "Ground slabs", label: "Edgeform — over 400 mm deep" },
    { name: "Conventional", unit: "m2", unitCost: 200, group: "Suspended", label: "Conventional (soffit)" },
    { name: "Bondek", unit: "m2", unitCost: 150, group: "Suspended" },
    // KingFlor (Boma, 25 Nov 2026, from a slab note: "300mm THICK N32 MPa SUSPENDED CONCRETE SLAB … AND KINGFLOR SHEETING,
    // OR EQUIVALENT, BTM. TYPICAL" — "INCLUDE kingflor in the formwork and other materials list"): Fielders' composite
    // steel decking, the same kind of permanent soffit as Bondek. No KingFlor price was read from a supplier, so the row
    // is seeded at the Bondek figure (Gradcon's own rate for a permanent steel deck soffit) and its label says so.
    { name: "KingFlor", unit: "m2", unitCost: 150, group: "Suspended", label: "KingFlor (steel decking — seeded at the Bondek rate, confirm with the supplier's quote)" },
    { name: "Edgeform (suspended)", unit: "m", unitCost: 50, group: "Suspended" },
    // Void formers (Grady, 4 Nov 2026: "add void formers cost as formwork with the best applicable rates per square
    // meter"): SUPPLY per m² of void former, ex GST — laying is crew-sheet labour (the m² joins the Boxing row's
    // lq.formworkMeasure like every other FORMWORK m² row). Seeds from published Australian supplier lists read on
    // 4 Nov 2026: EPS waffle pods 1090 × 1090 (1.188 m² each) at Auscon's list ($14.00 / $14.99 / $16.00 / $27.00)
    // plus one 4-way star spacer per pod ($1.65) and 5 % cutting waste; honeycomb cardboard void formers 2400 × 1200
    // (2.88 m² each, bagged) at Allcon's ex-GST list ($61.40 / $79.80 / $79.80 / $120.50 / $131.20 / $146.00) plus
    // 5 % cutting waste. No supplier publishes a dome (Cupolex-type) or EPS block rate — those rows say so and seed $0.
    { name: "Waffle pod 150mm", unit: "m2", unitCost: 14, group: "Void formers", label: "Waffle pod 150 mm — EPS, supply per m² of pods" },
    { name: "Waffle pod 225mm", unit: "m2", unitCost: 15, group: "Void formers", label: "Waffle pod 225 mm — EPS, supply per m² of pods" },
    { name: "Waffle pod 300mm", unit: "m2", unitCost: 16, group: "Void formers", label: "Waffle pod 300 mm — EPS, supply per m² of pods" },
    { name: "Waffle pod 375mm", unit: "m2", unitCost: 26, group: "Void formers", label: "Waffle pod 375 mm — EPS, supply per m² of pods" },
    { name: "Cardboard void former 50mm", unit: "m2", unitCost: 23, group: "Void formers", label: "Cardboard void former 50 mm — bagged, supply per m²" },
    { name: "Cardboard void former 75mm", unit: "m2", unitCost: 30, group: "Void formers", label: "Cardboard void former 75 mm — bagged, supply per m²" },
    { name: "Cardboard void former 100mm", unit: "m2", unitCost: 30, group: "Void formers", label: "Cardboard void former 100 mm — bagged, supply per m²" },
    { name: "Cardboard void former 125mm", unit: "m2", unitCost: 44, group: "Void formers", label: "Cardboard void former 125 mm — bagged, supply per m²" },
    { name: "Cardboard void former 150mm", unit: "m2", unitCost: 48, group: "Void formers", label: "Cardboard void former 150 mm — bagged, supply per m²" },
    { name: "Cardboard void former 200mm", unit: "m2", unitCost: 54, group: "Void formers", label: "Cardboard void former 200 mm — bagged, supply per m²" },
    { name: "Dome void former (Cupolex-type)", unit: "m2", unitCost: 0, group: "Void formers", label: "Dome void former (Cupolex-type) — no published rate, enter the supplier's quote per m²" },
    { name: "EPS void former block", unit: "m2", unitCost: 0, group: "Void formers", label: "EPS void former sheet / block — no published rate, enter the supplier's quote per m²" },
    { name: "Walls", unit: "m2", unitCost: 250, group: "Vertical" },
    { name: "Walls Curved", unit: "m2", unitCost: 350, group: "Vertical" },
    { name: "Columns (eg 300x300)", unit: "each", unitCost: 1500, group: "Vertical" },
    { name: "Oregon boards", unit: "m2", unitCost: 125, group: "Vertical" },
    { name: "Crane Truck hire", unit: "each", unitCost: 2500, group: "Other" },
    { name: "Scaffold hire (set-up)", unit: "each", unitCost: 600, group: "Other" },
    { name: "Certification", unit: "each", unitCost: 400, group: "Other" },
    { name: "Material", unit: "unit", unitCost: 400, group: "Other" },
    { name: "Handrail", unit: "m", unitCost: 50, group: "Other" },
    // retired on 22 Oct 2026 — still cost on an element that carries a quantity
    { name: "Beam/fold sides <400mm d", unit: "m", unitCost: 100, group: "Other", legacy: true, label: "Beam/fold sides <400mm d (retired — use Edgeform up to 400 mm)" },
    { name: "Beam/fold sides >400mm d", unit: "m2", unitCost: 250, group: "Other", legacy: true, label: "Beam/fold sides >400mm d (retired — use Edgeform over 400 mm)" },
    { name: "Scaffold Hire", unit: "day", unitCost: 175, group: "Other", legacy: true, label: "Scaffold Hire per day (retired — use Scaffold hire (set-up))" },
  ]},
  // Specified insulation products (under-slab, slab edge, thermal break) —
  // the estimator picks the actual material/thickness/R-value, not a generic
  // "Insulation" line. Prices are catalog seeds, editable in the Rates modal
  // like everything else. The old generic "Insulation" row stays in OTHER
  // ACCESSORIES below because its rateKey may already carry quantities in
  // saved quotes — removing/renaming it would silently drop those from totals.
  /* Insulation is bought by BOARD, and a board's price is set by its material,
   * its compressive strength grade and its thickness together — so every
   * thickness is its own priced product rather than one product with a typed
   * thickness, which could only ever be priced wrong. The Estimates app picks
   * a material and a thickness and emits these names VERBATIM (see
   * INSULATION_FAMILIES there), so an import lands the area straight on the
   * right board; if you rename a product here, rename it there too.
   *
   * The rigid-foam grades are quoted by compressive strength because that is
   * what an under-slab board is specified on — 50 kPa for a domestic slab on
   * good ground, up to 300 kPa under heavily loaded industrial slabs. */
  { key: "INSULATION", weightBasis: false, products: [
    // Rigid foam under-slab, by compressive strength grade then thickness
    ["Rigid foam under-slab 50 kPa — 25mm", "m2", null, 9],
    ["Rigid foam under-slab 50 kPa — 50mm", "m2", null, 15],
    ["Rigid foam under-slab 50 kPa — 75mm", "m2", null, 21],
    ["Rigid foam under-slab 50 kPa — 100mm", "m2", null, 27],
    ["Rigid foam under-slab 100 kPa — 50mm", "m2", null, 19],
    ["Rigid foam under-slab 100 kPa — 75mm", "m2", null, 27],
    ["Rigid foam under-slab 100 kPa — 100mm", "m2", null, 34],
    ["Rigid foam under-slab 200 kPa — 50mm", "m2", null, 28],
    ["Rigid foam under-slab 200 kPa — 75mm", "m2", null, 40],
    ["Rigid foam under-slab 200 kPa — 100mm", "m2", null, 51],
    ["Rigid foam under-slab 300 kPa — 50mm", "m2", null, 36],
    ["Rigid foam under-slab 300 kPa — 75mm", "m2", null, 52],
    ["Rigid foam under-slab 300 kPa — 100mm", "m2", null, 67],
    /* Slabmate (Boma, 22 Nov 2026, from a structural note: "PROVIDE SLAB MATE
     * 50mm THICK MINIMUM UNDER SLAB INSULATION (UNDER SLAB PANELS ONLY).
     * INSULATION TO HAVE MIN. 70kPa COMPRESSION CAPACITY"): Foilboard's SL-grade
     * EPS under-slab board, 2400 x 1200 sheets, 70 kPa at 10% deformation
     * (Slabmate Technical Brochure V2.24), and Slabmate Pro, the 185 kPa board
     * (Slabmate Pro brochure V3). R-values as the supplier lists them. Seeds
     * are SUPPLY ex GST from Insulation Essentials' published pack prices
     * (Craigieburn VIC, read 22 Nov 2026, inc GST): pack / its m2 / 1.1 —
     *   30mm $359.39 / 43.20 m2 · 40mm $382.89 / 34.56 · 50mm $399.31 / 28.80
     *   60mm $382.89 / 23.04 · 70mm $389.92 / 20.16
     *   Pro 40mm $876.06 / 34.56 · Pro 50mm $912.57 / 28.80
     * Sold in whole packs; laying is crew-sheet labour; delivery not included. */
    ["Slabmate under-slab 70 kPa — 30mm (R0.78)", "m2", null, 7.56],
    ["Slabmate under-slab 70 kPa — 40mm (R0.92)", "m2", null, 10.07],
    ["Slabmate under-slab 70 kPa — 50mm (R1.1)", "m2", null, 12.60],
    ["Slabmate under-slab 70 kPa — 60mm (R1.35)", "m2", null, 15.11],
    ["Slabmate under-slab 70 kPa — 70mm (R1.7)", "m2", null, 17.58],
    ["Slabmate Pro under-slab 185 kPa — 40mm (R1.15)", "m2", null, 23.04],
    ["Slabmate Pro under-slab 185 kPa — 50mm (R1.45)", "m2", null, 28.81],
    ["Kooltherm K3 Floorboard 50mm (R2.25)", "m2", null, 42],
    ["Kooltherm K3 Floorboard 60mm (R2.70)", "m2", null, 50],
    ["Kooltherm K3 Floorboard 80mm (R3.60)", "m2", null, 66],
    ["Kooltherm K3 Floorboard 100mm (R4.50)", "m2", null, 82],
    ["XPS rigid board 30mm (R0.88)", "m2", null, 18],
    ["XPS rigid board 50mm (R1.47)", "m2", null, 26],
    ["XPS rigid board 75mm (R2.20)", "m2", null, 36],
    ["XPS rigid board 100mm (R2.94)", "m2", null, 46],
    ["EPS board M-grade 50mm (R1.19)", "m2", null, 12],
    ["EPS board M-grade 75mm (R1.79)", "m2", null, 16],
    ["EPS board M-grade 100mm (R2.38)", "m2", null, 20],
    ["Foilboard rigid panel 25mm", "m2", null, 15],
    ["Foilboard rigid panel 30mm", "m2", null, 17],
    ["Foilboard rigid panel 50mm", "m2", null, 26],
    ["Slab edge insulation — 30mm XPS 300mm strip", "m", null, 9],
    ["Slab edge insulation — 50mm XPS 300mm strip", "m", null, 13],
    ["Thermal break strip 10mm", "m", null, 6],
    ["Thermal break strip 20mm", "m", null, 9],
    ["Insulation (other — specify in description)", "m2", null, 25],
    /* VERTICAL insulation (Boma, 22 Nov 2026: "i encountered vertical
     * insulation on this one. add vertical insulations to the insulation
     * bar"): a board fixed UPRIGHT against a face — a slab edge, the outer
     * face of an edge beam or footing, a wall, an upstand — measured in m² of
     * face (run × height), so it is stated apart from the under-slab board on
     * the card, the report and the tender. Each row is the SAME board as the
     * flat row of that material and thickness above and is seeded at that
     * row's own figure — the supply price of the board; no separate published
     * vertical rate was read, and fixing is crew-sheet labour. Editable in the
     * Rates modal. The Estimates app emits these names VERBATIM
     * (INS_VERT_NAMES there; verify.mjs fails on drift). */
    ["Vertical insulation — XPS rigid board 30mm (R0.88)", "m2", null, 18],
    ["Vertical insulation — XPS rigid board 50mm (R1.47)", "m2", null, 26],
    ["Vertical insulation — XPS rigid board 75mm (R2.20)", "m2", null, 36],
    ["Vertical insulation — XPS rigid board 100mm (R2.94)", "m2", null, 46],
    ["Vertical insulation — EPS board M-grade 50mm (R1.19)", "m2", null, 12],
    ["Vertical insulation — EPS board M-grade 75mm (R1.79)", "m2", null, 16],
    ["Vertical insulation — EPS board M-grade 100mm (R2.38)", "m2", null, 20],
    ["Vertical insulation — Kooltherm K3 50mm (R2.25)", "m2", null, 42],
    ["Vertical insulation — Kooltherm K3 60mm (R2.70)", "m2", null, 50],
    ["Vertical insulation — Kooltherm K3 80mm (R3.60)", "m2", null, 66],
    ["Vertical insulation — Kooltherm K3 100mm (R4.50)", "m2", null, 82],
    ["Vertical insulation (other — specify in description)", "m2", null, 25],
  ]},
  /* Preliminaries — the site-wide items a job needs before and around the
   * concrete work: traffic management, temporary access and protection,
   * site establishment, services and amenities, supervision, survey,
   * environmental controls, permits and clean-up. Like the specialist band,
   * this one carries visibleFor and is rendered and costed ONLY on the
   * PRELIMINARIES elements in the Add-Element dropdown (rule 1 exception);
   * it would be noise on a footing card. Every product costs plain
   * qty × rate; defaults are placeholders to be set in the Rates modal, and
   * "+ Add item under PRELIMINARIES" takes anything not listed. The Cost
   * Planner keeps its own Preliminaries list; a published Quotes line that
   * has no name match there lands as a custom BOQ row, so nothing is lost. */
  { key: "PRELIMINARIES", weightBasis: false, visibleFor: ["PRELIMINARIES"], scopeBucket: "always", products: [
    // Traffic management
    ["Traffic management plan (TMP) & permits — prepare / lodge", "each", null, 1800],
    ["Traffic controller (accredited)", "hr", null, 68],
    ["Traffic control crew (2 controllers + ute + signs)", "day", null, 1500],
    ["Traffic signage & barrier set (hire)", "day", null, 180],
    ["Variable message sign (VMS) board hire", "week", null, 550],
    ["Water-filled / concrete road barriers (hire)", "m/week", null, 9],
    ["Pedestrian detour / walkway & fencing", "m", null, 45],
    ["Road / lane / footpath occupation fee (council)", "day", null, 350],
    // Temporary access
    ["Temporary vehicle crossover / access ramp", "each", null, 2200],
    ["Road plates / trench covers (hire)", "each/week", null, 220],
    ["Temporary haul road / hardstand (crushed rock)", "m2", null, 38],
    ["Temporary access stairs / walkways / gantry", "each", null, 1500],
    ["Ground protection mats (hire)", "each/week", null, 45],
    ["Tree / asset protection", "each", null, 350],
    // Site establishment
    ["Site establishment & set-up", "each", null, 3500],
    ["Demobilisation & make good", "each", null, 2000],
    ["Temporary fencing (hire)", "m/week", null, 2.5],
    ["Hoarding / solid site fence", "m", null, 95],
    ["Site gates (vehicle / pedestrian)", "each", null, 650],
    ["Site shed / office hire", "week", null, 150],
    ["Toilet / amenities hire", "week", null, 120],
    ["Lunchroom / first-aid room hire", "week", null, 140],
    ["Site signage & project board", "each", null, 400],
    // Temporary services
    ["Temporary power connection", "each", null, 1200],
    ["Generator hire (incl. fuel)", "week", null, 650],
    ["Temporary water connection / water cart", "each", null, 800],
    ["Site lighting / towers (hire)", "week", null, 380],
    // Temporary works, protection & cranage
    ["Scaffold / edge protection (hire)", "m/week", null, 12],
    ["Temporary propping / shoring (hire)", "week", null, 900],
    ["Crane hire (incl. operator)", "day", null, 2800],
    ["Franna / pick-and-carry crane", "hr", null, 220],
    ["Forklift / telehandler hire", "day", null, 550],
    // Site management & compliance
    ["Site supervision / foreman", "week", null, 1800],
    ["Project / contract management", "week", null, 1200],
    ["Survey & set-out (visit)", "each", null, 1500],
    ["Site inductions / WHS management", "week", null, 300],
    ["Environmental controls (sediment fence, wheel wash, dust)", "m", null, 18],
    ["Dust / noise / vibration monitoring", "week", null, 450],
    ["Permits, fees & council requirements", "each", null, 900],
    ["Insurances (public liability & contract works)", "each", null, 2500],
    ["Site cleaning & rubbish removal", "week", null, 250],
    ["Skip bin / waste disposal", "each", null, 600],
    ["As-built documentation / handover", "each", null, 800],
    ["Preliminaries — subcontract quote (specify)", "quote", null, 0],
    ["Preliminaries — other (specify)", "each", null, 0],
  ]},
  /* Screeds — every common Australian floor screed, supply-and-lay $/m² at
   * the stated thickness (placeholder defaults: edit in the Rates modal or
   * type a received quote straight onto the "subcontract quote" row). Costed
   * plain qty × rate like formwork. "+ Add item under SCREEDS" on any element
   * card takes any type not listed here. */
  { key: "SCREEDS", weightBasis: false, products: [
    ["Sand/cement screed bonded — 20–30mm", "m2", null, 42],
    ["Sand/cement screed bonded — 30–40mm", "m2", null, 48],
    ["Sand/cement screed unbonded — 50mm", "m2", null, 58],
    ["Sand/cement screed unbonded — 65mm", "m2", null, 66],
    ["Sand/cement screed unbonded — 75mm", "m2", null, 74],
    ["Floating screed over insulation — 65mm", "m2", null, 78],
    ["Floating screed over insulation — 75mm", "m2", null, 86],
    ["Screed to falls — wet areas / balconies", "m2", null, 72],
    ["Screed to falls — roof / podium (lightweight)", "m2", null, 92],
    ["Heated screed over hydronic pipes — 65mm", "m2", null, 82],
    ["Heated screed over hydronic pipes — 75mm", "m2", null, 90],
    ["Fibre-reinforced screed — 50mm", "m2", null, 62],
    ["Polymer-modified screed — 25mm", "m2", null, 70],
    ["Pumped liquid cement screed (flowing) — 50mm", "m2", null, 64],
    ["Anhydrite / calcium sulphate flowing screed — 40mm", "m2", null, 58],
    ["Rapid-drying / fast-set screed — 40mm", "m2", null, 76],
    ["Lightweight foamed / bead screed — 50mm", "m2", null, 60],
    ["Acoustic screed over resilient mat — 50mm", "m2", null, 98],
    ["Granolithic / hard-wearing topping — 25mm", "m2", null, 95],
    ["Epoxy / resin screed — 6mm", "m2", null, 125],
    ["Self-levelling compound — 3–5mm", "m2", null, 32],
    ["Self-levelling compound — 5–10mm", "m2", null, 44],
    ["Screed reinforcement mesh (galv. 50x50)", "m2", null, 9],
    ["Screed rails / levelling battens", "m", null, 8],
    ["Bonding agent / SBR slurry coat", "m2", null, 6],
    ["Polypropylene fibres", "kg", null, 14],
    ["Screed movement joint", "m", null, 18],
    ["Screed curing / sealing compound", "m2", null, 4],
    ["Screed pump hire", "day", null, 650],
    ["Screed (subcontract quote)", "quote", null, 0],
    ["Screed (other — specify in description)", "m2", null, 60],
  ]},
  /* Hydronic (in-slab / in-screed) heating — pipe loops per m² of heated
   * floor plus the parts that are counted, and quote rows for the heat
   * source and a full subcontract. Placeholder defaults, editable in the
   * Rates modal. */
  { key: "HYDRONIC HEATING", weightBasis: false, products: [
    ["Hydronic in-slab heating — pipe loops supply & lay (incl. clips)", "m2", null, 58],
    ["Hydronic in-screed heating — pipe loops supply & lay", "m2", null, 68],
    ["Hydronic heating on castellated insulation panel system", "m2", null, 85],
    ["PEX-a pipe 16mm", "m", null, 6],
    ["PEX-a pipe 20mm", "m", null, 8],
    ["PE-RT / multilayer pipe 16mm", "m", null, 7],
    ["Pipe clip rail / staple track", "m2", null, 4],
    ["Pipe conduit sleeves at joints / penetrations", "m", null, 5],
    ["Perimeter edge insulation strip", "m", null, 3],
    ["Manifold — per port (incl. flow meters)", "each", null, 180],
    ["Manifold cabinet (recessed / surface)", "each", null, 450],
    ["Zone actuator", "each", null, 95],
    ["Room thermostat / zone controller", "each", null, 220],
    ["Pressure test & commissioning", "each", null, 350],
    ["Heat source connection — boiler / heat pump (by others, quote)", "quote", null, 0],
    ["Hydronic heating (subcontract quote)", "quote", null, 0],
    ["Hydronic heating (other — specify in description)", "m2", null, 60],
  ]},
  { key: "OTHER ACCESSORIES", weightBasis: false, products: [
    // Vapour barrier is its own product, DISTINCT from Insulation — a 200µm
    // poly membrane per m² laid, not an insulation board/strip.
    ["Packing sand", "m3", null, 50], ["Crushed Rock", "m3", null, 63], ["Insulation", "m2", null, 25], ["Vapour barrier", "m2", null, 3],
    // CETCO Voltex (Boma, 26 Nov 2026: "include voltex membrane in materials
    // vapour barrier") — a bentonite / geotextile waterproofing sheet, the
    // membrane behind a shotcrete wall on a piled retention. SUPPLY only, ex
    // GST, per m² of membrane (the laps are in the quantity): the WaterStop
    // Shop, Oakleigh VIC, published prices read 26 Nov 2026 for a 1.1 m × 5 m
    // roll (5.5 m²) — Voltex $233.75 inc GST → $212.50 ex ÷ 5.5 = $38.64/m²;
    // Voltex DS (with the bonded HDPE liner) $265.65 inc → $241.50 ex ÷ 5.5 =
    // $43.91/m². TradieCart listed the same Voltex roll at $183.34 ex that
    // day; the higher published figure is seeded (the top-of-range rule).
    // Installation and certification by the waterproofer is a subcontract
    // quote, never this row.
    ["Voltex bentonite waterproofing membrane (supply)", "m2", null, 38.64], ["Voltex DS bentonite waterproofing membrane (supply)", "m2", null, 43.91],
    ["Epoxy", "unit", null, 70],
    ["Marking Paint", "unit", null, 4], ["Sealers/Acid/MBT", "each", null, 400], ["Curing Products", "price", null, 100],
  ]},
  /* Saw cuts & dowels — Danley PD3 10 mm tapered plate dowel cradles @ 450 mm
   * max centres with RynoBar, SUPPLY ONLY at Allcon Melbourne (Croydon South)
   * retail, ex GST, per 3 m cradle length (2 Oct 2026; Danley confirms the 10 mm
   * PD3 is supplied in 3 m lengths, one part per slab-depth range — e.g.
   * PD310450150B / PD310450150G for a 150 mm slab). Enter WHOLE lengths:
   * 59 lm ÷ 3 m → 20 lengths. The black 140–160 mm cradle currently shows a
   * minimum order of 25 lengths at Allcon, carried as `minQty` so 20 typed
   * bills 25 (rule 8; edit the minimum in the Rates modal if it no longer
   * applies). Delivery and installation are NOT in these prices — the
   * supply-&-install allowance row carries Grady's $55–75/m budget figure at
   * its midpoint for an installed set-up. */
  { key: "SAW CUTS & DOWELS", weightBasis: false, products: [
    ["Danley PD3 10mm plate dowel cradle @450 c/c, black — 140–160mm slab (PD310450150B, 3 m length; MOQ 25)", "each", null, 116.20, null, null, 25],
    ["Danley PD3 10mm plate dowel cradle @450 c/c, black — 165–185mm slab (3 m length)", "each", null, 116.20],
    ["Danley PD3 10mm plate dowel cradle @450 c/c, black — 190–210mm slab (3 m length)", "each", null, 116.20],
    ["Danley PD3 10mm plate dowel cradle @450 c/c, galvanised — 140–160mm slab (PD310450150G, 3 m length)", "each", null, 145.90],
    ["Danley PD3 10mm plate dowel cradle @450 c/c, galvanised — 165–185mm slab (3 m length)", "each", null, 145.90],
    ["Danley PD3 10mm plate dowel cradle @450 c/c, galvanised — 190–210mm slab (3 m length)", "each", null, 168.90],
    ["Danley PD3 10mm plate dowel system — supply & install allowance (delivery, set-out, fixing, margin)", "m", null, 65],
    ["Danley PD3 10mm black cradle @450 c/c — supply per lm (3 m length ÷ 3)", "m", null, 38.73],
    ["Danley PD3 10mm galvanised cradle @450 c/c — supply per lm (3 m length ÷ 3)", "m", null, 48.63],
    ["6mm plate / diamond dowel system @450 c/c — supply (allowance; install extra)", "m", null, 47.5],
    /* Drilled & ChemSet dowels into existing concrete (2 Oct 2026): INSTALLED
     * estimating allowances per dowel — supply, set-out, drill, clean the
     * hole, inject Ramset ChemSet REO 502, insert and grease the free end —
     * at the midpoint of Grady's Melbourne ranges (N12 $18–28, N16 $25–35,
     * N20 $32–45, N24 $40–60). Not published supplier prices: access,
     * drilling direction, existing reo, dust extraction and quantity move
     * them. The per-lm row is the tender/BOQ rate for the N16 × 400 @ 300 c/c
     * top-and-bottom detail (6.67 dowels/lm → $200/lm; 59 m = $11,800).
     * The component rows below price the MATERIAL build-up of that detail
     * for a check against the allowance (Ausreo N16 D500N 6 m $25.49;
     * Bunnings REO502 XTREM 600 ml $78 incl GST → $70.91 ex; ~22.6 ml of
     * resin per 20 mm × 200 mm hole before waste). */
    ["N12 drilled & ChemSet dowel, 300–400 long — supply, drill, epoxy & install (allowance)", "each", null, 23],
    ["N16 drilled & ChemSet dowel, 400 long / 200 embed — supply, drill, epoxy & install (allowance)", "each", null, 30],
    ["N20 drilled & ChemSet dowel — supply, drill, epoxy & install (allowance)", "each", null, 38.5],
    ["N24 drilled & ChemSet dowel — supply, drill, epoxy & install (allowance)", "each", null, 50],
    ["N16 × 400 drilled & ChemSet dowels @300 c/c top & bottom (6.67/lm) — installed tender rate", "m", null, 200],
    ["N16 dowel bar × 400 long (cut from 6 m D500N stock @ $25.49, 15 per bar)", "each", null, 1.70],
    ["Ramset ChemSet REO 502 XTREM, 600 ml cartridge", "each", null, 70.91],
    ["Dowel grease / debonding compound (allowance)", "each", null, 75],
    ["Drill bits, mixing nozzles, hole brushes, blow-out consumables (allowance)", "each", null, 225],
    /* Cogged ChemSet STARTER bars (6 Oct 2026, Grady's typical detail: "N16
     * STARTER BARS @ 400 MAX. CTS. ALL FACES. COG 300. DRILL & RAMSET CHEMSET
     * REO 502, 150 EMBEDMENT INTO SLAB. TYP."): an L-shaped starter drilled
     * and epoxied into an existing slab for the wall / column / upstand cast
     * on it — INSTALLED allowances per bar (supply the bent bar, set out,
     * drill, clean, inject REO 502, set; the cog adds ~$1–3 of bar over a
     * straight dowel of the same size) and per lm PER FACE at the common
     * centres — "all faces" of a wall is 2 × the lm. 200 embed rows carry the
     * deeper hole. The hole-only row is the drill, clean and epoxy of a bar
     * priced elsewhere — it is what the Estimates "Drill & epoxy" Connections
     * line lands on through the bridge (the bar itself goes to PROCESSED BAR). */
    ["N12 cogged ChemSet starter bar, 150 embed / 300 cog (REO 502) — supply, drill, epoxy & install (allowance)", "each", null, 25],
    ["N16 cogged ChemSet starter bar, 150 embed / 300 cog (REO 502) — supply, drill, epoxy & install (allowance)", "each", null, 32],
    ["N16 cogged ChemSet starter bar, 200 embed / 300 cog (REO 502) — supply, drill, epoxy & install (allowance)", "each", null, 34],
    ["N20 cogged ChemSet starter bar, 150 embed / 300 cog (REO 502) — supply, drill, epoxy & install (allowance)", "each", null, 41],
    ["N20 cogged ChemSet starter bar, 200 embed / 300 cog (REO 502) — supply, drill, epoxy & install (allowance)", "each", null, 44],
    ["N24 cogged ChemSet starter bar, 200 embed / 300 cog (REO 502) — supply, drill, epoxy & install (allowance)", "each", null, 54],
    ["N12 cogged ChemSet starters @400 c/c, 150 embed / 300 cog — installed per lm per face (2.5/lm)", "m", null, 62.5],
    ["N12 cogged ChemSet starters @300 c/c, 150 embed / 300 cog — installed per lm per face (3.33/lm)", "m", null, 83.33],
    ["N12 cogged ChemSet starters @200 c/c, 150 embed / 300 cog — installed per lm per face (5/lm)", "m", null, 125],
    ["N16 cogged ChemSet starters @400 c/c, 150 embed / 300 cog — installed per lm per face (2.5/lm)", "m", null, 80],
    ["N16 cogged ChemSet starters @300 c/c, 150 embed / 300 cog — installed per lm per face (3.33/lm)", "m", null, 106.67],
    ["N16 cogged ChemSet starters @200 c/c, 150 embed / 300 cog — installed per lm per face (5/lm)", "m", null, 160],
    ["N20 cogged ChemSet starters @400 c/c, 150 embed / 300 cog — installed per lm per face (2.5/lm)", "m", null, 102.5],
    ["N20 cogged ChemSet starters @300 c/c, 150 embed / 300 cog — installed per lm per face (3.33/lm)", "m", null, 136.67],
    ["N20 cogged ChemSet starters @200 c/c, 150 embed / 300 cog — installed per lm per face (5/lm)", "m", null, 205],
    ["ChemSet hole only — drill, clean & inject REO 502 for a bar priced elsewhere, up to N20 × 200 embed (allowance)", "each", null, 12],
    /* Formed-joint dowels with sleeves — installed allowances per dowel
     * (midpoints: R16 $15–25, R20 $20–30, R24 $25–40, 16 sq $20–30, 20/25 sq
     * $30–50) and Danley published supply-only prices (incl GST ÷ 1.1). */
    ["R16 round dowel + sleeve, formed construction joint — installed (allowance)", "each", null, 20],
    ["R20 round dowel + sleeve, formed joint — installed (allowance)", "each", null, 25],
    ["R24 round dowel + sleeve, heavier slab joint — installed (allowance)", "each", null, 32.5],
    ["16mm square dowel + sleeve, formed joint — installed (allowance)", "each", null, 25],
    ["20/25mm square dowel + sleeve, formed joint — installed (allowance)", "each", null, 40],
    ["Danley 16mm square × 400 galvanised dowel — supply only", "each", null, 15.94],
    ["Danley 25mm × 400 square galvanised dowel — supply only", "each", null, 41.45],
    ["Danley 10mm × 110mm galvanised diamond dowel — supply only", "each", null, 22.10],
    ["Saw cutting (subcontract quote)", "quote", null, null],
    ["Saw cuts / dowels (other — specify in description)", "m", null, 0],
  ]},
  { key: "OTHER ALLOWANCES", weightBasis: false, scopeBucket: "always", products: [
    // Excavation (bank m³ dug) and Soil removal (loose m³ carted away) are
    // SEPARATE quantities: each drives its own crew-sheet row (see
    // labourQuantities / taskRowMeta in costing.js). Excavation is a
    // QUANTITY ONLY (`quantityOnly: true`, Grady, 22 Oct 2026: "it should be
    // 0 there and the cost determined only in the labour section"): the row
    // never costs anything whatever rate is saved against it — the dig is
    // priced on the crew sheet (excavator, bobcat, concreters). Soil removal
    // keeps its $/m³ (the cartage and tip fee).
    ["Inspector", "each", null, 130], { name: "Excavation", unit: "m3", unitWeight: null, unitCost: 0, quantityOnly: true }, ["Soil removal", "m3", null, 40], ["Bin Hire", "each", null, 600], ["Sawcutting", "day", null, 450],
    ["Concrete test", "each", null, 241.5], ["Off-site washout fee", "each", null, 400], ["Truck washout fee", "each", null, 10.5],
  ]},
  /* PRECAST / TILT-UP (Grady, 9 Nov 2026): rendered and costed ONLY on the PRECAST / TILT-UP elements (visibleFor —
   * the third element-scoped band beside SPECIALIST FINISHING CONCRETE and PRELIMINARIES; the rows mean nothing on a
   * footing). scopeBucket "always": every figure here is typed deliberately — a supply quote, an erection quote, a hire
   * rate. The panel supply and the crane / erection crew are SUBCONTRACT QUOTE rows (unit "quote": manual-only, the
   * received amount typed on the element — never a catalog price, CLAUDE.md "Rates: what is shared"). The rated rows
   * carry PUBLISHED trade figures ex GST read on 9 Nov 2026 — Reid / Ramset 5 t × 200 mm face lifter $15.19 ex GST
   * (cdaets.com.au); SikaGrout-212 HP 20 kg $37.50 inc GST = $34.09 ex (ProTrade Warehouse, Canterbury Timbers) — and
   * a row no supplier publishes a rate for (prop / brace hire, shims) seeds $0 and SAYS SO in its name, never a
   * remembered figure. The Estimates precast panel emits the inserts, props and grout bags under these exact names
   * (estimates-app.html PRECAST_*_PRODUCT), so the bridge lands them 1:1; no Rates Library section lists them yet —
   * the catalog default governs and the Rates modal edits them. */
  { key: "PRECAST / TILT-UP", weightBasis: false, visibleFor: ["PRECAST / TILT-UP"], scopeBucket: "always",
    note: "Supply and erection are subcontract quotes typed on the element; the props, inserts and grout count per panel (the Estimates panel schedule feeds them).", products: [
    ["Precast panel / unit supply & delivery (subcontract quote)", "quote", null, null],
    ["Precast erection — crane, rigging & erection crew (subcontract quote)", "quote", null, null],
    ["Stitch joints, dowels, weld plates & embeds (subcontract quote)", "quote", null, null],
    ["Panel props / braces hire (no published rate — enter the hire quote per prop)", "each", null, 0],
    ["Lifting insert / face lifter 5 t (cast-in)", "each", null, 15.19],
    ["Non-shrink grout — 20 kg bag (SikaGrout-212 HP class)", "each", null, 34.09],
    ["Levelling shims / packers per panel (no published rate — enter the supplier's quote)", "each", null, 0],
  ]},
  { key: "SUB CONTRACTORS / TEMPORARY WORKS", weightBasis: false, scopeBucket: "always", products: [
    ["Excavation (subcontract)", "quote", null, null], ["Formwork (subcontract)", "quote", null, null], ["Steel supply", "quote", null, null], ["Steel fix", "quote", null, null],
    ["Screw Piling", "quote", null, null], ["CFA Piling", "quote", null, null],
    // Bored piers: the DRILLING is a subcontract quote item — the pier's own
    // concrete and reinforcement stay priced from their normal categories.
    ["Bored Piers (subcontract)", "quote", null, null],
    ["Temporary steel props/struts (150UC23.4) — supply/hire", "tonne", null, 3200],
  ]},
].map((c) => ({
  ...c,
  label: c.label || c.key,
  // Quote SCOPE bucket (2 Oct 2026, Grady: "labour only options … some
  // elements labour only and others including materials … at project setup
  // select materials only or labour only"): "material" (the default — every
  // supply band: reo, concrete, formwork, insulation, screeds, hydronic,
  // accessories, dowels) is NOT charged on a labour-only quote; "labour"
  // (concrete pumping — placement, Gradcon's side of the work) is NOT
  // charged on a materials-only quote; "always" (rate items, preliminaries,
  // other allowances, subcontract quotes — figures the estimator types
  // deliberately) is charged under every scope. Quantities are ALWAYS kept:
  // they still drive the crew days. See categoryChargedUnder in costing.js.
  scopeBucket: c.scopeBucket || "material",
  products: c.products.map((p) => Array.isArray(p)
    ? (([name, unit, unitWeight, unitCost, sheetArea, barLength, minQty]) => ({ name, unit, unitWeight, unitCost, sheetArea, barLength, minQty }))(p)
    : { unitWeight: null, sheetArea: undefined, barLength: undefined, minQty: undefined, ...p }),
}));

/* ---------- The all-in shotcrete wall rate: what it covers ----------
 * Boma's guide for Grady's figure, 29 Nov 2026 — an INDICATIVE build-up for a 150 mm thick reinforced shotcrete wall
 * with reasonable access and sufficient quantities, direct cost per m² of wall face before margin. It is a guide to
 * what the one rate allows for, never a set of priced rows: the CONCRETE "Shotcrete wall — all-in rate" row carries
 * the money. The reinforcement allowance is SUBJECT TO CONFIRMATION (Grady is being asked) — until it is confirmed the
 * wall's measured mesh and bar rows are left on the element and the card says they may be bought twice. */
export const SHOTCRETE_ALLIN_PRODUCT = "Shotcrete wall — all-in rate";
export const SHOTCRETE_ALLIN = {
  basis: "150 mm thick reinforced shotcrete wall, reasonable access, sufficient quantities — direct cost per m² of wall face, before margin",
  range: [300, 350],
  buildUp: [
    ["Specialist shotcrete concrete mix", 55],
    ["Concrete wastage and rebound", 10],
    ["Reinforcement supply", 45],
    ["Reinforcement installation", 30],
    ["Shotcrete pump and air compressor", 45],
    ["Specialist nozzleman and labour", 65],
    ["Surface preparation", 15],
    ["Trimming and finishing", 25],
    ["Mobilisation and demobilisation", 20],
    ["Consumables and curing", 15],
  ],
  total: 325,
  inclusions: [
    "Supply of the specified shotcrete mix",
    "Specialist shotcrete pump, air compressor, hoses and nozzle",
    "Reinforcement mesh, fixing and spacers — subject to confirmation",
    "Spraying, compaction and rebound wastage",
    "Basic surface preparation",
    "Screeding, trimming and a standard shotcrete finish",
    "Equipment mobilisation and cleaning",
    "Standard concrete curing",
  ],
  exclusions: [
    "Bulk excavation and spoil removal",
    "Rock excavation",
    "Bored piles and foundation construction",
    "Soil nails, rock bolts and ground anchors",
    "Drainage systems and waterproofing",
    "Heavy reinforcement cages and structural dowels beyond the assumed reinforcement allowance",
    "Scaffolding and elevated access platforms",
    "Decorative or architectural finishes",
    "Engineering design, certification and specialist testing",
  ],
  // priced on their own rows, beside the rate
  separate: [
    "Pumped volume of the wall\u2019s shotcrete (m³ incl. rebound) — CONCRETE PUMPING \u201cPumped volume\u201d, the per-m³ charge; the pump & compressor hire is in the rate",
    "Blinding concrete to the faces of the piles — sprayed with the same shotcrete pump as the wall: its concrete on the Blinding concrete row, its sprayed m³ on CONCRETE PUMPING \u201cPumped volume\u201d",
  ],
};

/* ---------- Quote scope ----------
 * What a quote (or one element of it) PRICES: labour and materials (supply &
 * install, the default), labour only (the client supplies the materials) or
 * materials only (supply only). `quote.scope` is the project's setting;
 * `item.scope` ("inherit" or unset = the project's) lets single elements
 * differ, so a labour-only job can still supply, say, its dowels. */
export const QUOTE_SCOPES = [
  { key: "both", label: "Labour + materials (supply & install)", short: "Labour + materials" },
  { key: "labour", label: "Labour only — materials supplied by others", short: "Labour only" },
  { key: "materials", label: "Materials only — supply only, no labour", short: "Materials only" },
];

/* ---------- Element types ----------
 * Every concrete/structural element Gradcon might reasonably meet across
 * ANY building or civil project — not curated per job. `category` is the
 * broad, foldable grouping (Foundations, Suspended Structure, ...) shown
 * on the Add-Element dropdown; `section` is the finer sub-group used by
 * the Quote Summary rail. Keep the array in roughly ground-up construction
 * order (earthworks → foundations → retention → substructure → vertical
 * structure → suspended structure → external/landscape → pool → civil)
 * since that's meaningful to an estimator scanning the list, not
 * arbitrary. See CLAUDE.md → "How to extend" before adding to this list.
 */
export const ELEMENT_TYPES = [
  // Preliminaries — site-wide items before and around the concrete work.
  // They come first (nothing is poured before the site is set up), carry the
  // PRELIMINARIES band only (visibleFor) and their own crew-sheet tasks.
  { id: "prelim_traffic_management", category: "PRELIMINARIES", section: "TRAFFIC & ACCESS", name: "Traffic Management (TMP, controllers, signage, barriers)", labour: "prelims" },
  { id: "prelim_pedestrian_management", category: "PRELIMINARIES", section: "TRAFFIC & ACCESS", name: "Pedestrian Management & Protection", labour: "prelims" },
  { id: "prelim_temporary_access", category: "PRELIMINARIES", section: "TRAFFIC & ACCESS", name: "Temporary Access (crossovers, ramps, road plates, haul roads)", labour: "prelims" },
  { id: "prelim_temporary_works", category: "PRELIMINARIES", section: "TRAFFIC & ACCESS", name: "Temporary Works (propping, shoring, scaffold, edge protection)", labour: "prelims" },
  { id: "prelim_cranage", category: "PRELIMINARIES", section: "TRAFFIC & ACCESS", name: "Cranage & Hoisting", labour: "prelims" },
  { id: "prelim_site_establishment", category: "PRELIMINARIES", section: "SITE ESTABLISHMENT", name: "Site Establishment & Set-Up", labour: "prelims" },
  { id: "prelim_fencing_hoarding", category: "PRELIMINARIES", section: "SITE ESTABLISHMENT", name: "Site Fencing, Hoarding & Gates", labour: "prelims" },
  { id: "prelim_amenities", category: "PRELIMINARIES", section: "SITE ESTABLISHMENT", name: "Site Sheds & Amenities", labour: "prelims" },
  { id: "prelim_temporary_services", category: "PRELIMINARIES", section: "SITE ESTABLISHMENT", name: "Temporary Services (power, water, lighting)", labour: "prelims" },
  { id: "prelim_demobilisation", category: "PRELIMINARIES", section: "SITE ESTABLISHMENT", name: "Demobilisation & Make Good", labour: "prelims" },
  { id: "prelim_supervision", category: "PRELIMINARIES", section: "SITE MANAGEMENT & COMPLIANCE", name: "Supervision & Site Management", labour: "prelims" },
  { id: "prelim_survey_setout", category: "PRELIMINARIES", section: "SITE MANAGEMENT & COMPLIANCE", name: "Survey & Set-Out", labour: "prelims" },
  { id: "prelim_environmental", category: "PRELIMINARIES", section: "SITE MANAGEMENT & COMPLIANCE", name: "Environmental Controls (sediment, dust, noise)", labour: "prelims" },
  { id: "prelim_permits", category: "PRELIMINARIES", section: "SITE MANAGEMENT & COMPLIANCE", name: "Permits, Fees & Council Requirements", labour: "prelims" },
  { id: "prelim_whs", category: "PRELIMINARIES", section: "SITE MANAGEMENT & COMPLIANCE", name: "WHS, Safety & Inductions", labour: "prelims" },
  { id: "prelim_cleaning_waste", category: "PRELIMINARIES", section: "SITE MANAGEMENT & COMPLIANCE", name: "Site Cleaning & Waste Removal", labour: "prelims" },
  { id: "prelim_other", category: "PRELIMINARIES", section: "SITE MANAGEMENT & COMPLIANCE", name: "Preliminaries (Other - specify)", labour: "prelims" },

  // Earthworks — standalone excavation/backfill, not bundled into a pour's labour tasks.
  { id: "excavation_bulk", category: "EARTHWORKS", section: "EXCAVATION", name: "Bulk Excavation", labour: "excavation" },
  { id: "excavation_trench", category: "EARTHWORKS", section: "EXCAVATION", name: "Trench Excavation", labour: "excavation" },
  { id: "excavation_rock", category: "EARTHWORKS", section: "EXCAVATION", name: "Rock Excavation / Breaking", labour: "excavation" },
  { id: "backfill_compaction", category: "EARTHWORKS", section: "EXCAVATION", name: "Backfill & Compaction", labour: "excavation" },

  // Foundations — piers/piles and footings that carry the structure to ground.
  { id: "piles_bored", category: "FOUNDATIONS", section: "PILING & PIERS", name: "Piles - Bored Piers", labour: "footing" },
  { id: "piles_driven", category: "FOUNDATIONS", section: "PILING & PIERS", name: "Driven Piles", labour: "footing" },
  { id: "piles_cfa", category: "FOUNDATIONS", section: "PILING & PIERS", name: "CFA Piles", labour: "footing" },
  { id: "screw_piles", category: "FOUNDATIONS", section: "PILING & PIERS", name: "Screw Piles", labour: "footing" },
  { id: "pile_caps_pad", category: "FOUNDATIONS", section: "FOOTINGS", name: "Pile Caps - Pad Footings", labour: "footing" },
  { id: "stump_footings", category: "FOUNDATIONS", section: "FOOTINGS", name: "Stump Footings", labour: "footing" },
  { id: "strip_footings", category: "FOUNDATIONS", section: "FOOTINGS", name: "Strip Footings", labour: "footing" },
  { id: "raft_foundation", category: "FOUNDATIONS", section: "FOOTINGS", name: "Raft / Mat Foundation", labour: "slab_ground" },
  { id: "capping_beam", category: "FOUNDATIONS", section: "FOOTINGS", name: "Capping Beam", labour: "footing" },
  { id: "edge_beam", category: "FOUNDATIONS", section: "FOOTINGS", name: "Edge Beam", labour: "footing" },
  { id: "internal_beam", category: "FOUNDATIONS", section: "FOOTINGS", name: "Internal Beam", labour: "footing" },
  { id: "column_base_plate", category: "FOUNDATIONS", section: "FOOTINGS", name: "Column Base Plate / Grout Pad", labour: "footing" },

  // Retention & temporary works — holds ground/excavations back during and after construction.
  { id: "anchor_block_strut", category: "RETENTION & TEMPORARY WORKS", section: "TEMPORARY PROPPING", name: "Anchor Block & Strut", labour: "footing" },
  { id: "shotcrete_wall", category: "RETENTION & TEMPORARY WORKS", section: "RETENTION SYSTEMS", name: "Shotcrete Retention Wall", labour: "wall" },
  { id: "secant_pile_wall", category: "RETENTION & TEMPORARY WORKS", section: "RETENTION SYSTEMS", name: "Secant / Contiguous Pile Wall", labour: "wall" },
  { id: "soldier_pile_wall", category: "RETENTION & TEMPORARY WORKS", section: "RETENTION SYSTEMS", name: "Soldier Pile Wall", labour: "wall" },
  { id: "retaining_wall", category: "RETENTION & TEMPORARY WORKS", section: "RETENTION SYSTEMS", name: "Basement - Retaining Wall", labour: "wall" },

  // Substructure — ground-bearing slabs below or at the lowest level.
  { id: "slab_on_ground", category: "SUBSTRUCTURE", section: "GROUND-BEARING SLABS", name: "Slab on Ground (Garage / Tennis Court / Plant Room / Hardstand)", labour: "slab_ground" },
  { id: "basement_slab", category: "SUBSTRUCTURE", section: "GROUND-BEARING SLABS", name: "Basement Slab", labour: "slab_ground" },
  { id: "ramp", category: "SUBSTRUCTURE", section: "GROUND-BEARING SLABS", name: "Ramp", labour: "slab_ground" },
  { id: "basement_ramp", category: "SUBSTRUCTURE", section: "GROUND-BEARING SLABS", name: "Basement Ramp", labour: "slab_ground" },

  // Vertical structure — columns and load-bearing/core walls carrying floors above.
  { id: "rc_columns", category: "VERTICAL STRUCTURE", section: "COLUMNS", name: "RC Columns - Fence Post Columns", labour: "footing" },
  { id: "core_shear_wall", category: "VERTICAL STRUCTURE", section: "WALLS", name: "Core / Shear Wall", labour: "wall" },
  { id: "loadbearing_wall", category: "VERTICAL STRUCTURE", section: "WALLS", name: "Load-Bearing Wall", labour: "wall" },

  // Precast / tilt-up (Grady, 9 Nov 2026: "include precast panels in the estimates and the quotes with all geometry
  // applicable etc and wire it in"): panels, columns, beams and floor planks made by a precaster and erected by crane,
  // and the stitch joints, grout and embeds that tie them in. Their own category right after the vertical structure
  // (a wall panel IS the vertical structure; a plank sits where a suspended slab would). The card prices the SUPPLY
  // and the ERECTION as subcontract quote rows on the PRECAST / TILT-UP band (visibleFor), the props, inserts and
  // grout from the same band, and the panel's own concrete and steel from the ordinary bands when Gradcon casts them.
  // The Estimates precast types land here through ESTIMATE_TYPE_MAP; Project Geometry carries the panel count, the
  // edge length (lm) and the panel area (m²).
  { id: "precast_wall_panel", category: "PRECAST / TILT-UP", section: "PRECAST PANELS", name: "Precast / Tilt-up Wall Panel (supply, erect, prop & grout)", labour: "precast" },
  { id: "precast_column_beam", category: "PRECAST / TILT-UP", section: "PRECAST PANELS", name: "Precast Column / Beam (supply & erect)", labour: "precast" },
  { id: "precast_floor_plank", category: "PRECAST / TILT-UP", section: "PRECAST PANELS", name: "Precast Floor Plank / Hollowcore (supply & place)", labour: "precast" },
  { id: "precast_stitch_grout", category: "PRECAST / TILT-UP", section: "PRECAST JOINTS & EMBEDS", name: "Precast Stitch Joints, Grout & Embeds", labour: "precast" },

  // Suspended structure — elevated slabs/beams, deliberately separate from Foundations.
  { id: "suspended_beam", category: "SUSPENDED STRUCTURE", section: "SUSPENDED BEAMS", name: "Suspended Beam", labour: "slab_suspended" },
  { id: "suspended_slab", category: "SUSPENDED STRUCTURE", section: "SUSPENDED SLABS", name: "Suspended Slab", labour: "slab_suspended" },
  { id: "transfer_slab_beam", category: "SUSPENDED STRUCTURE", section: "SUSPENDED SLABS", name: "Transfer Slab / Beam", labour: "slab_suspended" },
  { id: "post_tensioned_slab", category: "SUSPENDED STRUCTURE", section: "SUSPENDED SLABS", name: "Post-Tensioned Slab", labour: "slab_suspended" },
  // Its own labour template (stepped riser/tread formwork, not a flat soffit — see
  // LABOUR_TEMPLATES.stairs) and its own section, since a staircase isn't really a
  // suspended slab even though it's typically propped/formed the same way.
  { id: "staircase", category: "SUSPENDED STRUCTURE", section: "STAIRS", name: "Staircase", labour: "stairs" },

  // Roof — every concrete element at roof level, its OWN category (Grady,
  // 6 Oct 2026: "INCLUDE ROOF as an element category to include all roof
  // concrete elements, including box gutters, suspended slabs propped and
  // cantilevered"). Propped and cantilevered roof slabs are separate types
  // because they are formed, propped and reinforced differently (a
  // cantilever carries its steel in the top); box gutters, parapets /
  // upstands and plant plinths are the roof's own trough, edge and hob
  // concrete. Right after SUSPENDED STRUCTURE — the roof sits on it.
  { id: "roof_slab_propped", category: "ROOF", section: "ROOF SLABS", name: "Roof Slab (propped)", labour: "slab_suspended" },
  { id: "roof_slab_cantilevered", category: "ROOF", section: "ROOF SLABS", name: "Roof Slab / Canopy (cantilevered)", labour: "slab_suspended" },
  { id: "plant_deck_slab", category: "ROOF", section: "ROOF SLABS", name: "Plant Deck / Plant Platform Slab", labour: "slab_suspended" },
  { id: "lift_overrun_slab", category: "ROOF", section: "ROOF SLABS", name: "Lift Overrun / Motor Room Slab", labour: "slab_suspended" },
  { id: "roof_beam", category: "ROOF", section: "ROOF BEAMS", name: "Roof Beam / Band Beam", labour: "slab_suspended" },
  { id: "box_gutter", category: "ROOF", section: "ROOF GUTTERS & PARAPETS", name: "Box Gutter (concrete)", labour: "slab_suspended" },
  { id: "parapet_upstand", category: "ROOF", section: "ROOF GUTTERS & PARAPETS", name: "Parapet / Upstand Wall", labour: "wall" },
  { id: "roof_plinth", category: "ROOF", section: "ROOF GUTTERS & PARAPETS", name: "Roof Plinth / Plant Kerb / Hob", labour: "slab_suspended" },

  // Screeds, toppings and hydronic heating — finishes and services laid ON a
  // slab (ground or suspended), each its OWN category (like Foundations) so
  // they are selected and summarised in their own right rather than buried
  // under a Suspended Slab. One element per distinct work type; thickness, grade and extras are
  // chosen on the card from the SCREEDS / HYDRONIC HEATING / CONCRETE / RATE
  // ITEMS bands (rule 1: every band is on every card).
  { id: "screed_bonded", category: "SCREEDS", section: "SCREEDS", name: "Sand/Cement Screed (Bonded)", labour: "screed" },
  { id: "screed_unbonded", category: "SCREEDS", section: "SCREEDS", name: "Sand/Cement Screed (Unbonded)", labour: "screed" },
  { id: "screed_floating", category: "SCREEDS", section: "SCREEDS", name: "Floating Screed (over insulation / acoustic mat)", labour: "screed" },
  { id: "screed_falls_wet", category: "SCREEDS", section: "SCREEDS", name: "Screed to Falls (Wet Areas / Balconies)", labour: "screed" },
  { id: "screed_falls_roof", category: "SCREEDS", section: "SCREEDS", name: "Roof / Podium Screed to Falls", labour: "screed" },
  { id: "screed_heated", category: "SCREEDS", section: "SCREEDS", name: "Heated Screed (over hydronic pipes)", labour: "screed" },
  { id: "screed_flowing", category: "SCREEDS", section: "SCREEDS", name: "Pumped Liquid / Flowing Screed", labour: "screed" },
  { id: "screed_anhydrite", category: "SCREEDS", section: "SCREEDS", name: "Anhydrite / Calcium Sulphate Screed", labour: "screed" },
  { id: "screed_lightweight", category: "SCREEDS", section: "SCREEDS", name: "Lightweight Screed (foamed / bead)", labour: "screed" },
  { id: "screed_fibre_polymer", category: "SCREEDS", section: "SCREEDS", name: "Fibre-Reinforced / Polymer-Modified Screed", labour: "screed" },
  { id: "screed_rapid", category: "SCREEDS", section: "SCREEDS", name: "Rapid-Drying / Fast-Set Screed", labour: "screed" },
  { id: "screed_acoustic", category: "SCREEDS", section: "SCREEDS", name: "Acoustic Screed", labour: "screed" },
  { id: "self_levelling", category: "SCREEDS", section: "SCREEDS", name: "Self-Levelling Compound", labour: "screed" },
  { id: "screed_other", category: "SCREEDS", section: "SCREEDS", name: "Screed (Other - specify)", labour: "screed" },
  { id: "topping_structural", category: "TOPPINGS", section: "TOPPINGS", name: "Structural Concrete Topping (precast / hollowcore)", labour: "topping" },
  { id: "topping_metal_deck", category: "TOPPINGS", section: "TOPPINGS", name: "Concrete Topping on Bondek / Metal Deck", labour: "topping" },
  { id: "topping_granolithic", category: "TOPPINGS", section: "TOPPINGS", name: "Granolithic / Hard-Wearing Topping", labour: "topping" },
  { id: "topping_epoxy", category: "TOPPINGS", section: "TOPPINGS", name: "Epoxy / Resin Topping", labour: "topping" },
  { id: "topping_decorative", category: "TOPPINGS", section: "TOPPINGS", name: "Decorative / Polished / Burnished Topping", labour: "topping" },
  { id: "topping_overlay", category: "TOPPINGS", section: "TOPPINGS", name: "Bonded Overlay / Resurfacing", labour: "topping" },
  { id: "topping_other", category: "TOPPINGS", section: "TOPPINGS", name: "Topping (Other - specify)", labour: "topping" },
  { id: "hydronic_in_slab", category: "HYDRONIC HEATING", section: "HYDRONIC HEATING", name: "Hydronic Heating - In-Slab", labour: "hydronic" },
  { id: "hydronic_in_screed", category: "HYDRONIC HEATING", section: "HYDRONIC HEATING", name: "Hydronic Heating - In-Screed", labour: "hydronic" },
  { id: "hydronic_panel", category: "HYDRONIC HEATING", section: "HYDRONIC HEATING", name: "Hydronic Heating - Castellated Panel System", labour: "hydronic" },

  // Specialist finishing concrete — decorative / exposed / polished work as
  // its own selectable element, like the screeds. Only these elements carry
  // the SPECIALIST FINISHING CONCRETE band (VicMix mixes and finishes).
  { id: "finish_exposed_washoff", category: "SPECIALIST FINISHING CONCRETE", section: "SPECIALIST FINISHING CONCRETE", name: "Exposed Aggregate - Wash-Off Finish (VicMix mix)", labour: "finishing" },
  { id: "finish_exposed_honed", category: "SPECIALIST FINISHING CONCRETE", section: "SPECIALIST FINISHING CONCRETE", name: "Honed / Ground Exposed Aggregate", labour: "finishing" },
  { id: "finish_polished", category: "SPECIALIST FINISHING CONCRETE", section: "SPECIALIST FINISHING CONCRETE", name: "Polished Concrete", labour: "finishing" },
  { id: "finish_burnished", category: "SPECIALIST FINISHING CONCRETE", section: "SPECIALIST FINISHING CONCRETE", name: "Burnished / Power-Trowel Finish", labour: "finishing" },
  { id: "finish_coloured", category: "SPECIALIST FINISHING CONCRETE", section: "SPECIALIST FINISHING CONCRETE", name: "Coloured (Oxide) Concrete", labour: "finishing" },
  { id: "finish_stamped", category: "SPECIALIST FINISHING CONCRETE", section: "SPECIALIST FINISHING CONCRETE", name: "Stamped / Stencilled Concrete", labour: "finishing" },
  { id: "finish_nonslip", category: "SPECIALIST FINISHING CONCRETE", section: "SPECIALIST FINISHING CONCRETE", name: "Broom / Salt / Non-Slip Finish", labour: "finishing" },
  { id: "finish_etched", category: "SPECIALIST FINISHING CONCRETE", section: "SPECIALIST FINISHING CONCRETE", name: "Acid-Wash / Sandblasted Finish", labour: "finishing" },
  { id: "finish_sealed", category: "SPECIALIST FINISHING CONCRETE", section: "SPECIALIST FINISHING CONCRETE", name: "Decorative Overlay / Sealed Finish", labour: "finishing" },
  { id: "finish_other", category: "SPECIALIST FINISHING CONCRETE", section: "SPECIALIST FINISHING CONCRETE", name: "Specialist Finish (Other - specify)", labour: "finishing" },

  // External & landscape concrete — outside the building envelope.
  // Irregular concrete constructions — a hearth, a plinth, a machine base,
  // any assembly of slabs + RC walls + starters that no single element holds.
  // Mirrors the Estimates "Irregular Concrete Constructions" group so a
  // published takeoff lands on a priced element here (see estimateImport.js).
  { id: "hearth_fireplace_base", category: "IRREGULAR CONCRETE CONSTRUCTIONS", section: "IRREGULAR CONCRETE CONSTRUCTIONS", name: "Hearth / Fireplace Base", labour: "composite" },
  { id: "plinth_machine_base", category: "IRREGULAR CONCRETE CONSTRUCTIONS", section: "IRREGULAR CONCRETE CONSTRUCTIONS", name: "Plinth / Machine Base", labour: "composite" },
  { id: "irregular_concrete_assembly", category: "IRREGULAR CONCRETE CONSTRUCTIONS", section: "IRREGULAR CONCRETE CONSTRUCTIONS", name: "Irregular Concrete Assembly (slabs + walls + starters)", labour: "composite" },
  { id: "planter_wall", category: "EXTERNAL & LANDSCAPE CONCRETE", section: "BOUNDARY & LANDSCAPE WALLS", name: "Planter Wall", labour: "wall" },
  { id: "boundary_wall", category: "EXTERNAL & LANDSCAPE CONCRETE", section: "BOUNDARY & LANDSCAPE WALLS", name: "Boundary Wall", labour: "wall" },
  { id: "retaining_wall_landscape", category: "EXTERNAL & LANDSCAPE CONCRETE", section: "BOUNDARY & LANDSCAPE WALLS", name: "Retaining Wall (Landscape)", labour: "wall" },
  { id: "driveway_hardstand", category: "EXTERNAL & LANDSCAPE CONCRETE", section: "PAVING & HARDSTAND", name: "Driveway / External Hardstand", labour: "slab_ground" },
  { id: "paths_paving", category: "EXTERNAL & LANDSCAPE CONCRETE", section: "PAVING & HARDSTAND", name: "Paths & Paving", labour: "slab_ground" },
  { id: "kerbs_channels", category: "EXTERNAL & LANDSCAPE CONCRETE", section: "PAVING & HARDSTAND", name: "Kerbs & Channels", labour: "footing" },

  // Pool construction.
  { id: "pool_wall", category: "POOL CONSTRUCTION", section: "POOL CONSTRUCTION", name: "Pool Wall", labour: "wall" },
  { id: "pool_slab", category: "POOL CONSTRUCTION", section: "POOL CONSTRUCTION", name: "Pool Slab", labour: "slab_ground" },
  { id: "spa_water_feature", category: "POOL CONSTRUCTION", section: "POOL CONSTRUCTION", name: "Spa / Water Feature", labour: "wall" },

  // Civil & infrastructure concrete structures.
  { id: "culvert", category: "CIVIL & INFRASTRUCTURE", section: "CIVIL STRUCTURES", name: "Culvert", labour: "footing" },
  { id: "headwall", category: "CIVIL & INFRASTRUCTURE", section: "CIVIL STRUCTURES", name: "Headwall", labour: "wall" },
  { id: "manhole_pit", category: "CIVIL & INFRASTRUCTURE", section: "CIVIL STRUCTURES", name: "Manhole / Pit (in-situ)", labour: "footing" },
  { id: "bridge_abutment", category: "CIVIL & INFRASTRUCTURE", section: "CIVIL STRUCTURES", name: "Bridge Abutment", labour: "wall" },

  // A lump-sum line with no takeoff behind it (Boma, 23 Nov 2026 — "+ Add custom line" in the Margin Register): a name,
  // a cost and its own margin. A real element, so it is in the grand total, the tender, the exports and the packages.
  { id: "custom_item", category: "CUSTOM ITEMS", section: "CUSTOM ITEMS", name: "Custom item (lump sum)", labour: "footing" },
];

export const CATEGORY_ORDER = [...new Set(ELEMENT_TYPES.map((t) => t.category))];
export const SECTION_ORDER = [...new Set(ELEMENT_TYPES.map((t) => t.section))];

/* ---------- Quote pipeline status ----------
 * A project's own stage through Gradcon's estimating/quoting pipeline —
 * distinct from Cost Planner's post-award project/tender status (Active/On
 * Hold/Complete, Tendering/Submitted/Won/Lost in cost-planner.html), which
 * tracks a job already won. This tracks getting there. Order below is the
 * pipeline order, used both for the Dashboard's status dropdown and for
 * "sort by status". `quote.status` defaults to QUOTE_STATUSES[0] for any
 * quote that predates this field (see Dashboard.jsx) — never rendered as
 * blank/unknown.
 */
// "Taking Off" splits the old Estimating step in two (Grady, 26 Oct 2026: "i
// want to split the status estimating to measuring and estimating"; 27 Oct
// 2026: "i want to change measuring to taking off"): the take-off from the
// drawings first, then the pricing. Both are OPEN work — the dashboard's
// opening tile, the live crew prefill and the Rates Library prompts treat
// them alike; neither pins rates. A project saved as "Estimating" before this
// keeps that status. The status was called "Measuring" for one day:
// `normalizeStatus` reads that stored value as "Taking Off" and App.jsx
// rewrites it on the quote the first time it is opened.
export const QUOTE_STATUSES = ["Queued", "Taking Off", "Estimating", "Completed Estimating", "Quoting", "Submitted", "Tendered", "Successful", "Unsuccessful", "Deadline Missed", "On Hold"];
export const QUOTE_STATUS_STYLES = {
  Queued: { bar: "bg-violet-400", dot: "bg-violet-400", text: "text-violet-600", bg: "bg-violet-50" },
  // Taking off the drawings — orange, between Queued (violet) and Estimating (red).
  "Taking Off": { bar: "bg-orange-500", dot: "bg-orange-500", text: "text-orange-700", bg: "bg-orange-50" },
  Estimating: { bar: "bg-red-500", dot: "bg-red-500", text: "text-red-600", bg: "bg-red-50" },
  // Estimate finished, quote not yet drafted — sits between Estimating (red) and Quoting (blue).
  "Completed Estimating": { bar: "bg-teal-500", dot: "bg-teal-500", text: "text-teal-700", bg: "bg-teal-50" },
  Quoting: { bar: "bg-blue-500", dot: "bg-blue-500", text: "text-blue-700", bg: "bg-blue-50" },
  // Quote finished and sent to the client — sits between Quoting (blue) and Tendered (amber).
  Submitted: { bar: "bg-sky-400", dot: "bg-sky-400", text: "text-sky-700", bg: "bg-sky-50" },
  Tendered: { bar: "bg-amber-500", dot: "bg-amber-500", text: "text-amber-700", bg: "bg-amber-50" },
  Successful: { bar: "bg-emerald-500", dot: "bg-emerald-500", text: "text-emerald-700", bg: "bg-emerald-50" },
  // Distinct from Estimating's red (now that it's taken) rather than a near-duplicate shade.
  Unsuccessful: { bar: "bg-stone-500", dot: "bg-stone-500", text: "text-stone-600", bg: "bg-stone-100" },
  // The tender date passed with nothing submitted (Grady, 9 Oct 2026). A closed
  // outcome like Unsuccessful — rates pinned, deadline clock stopped — in a
  // deep rose so it reads as a miss at a glance, apart from Estimating's red.
  "Deadline Missed": { bar: "bg-rose-700", dot: "bg-rose-700", text: "text-rose-800", bg: "bg-rose-50" },
  "On Hold": { bar: "bg-neutral-300", dot: "bg-neutral-300", text: "text-neutral-500", bg: "bg-neutral-100" },
};
/** A status name this app no longer uses, read as the one it uses now. The
 * ONE alias table: "Measuring" (26 Oct 2026) became "Taking Off" the next day. */
export const LEGACY_STATUS_NAMES = { Measuring: "Taking Off" };
/** The status to show and test for, whatever the quote row holds. */
export const normalizeStatus = (status) => (status && LEGACY_STATUS_NAMES[status]) || status;

/* ---------- Planner priority (Planner tab — see components/PlannerView.jsx) ---------- */
export const PLANNER_PRIORITIES = ["Urgent", "High", "Medium", "Low"];
export const PLANNER_PRIORITY_STYLES = {
  Urgent: { text: "text-red-600", bg: "bg-red-50", dot: "bg-red-500" },
  High: { text: "text-orange-600", bg: "bg-orange-50", dot: "bg-orange-500" },
  Medium: { text: "text-amber-600", bg: "bg-amber-50", dot: "bg-amber-400" },
  Low: { text: "text-neutral-500", bg: "bg-neutral-100", dot: "bg-neutral-300" },
};

/* ---------- Overhead/contingency/margin ladder ----------
 * Applied in sequence: Direct Cost -> (+Overheads% +Contingency%) ->
 * Subtotal -> /(1-margin) -> Sell ex GST -> *1.1 -> Sell inc GST.
 * Percentages are always stored as fractions (0.08, not 8) — see
 * CLAUDE.md "the 15-vs-0.15 gotcha" before touching this.
 */
export const MARGIN_STEPS = [0.10, 0.15, 0.20, 0.25, 0.30, 0.35, 0.40];
/* Gradcon's agreed house margin. This is the rung the Quote Summary
 * highlights, the one the Dashboard's "Total sell" column and $/m² are struck
 * at, and the one the External and Tender quotes allocate their line prices
 * from — so changing it moves every headline sell figure in the app.
 * Margin is on the SELL price, not a markup on cost: 25% margin is cost
 * ÷ 0.75, which is a 33.33% markup (see computeMarginLadder). A saved
 * Settings value ("Default margin %") overrides this per install — see
 * getDefaultMargin() — so an install that has one keeps it until it is
 * changed there too. */
export const DEFAULT_MARGIN = 0.25;
export const GST_RATE = 0.10; // Australian GST — change here if this is ever used outside AU
