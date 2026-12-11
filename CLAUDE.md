# Gradcon Estimator — instructions for Claude Code

This is Gradcon Concrete Constructions' estimating tool: pick a structural
element from a dropdown, the entire material/reo/formwork/labour catalog
for that element rolls out below it, fill in quantities, and everything
rolls up live into a quote (element → section → grand total → margin
ladder). It's a React + Vite + Tailwind app, built to replace an Excel
workbook that did the same thing with formulas.

Read this whole file before changing anything in `src/lib/costing.js` or
`src/data/catalog.js` — the costing rules below aren't arbitrary, they're
what a real Excel workbook got wrong once and had corrected. Breaking one
of them silently produces a wrong quote, not a crash.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm run verify      # re-runs the costing regression checks — do this after ANY change to catalog.js or costing.js
npm run build        # production build
```

`npm run verify` runs `scripts/verify.mjs` in plain Node — no browser, no
build step. It caught two real bugs during development (a duplicate
"Pump" resource key silently overwriting itself, and Trench Mesh/Square
Mesh/Stock Bar being costed off tonnage instead of their catalog $/unit
price). Treat a red `verify` run the same as a broken build.

## Architecture

```
src/
  data/catalog.js       — ALL domain data. No React, no logic. Plain arrays/objects.
  lib/costing.js         — ALL domain logic. Pure functions, no React, no DOM.
  lib/storage.js          — the ONE hook that talks to localStorage.
  components/              — presentation only. Should not contain business rules
                             (a component multiplying qty * rate itself, instead of
                             calling computeElementCost, is a bug waiting to diverge).
  App.jsx                    — composition root: wires storage + costing + components together.
scripts/verify.mjs            — Node-runnable regression checks for lib/costing.js.
```

**Why data/logic/UI are split like this:** `data/catalog.js` and
`lib/costing.js` have zero React or DOM dependency, so they can be
imported directly by plain Node (`scripts/verify.mjs` does exactly this).
That's what makes fast, no-browser regression testing possible. If you
move costing logic into a component (e.g. compute a row's cost inline in
`CategoryBlock.jsx` instead of via `computeElementCost`), you lose that
safety net silently. Keep all cost arithmetic in `lib/costing.js`.

## Costing rules (the part that's easy to get subtly wrong)

1. **Every product in `FULL_CATALOG` is shown on every element type, always.**
   There is no per-element filtering of which categories or products
   apply — that was a deliberate decision (Grady wants to see the whole
   catalog and decide per job what applies, not have the tool guess).
   A blank quantity costs $0 and contributes nothing — that's what makes
   showing the whole catalog on every tab harmless. **Do not add
   per-element-type filtering of catalog rows** without checking that's
   actually what's wanted; it was explicitly requested to be removed once
   already (see git history / prior conversation) after an earlier
   version tried to curate a subset per element type. **One explicit
   exception, by request (15 Sep 2026):** a category carrying `visibleFor:
   [<element categories>]` renders and costs ONLY on elements of those
   categories — today `SPECIALIST FINISHING CONCRETE` (on the Specialist
   Finishing Concrete elements) and `PRELIMINARIES` (on the Preliminaries
   elements — traffic management, temporary access, site establishment,
   supervision and so on, added 17 Sep 2026; those elements are first in the
   dropdown and use the `prelims` crew-sheet template). `categoryAppliesTo(cat, item)`
   in `costing.js` is the ONE test; `computeElementCost`, `ElementCard`,
   `PrintQuoteReport`, `exportQuote` and the Cost Planner publish all use it,
   so a hidden band can never carry invisible money (verify-covered).

2. **Only `PROCESSED BAR` costs off Total Weight, and only `SQUARE MESH`
   costs off Total Area.** Processed Bar's catalog `unitCost` is genuinely
   $/tonne (`weightBasis: true`). Square Mesh's `unitCost` is genuinely
   $/sheet, but the estimator enters **m² of coverage**, not a sheet count
   — `areaBasis: true` tells `computeRowTotal` to cost it as
   `ceil(qty / sheetArea) * unitCost` (sheets are bought whole, so this
   always rounds up; `sheetArea` — 14.4 m², a standard 6.0×2.4m sheet — is
   a per-product catalog/rate field, editable in the Rates modal like
   `unitWeight`). No other category costs off tonnage or area —
   Trench Mesh and Stock Bar also carry a `unitWeight`, but their catalog
   price is per length / bar (metres typed, whole lengths / bars bought — see
   the end of this rule), not per tonne;
   that leftover `unitWeight` exists purely so the UI can show informational
   tonnage (useful for delivery planning). **`computeRowTotal` in
   `costing.js` is the ONE place that implements all three rules — always
   call it (from `computeElementCost`, `CategoryBlock.jsx`,
   `PrintQuoteReport.jsx`) rather than recomputing a row total inline
   anywhere else, or the three will eventually disagree.** If you add a new
   weight- or area-priced category, set the matching flag in `catalog.js`.
   If you're unsure whether a category should be `true` on either flag, it
   almost certainly shouldn't be — only Processed Bar and Square Mesh are.

   **TRENCH MESH is typed in METRES and bought in whole 6 m lengths** (Boma,
   24 Nov 2026, on "4 Bar-L12TM · length · 105.84 · $41.19 = $4,359.55":
   "rates are for single bar lengths and was quoted as lm. check this doesnt
   affecct all projects"). The band's price and weight are per 6 m LENGTH and
   its unit read "length", so a lineal-metre figure priced as that many
   lengths: a read-only audit of the 40 live projects found trench mesh on 21
   (57 rows, 42 of them fractional — plainly metres), $168,782 of direct cost
   where whole lengths are $29,055. The band carries `metresEntry: true,
   stockLengthM: 6, stockName: "length"` (its OWN flag, not `lengthBasis`: the
   Rates modal and the Rates Library still edit $ per length, and the rate KEY
   keeps the unit "length" — keys are never renamed) and prices as
   `ceil(metres ÷ 6) × $/length`: `stockLengthOf(key)` names the band's stock
   length, `rowRate` lays it on EVERY row as `barLength` (a saved rates row
   predates the field), `computeRowTotal`, `computeElementReinforcementTonnes`
   and `CategoryBlock` read it as they do a stock bar's. **Every row is read
   that way, saved ones included** (Boma, same day: "apply to all the projects
   with trench mesh") — no project row was rewritten; the reading changed, so
   the Dashboard, the reports and a submitted quote's figures all moved down
   by the difference (a Tender Quote's stored prices are a snapshot and show
   the drift). A saved figure that really was a COUNT of lengths cannot be
   told from metres (15 of the 57 were whole numbers), so a row is CONFIRMED
   by a mark, `item.qtyBasis[key] === "m"`, written by `typedQtyItem` (the ONE
   typing rule, `ElementCard.setQty`: a blank row that takes a figure is
   confirmed, a cleared row forgets its mark, an unanswered row being retyped
   stays unanswered), by the Estimates bridge (which now writes the METRES,
   not `ceil(lm ÷ 6)`, and merges the marks when cards combine) and by the two
   answers: `confirmMetresPatch` ("✓ Metres is right") and
   `lengthsToMetresPatch` ("it was N lengths" → N × 6 m, priced as before,
   never applied twice). `isUnconfirmedStockRow` is the ONE test and
   `unconfirmedStockRows(items, rates)` the project's list (`before` = the
   old qty × $, `now`, `lengths`, `whole`): the row shows `stock-unconfirmed`
   with both answers and `StockMetresNotice` (`stock-metres-notice`, top of
   the editor, clearable — `NOTICE_IDS.stockMetres`, signature = the rows and
   their figures) lists them with before → now, "it was N lengths" per row and
   "All N are metres". The band reads Lengths · kg / length · $ / length
   (`columnBasis`), the unit cell "m", the Total prints "18 lengths × $41.19",
   and the print report and exports print `rowUnit` ("m") with `stockNote`
   (" — 18 × 6 m lengths"). A tab on a build from before this still prices and
   imports in lengths until it reloads. `verify.mjs` covers the screenshot row
   (empty, stale and default rates), the exact-length boundary, the tonnage,
   the typing rule, both answers, the list, the bridge and the wiring;
   `test-trench-metres.mjs` proves the banner, the band, both answers, a new
   figure and a cleared row (19 checks).

3. **Percentages are fractions, not whole numbers.** `overheadPct: 0.08`
   means 8%, not `8`. A whole-number entry displayed with a `%` format
   but stored as `8` would multiply through as 800%. This bit the
   original Excel workbook once. There's no UI validation preventing
   someone typing `8` instead of `0.08` in the Overheads/Contingency
   inputs right now — if you're touching `QuoteSummary.jsx`, consider
   whether the input should divide by 100 for a more human-friendly "type
   8 for 8%" UX, but if you do, update `computeMarginLadder`'s callers
   consistently (don't have some callers pass fractions and others
   percentages).

4. **The margin ladder divides, it doesn't multiply.** Sell price =
   `subtotal / (1 - margin)`, not `subtotal * (1 + margin)`. A 30% margin
   on cost is not the same number as a 30% markup — this app implements
   margin-on-sell-price (the construction-industry convention Gradcon
   uses), matching the original workbook. See
   `computeMarginLadder` in `costing.js`.

5. **`RESOURCE_COLS` has two entries named "Pump"** (`pump_hr` and
   `pump_m3` — the catalog prices pumping both per hour and per m³ of
   concrete pumped). They're distinguished by `key`, not `name`. Anywhere
   you index labour data by resource, **use `key`, never `name` alone** —
   keying by name was a real bug during development (the `pump_hr`
   column's totals silently went missing because a `{name: column}` map
   only kept the last "Pump" entry). If you add another resource that
   shares a name with an existing one, give it a distinct `key` and check
   `verify.mjs`'s "BOTH Pump columns" test still passes as a pattern to
   follow.

6. **Rate lookups always fall back to the catalog default.** Use
   `lookupRate(rates, key, fallback)` (or the same `rates[key] || fallback`
   pattern) everywhere a rate is read — never index into the `rates`
   object directly and assume the key exists. This matters because a
   user's saved `rates` blob in localStorage predates any future catalog
   additions; a missing key should degrade to the catalog default, not
   render blank/undefined pricing. `verify.mjs` has a test for this
   ("falls back to catalog default rather than $0") — keep it passing.

   **The fallback is `catalogRate(p)`, never an object spelled inline**
   (12 Nov 2026, 41 Wildcoast Road — two windows on the same project showed
   different totals): each call site used to spell its own subset of the
   catalog fields and they had drifted — `computeElementCost` left out
   `barLength`, so a stock bar the saved rates row did not list yet (the R8
   ligatures, added that day; the live row carried 145 of the 412 products)
   priced on the card's ROW as whole 6 m bars (13 × $4.33 = $56.29) and in the
   element TOTAL and band header as metres × $/bar (72.53 × $4.33 = $314.05);
   and none carried `minQty`, so a pump's "4 hr min" (rule 8) was never billed
   on an install whose rates predate the pumping rows. `catalogRate(p)` in
   `costing.js` returns `{unitCost, unitWeight, sheetArea, barLength, minQty}`
   and is what `defaultRates()`, `computeElementCost`,
   `computeElementReinforcementTonnes`, `subcontractQuoteLines`,
   `CategoryBlock`, `PrintQuoteReport`, `exportQuote` and `AdditionalItems`
   pass. `verify.mjs` prices every product that carries a bar length, a
   minimum or a sheet area against an EMPTY rates row and requires the same
   figure as the catalog's, and fails if a call site spells the object again;
   `test-rate-fallback.mjs` proves the row, the band header and the element
   total agree in the browser. (Read-only check of the 32 live projects on
   the day: one element moved, that Strip Footings, by −$257.76; no pinned
   project moved.) **A new catalog field a row is priced by goes into
   `catalogRate` and nowhere else.**

7. **Concrete delivery fees are auto-applied, per the Holcim schedule.**
   Three CONCRETE rows cost themselves from the element's poured volume
   rather than being typed: **Minimum cartage** (the poured volume is
   divided by `MIN_CARTAGE_THRESHOLD_M3` = 4 m³ into whole loads, and the
   REMAINDER of that division — a part load — is charged $80 per m³ it is
   short of 4; a volume that divides evenly leaves no remainder and costs
   nothing, so 11 m³ → 2 loads + 3 m³ → 1 m³ short → $80, while 12 m³ →
   nothing), the **production & transport surcharge** and the
   **environment levy** (both flat $/m³ on every delivered m³).
   `TRUCK_LOAD_M3` and the "Concrete truck load size" production rate no
   longer feed minimum cartage — the divisor is the 4 m³ minimum itself. Typing a Qty on any of those rows takes that row
   fully manual — that's how a known delivery split is priced exactly.
   None of the three count towards `concreteQty` (they're fees, not
   poured volume), and none is charged on the others. See
   `autoMinimumCartage` / `autoConcreteSurcharge` / `autoEnvironmentLevy`
   in `costing.js` — each has exactly ONE implementation, called by
   `computeElementCost`, `CategoryBlock.jsx` and `PrintQuoteReport.jsx`.

   **VicMix charges work the same way on the `SPECIALIST FINISHING
   CONCRETE` band**: `autoPigmentWashout` ($40 + GST per Maxi truck of
   PIGMENTED mix — charcoal / half black / black / oxide; "Ivory" is a
   cement, not a pigment — trucks = ceil(m³ / "VicMix Maxi truck load size"))
   and `autoSpecialistShortLoad` (one charge when the pour is under the
   "VicMix minimum delivery" production rate; VicMix does not publish the
   amount, so it seeds $0). Each has ONE implementation, called by
   `computeElementCost`, `CategoryBlock.jsx`, `PrintQuoteReport.jsx` and
   `exportQuote.js`; a typed Qty takes the row manual. Specialist m³ IS
   poured concrete for `rowContext` (kg/m³ steel), `labourQuantities` and
   `concreteQty`, but NEVER for the Holcim fees above (different supplier).
   The Rates Library's "Specialist concrete" section lists every product by
   the same name so its prices govern Quotes through `ratesLibrarySync`;
   `verify.mjs` fails if the two lists drift.

   **Finished pavements & concrete finishes are $/m² installed allowances**
   (`FINISHED PAVEMENTS & CONCRETE FINISHES`, scope "always", on every card —
   Grady, 13 Oct 2026, from published 2026 Melbourne contractor guides and his
   own cost build-up): preliminary estimating allowances ex GST, never
   confirmed subcontractor quotations — exposed aggregate standard / premium
   / difficult access, ordinary grey, coloured, stamped / stencilled,
   polished, burnished, honed, sealer only, and six "Build-up:" component
   rows (concrete supply with decorative aggregate, mesh, edge formwork,
   placement and finish, joints, curing and sealing — their midpoints sum
   inside the indicative $116–172/m²). The headline row is the recommended
   $180/m² for a standard 100 mm reinforced carport pavement (budget
   allowance with contingency, structural confirmation required). A guide
   stated incl. GST is seeded ex GST; a figure no guide covers says so in its
   name. The Rates Library's "Finished pavements & concrete finishes" section
   (`finishRates`, a `PRICED_SECTIONS` entry of `ratesLibrarySync.js`) lists
   the same names, so its figures govern Quotes; `verify.mjs` fails if the
   two lists drift.
   **Permeable paving is on the band** (Boma, 20 Nov 2026, from a finishes
   schedule — EF 03 driveway / carport "Permeable Paving, sealer TBC, min. P4
   slip rating"; EF 04 crossover is the exposed aggregate already there):
   (the figures in this paragraph are the 20–21 Nov seeds and build-ups; every
   row was moved to the TOP of its range the next day — see the end of this
   rule) permeable pavers / permeable concrete $182/m² (Antonio PrimeScape's
   "Paving Prices Melbourne 2026", updated Nov 2026: $170–230 supplied and
   laid INCLUDING GST, typ. $200 → ex GST), resin-bound stone $175 and gravel
   grid $110 (Quartz Coatings' "Permeable Paving Guide 2026": $150–200 and
   $90–130, GST basis not stated — the names say "confirm"), and "Slip-
   resistant finish to P4" at $0 because no guide publishes a rate — the name
   says so. The sources are in the catalog comment. **Two RECOMMENDED tender
   allowances for that schedule** (Boma, 21 Nov 2026, his own build-up ex GST
   — direct construction allowances with a small contingency, before overhead
   and margin; never a published rate or a subcontractor quote, and the names
   say "build-up"): permeable paving, vehicle-rated, sealed, P4 — driveway /
   carport $230/m² (materials $85, labour $65, bedding / base $40, sealer &
   P4 $15, waste / plant $10 = $215 + $15 contingency; indicative $180–280)
   and exposed aggregate concrete, sealed, P4 — crossover $195/m² ($65 + $65 +
   $30 + $15 + $10 = $185 + $10; indicative $150–230; council thickness and
   reinforcement to confirm). Both exclude major excavation, drainage, permits
   and traffic management. They are whole rates: the components are in the
   catalog comment, not separate rows (an element carrying a rate AND its
   components would buy the pavement twice). The band is 23 rows.
   **Every rate sits at the TOP of its range, and the card's Unit $ is typed
   in place** (Boma, 21 Nov 2026, after not finding the rows in the library:
   "i want you to always adopt the higher range and make it editable here and
   the update should cross reference to the rates library"). (a) **Top of
   range — a standing rule for this band and for any allowance seeded from a
   published range**: a row whose name states a range is seeded at its upper
   figure ($130–185 → $185; a "+" ceiling at the figure before it; a range
   stated incl. GST at its top ÷ 1.1, so $100–210 incl. → $190.91), the honed
   row between the burnished and polished tops ($102.50), the six build-up
   rows at their tops (sum $172) and the two recommended tender allowances at
   the top of their indicative ranges ($280 and $230 — the build-ups of $230
   and $195 stay in the label); the $180 carport headline states no range and
   stands. A `name` is the rate KEY and is never renamed, so a row whose name
   quotes an old "typ." figure is an OBJECT row with a `label` (the library's
   item carries the same `label`; `editableTable` shows `it.label || it.p`).
   A SAVED library moves once — `migrateFinishUpper` (`finishUpper = 1`, both
   load paths): a row still on the figure it was seeded with (`was` on the
   item) takes the new one, a figure typed by hand is left alone; the Quotes
   sync then logs the moves and every project with elements is asked rate by
   rate, as for any library change. (b) **`librarySection` / `libraryAnchor`
   on a catalog band** name the Rates Library section that governs it
   (`finishRates` / `sec-finish-rates` — the first such band): `CategoryBlock`
   renders its Unit $ as `CommitNumInput` (`atoms.jsx`: the draft is committed
   on blur / Enter, ONE write and one logged change, never one per digit;
   `library-rate`, `data-key`) and a line under the band note
   (`band-library`: what typing does, **Open this section in the Rates
   Library** `band-library-open`, the outcome `band-library-note`).
   `setLibraryRate` in `ProjectEditor`: `typedRatePatch(quote, key, n)`
   (`rateChanges.js` — `quote.ratesTyped[key] = n`, so
   `pendingRateChanges` never asks the project about its OWN figure while the
   library still holds it, and a figure it had kept for that key is released)
   then **`writeLibraryPrice(section, name, cost)`** (`src/lib/libraryWrite.js`
   — `patchLibraryPrice` is the pure part): this browser's copy of the library
   at once, then the cloud row — ONE section patched through
   `estimator_kv_merge` (else a read-merge-write), built on the CLOUD's copy,
   after which this browser's copy becomes the cloud's library with the figure
   (never an older local copy) and the window's own library sync is told
   (a `storage` event), so the live rate moves and the change is logged for
   the other projects. The card NEVER writes the shared rates for such a row
   (the sync would snap it back); with no library anywhere it falls back to
   the plain rate and says so. **A project whose rates are pinned by its
   status keeps the figure on its own copy** — the library is untouched and
   the band says so. The library page takes a card's write at once (its
   `storage` listener adopts a newer copy unless a library box has the focus)
   and opens the requested section (`gradcon-rates-library-open`, a one-shot
   read on load, focus and the storage event; `openRequestedSection`).
   `verify.mjs` pins every row against its range, the labels, the one-time
   move, the write (one section, the cloud's copy, the fallbacks), the settle
   rule and the wiring; `test-finish-rates.mjs` proves the saved library's
   move, the 23 typed cells, no write per keystroke, Enter → library → live
   rate → row, the single logged change, the link opening the section, the
   other project asked and the typing one not, and a submitted project
   keeping its own figure (17 checks).

8. **Contract minimums bill through `computeRowTotal`.** A product can
   carry a `minQty` (the 7th field in its catalog row) — a "4 hour min"
   pump bills 4 hours for a 1-hour job. `computeRowTotal` raises the
   quantity to `minQty` before any weight/area/length basis applies, and
   only when the row has a quantity at all (a blank row still costs
   nothing). Every CONCRETE PUMPING rate and minimum comes from the
   supplier's schedule and is editable in the Rates modal.

9. **Reinforcement can be priced off a RATE instead of a schedule.**
   `REINFORCEMENT BY RATE` is the only `volumeRateBasis: true` category: its
   Qty is entered as **kg of steel per m³ of concrete** and it costs as
   `(qty * concreteM3 / 1000) * unitCost` (`unitCost` is $/tonne, as for
   Processed Bar in rule 2). This is the one basis whose cost depends on
   *another* category's quantities — the element's own CONCRETE rows — so
   `computeRowTotal` takes a 4th `ctx` argument that every caller builds with
   **`rowContext(item)`**. If you add a `computeRowTotal` call, pass that ctx;
   omitting it silently prices every rate row at $0 (it degrades to zero
   rather than `NaN`, so nothing crashes — it just quietly costs nothing).
   The delivery-fee rows are not poured volume (`pouredVolume` excludes
   them), so the levy and surcharge never inflate the steel.
   `computeElementReinforcementTonnes` counts these rows too, so a
   rate-priced element still drives steel-fixing crew days like a bar-listed
   one. These rows are an **alternative** to bar-listing, not an addition —
   an element carrying both a schedule and a rate buys its steel twice. That
   isn't enforced (a blank row costs nothing, exactly like every other row);
   the category label says so on its face instead.

10. **GST is hardcoded at 10%** (`GST_RATE` in `catalog.js`). This is an
   Australian tool. If this is ever adapted for another market, that's
   the one place to change — but check every place `GST_RATE` or `* 1.1`
   is used (currently just `computeMarginLadder`).

## How to extend

- **FORMWORK follows Grady's 22 Oct 2026 pattern** ("i want the formwork to
  adopt this pattern going forward … remove the beam fold rather let's work on
  the depth instead"): every product is an OBJECT row `{name, unit, unitCost,
  group, label?, legacy?}` — `group` is the APPLICATION (Ground slabs /
  Suspended / Vertical / Other, in that order; the band shows a group header
  row, `product-group`, the Rates modal and the Rates Library the same
  groups), `name` is the rate KEY and is never renamed (a saved quote holds
  its quantities under it), `label` is what the card / modal / report show
  (`productLabel(p)`). Ground-slab edgeform splits by DEPTH: "Edgeform" (m,
  up to 400 mm, $25/lm) and "Edgeform >400mm deep" (m², $250); suspended work
  keeps THREE rates — "Conventional" (soffit, $200/m²), "Bondek" ($150/m²),
  "Edgeform (suspended)" ($50 per LINEAL METRE, Grady: "suspended edgeforms
  should be lm"); Vertical and Other carry the sheet's figures (Columns
  $1,500, Crane truck $2,500, "Scaffold hire (set-up)" $600 each, Handrail
  $50/lm). The two "Beam/fold sides" rows and the per-day "Scaffold Hire" are
  `legacy: true`: `visibleProducts(cat, item)` shows a retired row ONLY on an
  element still carrying a quantity on it (marked "retired"), it still costs
  there (`defaultRates()` seeds every product, retired too), and the Rates
  modal and the library never list it. The bridge prices a beam / fold side
  by depth (`edgeDepthMm` / `edgeProductForDepth` in `estimateImport.js`:
  up to 400 mm → lineal metres = m² ÷ depth on "Edgeform", over → the m²
  row; no depth stated → the m² row with a flag). The library's
  `FORMWORK_LEGACY_ITEMS` carry `g` (the group) and a `note`; `editableTable`
  prints a group row (`opts.groupOf`); `migrateFormworkPattern` moves a saved
  library onto the sheet's figures ONCE (`formworkPattern = 2`, both load
  paths), after which the sync logs the moves and every project is prompted
  rate by rate. `verify.mjs` pins the order, the units, the seeds, the retired
  behaviour and the library ↔ catalog names; `test-formwork-pattern.mjs`
  proves the library table, the move, the band and the modal.
  **Void formers are a FORMWORK group of their own, SUPPLY per m²** (Grady,
  4 Nov 2026: "add void formers cost as formwork with the best applicable
  rates per square meter"): group "Void formers", between Suspended and
  Vertical — EPS waffle pods 150 / 225 / 300 / 375 mm, honeycomb cardboard
  void formers 50 / 75 / 100 / 125 / 150 / 200 mm, a dome (Cupolex-type) row
  and an EPS sheet / block row. Every row is `m2` and prices the SUPPLY ex
  GST; laying is crew-sheet labour, because the m² joins the Boxing row's
  `lq.formworkMeasure` like every other FORMWORK m² row. The seeds come from
  published supplier lists read on 4 Nov 2026 and are stated in the catalog
  comment and the library's row notes: Auscon's 1090 × 1090 pod list prices
  ($14.00 / $14.99 / $16.00 / $27.00) plus one 4-way star spacer per pod
  ($1.65) ÷ 1.188 m² + 5 % cutting waste; Allcon's bagged 2400 × 1200
  cardboard sheets ex GST ($61.40 / $79.80 / $79.80 / $120.50 / $131.20 /
  $146.00) ÷ 2.88 m² + 5 % waste. No supplier publishes a dome or EPS block
  rate, so those two rows seed $0 and SAY SO in their label ("no published
  rate, enter the supplier's quote per m²") — never a remembered figure. The
  Rates Library's Formwork table carries the same rows (`FORMWORK_LEGACY_ITEMS`,
  `g: "Void formers"`, a stored library gains them through `backfill`), so
  its figures govern Quotes through `ratesLibrarySync`; the Estimates bridge
  does not map void formers (Estimates' "EPS / void former" is a formwork
  SYSTEM choice that never reaches the line's material) — they are measured
  on the card. `verify.mjs` pins the group order, the twelve rows' units and
  seeds, the $0 labels, 120 m² of 225 pods = $1,800 and the Boxing prefill;
  `test-void-formers.mjs` proves the band, the cost, the crew Qty, the Rates
  modal and the library table.
- **Add a new material product:** add a row to the relevant category's
  `products` array in `catalog.js` — `[name, unit, unitWeight, unitCost]`,
  `unitWeight`/`unitCost` are `null` if not applicable. It will
  automatically appear on every element card and in the Rates modal; no
  other file needs to change.

- **Add a new material category:** add an object to `FULL_CATALOG`
  (`{ key, weightBasis, products }`) — it renders automatically via the
  `FULL_CATALOG.map(...)` in `ElementCard.jsx`. Decide `weightBasis`
  carefully — see rule 2 above.

- **Add a new element type (tab):** add an entry to `ELEMENT_TYPES` in
  `catalog.js` with a `category` (the broad, foldable group shown as
  optgroups in the Add-Element dropdown and as the outer fold in
  QuoteSummary — e.g. `FOUNDATIONS`, `SUSPENDED STRUCTURE`), a `section`
  (the finer sub-group nested under category in QuoteSummary — existing
  or new), and a `labour` key pointing at one of the `LABOUR_TEMPLATES`
  (or a new one, if the task sequence genuinely differs — e.g.
  ground-bearing slabs pour blinding and lay poly; suspended slabs prop
  and strip formwork instead; excavation-only elements don't pour
  concrete at all). Both `category` and `section` are required — `npm run
  verify` fails an entry missing either. Keep new entries in roughly
  ground-up construction order in the array (earthworks → foundations →
  retention → substructure → vertical structure → suspended structure →
  external/landscape → pool → civil) — that order is what the dropdown
  and summary display, and it's meaningful to an estimator scanning the
  list. `ELEMENT_TYPES` is deliberately comprehensive — every
  concrete/structural element Gradcon might meet across any building or
  civil project, not curated per job (see rule 1).

- **The crew sheet is in Grady's words** (22 Oct 2026: "add and use Grady
  specific tones on the uploaded labour sections of each line item"):
  `CREW_SHEET_TASKS` / `GRADY_CREW_TASKS` in `catalog.js` — Site setup,
  Delivery of materials (yard works), Excavation & prep base, Remove soil,
  Blinding concrete, Tie reo, Pour concrete, Finish concrete surfaces, Site
  clean and tidy, Stripping (formwork), Collection of materials, Yard works,
  Boxing, one spare row — on every element but the preliminaries. Every Qty
  PREFILLS from the element's own fields through `taskRowMeta` (its `source`
  names the field on the row's hover) and stays editable: excavation and
  soil removal from the OTHER ALLOWANCES lines, blinding from the CONCRETE
  "Blinding concrete" row, tie reo from the tonnage, the pour from the poured
  m³ LESS the blinding (`lq.pourM3`, only while the sheet carries a blinding
  row), finishing from the mesh area, stripping from the formed m², **Boxing
  from everything entered on the FORMWORK band** — `lq.formworkMeasure` = the
  m² rows + the lineal-metre rows, unit "m²/lm". `TASK_MATCHERS` holds the
  name tests. The handover pass writes its delivery / boxing / collection
  man-days INTO those rows (`MATERIAL_ROW` / `BOXING_ROW` / `TOOL_ROW` in
  `handover.js`) and renames a spare row only when the sheet lacks them.
  **An element saved with the earlier names is brought onto the sheet once**
  (`upgradeCrewTasks`, `CREW_TASKS_VER` 3, run by `ElementCard` on mount):
  `LEGACY_TASK_RENAMES` renames in place — ids and every cell kept, so the
  handover record and typed figures survive — the missing rows are added and
  the sheet is put in Grady's order (his rows, then any row the estimator
  named, the spare rows last); the preliminaries sheet is left alone.
  **Blinding is decided on the crew sheet** ("we should be able to click, add
  blinding or not … if not checked to be added, both blinding material and
  labour should not form part of the overall amounts"): the Blinding concrete
  row carries the "Blinding added" tick (`item.blindingIncluded`, undefined /
  true = in, `false` = out; `blindingIncluded(item)` is the ONE test,
  `isBlindingProduct(cat, p)` the ONE reading of the catalog row). Unticked,
  `computeElementCost` leaves out the blinding material row, the blinding crew
  row's cells and its share of the Holcim fees (`pouredVolume` skips it), the
  row's Qty reads 0 and the card states `excludedBlinding` ("Blinding not
  added: $…"); the CONCRETE band, the print report and the exports mark the
  row "not added (crew sheet)" at $0. The typed figures are never touched, so
  ticking again restores the money exactly. `verify.mjs` covers the names,
  every prefill source, the upgrade, the handover rows and the tick;
  `test-crew-sheet.mjs` proves the sheet, the override, the tick and the
  upgrade in the browser.
  **The Qty prefill does not depend on "Auto from quantities"** (22 Oct
  2026: an excavation of 22 m³ never showed on the Excavation & prep base row
  while the toggle was off) — the toggle governs the crew-day cells only; the
  Qty placeholder always reads the element's fields through `taskRowMeta`.
  **BLINDING is its own band on the card, right under CONCRETE** (Grady,
  22 Oct 2026: "clearly differentiate blinding for beams internally and edge
  beams and then the overall slab … individual checkboxes … enter the depth
  of blinding and width then this autofills the volume in the labour
  section"; then "lets add Blinding as a separate item here and what is
  filled here should autopopulate in the labour row"): `BlindingBand.jsx`
  shows the parts the ELEMENT ALLOWS (`blindingPartsFor(item)`, read off its
  type — Grady, same day: "strips dont have slabs … blinding should be
  applied according to what that element allows. columns shouldnt have
  blinding"): a ground slab or raft (every `slab_ground` type) blinds under
  its Slab (plan area × depth), Edge beams and Internal beams (total run ×
  width × depth); a strip, ground, edge, internal or capping beam, a
  retaining / boundary / planter wall, a headwall or abutment under its
  Footing run; a pad, stump or pile cap, a column base plate or anchor block
  under its Pad / cap area; a hearth, plinth, culvert or pit under its Base
  area; a kerb under its Kerb run; a column, a wall, a pile, anything
  suspended, a roof, stairs, screeds, toppings, finishes, heating, earthworks
  and the preliminaries have NO band at all (the component returns null and a
  stray figure under another part is ignored). `BLINDING_PARTS` holds every
  part definition; each shown part has its own
  tick (`item.blinding[part].on`: undefined / true = in, false = out, the
  master "Blinding added" reading) and figures (`areaM2` / `lengthM` /
  `widthMm` / `tMm`, stamped on the work trail as `blinding:<part>:<field>`).
  `blindingBuildUp(item)` in `costing.js` is the ONE arithmetic and
  `autoBlindingConcrete(item, rates)` the ONE auto row: the CONCRETE
  "Blinding concrete" row costs itself as the build-up's m³ while nothing is
  typed on it (a typed Qty takes it manual, as on every auto row;
  `computeElementCost`, `CategoryBlock` — amber placeholder —,
  `PrintQuoteReport` and `exportQuote` all call it), `pouredVolume` counts it
  (Holcim fees), `labourQuantities` feeds it to the crew sheet's Blinding row
  Qty, and the master tick leaves all of it out (`excludedBlinding`). The
  band's header reads the m³ and the $. **The build-up is priced on the
  BLINDING band, never shown on the CONCRETE row** (Grady, 6 Nov 2026:
  "blinding concrete should not be automatically entered anymore under the
  concrete as we have a separate row for blinding"): `computeElementCost`
  lands the auto row's money under `BLINDING_BAND_KEY` = "BLINDING" in
  `categoryTotals` / `excludedTotals` (the CONCRETE band's scope rule, a
  supply), so the CONCRETE band's header carries only its own rows and the
  Holcim fees (which still count the build-up as poured m³);
  `CategoryBlock` puts NO amber placeholder on the CONCRETE "Blinding
  concrete" row — it reads "on the BLINDING band — N m³"
  (`blinding-on-band`) while the band carries a build-up and the row is
  blank; a figure typed on the row is the estimator's own, replaces the
  band's build-up (nothing lands on the band) and is flagged "typed —
  replaces the band's build-up" (`blinding-typed-override`); the print
  report, `exportQuote` and the project bundle label the line "Blinding
  concrete (BLINDING band — build-up: …)". `verify.mjs` covers the
  arithmetic, the auto row, the band key, the CONCRETE band without it, the
  crew Qty, the typed override and the master tick;
  `test-blinding-buildup.mjs` proves the band, the prefill, the bare CONCRETE
  row with its note and an untick in the browser. **A blinding row can be
  added by hand** (Grady, 6 Nov 2026: "add another custom blinding where i
  manually enter another row instead of having just the default one"): the
  band's "+ Add a blinding row" (`blinding-add-custom`) writes
  `item.blinding["custom:<id>"] = {name, kind: "area" | "run", areaM2 |
  lengthM + widthMm, tMm, on}` through the same `onPart` writer as a default
  part; `customBlindingParts(item)` (`CUSTOM_BLINDING_PREFIX`) is the ONE
  reading and `blindingBuildUp` appends them AFTER the element's allowed parts
  (an element that does not blind — a column — ignores them), so they price on
  the band, feed the crew Qty and the Holcim fees and obey the master tick
  like any part. The row carries a name box (`blinding-<key>-name`, blank =
  "Custom blinding"), a kind select (`blinding-<key>-kind`: area × depth, or
  run × width × depth) and a remove ✕ (`blinding-<key>-remove`, the card's
  `onRemovePart` deletes the key, stamped on the trail). Verify covers the
  reading, the build-up, the price, the crew Qty, the unticked row and the
  column; the probe adds, names, prices and removes one.
- **Crew-sheet rows are matched by NAME** (`taskRowMeta` in `costing.js`):
  a row whose name says "excavate" draws its Qty from the element's
  **Excavation** (m³) line, a row saying "spoil" / "soil removal" / "cart
  away" from its **Soil removal** (m³) line — two rows, two quantities,
  never merged (an element from before the Excavation line existed falls
  back to soil removal for the excavate row). Elements keep the task rows
  they were created with, so an older element gets the spoil row by renaming
  one of its "Additional labour / plant" rows.
  **The Excavation line drives the dig, live** (Grady, 22 Oct 2026:
  "excavation values entered … should automatically fill in the right cells
  in the labour and equipment"; "also autofill the soil removal fields
  realtime"): `autoSoilRemoval(item, rates)` in `costing.js` is the ONE
  implementation of the OTHER ALLOWANCES "Soil removal" row costing itself as
  the "Excavation" m³ × (1 + the "Soil removal — bulking of the dug m³ (%)"
  production rate, seeded 15% — the Estimates spoil default) while nothing is
  typed on it; a typed Qty takes the row manual, exactly like the Holcim fee
  rows, and `computeElementCost`, `CategoryBlock` (amber placeholder),
  `PrintQuoteReport` and `exportQuote` all call it; `labourQuantities` reads
  the auto figure for the Remove soil row's Qty. **The spoil is OPTIONAL**
  (Boma, 6 Dec 2026: "spoil removal should be optional going forward and not
  automatically added"): `item.soilAuto` is the element's switch — the tick on
  the Soil removal row (`soil-auto` / `soil-auto-tick`, shown whenever the
  Excavation line carries a figure and the row is blank; it states what
  ticking adds: "20 m³ + 15% = 23 m³ ($…)"), written by `ElementCard`'s
  `setSoilAuto` through `soilAutoPatch` and stamped on the trail. A NEW
  element is created with `soilAuto: false` (`newElementItem` — the Add bar,
  the Estimates bridge and a custom line all go through it), so nothing is
  added, charged or carted until it is ticked; an element saved BEFORE the
  switch carries no value and keeps the figure it was priced with (unset = on,
  untick to drop it) — a quote that went out never moves on its own.
  `soilAutoOn(item)` is the ONE reading, `soilRemovalOffer(item, rates)` the
  ONE arithmetic (what the tick would add) and `autoSoilRemoval` = the offer
  only while the switch is on, so every caller follows without a second test;
  a typed Qty is the estimator's own whatever the tick says. A spoil m³ the
  Estimates takeoff MEASURED still lands on the row as a typed figure (the
  bridge is unchanged). `HANDOVER_RULES_VER` is 3 for it: with no spoil the
  live handover books no truck days, and a tab on an older build stands down
  rather than writing them back. **The spoil is SHOWN whenever there is a dig, and
  priced only when ticked** (Boma, 10 Dec 2026: "include the spoil when excavation is entered as before but it
  shouldnt add up to the pricing or a small checkbox should ask if it should be added or not"): with the tick off the
  Soil removal row's Qty box shows the dig's spoil as a grey italic figure (`data-soil-shown`, `soilShown` in
  `CategoryBlock` = the offer while the row is blank), its Total reads the would-be amount struck through and "not
  priced" (`soil-not-priced`), and the small tick reads **"Add to the price"** — ticked, the figure turns amber and is
  charged as before. `labourQuantities` returns `spoilShownM3` (the quantity to SHOW) beside `soilRemovalM3` (what is
  priced and carted — still nothing until the tick or a typed figure); `taskRowMeta` gives the crew sheet's Remove soil
  row `shownQty` (grey, `data-shown-qty`, "shown only" on hover) and NEVER `autoQty` from it, so no crew day is worked
  from a shown figure and the live handover books no trucks. The print report and the exports list the line at $0,
  "Soil removal — spoil of the dig, NOT priced". `verify.mjs` covers the new element, the
  tick, the typed figure, the older element, the trucks, the shown quantity and the wiring;
  `test-margin-pie-soil.mjs` proves the tick off / on / off, the typed figure,
  an older element left as it was and nothing written on open. The live handover
  (`handover.js`) runs its excavate band on the DUG m³ when the Excavation
  line is typed (else on the concrete, as fitted — the "Handover: excavator
  & bobcat" rates read "m³ dug, else concrete"), fills excavator / bobcat
  days on the Excavation & prep base row and, while there is spoil, the same
  dig days on the Remove soil row's Trucks cell (no haul productivity is
  fitted, so the trucks attend the excavator) — an element with a dig but no
  concrete yet is planned too. Every cell stays the estimator's to retype.
  **The Excavation row is a QUANTITY ONLY** (same day: "it should be 0 there
  and the cost determined only in the labour section"): catalog
  `quantityOnly: true` → `isQuantityOnlyKey(key)` in `costing.js` is the ONE
  test; `rowRate` answers $0 for it whatever the shared or pinned rates hold,
  the band's Unit $ reads "crew sheet" and the Rates modal does not list it.
  Soil removal keeps its $/m³ (cartage and tip). `test-excavation.mjs` seeds
  $50/m³ against the key and proves $0, types 30 m³ through the real input,
  watches it hold over 7 s and a reload, and proves the soil row and the
  plant cells. **Band titles are short**: a category's `label` is its name
  and any explanation is its `note` (the header's hover and a line inside
  the open band) — Grady, same day: "too much words".
  **Finishing has a METHOD by element** (Grady, 22 Oct 2026: "finish
  concrete should have a method to it and not just adding up all areas. for
  slabs it should be the total area of slabs. slabs with beams should have
  the slabs plus the area of formwork to the edge beams etc. do not add up
  all faces of beams but only the exposed faces … if beams form part of a
  complete system with the overlying slab, dont add beam faces"):
  `finishBuildUp(item)` in `costing.js` is the ONE arithmetic behind the
  crew sheet's "Finish concrete surfaces" Qty (`lq.finishM2`, still
  editable) — a ground slab or raft = its plan area (Project Geometry m²,
  else the BLINDING band's slab area, else the mesh area) PLUS the exposed
  edge faces = the FORMWORK band's edgeform rows (the m² rows as they are,
  the lineal-metre rows × the exposed edge depth typed on the Finish row,
  `item.finish.edgeDepthMm`; blank → the metres are listed, not counted);
  internal beams and inner beam faces are never counted; a suspended or roof
  slab and stairs = the top only (Project Geometry m², else the soffit
  formwork m²); a footing, ground beam, cap, kerb or base = its top surface
  (Project Geometry m², else the BLINDING band's plan area or run × width); a
  wall or column = its formed faces (the FORMWORK Walls m², else Project
  Geometry m²). The Finish row prints the parts (`data-testid=
  "finish-method"`, the method on hover) and, on a slab with lineal-metre
  edgeform, the "edge depth … mm exposed" box (`finish-edge-depth`).
  `verify.mjs` covers the raft, the blank depth, the mesh fallback, a strip,
  a wall, a column and a suspended slab; `test-blinding-buildup.mjs` proves
  the row and the depth box.

- **Formwork is measured by FACE SIZE — under 400 mm by the lineal metre**
  (Grady, 22 Oct 2026: "all formwork less than 400mm high or wide should be
  stated in lm rather than sqm in estimates section"; "edge form unless
  otherwise stated should be less than 400mm"; "if material is above 400mm
  then edgeform should be the depth of the material"): `formworkLines(inst,
  def, {material, spec, faces, formula})` in `estimates-app.html` is the ONE
  builder every calculator's formed faces go through — each face `{name,
  runM, faceMm, areaM2?}` is the run of the face and its fixed dimension
  across the run (a footing side's depth, a beam soffit's width, a column
  face's width, a casing's diameter, a wall end's thickness, a kerb profile's
  height). A face under `FORMWORK_LM_MAX_MM` = 400 is one line by the METRE
  (`unit "m"`, `faceMm`, `m2Equiv`, "≈ N m²" in the notes, spec "… under
  400 mm — lineal metres"); a face of 400 mm or more is one line in m²
  (`faceMm` carried), so a 300 × 450 beam formed on its sides and soffit
  gives a m² line and an lm line. A slab's edgeform, its reveals and its
  step-down faces run through the same rule: by the metre at the slab's
  thickness, and the full depth in m² once the slab is 400 mm or thicker.
  Strip / pad / pile-cap faces, trench and manual perimeters, standalone and
  raft beams, columns, walls (faces by height, ends and top by thickness),
  retaining walls, box gutters, composite parts, kerbs and pier casings are
  all on it; the slab soffit, stair and generic entered-area lines stay m².
  `formworkTotals` (`{m2, lm, no}`) keeps the units apart and `formworkStr`
  reads "lm formwork (edges, reveals, faces under 400 mm)"; the orders module
  totals `formworkLm` beside `formworkM2` and rounds an lm line by the metre.
  **The Quotes bridge** (`estimateImport.js`): an lm Formwork line lands on the
  ground-slab "Edgeform" (m) row; an m² line with `faceMm` ≥ 400 on an
  edge-type face (`isEdgeFaceLine`: edgeform / trench / side / beam / step /
  footing / reveal, never wall, column, soffit or casing) lands on "Edgeform
  >400mm deep" (m²); walls stay on "Walls", the rest on "Conventional" as
  before. `verify.mjs` and `verify-estimates.mjs` cover the bridge and the
  totals; `test-formwork-lm.mjs` proves the footing at 300 / 600, the beam
  with a 300 soffit, the slab edge at 150 / 450 and the totals.
- **Every trench-reinforcement layer is one of three products**
  (`trenchMeshTypeSel` is the ONE selector: L-series trench mesh, an SL/RL
  sheet cut as strips, or straight stock bars encoded as `"<count> Bar-N<dia>"`
  from `STOCK_BAR_LAYER_DIAS`; `layerProduct(type)` tells them apart). A bar
  layer is priced by `stockBarLayerLine` as plain `N12` by the METRE (count ×
  layers × run, bar lap %), never as a trench product by the lineal metre,
  so the register, the orders schedule and the Quotes bridge see ordinary
  bar. The beam calculator and every slab beam run (edge beams, internal
  strips, extra groups) branch on it before `trenchReoMassPerM`.
- **A beam can carry trench mesh AND bar sets** (Boma, 22 Nov 2026, on a
  raft's Edge Beam Reinforcement block: "i have both mesh and rebars in same
  edge beam. i want to have the option to use both"). Until then "Trench mesh
  instead" was either / or — ticking it hid the bar-set table and priced the
  mesh alone. Beside it now sits **"Use BOTH — trench mesh and bar sets in
  the same beam"**: `edgeBeamTrenchBars` (edge beam), `beamStripsTrenchBars`
  (internal beam strips), `g.trenchBars` (every extra beam group; carried by
  `extraBeamGroupFromPrimary`) and `trenchMeshBars` (the standalone beam —
  ground, capping, suspended, roof). `beamSteelMix(trench, both)` →
  `{mesh, bars, both}` is the ONE reading for the card, the calculator and
  the sketch: unset = the older either / or (so a saved takeoff prices as it
  did), the both tick alone is both (it never needs the first tick).
  `raftBeamGroupLinesInner` (`g.both`) and `computeBeam` emit the trench lines
  when `mix.mesh` and the bar-set lines when `mix.bars` — two independent
  branches, never an `else`; the spec strings are unchanged, so a manual
  override keyed on them still applies. With both on the card shows the mesh
  fields, `beam-both-note`, then the bar-set table (the rows typed earlier
  are kept). The standalone beam's two blocks are `data-steel="mesh"` /
  `data-steel="bars"` (the ticks rerender the card; the old
  `data-show-if="trenchMesh_off"` toggle is gone) and its sketch draws the
  bars with the mesh line above them and reads "TRENCH MESH … + TOP … BOT …".
  The STRIP FOOTING never needed the tick: its trench mesh has always been
  priced beside whichever longitudinal bars are ticked. `verify.mjs` pins the
  reading, the two branches, the four ticks and the unchanged specs;
  `test-beam-both.mjs` proves Boma's edge beam (4 + 2 N16 over 40 m: bars
  only 160 + 80 m, mesh only 40 lm, both = all three and the kg add up), the
  internal strips, a duplicated extra beam, a ground beam through its real
  ticks, the save and an older takeoff (26 checks).
- **INSULATION carries vertical boards and Slabmate** (Boma, 22 Nov 2026).
  **Vertical insulation** ("i encountered vertical insulation on this one. add
  vertical insulations to the insulation bar"): a board fixed UPRIGHT against
  a face — a slab edge, the outer face of an edge beam or footing, a wall, an
  upstand — is measured in m² of FACE, never the plan area. Quotes: twelve
  `m2` rows on the band, "Vertical insulation — <board>" for XPS 30 / 50 / 75 /
  100, EPS M-grade 50 / 75 / 100, Kooltherm K3 50 / 60 / 80 / 100 and an
  "other" row; each is the SAME board as its flat row and is seeded at that
  row's own figure (the board's supply price — no separate vertical rate was
  read; fixing is crew-sheet labour). Estimates: a TABLE on every Blinding /
  Insulation tab under the under-slab board (`verticalInsulationSection`,
  `data-testid="vertical-insulation"`, "+ Add vertical insulation" through the
  `insVertRows` add-row template, which sits before the generic `/Rows$/`
  rule): `inst.data.insVertRows[] = {name, product, runM, heightMm, faces,
  areaM2, waste}`. `insVertCalc(r, autoRun)` is the ONE arithmetic — a typed
  area wins, else run × height × faces (blank faces = 1), a blank run taking
  `insVertAutoRun(inst)` (the slab's or screed's perimeter, else the published
  run of a footing or beam); an untouched row is nothing, a row with figures
  and no area is a completeness warning and no line. `computeVerticalInsulation`
  emits ONE `Insulation` m² line per row (`vertical: true`, spec "Vertical
  insulation — <where>"), the Result cell follows the typing
  (`refreshInsVertRows`), and the render never creates the array.
  `INS_VERT_BOARDS` / `INS_VERT_OTHER` are the catalog's names VERBATIM, so
  the bridge lands each line on its own row. **Slabmate** (from a structural
  note: "PROVIDE SLAB MATE 50mm THICK MINIMUM UNDER SLAB INSULATION … MIN.
  70kPa COMPRESSION CAPACITY"): Foilboard's SL-grade EPS under-slab board,
  70 kPa at 10% deformation (Slabmate Technical Brochure V2.24), 30 / 40 / 50 /
  60 / 70 mm, and Slabmate Pro, 185 kPa, 40 / 50 mm — seven `m2` rows
  ("Slabmate under-slab 70 kPa — 50mm (R1.1)" …) and two Estimates families
  (`slabmate`, `slabmatepro`). Seeds are SUPPLY ex GST from Insulation
  Essentials' published pack prices (Craigieburn VIC, read 22 Nov 2026):
  pack ÷ its m² ÷ 1.1 — $7.56 / $10.07 / $12.60 / $15.11 / $17.58, Pro $23.04 /
  $28.81; the packs and the arithmetic are in the catalog comment — never a
  remembered figure. The band is 51 rows and no Rates Library section lists
  it: the catalog default governs and the Rates modal edits it. `verify.mjs`
  pins the vertical rows against their flat twins, the pack arithmetic, EVERY
  Estimates insulation choice against a catalog row of the same unit, the
  arithmetic out of the page source and the bridge; `test-insulation.mjs`
  proves the Slabmate choice, the table (blank run, typed run × 2 faces, typed
  area, the warning, delete, save, publish), a strip footing's own run and the
  Quotes band at $3,144 (23 checks).
- **Mesh sizes live in one catalog, mirrored in two places:** `SQUARE MESH`
  in `catalog.js` (name, sheet weight, $/sheet) is the source; the
  Estimates `MESHTYPES` table (kg/m² = sheet weight ÷ 14.4) and the portal
  Settings default-mesh select must list the same names —
  `scripts/verify-estimates.mjs` fails if they drift. Rates Library and
  Cost Planner carry their own copies of the same list. Add a new size to
  the catalog first, then the two mirrors.

- **Add a new labour resource:** add to `RESOURCE_COLS` with a unique
  `key`. It appears as a new column in every element's Labour/Equipment
  matrix and in the Rates modal automatically.

- **Change default prices:** edit the `unitCost`/`unitWeight` values
  directly in `catalog.js`. Note this only changes what a *fresh install*
  seeds — a user who has already opened the Rates modal and edited a
  price has that override saved in `localStorage` under `gradcon-rates`,
  which takes precedence (see `lookupRate`). There's currently no "reset
  to catalog defaults" button; add one if that's needed (clear the
  relevant key from the stored rates object).

## Rates: what is shared, what is per element, what is pinned (read before touching rates)

Three rules, each from a real loss (25 Spindrift Ave, 29 Sep 2026: a screw
piling quote typed on one project changed on its own, because the figure
lived in the one shared rate that two other projects also carried):

1. **A subcontract "quote" row's amount belongs to the ELEMENT.** Typing the
   received quote onto a `unit: "quote"` row (the amount cell or the Unit $
   cell in `CategoryBlock`) writes `item.rateOverrides[rateKey] = {unitCost}`
   — never the shared `gradcon-rates` row. **`rowRate(item, rates, key,
   fallback)` in `costing.js` is the ONE per-row rate read** (the shared
   rate through `lookupRate`, with the element's override laid over it):
   `computeElementCost`, `computeElementReinforcementTonnes`, the auto fee
   rows, `CategoryBlock`, `PrintQuoteReport` and `exportQuote` all use it.
   A new per-row costing path must call `rowRate`, not `lookupRate`, or an
   overridden quote silently prices at the shared figure. Clearing the
   amount removes the override. **Every subcontract quote row is manual-only**
   (`isManualQuoteKey`: any `quote`-unit key — Grady, 29 Sep 2026: "remove all
   unit rates for sub contractors … I have seen this replacing manually
   entered actual live quotes"): `rowRate` never reads the shared rate for
   them, a row with a qty but no figure typed on the element costs NOTHING
   and shows a red "quote amount needed" chip, its Unit $ cell is EMPTY (no
   input, no placeholder — the amount cell is the only place a quote goes),
   the Rates modal does not list them, the Rates Library has no subcontractor section at all, and App.jsx
   wipes any figure such a key still holds in the shared rates on load. The
   band's only rated product is the tonne-priced temporary props row. Never
   add a subcontract price to `catalog.js`, the library or the shared rates.
   Rates have NO version history (quote versions hold items, not rates), so
   an overwritten shared figure is unrecoverable — that is why this rule
   exists. The other card-side rate edits (Holcim fees, kg/m³ steel, crew
   rates) still write the shared rates through `setMaterialRate` /
   `setLabourRate` in `App.jsx` (or the pinned copy, rule 3).

2. **The Rates Library governs the live rates, including the fuel/transport
   surcharge.** `lib/ratesLibrarySync.js` maps priced library sections by
   product NAME onto catalog keys; `GLOBAL_PRICES` adds library figures that
   live in its `global` block — today only `global.concreteSurchargePerM3`
   → the CONCRETE "Production & transport surcharge" row (until 29 Sep 2026
   nothing joined the two, so changing the surcharge in the library changed
   no quote). The library's `validity` block (`{<catalog product name>:
   "YYYY-MM-DD"}`, entered in its "Validity of surcharges, levies & fees"
   panel — `VALIDITY_ITEMS`, whose names `verify.mjs` checks against the
   catalog) syncs the same way as `rates[key].validUntil`;
   `pendingRateUpdates` emits `{key, validUntil}` entries beside the
   `{key, price}` ones. `lib/rateValidity.js` (pure): `isTimeLimited(name)`
   (surcharge / levy / cartage / washout / short-load / delivery-beyond /
   delivery-fee rows get a "Valid until" field in the Rates modal),
   `validityState` (expiring within `VALIDITY_WARN_DAYS` = 14, or expired;
   dates parse as LOCAL days), `expiringRates(rates, today)` → the alarm
   `RateValidityBanner` shows on the Dashboard and in every open project, off
   the LIVE rates; the library shows its own copy of the alarm at the top of
   the page. Nothing changes a figure when its date lapses — the alarm is
   the reminder to enter the supplier's next notice and date together.

   **Everything the library prices reaches Quotes on its own** (Grady, 21 Oct
   2026: "entries made in rates library should automatically update where
   applicable"): beside the seven priced sections, `REO_SECTIONS` map the
   library's `reinforcementEstablished` tables by product name — trench mesh
   per length, square mesh per sheet, stock bar per 6 m length, and
   processed bar, which the library stores as $/m per size and Quotes prices
   per TONNE, converted through the catalog `unitWeight` — `prelim` by name,
   and the index-keyed "Labour & Plant" table through `LIBRARY_LABOUR_PLANT`
   (a mirror of `LABOUR_PLANT_ITEMS`, row for row, `verify.mjs` fails on
   drift; APPEND rows, never reorder) onto the crew-sheet resources
   (`rateKey("LABOUR", <RESOURCE_COLS name>, <unit>)` — the two Pump rows by
   unit) and the temporary-props tonne product. A key the stored rates row
   never carried is compared with its catalog default and gains the key when
   the library differs (before this such a product never took the library's
   price; the app seeds the new entry from `defaultRates()` so unitWeight /
   sheetArea / minQty survive). A rate the library governs cannot be edited
   in the Rates modal, and a crew rate typed on a card snaps back to the
   library figure on the next sync — change it in the library.
   **Existing projects are PROMPTED, rate by rate** (same day: "it should
   prompt for existing projects if the new rates entered should be updated
   or applied" and "the actual rates changed should have a checkbox for user
   to select the applicable rates from the library rather than the entire
   rates applied to that project"): `lib/rateChanges.js` (pure,
   verify-covered). Every figure the sync moves is logged in the shared
   `gradcon-rates-changes` row (`recordRateChanges`: `{at, key, name, from,
   to}`, the same move within ten minutes once, capped at 400).
   `pendingRateChanges(quote, log, createdAt)` = the changes newer than the
   project's `ratesAck.at` (else its creation) on a project with elements
   that is not status-pinned, one per key — `from` is what the project
   prices that key at today (a figure it KEPT, else the earliest logged
   previous one), `to` the live rate. `RateChangesPrompt` (top of the
   editor) lists them with a TICK each (all / none), the project's direct
   cost at the previous figures and with the ticked ones
   (`rateChangeImpact(quote, live, changes, apply)`), and ONE button:
   `decideRateChangesPatch(quote, live, changes, apply)` — a ticked key
   follows the live rates, an unticked one is KEPT at its previous figure
   in a PARTIAL library pin (`ratesFrozen = {at, status, reason: "library",
   rates: ONLY the kept keys, names}` + `ratesAck = {at, applied, kept}`;
   `applyRateChangesPatch` / `keepPreviousRatesPatch` are the two ends).
   `effectiveRates` lays a library pin over the live rates on an OPEN status
   too, so the rest of the project follows the library; a later library move
   on a kept key asks again. `KeptRatesBanner` (open project) lists the kept
   figures beside the library's and releases one or all
   (`releaseKeptRatesPatch`; an empty pin is dropped). The editor's `locked`
   (rate writes to the pin, the modal's lock) is the STATUS pin only.
   Locking a project that kept figures takes a full status pin of its
   EFFECTIVE rates (`statusChangePatch`, `needsFreeze` → `freezeRates(
   effectiveRates(q, live))`), so the kept figures stay inside; open-status
   moves leave the library pin alone; a move back from a locked status drops
   any pin. The Dashboard lists the projects still to decide
   (`rate-changes-waiting`), each opening on its prompt. A project with no
   elements, or created after the change, is never asked. Edits typed in the
   Rates modal or on a card are not logged — only library-driven moves.
   **The changes are named per ELEMENT** (Grady, 22 Oct 2026: "in each
   project, list the affected rates within the elements"):
   `rateChangeElements(quote, live, changes)` → `{key: [{id, label, delta}]}`
   (the elements whose direct cost moves when that one key takes the
   library figure, each with its $) and `elementRateChanges` the same by
   element. The prompt lists the elements beside every rate — the rates an
   element carries first, the rest ("no element carries this rate today")
   folded under "and N changed rates…" — and `ElementCard` shows an amber
   strip ABOVE the fold (`element-rate-changes`, prop `rateChanges` from
   `changesByElement` in App) naming its changed rates with their deltas.

3. **A finished project keeps its own copy of the rates** (`lib/rateFreeze.js`,
   pure): the moment a status enters `RATES_LOCKED_STATUSES` (Completed
   Estimating, Quoting, Submitted, Tendered, Successful, Unsuccessful — never
   Queued / Estimating / On Hold) `statusChangePatch` writes `quote.ratesFrozen
   = {at, status, rates}` (a full copy of the live rates); moving between two
   locked statuses keeps the pin; moving back to an open status sets
   `ratesFrozen: null`. `statusChangePatch` is the ONE status rule — the
   editor's select and the Dashboard's dropdown both go through it (the
   Dashboard patches `{status, ratesFrozen}` through `patchQuoteFields`).
   `effectiveRates(quote, liveRates)` (pinned copy over live, so a product
   added later still resolves) is what `ProjectEditor` costs with and passes
   to every child, report, export and the Rates modal, and what the
   Dashboard's `summarizeQuote` uses. Inside a locked project every rate
   write (`setRates`, card fee edits, crew rates, the Rates modal) lands on
   the pinned copy — never the shared rates, and the library never touches
   the copy. A project finished before pins existed is pinned the first time
   it is opened (`needsFreeze`, once its row and the live rates have both
   settled); until then the Dashboard prices it off the live rates. The
   editor's blue "Rates pinned" banner reports `frozenRateDrift` and the
   only way a pinned project re-prices is its "Re-price with current rates"
   button (two clicks; a `before-reprice` version is kept first).

## Supplier rate documents: the library is updated from the supplier's own paper

Boma, 20 Nov 2026 (with AKZ Reinforcing's quotation 15011 — stock steel
$1,800, processed steel $1,900, the SL sheets, the L-series trench meshes,
"valid until 31/12/2026 and is exclusive of GST"): "in the rates library, i
upload the documents for the new rates and it applies same flagging anything
not clear and valid till the next rate update. steel usually comes like the
uploaded, for concrete rates etc, it should also look at emails and set
validity as usual"; then "it shouldnt affect older works uptill yesterday".
Rules:

1. **The reader LISTS; the page decides.** `api/ai-engine.js` action
   **`rates`** (rules in `src/lib/rateDocs.js`, pure): files (https PDF /
   image, ≤ `RATE_DOC_MAX_FILES` = 6) and / or text, plus the library's ROW
   LIST — ids, sections, names, units, never a price (`rateDocRows`).
   `rateDocPrompt` holds three rules: a price is copied as written (never
   computed, rounded, GST-adjusted or filled in); a line is pointed at a row
   only when it is the same product on the same unit, by the row's id copied
   from the list, else omitted with what is unclear said in words ("never
   pick the nearest row"); a validity date is only one the document states,
   with its sentence. Dates are read day/month/year. The reply is FLAT so a
   cut-off one salvages (`RATE_DOC_RESULT_KEYS`): `documents[]` (n, supplier,
   reference, issued, validFrom, validUntil, validityQuote, gst ex / inc /
   unknown, source), `lines[]` (doc, description, mode price /
   increase_amount / increase_percent, price, per, kind, code, bars, target,
   confidence, unclear, page, quote), `notes[]` (conditions that are not a
   rate: transport per load, demurrage), `unreadable[]`. `parseRateDocs` →
   `{docs: [{…, lines, notes}], unreadable}`: a target that is not a row of
   the list is dropped and kept as `targetRefused`; a date that is not ISO is
   no date. `rateDocRequestError` → 400; no provider → 503.
2. **`portal/rates-docs.js` is the page's pure module** (inlined by the
   assembler, asserted, run in Node by `verify.mjs` on the page's own tables).
   `rateDocLibraryRows(state, tables)` is the ONE row list — ids
   `<map>::<key>`: `concreteGrade::<name>`, `specialistConcrete::…`,
   `trenchMesh::` / `squareMesh::` / `stockBar::` / `processedBar::<name>`,
   `reinfAcc::`, `otherAcc::`, `otherAllow::`, `formworkLegacy::`,
   `labourPlant::<row index>`, `global::concreteSurchargePerM3`,
   `global::reinforcementDeliveryPerTonne`, and three GROUP rows
   (`stockBar::*`, `processedBar::*`, `concreteGrade::*` = the mixes only).
   The allowance tables (finishes, preliminaries) are not supplier rows.
   **`proposeRateDoc(doc, rows, state, {today, overrides})`** maps BY RULE
   before by the reader's word (`ruleRowsFor`): a trench mesh by its size and
   bar count ("11mm wire trench mesh 3 bar" → `3 Bar-L11TM`), a sheet by its
   code, STOCK STEEL → every stock bar = $/t × the bar's weight ÷ 1000 (2 dp),
   PROCESSED STEEL → every processed size in $/m (4 dp); anything else takes
   the reader's target. Every proposal carries `from`, `to`, the arithmetic
   (`basis`) and its FLAGS — the reader's `unclear`, a target it was not
   certain of, a unit not stated or different from the row's (`unitClass`),
   GST included (shown ÷ 1.1) or not stated, a move over
   `RATE_DOC_BIG_MOVE` = 25 %, a price not yet in effect (`validFrom`), a
   figure worked out from a stated increase, a second line on the same row.
   **`proposalTicked`: a proposal with no flag starts ticked, a flagged one
   never** ("flagging anything not clear"). A steel rate with no unit is
   read as $/tonne and SAYS so on the row — flagged only when the figure then
   moves over 25 %. Lines with no row are `unmapped` with the reason ("The
   library has no trench mesh row for 5 bar L15TM") and can be pointed at a
   row by hand (`overrides`); a matched line can be re-pointed or left out.
3. **Apply writes only what is ticked** — `applyRateDoc(state, doc, rows,
   picked, meta)` is the ONE write (`verify.mjs` pins the single call):
   `setRowValue` per row, then the record on `state.rateDocs[]` (≤ 60):
   `{id, supplier, reference, issued, validFrom, validUntil, validityQuote,
   gst, source: {names, files, mailIds}, appliedAt, by, keepOlder,
   keepBefore, rows: [{id, name, section, unit, from, to}], notApplied:
   [{description, price, per, reason}], notes}`. **Validity as usual**: a
   time-limited row (the names of `VALIDITY_ITEMS`, and
   `global::concreteSurchargePerM3` → "Production & transport surcharge")
   takes the document's date in the library's `validity` block, so the
   existing fee alarm and the Quotes sync follow. The ordinary `saveRates()`
   then pushes the library; Quotes takes the figures through
   `ratesLibrarySync` as for any library edit.
4. **A document governs its rows until a later one re-prices them**
   (`rateDocLatestByRow`). `rateDocStatus` → open (no end date — "until the
   next rate update") / ok / expiring (≤ `RATE_DOC_WARN_DAYS` = 14) / expired
   / superseded; `rateDocAlarms` heads the library page
   (`ratedoc-alarm`: "ask the supplier for the next rates and upload them")
   and `supplierDocAlarms(library)` in `src/lib/rateDocs.js` — the same
   answer, `verify.mjs` holds the two together — gives `RateValidityBanner`
   ONE line per lapsing document (`rate-doc-alarm`), never a line per rate.
   The record's date is editable on the library page (`rateDocSetValidity`);
   "remove record" removes the record only, never a rate.
5. **The page** (`rates-library.html`, block "SUPPLIER RATE DOCUMENTS"):
   header button **⬆ Update from supplier documents** (`rate-docs-button`)
   and the first section "Supplier rate documents" (`ratedoc` records with
   the rates set, the lines NOT applied — `ratedoc-notapplied` — and the
   conditions). The panel (`rate-docs-panel`): upload PDF / pictures to the
   bucket under `rate-docs/` (.eml / .txt / pasted text are text; .msg /
   Excel are refused with what to do), **the projects@ mailbox is searched
   for rate emails when the panel opens** (`RATE_DOC_MAIL_QUERY`, editable;
   `api/gmail` list → read → attachment: a ticked email is added as text and
   its PDFs as files; emails an applied document used read "already
   applied"; read-only), **Read the rates** → one review card per document
   (`rd-doc`: validity date editable `rd-valid`, the validity sentence, the
   warnings, `rd-proposal` rows with tick / flags / "change" row select,
   `rd-unmapped` with a row select, `rd-notes`), "tick the clear ones / all /
   none", and **Apply N ticked rates** (`rd-apply`). Sources are
   session-only; the record is what is kept.
6. **Older work keeps its figures** (`keepOlder`, the tick beside Apply —
   on by default; `keepBefore` = the local day of application). In Quotes
   (`ratesLibrarySync.js` → `rateChanges.js`): `libraryPrices` entries carry
   `rowId` and `raw`; `libraryDocMoves(library)` = the document that last set
   each row; `pendingRateUpdates` tags an update `keepBefore` + `doc` ONLY
   when the library's figure is still the document's (a figure retyped in
   the library afterwards is an ordinary change) and `recordRateChanges`
   keeps them on the log entry. **A project created before that day keeps
   the previous figure without being asked**: `autoKeepChanges(quote, log,
   createdAt)` (document-driven pending changes of an older project),
   `promptRateChanges` (the rest — what `RateChangesPrompt` and the
   Dashboard's waiting list now read), `ratesKeepingOlderWork(quote, rates,
   log, createdAt)` (the reading the Dashboard's `summarizeQuote` and the
   editor's `rates` memo price through, so an older project's totals never
   move, opened or not) and `autoKeepPatch` (written once when the project is
   opened: the ordinary library pin gains the keys, `ratesFrozen.auto` names
   the document(s), `ratesAutoKept[key]` settles the change — the ack is left
   alone, so other changes still ask; never from a stale-build tab).
   `KeptRatesBanner` says "Kept on its own: this project existed before the
   supplier's new rates (…) were applied" (`kept-rates-auto`), folds a list
   over 8 (`kept-rates-show`) and releases one or all as before; a released
   key is not kept again. A project created that day or later follows the new
   rates (one created earlier the same day is asked, as for any change).
   `firstWorkAck` (in `setItems`): the first element of an EMPTY project
   acknowledges every library move before it — there was no work to keep, so
   an old empty project (an inbox-made one) that starts today prices at
   today's rates. Finished projects keep their status pin as always.
`verify.mjs` covers the prompt, the parser, the request refusals, the AKZ
quotation end to end on the page's real tables (every conversion, the flags,
the unmapped reasons, by-hand mapping), apply, the validity block, the alarm
(nearing, lapsed, superseded, both readings equal), the wiring, and the
older-work rule (the tag, the log, keep / follow by creation day, the patch,
release, a later typed figure, a finished project, the first-work ack);
`test-rate-docs.mjs` proves the panel, the mailbox, the read, the review, the
apply, the records and alarm, and in Quotes the Dashboard figures, the
banner line, the kept figures and the project made today (29 checks).

## The Holcim surcharge is followed from the mailbox — and the library reaches every browser

Boma, 10 Dec 2026: "automatically get transport and production surcharge from the email and update accordingly and
inform". Holcim reviews its Production and Transport Surcharge every fortnight and emails the result; the office
forwards it to projects@. Six real notices (Jun–Dec 2026) were read before a line was written. Rules:

1. **`src/lib/surchargeNotice.js` is pure and verify-covered; `api/surcharge.js` runs it.** A notice is Holcim's own
   email, or a forward of it (the quoted "From:" line carries `@holcim.com`), whose subject names the Production and
   Transport(ation) Surcharge — `isSurchargeNotice`. Another supplier's fuel surcharge (Heidelberg's "Fuel Surcharge
   Adjustment") and a colleague's own email about the surcharge are never read as it. **`readSurchargeNotice` COPIES
   the figure**: "$8.14/m³" as written in a paragraph about the surcharge (forward quote marks stripped), the notice's
   date (the forwarded "Date:" line, else the letter's date line) and the next-review date ("Next Update: … prior to
   24/12/2026", day / month / year). `rate` is set only when the text states exactly ONE figure; a figure the notice
   itself calls wrong ("is $4.18/m3 and NOT $14.18/m3", the June revision) is not a figure. A rate in a picture or a
   table (the June format) and two figures are `problems`. Nothing is computed, rounded or guessed.
2. **The NEWEST notice governs** (`decideSurcharge(notices, {current, record})`): `apply` — one clear figure that
   differs from the library's; `confirm` — the library already holds it (only the validity date follows); `hold` — the
   newest notice cannot be read with certainty, or moves the figure by more than `SURCHARGE_BIG_MOVE` = 25% (the
   supplier-document rule's own threshold; the June typo was 239% out): nothing changes and it waits for a person;
   `none` — nothing newer than the notice already acted on (an older notice never overwrites a newer one, an
   unreadable newest notice is never papered over with an older figure, and the same notice forwarded twice is one
   notice — `noticeKey`).
3. **Applying is the supplier-document write** (`applySurchargeToLibrary` — the same three things
   `portal/rates-docs.js` `applyRateDoc` writes): `global.concreteSurchargePerM3`, the `validity` block's "Production &
   transport surcharge" date (= the next-review date) and a `rateDocs[]` record (`auto: true`, supplier Holcim
   Australia, the notice's subject, date, quoted sentences and message id; capped 60). **`keepOlder` is false**: when
   the surcharge was applied by hand from a notice (27 Nov 2026) the estimator left "older work keeps its figures"
   off — so Quotes reads it as an ordinary library change: logged, and every open project with elements is ASKED rate
   by rate; finished projects keep their status pin as always.
4. **The library row is never written blind**: `updateLibrary` reads it with its stamp, writes with a CONDITIONAL
   update on that stamp and re-reads and redoes on a miss (verify saves someone's edit between the read and the write
   and requires it to survive). A library that cannot be read is never treated as empty — 502, nothing changed, the
   notice left unread for the next check. Two checks never run at once (the record's `checking` lock, taken
   conditionally, `SURCHARGE_LOCK_MS` = 3 min). The mailbox is only read (`listMessages` / `readMessage`, query
   `SURCHARGE_QUERY` + `newer_than:35d`); every notice read is remembered in the record row `gradcon-surcharge-watch`
   (`handled`, `applied`, `held`, `lastNotice`, `lastCheckAt`, `lastResult`) and never read twice.
5. **When it runs**: four once-a-day cron entries on `/api/surcharge` (`7 21`, `7 0`, `7 3`, `7 6` UTC = 8 am, 11 am,
   2 pm, 5 pm Melbourne in daylight time; once-a-day expressions only, 60 entries in all, eleven functions — a Hobby
   plan takes twelve), and a signed-in tab posts `{action:"check", auto:true}` at sign-in and every 30 minutes
   (`surchargeAutoCheck`; the server stands an automatic check down inside `SURCHARGE_AUTO_MIN_MS` = 30 min). "Check
   now" is in Settings → Google mail & Drive → Concrete surcharge (`settings-surcharge`, `surcharge-check-now`).
6. **Inform.** The portal dashboard's band (`#welcome-surcharge`, `paintSurchargeBand`, under "New from the inbox"):
   every change since THIS account last pressed Dismiss ("$9.82 → $8.14 per m³ · Holcim's notice of 8 Dec 2026 ·
   updated … on its own · next review by 24 Dec 2026", `surcharge-applied`) and every notice still WAITING
   (`surcharge-held`: its reason, what the library holds, "Open the email", and one **Use $X** button per figure the
   notice states — `surcharge-use` → `POST {action:"apply", messageId, rate}`; the server takes only a figure that
   notice states, writes the library the same way and records who picked it). A waiting notice shows until it is
   settled, whatever was dismissed. The Rates Library's own "Supplier rate documents" section lists the record; Quotes
   asks each open project; the supplier-rate alarm follows the validity date. **A text** — the same line, plain GSM,
   to the copy numbers and to Grady — is sent for a change or a notice that needs a look ONLY when `SURCHARGE_SMS` is
   on in the Vercel project (default off; Settings states the switch and the masked numbers, `surcharge-sms-line`).
   No email is sent: the mailbox connection sends only a draft a person approved.
7. **The Rates Library reaches EVERY browser from the cloud** (`pullRatesLibrary` in `portal-shell.html`). Found while
   building this: Quotes, the Cost Planner and Estimates read the library from the browser's own copy, and only the
   Rates Library PAGE ever refreshed that copy — so a library change reached Quotes only in a browser that had the
   library page open. On the day the live library said $9.82 for the surcharge and carried sixteen finish rates at
   their 21 Nov top-of-range figures while the live Quotes rates still said $11.73 and the old ones. The shell now asks
   the cloud for the library row's STAMP (`select=updated_at`, a few bytes) at sign-in, on focus / visibility and every
   5 minutes, and reads the row only when `libraryPullNeeded(cloudStamp, local)` — pure, verify runs it out of the
   page — says so: no copy here; or a cloud stamp newer (compared as instants, never as text) than both the page's own
   `__syncedAt` and the shell's `gradcon-rates-library__pulledAt`; never while this browser's copy carries an
   `updatedAt` newer than the cloud (an edit the cloud has not taken). It writes the copy and its own stamp key only —
   **never the library page's `__syncedAt`** (the page still does its own pull) — and the `storage` event makes the
   open Quotes app follow at once (`pendingRateUpdates`), log the move and prompt the projects. A stamp or a row that
   cannot be read pulls nothing; a row with no `global` block is never taken. Off on localhost (a local copy of the
   app is never fed live rates on its own; `window.gradconLibraryPull.run()` is the test seam). **A new figure that
   every app must see goes in the library row; never rely on someone opening the library page to spread it.**
`verify.mjs` covers the reader on the real notices' wording (clear figure, direct email, picture, revision, two
figures, the other supplier, a colleague's email), the decision (apply / confirm / hold / none, newest wins, the
duplicate forward, the lock and the throttle), the library write against the page's own module and the Quotes sync,
the whole function on a mock mailbox and store (the conditional write with an edit in between, a second check doing
nothing, a held notice and its settlement, the refusals, a library that cannot be read) and the wiring;
`test-surcharge.mjs` proves the band, the pull (stamp first, the page's stamp untouched, a local edit kept), Quotes
moving $9.82 → $8.14 with no reload and the logged change, Use $7.90, Dismiss across a reload, the sign-in check and
Settings (22 checks).

## Variable margins and the Margin Register (read before touching a sell price)

Grady, 1 Nov 2026: "variable application of margins especially for contractor
quote items and also the final quote margin register so we can adjust and
determine what rate to apply per line and also the possibility of changing the
overall rate"; "the overall margin in the ladder should be editable and
underneath, let the AI suggest best margin based on what was entered. the
other margins should be entered in a new row under the element rows". Rules:

1. **Three levels, every one a FRACTION, blank = inherit the one above**
   (`lib/costing.js`, verify-covered): `quote.marginPct` — the PROJECT margin,
   typed on the Quote Summary's Margin card (`PctInput` in `atoms.jsx` is the
   ONE "type 25 for 25%" conversion; blank = the Settings default,
   `getDefaultMargin()`, so nothing saved before this re-prices);
   `item.marginPct` — an element pinned at its own rate (the "Margin" row
   under the element in the Quote Summary, `element-margin`);
   `item.rowMargins[rateKey]` — a SUB CONTRACTORS quote row pinned at its own
   rate (the "sub quote" row under that, `row-margin`): the piler passes
   through at 8% while the element's own work stays at 25%. `projectMargin` /
   `elementMargin` / `rowMargin` / `marginSource` are the ONE resolution;
   `pinnedMargin(v)` the ONE reading of a typed value (0 is a real pin — cost
   pass-through — never blank); `projectMarginPatch` / `elementMarginPatch` /
   `rowMarginPatch` the writes (a cleared pin removes the key). Margins are
   commercial figures: they live on the quote, never in the rates pin, the
   Rates modal or the Rates Library.
2. **`computeElementSell(item, rates, quote, scope)` is the ONE pricing of an
   element**: its own work (direct cost less the subcontract quote rows) at
   the element's rate plus each `subcontractQuoteLines` row at its rate,
   every line loaded with the project's overheads and contingency first
   (`loadCost`) and sold at `sellAtMargin` = loaded ÷ (1 − margin) — margin on
   the SELL price, as `computeMarginLadder` (rule 4), never a markup.
   `computeExternalScopeLines` prices each element through it (the 5th
   argument is the PROJECT margin — callers pass `projectMargin(quote)`), so
   the Tender Quote's per-element prices, the External Quote, the print
   report, the .xls / .csv exports and the Dashboard's "Sell (quote margins)"
   column are all the same figures. With nothing pinned it is exactly the old
   proportional share of one ladder sell (the verify check on that still
   holds).
3. **The Margin Register** (`computeMarginRegister(items, rates, quote,
   scope)` → `{projectMargin, elements, lines, pinned, byClass: {own, sub},
   totals: {cost, loaded, sell, sellIncGst, blended}}`; `MarginRegister.jsx`,
   at the foot of the editor's element column, the header's **Margins**
   button opens it, `margin-register*` test ids): every priced line with its
   cost, loaded cost, rate (editable in place — it writes onto the element or
   the quote row, never kept twice), source (project / element · pinned / row
   · pinned), sell ex and inc GST, the own-work and subcontract subtotals,
   the blended rate and the **overall rate** box, which IS the Margin card's
   project margin. The print report carries the same table
   (`print-margin-register`) and both exports append it after the margin row.
4. **There is no margin ladder — ONE project margin, and a PIE of the margin
   breakdown** (Boma, 6 Dec 2026: "lets remove the old margin ladder but
   rather make a pie chart from the new margin breakdown"). The Quote
   Summary's **Margin** card (`margin-card`) carries the project margin
   (`project-margin`, ↺ `project-margin-reset` back to the Settings default),
   its markup on cost (`project-markup`), the sell the quote's OWN margins give
   — ex GST, inc GST and per m² of GFA (`margin-sell-ex` / `-inc` / `-m2`, the
   register's totals, never a rung) — the **blended margin** off the register
   (`margin-blended-pct`), and the strip (`margin-blended`: the pinned count
   and blended rate, with "all at N%" = what the project margin alone would
   give, `computeMarginLadder(…, [pm])`). Under it `MarginPie.jsx`
   (`margin-pie`) DRAWS and prices nothing itself. **It is TWO pies side by
   side — the direct cost and the sell price — with an analysis under them
   that reads ex GST by default** (Boma, same day: "pie chart should be two and
   the bottom analysis should toggle between ex gst and plus gst with ex gst
   as the default. the two pie charts should be side by side direct cost and
   sell cost. the margin should be the blended margin from the margin
   register"). **"Cost & margin"**: the left pie (`margin-pie-cost`) draws
   `directCostBreakdown(items, rates, scope)` (`costing.js`, pure — materials
   & supplies, labour & plant, subcontract quotes at cost, other items; its
   total IS the grand total; a slice of nothing is left out) and the right pie
   (`margin-pie-sell`) draws `marginBreakdown(reg)` = THREE slices — direct
   cost, overheads & contingency (loaded − cost) and ONE margin slice at the
   register's BLENDED rate ("Margin — blended · N%"; its share of the sell IS
   the blended margin — never a slice per class). **"By element / By
   package"** (`by: "parts"`): the same parts on both pies in the same colours
   — each one's direct cost on the left, its sell on the right (a package in
   its own colour, largest first, at most `MARGIN_PIE_MAX` = 8 with the rest
   folded into "Other (N)" — a hue is never generated). Slices carry
   `data-pie="cost|sell"`; each pie is captioned with its total
   (`margin-pie-cost-headline` / `-sell-headline`); the pies are responsive
   SVGs (up to 220 px). The **Analysis** table is the table view of both
   (`margin-pie-row`, `data-section` cost / sell / parts; totals
   `margin-pie-cost-total` and `margin-pie-total`) and its toggle
   `margin-pie-gst-ex` / `margin-pie-gst-inc` (`data-gst` on the block, ex GST
   on every open, session-only) re-states every $ × (1 + `getGstRate()`) —
   shares never move, and no GST figure is spelled in the component. Hovering
   a slice or a row names it (`margin-pie-hover`: "of the direct cost" / "of
   the sell price"); colours are fixed per slice KEY (`PIE_COLOURS`, the
   validated categorical order — cost pie blue / orange / aqua / yellow, sell
   pie violet / magenta / green), never by size. The print report prints ONE
   Margin row and both pies with the analysis ex GST (`print-margin`,
   `print-margin-pie`, the make-up view, no toggles); the .xls / .csv exports
   carry one project-margin row, a MARGIN BREAKDOWN block and a DIRECT COST
   BREAKDOWN block (label, amount, share) in place of the rungs.
   `computeMarginLadder` stays (rule 4 of the costing rules, the Dashboard,
   the on-cost subtotal); `marginStepsAround` / `getMarginSteps` are no longer
   read by any screen and Settings no longer asks for "Margin ladder rungs" (a
   stored `marginStepsPct` is left alone). `verify.mjs` pins both breakdowns
   (sums, the fixed order, the blended rate on the one margin slice, the
   subcontract quote out of materials, packages, Other, nothing priced) and
   the wiring; `test-margin-pie-soil.mjs` proves the card, both pies side by
   side, the blended tile, the analysis ex GST and × 1.1 on the toggle with the
   shares unmoved, both hovers, by element, the margin and markup boxes moving
   the pie, ↺ and the print (64 checks with the full-width editor, the row
   sell rates and the spoil tick).
   **The markup is typed too** (Grady, 1 Nov 2026: "i want
   the markup editable too"): the project rung's "= markup on cost" cell
   (`project-markup`), the register's overall markup box and every register
   line's "= Markup" cell (`margin-register-markup`) take a markup ON COST and
   store the matching MARGIN through `marginFromMarkup(k)` = k ÷ (1 + k)
   (`markupFromMargin` the other way; a 100% markup is a 50% margin, so
   `PctInput` takes `max={900}` there). Nothing stores a markup — the margin
   is the one figure, the markup a second way of typing it.
5. **The AI suggestion is ADVICE** (`src/lib/marginAdvice.js`, pure;
   `api/ai-engine.js` action `margin`): `marginContext(quote, items, rates,
   {pastProjects})` carries the quote's OWN figures — loaded cost, element
   names, scope, days to the deadline, the subcontract share and each quote
   row's rate, provisional share, pinned count — and `pastMarginsFrom(
   summaries)` the margins RECORDED on other projects (only a project whose
   margin was typed says anything; App reads the drawing-free summaries on
   demand); `marginAdvicePrompt` forbids inventing a past project, a
   competitor or a market figure and asks for TWO figures every time
   (`{high_confidence_pct, low_confidence_pct, reasons}` — Grady, 1 Nov 2026:
   "always show low confidence and high confidence": HIGH = the margin the
   facts firmly support, LOW = the higher one that could still win with less
   certainty, never below the high); `parseMarginAdvice` → `{margin (= high),
   high, low, reasons}`, fractions between 1% and 60% or nothing, swapped
   figures put in order, a single-figure reply read as both. The button under
   the Margin card's pie always reads "Click here to suggest margin" (`margin-suggest`,
   same words after an answer — Grady: "change ask or ask again to: click here
   to suggest margin"); the answer shows both rows (`margin-advice-high` /
   `-low`, each with its reasons underneath) and ONLY a "Use N%"
   (`margin-use-high` / `margin-use-low`) writes the project margin. No provider → 503, never a made-up figure. Benchmark
   figures never come from memory.
6. **A custom row under the SUB CONTRACTORS band is its own subcontract line,
   and the register takes custom lines** (Boma, 23 Nov 2026, on a slab whose
   card carried "Post Tensioning Quote from Contractor" $45,000 as a CUSTOM
   row under the band: "post tension works wasnt seperated right here"; "we
   should be able to add custom margin input there with editable costs").
   `subcontractQuoteLines` returns the band's quote rows AND every custom row
   added under that band with money on it (`{key: customSubKey(row.id)` =
   `"add:<rowId>"`, `name`, `cost`, `custom: true, rowId}`); a custom row
   under any OTHER band stays own work. Its margin is the ordinary row pin
   (`item.rowMargins["add:<rowId>"]`), blank = the element's — so it sells
   exactly as it did inside the own work until a rate is typed (on the 3206
   NOV23 quote the total stayed $921,648.65; own work 536,759 → 491,759, sub
   218,000 → 263,000). The register's Cost cell on such a line is a box
   (`margin-register-sub-cost` → `customRowCostPatch(item, rowId, cost)`: qty
   kept, rate = cost ÷ qty — the same row as on the card). **Custom lines**:
   **+ Add custom line** (`margin-register-add`, in the project's register and
   in a package's own) adds a LUMP-SUM ELEMENT — type `custom_item`
   ("Custom item (lump sum)", category / section `CUSTOM ITEMS`, the last
   `ELEMENT_TYPES` entry, also in the Add-Element dropdown), flagged
   `customLine`, its cost ONE `RATE ITEMS` row marked `lump` (qty 1 × the
   figure; `newCustomLine`, `isCustomLine`, `customLineCost`,
   `customLinePatch(item, {name, cost})` — one lump row, edited in place). It
   is a real element on purpose: the grand total, the rail, the packages, the
   tender, the print and the exports carry it with no second arithmetic, and
   its margin is the element's own pin. In the register its name
   (`margin-register-custom-name`) and cost (`margin-register-custom-cost`)
   are typed in place (editable while the lump row IS the element's whole
   cost), ✕ is two clicks (`margin-register-custom-remove` / `-confirm`) and
   goes through `removeItem`, so a `before-remove` version is kept. The
   register lays its rows out per ELEMENT in the quote's order (`rowsOf(g)`:
   its priced lines, or a blank row for a custom line with no cost yet), so a
   row keeps its place and its key while its cost is typed — a line at $0 is
   not in `computeMarginRegister`, which is unchanged for print and export.
   A custom line never blinds and the handover leaves an element with nothing
   poured, tied or dug alone. `test-custom-lines.mjs` proves the separated
   line, its own margin and cost, the add / name / cost / margin / remove and
   the stored element (19 checks).
`verify.mjs` covers the resolution and patches, the element split, the
register totals and class subtotals, the tie to the external / tender lines,
the overall-rate move, the default behaviour of an untyped quote, the advice
context / prompt / parser / request and the server's 400 / 503;
`test-margins.mjs` proves the ladder input, the inherit / pin rows, the sub
quote row, the register (open from the header, edit, clear, overall rate),
the mocked AI suggestion and Use, the saved fractions and the print.

## Packages within a project (separable portions, priced together or apart)

Grady, 4 Nov 2026: "so we dont have different disjointed packages within a
project. i would like to be able to under a project add different line items
as the main projects with the option of adding all the packages together or
individually in the tender quote"; the design was put to him (separable
portions, not alternatives; package OUTSIDE the stages; ONE Tender Quote with
a layout toggle and a tick per package; status stays on the project) and he
said "go ahead". `src/lib/packages.js` (pure, verify-covered). Rules:

1. **A package is a named group of elements INSIDE one project, and the
   package sums ADD UP to the project.** `quote.packages = [{id, name,
   marginPct?}]` in display order; `item.packageId` names the element's
   package. A project with no packages is exactly what it was (one group,
   `pkg: null`, nothing renamed, nothing re-priced). `packageList`,
   `hasPackages`, `packageOf`, `packageName` ("Unassigned" for null),
   `packageLabelFor` ("" on a plain project) and **`itemsByPackage(quote,
   items)` → `[{pkg, items}]`** (package order, the quote's own order inside;
   an element whose package is gone or unset comes LAST under `pkg: null`) are
   the ONE readings — the editor column, the rail, the print report, the
   exports, the External Quote and the tender all fold through them. The
   patches: `addPackagePatch` (the FIRST package takes every existing element
   — a project is either packaged or not; a blank name = `DEFAULT_PACKAGE_NAME`
   "Main works"), `renamePackagePatch`, `removePackagePatch` (its elements move
   to the first remaining package; removing the last drops every `packageId`),
   `movePackagePatch`, `assignElementPatch` (an unknown id is ignored, "" =
   unassigned), `packageMarginPatch`; `computePackageTotals(quote, items,
   rates, scope)` → per package `{id, name, count, cost, loaded, sell,
   provisional, margin}` whose costs sum to `computeGrandTotal` and whose sells
   sum to the register's sell (verify pins both). An alternative priced
   INSTEAD of another is not a package — that is a later tick, not built.
2. **The margin chain is row → element → package → project** (`costing.js`):
   `packageMarginFor(quote, item)` (the package's pinned fraction, else null)
   and `inheritedMargin(quote, item)` (package, else project) are the ONE
   readings; `computeElementSell` resolves `elementMargin(item, inheritedMargin
   (q, item))` and `rowMargin(item, key, that)`, `marginSource(item, key,
   quote)` answers `"package"`, every sell line carries `packageId` and
   `inherited`, and **`computeExternalScopeLines` takes the quote as its 7th
   argument** — the only way a package margin reaches the tender's and the
   External Quote's lines; a caller that omits it prices at the project /
   element / row margins alone (both callers pass it). The rail's element
   rows and the register's placeholders read `inheritedMargin`, the register's
   Source column says "package · pinned" and names the package under the line.
3. **The editor** (`App.jsx`, `components/PackagesBar.jsx`): `PackagesBar`
   under the Add bar (`packages-bar`: "none — the project is priced as one
   job" + **Split into packages** → a name box (`package-name-input`,
   `package-add-confirm`); then one chip per package with its count and
   direct cost, and **Add package**); the Add bar gains an "into" select
   (`add-into-package`, App's `addInto` — a new package becomes the target;
   `addElement` stamps the new element with it); the element column groups
   the cards by package (`package-group`), each under a `PackageBand`
   (`package-band`: the name typed in place `package-name`, `package-totals`
   "N elements · $direct · sells $…", the package **Margin** `PctInput`
   (`package-margin-input`, placeholder = the project margin), ▲ ▼, and a
   two-click remove `package-remove` / `-confirm` that says where the
   elements go); every card's band row 1 carries a **Package** select
   (`element-package`, amber when unassigned) beside Provisional and Scope.
   `quote.items` stays the ONE order — the grouping is a display fold, and
   the ▲ ▼ on a card still move it within the whole list.
4. **The Quote Summary rail** folds package → category → section
   (`summary-package`, a dark header with the package's direct cost and a
   "Package margin" row `package-margin` — `setPackageMargin` prop from App);
   the print report (`print-package-group`, a black package band, a package
   subtotal line and a **Packages** table after the grand total,
   `print-packages`); the .xls / .csv exports prefix every element with
   "<Package> › " and append a PACKAGES block after the margin register; the
   External Quote groups its lines by package with a subtotal
   (`external-package`); the Dashboard row shows an "N pkg" chip
   (`dashboard-packages`, `packageCount` in `summarizeQuote`).
5. **The Tender Quote prints the packages combined or one by one, and can
   leave one out** (`tenderQuoteDefaults.js`): `tq.packageLayout` —
   `TENDER_LAYOUTS` "combined" (the default: one list of stages, one Project
   Sum) or "byPackage" (each package as its own block of stages with its own
   sum, lettered A, B, …, then the combined Project Sum); `tq.packagesIncluded
   = {packageId: false}` for a package left OUT of this tender
   (`tenderIncludes`). **The stored stage items never change shape**: a row
   belongs to a package through ITS ELEMENT, so the layout is a READING —
   `tenderItemsIncluded(tq, quote, items)` (the rows of unticked packages
   removed; a stage emptied by that dropped; a hand-typed row with no element
   always kept), `tenderPackageBlocks(tq, quote, items)` → `[{pkg, name,
   items, sum}]` over the included packages (rows whose element has no
   package, hand-typed rows and legacy typed-price items close the list as
   "General") and `tenderProjectSumFor(tq, quote, items, gstRate)` =
   `computeTenderProjectSum` over the included rows — the editor's Project
   Sum, the print and the drift all read these. `TenderPackagesPanel`
   (`tender-packages`, above the stage items, only on a packaged project):
   the two layout pills (`tender-layout-combined` / `-byPackage`), one tick
   per package with its sum (`tender-package`, `data-on`, `tender-package-
   sum`), "N of M on this tender"; the print's by-package blocks are
   `print-package` with `print-package-sum`. Seeding, placement, reword,
   drift and refresh are unchanged — they work on the stored stage items.
6. **Every package is COLOUR-CODED, folds, and carries its own geometry and
   margin register** (Grady, 4 Nov 2026: "COLOUR CODED THE differenct
   packages and let the packages have their own margin register seperate
   from the main and also they should have their own project geometry, the
   packages headers should have foldable row height larger thna the elements
   row height"): `packageColour(quote, pkg)` is the ONE reading — the
   package's own `colour` (#rrggbb, the band's colour picker
   `package-colour`, `packageColourPatch`; a bad value clears it) else
   `PACKAGE_COLOURS[position]` (eight distinct hues), `UNASSIGNED_COLOUR`
   grey for the null group — and `inkFor(hex)` picks black or white text by
   WCAG luminance (cut 0.179, so a mid orange reads in black). The colour
   paints the band (`data-colour`), the chip's border and dot, the LEFT EDGE
   of every card in the package (`ElementCard` prop `packageColour` →
   `data-package-colour`, a 6 px border and a dot beside the Package
   select), the rail header (`summary-package-head`), the tender panel's
   dots and the by-package print blocks' left edge, and the print report's
   package band. **The band is taller than an element's band** (`min-h-[6rem]`
   ≈ 96 px against the card's two-row ≈ 81 px, the name at 22 px) and
   **folds** (`package-fold` chevron, `data-collapsed`; App's `foldedPkgs`
   is session-only): folded, the group shows the band alone with "· folded"
   on its totals — its cards, geometry and register are unmounted, every
   figure untouched. **Each package has its own Project Geometry panel**
   (`ProjectGeometryPanel` with `items` = the package's elements, `title`
   "Package geometry — <name>", `accent` = the colour, `totalLabel`
   "Package total", `testId` "package-geometry"; no assumptions — those stay
   on the project's panel at the top, whose block is `hidden` when
   `onChangeAssumptions` is not passed) and **its own Margin Register**
   (`MarginRegister` with `pkg` and `setPackageMargin`:
   `package-margin-register`, id `margin-register-<pkgId>`, title "Margin
   register — <name>", the band in the package colour, its lines only, the
   "Package rate" box = `packageMargin` written onto the PACKAGE (↺ back to
   the project margin), "Whole package — <name>" footer; App's `pkgRegOpen`
   is session-only) — the project's register at the foot stays the whole
   quote. `verify.mjs` covers the palette, the picked colour, the ink and the
   patch; `test-packages.mjs` proves the colours on band / cards / chip /
   rail, a picked #ff8800 with dark ink surviving a reload, the band taller
   than the card's, the two geometry panels, the pool's own register (its
   line, Package rate 10%, typing 12% moving the package not the project)
   and the fold.
7. **A project opens on its package rows alone, and the rail picks which
   packages the summary counts** (Grady, 4 Nov 2026: "individual package
   geometry and margin register should fold under the corresponding package
   and should always default to folded when the project is opened … upon
   opening only the packages should be visible … grand total summary on the
   right should have check boxes to include packages in the summary or to
   exclude them"): App's `openPkgs` (a Set of package ids, session-only,
   EMPTY on every open — `isPkgOpen(pkg)`, the unassigned group is always
   open) is the ONE fold state; a folded package renders its band alone, and
   its geometry panel, cards, margin register and empty-package note are
   unmounted until the chevron (`package-fold`) opens it. `openPkg(id)` opens
   a package the moment work goes into it — `addPackage`, `assignPackage`
   (the card's Package select) and `addElement` into it — so a new element
   is never hidden. The Quote Summary rail carries a tick on every package
   header (`summary-package-include`, `data-included` on `summary-package`;
   App's `summaryExcluded` Set + `toggleSummaryPackage`, session-only,
   never saved): an unticked package leaves `summaryItems` — the rail's
   grand total, the provisional and scope figures, the Margin card with
   its pie and the blended strip all read the ticked packages only, the grand-total
   label says "N of M packages" and `summary-packages-excluded` names the
   packages left out. Nothing else changes: the cards, the print report,
   the exports, the tender and the Dashboard still carry every package.
   **The package name input carries no underline** (same day: "cut the
   underline under the package names" — `border-0`, a focus ring instead).
8. **Every package carries its own assumptions** (Grady, 4 Nov 2026:
   "package geometries for all should have their own assumptions logic
   too"): `pkg.assumptions = [{id, text, tenderText?, tenderSource?}]`, the
   same shape as `quote.assumptions`; `packageAssumptions(pkg)` and
   `packageAssumptionsPatch(quote, id, list)` in `packages.js` are the ONE
   reading and write. The package's geometry panel shows them under
   "Assumptions — <package>" (`ProjectGeometryPanel` props
   `assumptionsTitle` / `assumptionsNote`, `assumptions-title` test id; App
   passes `packageAssumptions(pkg)` and `setPackageAssumptions`), the print
   report prints them under the package's subtotal in the package colour
   (`print-package-assumptions`), and `assumptionNoteItems(quote, {
   excludePackages })` in `tenderNotes.js` appends them AFTER the project's
   assumptions, each line prefixed "<Package>: " and carrying `packageId` /
   `packageName`, so the Tender Notes of both quote reports carry them live;
   the Tender Quote passes the packages unticked on that tender as
   `excludePackages`, so a package left out of the tender takes its
   assumptions with it (the External Quote carries every package). The
   project-wide assumptions stay on the Project Geometry panel at the top;
   the "Reword for tender" review still rewords the project's list only.
9. **The whole-project views are ROLL-UPS of the ticked packages, folded
   under them** (Grady, 4 Nov 2026: "the overall margin register … should
   consider all available packages and individual margin registers and should
   still use the checklist logic for them. project geometry even for the main
   residence should fold under the packages, all created packages should act
   individually and only come together by the checklist toggles"):
   `itemsInPackages(quote, items, excluded)` in `packages.js` is the ONE
   reading of "the ticked packages' elements" (an element of an unticked
   package leaves; one whose package is gone or unset always stays; a plain
   project ignores the ticks) — the rail's `summaryItems`, the overall
   register and the combined geometry all read it off App's `summaryExcluded`.
   On a packaged project the top Project Geometry panel is NOT rendered:
   `project-geometry-combined` sits UNDER the package groups, above the overall
   register, folded on every open (`projGeoOpen`, session-only; the
   `project-geometry-fold` header reads "Project geometry — whole project · N
   of M packages") and, unfolded, shows `ProjectGeometryPanel` over the ticked
   elements with the project-wide assumptions (still the ONE place those are
   edited). The overall `MarginRegister` takes `excludedPackages`: on a
   packaged project it prices the ticked packages only, groups its lines under
   a band per package in the package colour (`margin-register-group`: the
   count, the rate — "(package)" when pinned, else "(project)" —, the blended
   rate and the sell), closes each with a subtotal row
   (`margin-register-group-total`, `margin-register-group-sell`), heads and
   foots "whole project · N of M packages", and names the unticked packages in
   `margin-register-excluded`; the per-line package sublabel is gone under a
   band. A package's own register under its band is unchanged, so the two agree
   line for line. `verify.mjs` covers `itemsInPackages`; `test-packages.mjs`
   proves no top panel, the folded combined geometry below the packages, the
   grouped register, and the pool unticked leaving both.
`verify.mjs` covers the patches, the grouping, the chain (a package pin
inherited, an element pin beating it, a row pin beating that), the totals
adding up, and the tender's two layouts with a package left out;
`test-packages.mjs` proves the split (every element into the first package),
a second package taking the next element, the card's move, the bands and
the rail adding up, the inherited 10% in the rail and the register, the
tender combined / by package / without the pool (the Project Sum drops by
its sum and comes back), the Dashboard chip, the reload and the remove.

## Quote scope: labour + materials, labour only, materials only

Grady, 2 Oct 2026: "labour only options … some elements labour only and
others including materials … at project setup select materials only or
labour only". `quote.scope` ("both" default, "labour", "materials";
`QUOTE_SCOPES` in catalog.js) is set in the editor header beside the live
total; `item.scope` (unset / "inherit" = the project's) is the select on an
element card's header, so one element can differ. `elementScope(item,
projectScope)` in costing.js is the ONE resolution and
`categoryChargedUnder(cat, scope)` the ONE test: every catalog band carries
a `scopeBucket` — "material" (the default: every supply band) is NOT charged
under labour-only, "labour" (CONCRETE PUMPING — placement) is NOT charged
under materials-only, "always" (RATE ITEMS, PRELIMINARIES, OTHER
ALLOWANCES, SUB CONTRACTORS / TEMPORARY WORKS — figures typed
deliberately) is charged under every scope; the crew sheet drops out of
materials-only. **Quantities are never touched** — they still drive the crew
days, the register and the bridge — and the excluded money is returned
beside the total (`excludedMaterials`, `excludedLabour`,
`excludedTotals[cat]`, `computeExcludedTotals(items, rates, scope)`) so it
can be stated, never lost. `computeElementCost`, `computeGrandTotal`,
`computeElementUnitRates`, `computeProjectUnitRates` and
`computeExternalScopeLines` all take the project scope as their LAST
argument; every caller (ElementCard, QuoteSummary, ProjectGeometryPanel,
PrintQuoteReport, exportQuote, tenderQuoteDefaults, ExternalQuoteReport,
Dashboard's `summarizeQuote`) passes `quote.scope` — a new caller that omits
it silently prices as labour + materials. Cards show a "not charged — <scope>"
tag on an excluded band (its would-be figure struck through), the labour
matrix likewise under materials-only; the summary rail, print report and
exports state the scope and the figures not charged. Verify-covered.

## Provisional items

Grady, 22 Oct 2026: "in the quotes section, we should be able to list items
as provisional". An element ticked **Provisional** (the band's top row, beside
Scope; `item.provisional = true`, `isProvisional(item)` in costing.js is the
ONE test) is a PROVISIONAL SUM: priced and carried in the grand total like
any other element — the quote includes it — but named as such everywhere it
is listed (the card's "Provisional sum" tag, a "PS" tag on the summary rail,
"… — PROVISIONAL SUM" on the print report and in the .xls / .csv exports, and
the tender's line item seeded "Provisional Sum — <element>") and totalled
apart by `computeProvisionalTotals(items, rates, scope)` → `{provisional,
firm, count}` (firm + provisional = the grand total; the rail and the print
report show "Of which provisional sums (N elements) · firm work $…").
Verify-covered; `test-provisional.mjs` proves the card, the rail and the
print.

## Stages on the elements (Retention, Basement, Ground Floor …)

Grady, 29 Nov 2026: "I typically like to present my quotes and break downs as
if it was the actual building sequence … almost each major pour forms its own
line item" — CFA bored piles, capping beam and shotcrete walls (retention),
basement strip + pad footings and the basement infill slab (basement), the
ground floor pour (ground floor); Boma: "grady would love to see Retention and
basement and super structure etc clearly and we must make it easy to place
these elements under these categories. what we have is already ok but its just
niche focused specific for him". `src/lib/elementStages.js` (pure,
verify-covered). Rules:

1. **The stage list is the Tender Quote's own** (`TENDER_STAGES` — Retention,
   Basement, Lower Ground, Ground Floor, First Floor, Second Floor, Roof,
   External Works; never a second list, `STAGE_OPTIONS` mirrors it) and **the
   ONE record is `item.stage`** (a stage key). `elementStage(item, allItems,
   quote)` → `{key, title, source}`: "set" (placed on the card / the Add bar),
   "tender" (placed on the Tender Quote before the card carried a stage —
   `tenderQuote.elementStages`), "auto" (the rule, `defaultStageFor`).
   `stageForElement` in `tenderQuoteDefaults.js` prefers `item.stage`, so the
   tender's seed, refresh, reword and roll-up repair honour the card.
2. **The rule puts retention work under Retention whatever level its name
   states** (`RETENTION_STRONG`: shotcrete, capping beam, retaining /
   retention, soldier, sheet pile — in the label or the type's name), BEFORE
   the level named in the label ("BASEMENT - Shotcrete Retention Wall" →
   Retention). A pile or pier named with a level stays on that level
   (foundation piles) — the Stage select places a retention pile.
3. **Placing is one select.** Every card's band row 1 carries **Stage**
   (`element-stage`, `data-stage` / `data-source`, a dot in the stage's colour
   — `STAGE_COLOURS` / `stageColour`): the first option reads "<Stage> (auto)"
   while the rule decides, "Auto" once it was placed. `stagePatch(quote,
   itemId, key)` is the ONE write — `item.stage` (an unknown key or "" clears
   it) and, when the quote HAS a Tender Quote, its `elementStages` record and
   its stored row moved through `regroupByStage` (prices, titles and wording
   untouched; never creates a tender). `tenderStageSync(prevTq, nextTq,
   items)` (App's tender `onChange`) writes a move made ON the tender back to
   `item.stage` — only for an element whose placement the edit changed. The
   Add bar's **under** select (`add-into-stage`, "Auto stage" + the list)
   stamps a new element's stage. A placement changes no figure.
4. **The view is "by Stage" or "by Type"** (`GroupByToggle`, `group-by`,
   `group-by-stage` / `group-by-type`, under the Packages bar): per account,
   per browser (`gradcon-quote-groupby:<account>`, `readGroupBy` /
   `writeGroupBy`) — **Grady's account opens on stages, every other account on
   types** (`defaultGroupBy`). By stage, each package group (or the whole
   project) folds its cards under a `StageBand` (`stage-group` / `stage-band`:
   the title in the stage's colour, the count, direct cost and sell —
   `computeStageTotals`, whose costs add up to the grand total) in the fixed
   stage order — the building sequence — with the quote's own order inside
   (`itemsByStage(quote, group, allItems)`; `quote.items` stays the ONE order,
   the fold is a display); the Quote Summary rail folds package → stage
   (`summary-stage`, `summary-stage-total`; prop `groupBy`) in place of
   category → section, each element row with its margin rows as before
   (`renderRow`). By type everything is as it was, and each card still
   carries its Stage. The print report and the exports are unchanged — the
   Tender Quote is the document that prints by stage.
`verify.mjs` runs Grady's own list through the rule, the reading, the fold,
the totals, the patch (with and without a tender), the tender sync, the view
default and the wiring; `test-element-stages.mjs` proves the type view
unchanged, the bands in order, the card's select moving the bored piers under
Retention with no figure moving, an element added "under Roof", Auto, the
Tender Quote seeded from the placement, a reload, and Grady's account opening
on stages (19 checks).

**Shotcrete is priced per m² of wall face** (Grady, same day: "This uses
special pump with air compressor etc…. So the rates are quite different. A
typical shotcrete wall costs approximately $300 - $350 per m2 pre margin"):
RATE ITEMS "Shotcrete" (m², the key keeps its name; an OBJECT row whose label
states the range) is seeded at **$350** — the top of his range, the standing
rule — up from $300; App's one-off `fixes` list moves a shared rate still on
$300 to $350 and leaves a figure typed by hand alone; a status-pinned project
keeps its copy. It is Grady's own pre-margin figure for the sprayed wall, not
a supplier's schedule: what it takes in (mesh, dowels, blinding, membrane) is
not stated, so an element priced on this row AND on its concrete, pump and
crew rows buys the spraying twice — the row is the way to price a shotcrete
wall, the build-up rows are the alternative.

**The rate now sits under CONCRETE, on shotcrete elements only, and is ALL-IN**
(Boma, 29 Nov 2026: "lets code in this rate under concrete for shotcrete only
as it seems to cover everything shotcrete and when hes asked, i will delete
the rebars etc also state and include the pumping for the blinding concrete to
the faces of the piles", with a rate build-up as the guide). Rules:
- **The row**: CONCRETE "Shotcrete wall — all-in rate" (m², `allIn:
  "shotcrete"`, `onlyFor: "shotcrete"`; `SHOTCRETE_ALLIN_PRODUCT`), seeded
  **$350** — the top of Grady's $300–350, the standing rule; the label states
  the range and the $325 guide build-up. It is the LAST catalog row of the
  band (code that reads the band's first rows as mixes is unaffected). The
  RATE ITEMS "Shotcrete" row is `legacy: true` from the same day (a quantity
  already on it still costs and shows there, marked retired). The catalog is
  441 products.
- **`onlyFor` is a ROW-level exception to rule 1** (the band stays on every
  card): `productAppliesTo(p, item)` — today the one test, "shotcrete": the
  element's type id or its name says shotcrete — and `visibleProducts(cat,
  item)` lists such a row only on that kind of element, FIRST in its band,
  and ALWAYS wherever it already holds a quantity (costing prices every row
  with a quantity, so there is never money nobody sees).
- **It is m², never poured m³**: `isPouredM3(p)` (a CONCRETE row in m³) is
  the ONE test `pouredVolume`, `concreteQty` and `labourQuantities` apply — no
  Holcim fee, no crew pour, no kg/m³ steel and no $/m³ is worked off the
  all-in row. The blinding concrete typed beside it is poured as always. The
  band's scope rule is unchanged (a supply band: not charged under a
  labour-only scope).
- **What it covers is stated on the card**: `SHOTCRETE_ALLIN` in `catalog.js`
  — the basis (150 mm thick reinforced wall, reasonable access, sufficient
  quantities, direct cost per m² of face before margin), the ten-component
  build-up summing to $325 (mix 55, wastage and rebound 10, reinforcement
  supply 45 and installation 30, pump and air compressor 45, nozzleman and
  labour 65, surface preparation 15, trimming and finishing 25, mobilisation
  20, consumables and curing 15), the eight expected inclusions, the nine
  recommended exclusions, and `separate` (the pile-face blinding and its
  pumping are priced beside the rate). The build-up is a GUIDE to the one
  figure, never priced rows. `ShotcreteAllInNote` in `CategoryBlock` prints a
  line under the row (`shotcrete-allin-note`), the row's tag (`allin-tag`) and
  a fold (`shotcrete-allin-covers`, `shotcrete-allin-total`).
- **Reinforcement is "subject to confirmation" — nothing is deleted.**
  `shotcreteAllIn(item, rates)` → `{qty, unitCost, total, overlap: {mixM3,
  meshM2, rateSteel, bars, any}}` names what ELSE the element prices that the
  rate allows for (concrete mix m³ — never the blinding or a fee — sheet mesh,
  steel by rate, bar / trench-mesh rows) and the card shows it in amber
  (`shotcrete-allin-overlap`: "remove what it covers, or the wall buys it
  twice"; dowels into the piers, starters and blinding stay). The estimator
  removes the rows once Grady confirms; no code removes them.
- **The bridge** (`estimateImport.js`): an Estimates Shotcrete Wall's sprayed
  Concrete line lands on the all-in row as the wall FACE (the line's own
  `faceM2`, tagged by `computeShotWall`; else the element's published area,
  for a takeoff published earlier) and its m³ is NOT priced again on a grade
  row; with no face anywhere it falls to the grade row as before. One flag
  states the face, the m³ covered and that the mesh / bar rows came across as
  measured.
- **The blinding to the pile faces is SPRAYED with the wall's own shotcrete
  pump** (Boma, 29 Nov 2026: "that concrete volume needs to be pumped and
  that is what i want covered" — then, when a line-pump hire was proposed,
  "more like sprayed as the main shotcrete concrete"). Estimates, the
  Shotcrete Wall's Blinding tab: the tick `pileBlindPump` under the pile-face
  fill (`pile-blinding-pump`, "Sprayed into place with the shotcrete pump,
  like the wall's shotcrete — include its pumping"; UNSET = ON,
  `pileBlindPumped(d)`) emits ONE `Allowances` m³ line "Pumped volume"
  (`PUMPED_VOLUME_PRODUCT` — the Quotes CONCRETE PUMPING row's name verbatim;
  spec "Concrete pumping — blinding concrete sprayed to the faces of the
  piles", `sprayed: true`; the blinding's FINAL m³ incl. rebound), and the
  result line reads "sprayed with the shotcrete pump, pumping included" /
  "pumping NOT included". A wall saved with pile-face blinding before this
  gains the line (the review status flags it). The bridge lands it on CONCRETE
  PUMPING "Pumped volume" ($10/m³, the per-m³ charge) and its flag says it is
  sprayed with the wall's own shotcrete pump & air compressor, which the
  all-in rate allows for, so no separate pump HIRE hours were added (a line
  published with the earlier spec reads the same — the test is "faces of the
  piles"). **Never add a line-pump or boom-pump hire for this blinding
  unasked** — it is the shotcrete rig's work. The vertical blinding to the
  wall face carries no pumping line.
- **The wall's own shotcrete is pumped too** (Boma, same day: "but the
  shotcrete wall concrete requires pumping too"): the Concrete tab's tick
  `shotPump` (`shot-pump`; UNSET = ON, `shotPumped(d)`) emits a second
  `Allowances` "Pumped volume" line — spec "Concrete pumping — shotcrete wall
  concrete", the sprayed m³ INCLUDING rebound — so every shotcrete wall,
  saved ones included, carries it until unticked. The bridge adds it to the
  same CONCRETE PUMPING "Pumped volume" row (the blinding's and the wall's m³
  together) and its flag says the pump & air compressor themselves are in the
  all-in rate, so no hire hours were added; `SHOTCRETE_ALLIN.separate` states
  both pumped volumes on the card. It is the per-m³ charge on top of the
  rate's own pump-and-compressor allowance — the estimator's to untick if the
  rate is read as covering it. (Build d3185d8 took the line out for half an
  hour after "sorry i meant the blinding concrete requires pumping too"; asked
  which he wanted, Boma chose "Put it back, ticked" — "leave the shotcrete, it
  is ok" — so BOTH pumping lines stand. Do not remove it again unasked.)
`verify.mjs` pins the row, the guide's figures, the visibility rule, the
costing (54 m² = $18,900 and nothing else, no m³, no fees, no crew pour),
the overlap reading, the Estimates source and the bridge (face, no grade row,
blinding, pumping, an older takeoff, no face, a concrete wall untouched);
`test-shotcrete-allin.mjs` proves the card (first row on the wall, absent on
a slab, $18,900, the fold, the overlap warning and its clearing, a reload)
and Estimates (the face on the line, both pumping lines, each tick off and
on, the blinding tick and result line reading "sprayed") — 34 checks. **`check(name, fn)` in `verify.mjs` does not await: an async check
goes through `checkAsync`** (an assertion after its first await otherwise
surfaces as a crash after "All good", or not at all).

## Grady's trail: who typed a figure, and what is done

Grady, 22 Oct 2026: "colour code Grady's inputs going forward. each time
grady logs in, activate the colour code. change text colours of his input so
he knows what he has worked on and also a checkbox for each element he has
worked on so in the project he will easily see where he left off and continue
from what he hasnt clicked done on. this should be applied to line items".
`src/lib/workTrail.js` (pure, verify-covered):

1. **Every figure typed on an element records its author.** `ElementCard`
   stamps `item.entries[<key>] = {by, at}` through `markEntry` on every
   quantity (`setQty` — key = the rate key), crew cell (`setTaskQty` —
   `task:<taskId>:<resource key>`), crew Qty (`task:<taskId>:qty`) and
   additional row (`add:<rowId>:<field>`); `ENTRY_KEY` builds the keys.
   `by` is `userKey(signedInUser())` — the portal account's part before the
   @ (`grady`, `projects`); outside the portal nothing is stamped. The
   figures are never touched, and a stamp is never removed (a cleared cell
   keeps who cleared it).
2. **The colour follows the signed-in account.** `entryTone(item, key, me)`
   → `"me"` / `"other"` / null is the ONE reading; the card passes it as
   `entryTone` to `CategoryBlock`, `LabourMatrix` and `AdditionalItems`,
   whose `NumInput`s carry `data-entry` (and a title "Your entry" /
   "Entered by <by>"). `index.css` colours `[data-entry="me"]` and
   `[data-entry="other"]` from the two theme tokens `entryMe` /
   `entryOther` (`quoteTheme.js`, group "Entries" — green and purple on the
   library and classic schemes, amber and purple on graphite, each editable
   in Settings → "Every colour, one by one"). So Grady's own figures read in
   his colour when he is signed in, and projects@ sees the same figures in
   the "other" colour. New chrome for an entry must read `entryTone`, never
   compare `entries[...].by` inline.
3. **Done is a tick per element** (beside the element NAME on the band's
   second row, vertically centred at the name's right — Grady, 22 Oct 2026:
   "centered vertically and horizontally to the rhs of the element name";
   `data-testid="element-done"`): `item.done = {by, at}` through
   `donePatch(checked, by)`; `isDone(item)` is the ONE test — the card's
   border turns emerald and the row reads "✓ Done" (hover: who and when),
   the Quote Summary rail ticks the element, the Dashboard's Elements
   column reads "N/M ✓". Untick to reopen. Done changes no figure and no
   total — it is a bookmark, not a lock.
4. **"Where you left off"** (`data-testid="work-trail"`, under the rate
   validity banner, every project with elements): `progress(items)` →
   `{done, total, next, last}` — done / total, **Next up** = the FIRST
   element not ticked done (in the quote's own order), **Last worked on** =
   the element with the newest entry or Done stamp (`lastTouched`), with
   `whenLabel` ("today at 4:12 pm" / "Mon 9 Oct at …") and "by <account>"
   when it was someone else — and the colour legend ("typed by grady" /
   "typed by others"). Both names jump to the card (`#element-<id>`,
   scrolled under the sticky header and flashed with an emerald ring for
   1.6 s).
`test-work-trail.mjs` proves the stamps, both colours on both accounts,
the tick, the rail, the Dashboard count and the jump.

## The tender workflow checklist (one per project, rolled up)

Grady, 22 Oct 2026, from his printed "Estimator Tender Workflow" sheet: "In
each project always rolled up, I want to create a checklist form. After 05
add another row … quote received. Both should have date. It should live on
each project but shouldn't be imposing. Make the button prominent but not
imposing." `src/lib/tenderChecklist.js` (pure, verify-covered):
`TENDER_STEPS` is the ONE list — the printed eleven in order plus
`rfq_received` ("05b Subcontractor quotes received") right after 05; the pen
notes are in the details (02 "to Grady or the sender", 03 "set up the project
folder", 05 "be clear on who — get the priority list"); 05 and 05b carry a
"who" note. Ids never change (the ticks are stored under them).
`quote.checklist[id] = {done, at, by, note}` — `checklistPatch(quote, id,
change, by)` dates a tick TODAY (local "YYYY-MM-DD") unless a date is already
there, keeps the date and note on an untick, and ignores an unknown id;
`checklistProgress(quote)` → `{done, total, next, last, complete}`. Nothing
here changes a figure. `TenderChecklist.jsx`: `TenderChecklistButton` in the
editor header beside Files (`tender-checklist-button`, the count on it,
accent-coloured once a step is ticked, emerald when all are) and the panel at
the top of the editor's left column (`tender-checklist`), ROLLED UP on every
open (`checklistOpen` state in `ProjectEditor`, never saved) — one row per
step: tick, title, detail, date box (editable), the note where asked, "by
<account>" when another account ticked it, and the three Key control points.
The Dashboard's `summarizeQuote` carries `checklist` and the project name
shows a "☑ N/12" chip (`dashboard-checklist`, next step on hover) once a step
is ticked. `test-tender-checklist.mjs` proves the rolled-up open, the twelve
rows, the dating, the note, the reload and the chip.

## Notify Grady from the checklist: email and SMS

Grady, 2 Nov 2026: "can i include an email and sms notification of summary of
completed projects to grady? so when i click inform grady from the checklist,
it automatically sends to him"; "lets do both at once". Rules:

1. **`api/_sms.js` is the ONE place an SMS provider is spoken to.** Two
   providers behind `sendSms(text, env, fetchImpl)`, chosen by `SMS_PROVIDER`
   (`smsProviderId`: a named provider WITHOUT its keys is null, never silently
   swapped; blank = whichever has keys): **ClickSend** (`CLICKSEND_USERNAME` /
   `CLICKSEND_API_KEY`, basic auth, `SMS_FROM` an alpha sender id ≤ 11 chars
   or a number) and **Twilio** (`TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` /
   `TWILIO_FROM` — a number, or an `MG…` messaging service SID sent as
   `MessagingServiceSid`; `twilioSender(raw)` is the ONE reading: a number in
   ANY Australian spelling goes to Twilio as E.164 — 13 Nov 2026, it was typed
   "04xx xxx xxx" and Twilio takes E.164 only — an alphanumeric id as typed,
   and digits it cannot read set `smsStatus().warning`; the status shows the
   sender masked through `twilioFromLabel`, never whole). **A NAME as the
   sender is an alphanumeric sender ID** (Boma, 17 Nov 2026: "i wanted to use
   Gradcon Estimates instead of the number"; then "you can use Gradcon"):
   `TWILIO_FROM=Gradcon` is sent as typed; `twilioSenderWarning(raw)` is the
   ONE check — over `ALPHA_SENDER_MAX` = 11 characters, or anything but
   letters, digits and spaces with at least one letter, sets
   `smsStatus().warning`. The limits were read off Twilio's own pages that
   day (never from memory): paid accounts only, no replies to a name, and for
   Australian recipients the name must be registered on the ACMA Sender ID
   Register through the Twilio Console (Trust Hub → Registrations →
   Alphanumeric Sender IDs) or it is overwritten "Unverified". The friendly
   name of a number in the Twilio console is a label there and changes
   nothing a recipient sees. The variable is the office's to set in Vercel. Every variable is SERVER-SIDE ONLY (Vercel →
   Settings → Environment Variables, never `VITE_`; `.env.example` lists them).
   **The recipient is `GRADY_MOBILE`, read on the server** — `normalizeMobile`
   turns any Australian spelling into E.164 (0412 → +61412…; a full +… number
   of another country passes), the function never texts a number the browser
   supplies (a `to` in the body is ignored), and every page shows it masked
   (`maskMobile`, "+614••• ••• 678"). `smsStatus(env)` → `{configured,
   provider, to (masked), from, missing}` names the variables still to set and
   never a key. `smsSegments` counts GSM-7 (160 / 153) or UCS-2 (70 / 67 — an
   em dash or curly quote tips it); a text over 480 characters (three
   segments) is refused. A provider answer that is not SUCCESS / QUEUED (or
   has no SID) is a 4xx / 502 with the provider's words — for Twilio
   `twilioRefusal(j)`: the code, "Twilio says: <its message>" and, for a code
   in `TWILIO_HINTS`, what to do. A hint is added ONLY for a code read off
   Twilio's own error page (13 Nov 2026, the first live send: 572002 — a TRIAL
   account may only send from the trial number Twilio assigned to that
   verified recipient; the panel had shown the bare "(572002)").
   **A COPY of every text goes to `SMS_COPY_TO`** (Boma, 16 Nov 2026: "sending
   sms should be sent to me also"): one or more mobiles, comma-separated, read
   on the server like `GRADY_MOBILE` and shown masked (`smsCopyNumbers` —
   Grady's own number and repeats dropped, an unreadable entry reported in
   `smsStatus().copyWarning`; `smsStatus().copyTo`). `sendSmsTo(number, text)`
   is the ONE per-number send; `sendSms` = Grady first (a refusal throws and no
   copy goes), then each copy — a refused COPY is reported in `copies:
   [{to, ok, id | error}]`, never thrown. The checklist's status line reads
   "… · copy to +614…", the confirmation names the copy, and the record on the
   quote carries `copies`. `sendSmsByRole([{role: "grady" | "copy", text}])`
   sends different words to the two readers and never throws. `api/notify.js`
   action `sms-copy` {text} texts the COPY numbers only, never Grady (Boma,
   16 Nov 2026: "fire one sms to me now" — the test of the copy number on its
   own; 400 with no `SMS_COPY_TO`, 502 with the provider's words when refused).
   **A project the inbox scan creates is texted to both** (same day: "when a
   new project comes in, an sms should be sent to both of us with the project
   details so i can check and attend to it and ask Grady if it is a project he
   would like to do"): `src/lib/newProjectSms.js` (pure, verify-covered) —
   `newProjectSmsForEstimator(item)` ("New tender in the portal: <name> from
   <client>. Closes <day>. N files attached. Please check it. Grady has been
   asked if we want to price it.") to the copy numbers and
   `newProjectSmsForGrady(item, {estimator})` ("Hi Grady, new tender request:
   … Please let <SMS_COPY_NAME> know if it is something we want to price or
   not." — Boma's own wording, 16 Nov 2026; a reply to the sending number
   reaches nobody) to Grady; a request Grady forwarded
   himself (`forwardedByGrady`) is CONFIRMED to him, not asked about; a default
   deadline says so; every word comes from the scan's created entry, plain GSM
   characters only (`gsmSafe`), at most two segments; more than
   `NEW_PROJECT_SMS_EACH_MAX` = 3 projects in one scan send ONE summary text
   each (`newProjectTexts`). `api/tender-inbox.js` sends them after the
   projects are created ONLY when `NEW_PROJECT_SMS` is on (`newProjectSmsOn`;
   default off — the one text that goes without a tick, so it is switched on
   deliberately); a refused text is an error line and `summary.sms = {on, sent,
   failed}`, never a failed scan. Settings → Tender inbox scan states the
   switch and the masked numbers (`inbox-sms-line`, from the status's `sms`).
   **A colleague's request is texted in its own words** (18 Nov 2026):
   `requestWords(item)` — the estimator's text reads "New takeoff request in
   the portal: <name> from <colleague>. … Please check it." and Grady is TOLD,
   never asked ("Hi Grady, your takeoff request for <name> is now a project in
   the portal. <estimator> will pick it up." when he wrote it — `sentByGrady`
   — else "<colleague> sent the estimators a request: …"). **A request about a
   project the portal ALREADY holds is still flagged**: a candidate that
   duplicates an existing project by address or name on ANOTHER thread makes
   no project (rule 5) but goes on the scan's `flagged` list and
   `existingProjectTexts(flags)` texts the copy numbers only — "New … about a
   project already in the portal (<existing name>) from <who>: "<subject>". No
   new project was made - please check the email." — so a duplicate is never
   the reason nobody heard; a follow-up on the same thread texts nobody.
   `test-sms-copy.mjs` proves the checklist copy, the record and the Settings
   line.
2. **`api/notify.js`** (same-origin check as the other functions; `maxDuration`
   30): `GET` → `{sms: smsStatus()}` (the checklist panel reads it), `POST
   {action: "sms", text}` → one text to Grady; `runNotify(body, env,
   fetchImpl)` is the testable body (400 on no text / an unknown action, 503
   when unconfigured, the provider's status otherwise).
3. **`src/lib/notifyGrady.js` is pure and verify-covered.** `notifyFacts(quote,
   items, rates)` is the ONE reading of what Grady is told (project, client,
   deadline and days, elements, direct cost, sell ex / inc GST, project and
   blended margin, pinned lines, subcontract quotes, provisional sums, quote
   rows still UNPRICED, scope); `smsSummary(…)` lays it out as the text, written TO
   Grady and with NO link (Boma, 13 Nov 2026: "lets personalise this for
   Grady. Start with Hi Grady and no need to include the link to the
   project"): "Hi Grady, costings are ready for <project> (<client>). Sell $X
   ex GST at Y% blended on $Z direct. N elements, M sub quotes, K quote rows
   UNPRICED. Tender due <date> (Dd)." The email keeps its portal link, read
   through `portalLink(origin)` — the LIVE site (`LIVE_SITE`) whenever the tab
   is on another vercel.app address (a deployment's own frozen address was in
   a draft that day); `notifyRecord` /
   `notifyPatch` keep every send on `quote.notifications[] = {id, kind, step,
   to (masked), text, by, at, provider, messageId, segments}`;
   `lastNotification(quote, kind)` reads the newest; `notifyStatus` /
   `requestSms` are the browser calls (the POST carries ONLY `{action, text}`).
   **The email reads the same facts in full**: `emailSummary(…, {portalUrl,
   by})` → `{subject: "Costings ready – <project> · tender due <date> (Nd)",
   text}` — PROJECT (client, tender, scope), PRICE (direct, loaded with the
   on-cost percentages, project and blended margin with the pinned count, sell
   ex and inc GST), ELEMENTS (each with its sell and rate, its subcontract
   quotes inline), SUBCONTRACT QUOTES, QUOTE ROWS STILL UNPRICED, PROVISIONAL
   SUMS, ASSUMPTIONS (the tender wording when an assumption has one, blanks
   dropped), the portal link and who sent it. `GRADY_EMAIL` =
   grady@gradcon.com.au is the ONE recipient; `requestEmail({subject, text})`
   posts `api/gmail.js` `send` (to Grady, toName "Grady", from the projects@
   connection — the same path and the same 409 `needsReconnect` as an RFQ; no
   attachments, no cc) and `mailSendStatus()` reads `/api/google-auth` for
   `{configured, connected, send, email}`.
4. **Step 08 "Notify Grady" on the checklist carries "Notify Grady — email &
   SMS"** (`NotifyGrady` in `TenderChecklist.jsx`, `tender-email-*` /
   `tender-sms-*` / `tender-notify-*` test ids; App passes `notify = {draft,
   emailDraft, status, mailStatus, send, sendEmail}`): the panel opens with
   BOTH drafts from the quote's CURRENT figures — the email (subject and body,
   editable) with the mailbox's status ("Mail ready · from projects@ to
   grady@", or not configured / not connected / "cannot send yet — reconnect
   for sending") and its own **Approve email** tick and **Send email**; the
   text (editable, the character and segment count live) with the SMS status
   (ready + masked number + provider, or "SMS not configured — set …") and
   its own **Approve SMS** tick and **Send SMS**; **Re-draft both**; and **Send
   both**, enabled only when both are approved and both channels are ready.
   Each send is ONE POST; on success App records it (`notifyPatch`, kind
   `email` with the Gmail id or `sms` with the provider's) AND ticks step 08
   through `checklistPatch` with the account, the panel confirms what went,
   and the closed row reads "Emailed <when> by <account> · Texted <when> …"
   (`tender-sms-last`). A refused send shows the server's reason and records
   nothing. Nothing is sent without its tick and the press.
`verify.mjs` covers the facts and the text, the segments, the record, the phone
spellings and the mask, the status with nothing set, a named provider without
keys, the function's refusals, a mocked ClickSend send (the server's recipient,
the sender id, basic auth, a rejected status) and a mocked Twilio send (form
fields, From vs a messaging service), and the browser calls;
`test-notify-sms.mjs` proves the button, the draft, the unconfigured state, the
configured state, the email draft and the read-only-mailbox state, Send both
(one email to grady@ with the edited subject, one text), the two records, the
SMS alone with only the text posted, the tick, the closed row and a refused
send.

## Grady's mate (the figure in the corner — just for fun)

Grady, 6 Nov 2026: "an avatar of Grady that acts more like the old Microsoft
Office paper clip with gestures made while he works?" — "just for fun", with
a photo for the likeness, then his own illustration sheet ("use an external
cut out service and then animate him accordingly"; then "moveable and kept
anywhere on the screen … transparency level changeable … comments like 'last
worked on was', 'what a good day to…' friendly and funny, 50–100
interchangeable sayings … not imposing and can be shut off … twice the size
… more poses"). **He IS Grady's illustration**: `portal/mate/{stand,point,
thumbs,arms,hips,kneel,clipboard,wave}.webp` are the eight poses cut out of
the sheets (hands in pockets, pointing, thumbs-up crouch, arms crossed, hands
on hips, kneeling with the tape, clipboard thumbs-up, waving), 520 px tall
WebP with alpha (re-cut 8 Nov 2026 — Grady: "remove the background from all
the images": the corner flood fill had left the pale ground shadows under the
boots, the white pockets the outline encloses — between the legs, under an
arm, between the arms — and a one-pixel white halo; each was cleared by
component with the chest logo, the teeth and the clipboard paper kept, the
halo by a one-pixel alpha erode; the recipe is in the scratchpad's
`mate-check/recut.sh`), inlined as data URLs by `assemble-portal.mjs`
(`__MATE_POSE_<POSE>__`, asserted RIFF/WEBP) and animated as whole figures
(breathe, rock, jab, bob, jump with confetti, a "?" when he thinks, a clock
on the wrist tap, grey and z's asleep). The cut-out was done LOCALLY with
ImageMagick (flood-fill of the white ground): the Higgsfield workspace was
out of credits and OpenArt has no image cut-out, so nothing of his went to
an outside service (four poses were uploaded to Higgsfield before it
refused). Images sent MID-TURN never land as files — only an image at the
start of a message does (`images/<n>.webp`). The first build (f0121dd)
carried a hand-drawn vector instead. Rules:

1. **`portal/mate.js` is pure and verify-covered and decides everything he
   does**; inlined into `portal-shell.html` by `assemble-portal.mjs` the way
   `estimates-schema.js` is (the `<script src="mate.js">` tag is asserted).
   `MATE_POSES` = idle, wave, point, nod, thumbs, scratch, wrist, celebrate,
   sleep, measure (kneeling with the tape), hips, clipboard (the stand image
   plays idle / nod / sleep, the arms-crossed image scratch, hips plays hips
   and wrist, thumbs plays thumbs and celebrate); `mateReaction(event, facts)`
   → `{pose, text, sig}` or null is the ONE rule table — sign-in (wave; wrist
   when a quote is due today, off the welcome facts), a project opened
   (scratch at an unpriced subcontract quote row or an expiring supplier
   rate, else measure on a Taking Off project / point at the "Next up"
   element, clipboard when every element is done, wave on a blank quote,
   hips otherwise), a Done tick (nod with "N of M done. Next up: …";
   celebrate on the last), Save (clipboard), an RFQ round (wave), a status
   move (celebrate on Submitted / Tendered / Successful, clipboard on
   Completed Estimating, scratch on Unsuccessful, wrist on Deadline Missed,
   nothing on an open status), the checklist completing (celebrate), a trail
   jump (point). **Every line is built from the facts in the event** — never
   an invented name, project or figure. `shouldSpeak` says the same `sig`
   once in `MATE_REPEAT_MS` = 10 min; `idlePose` = asleep after
   `MATE_IDLE_MS` = 10 idle minutes (clicks and keys on the shell AND inside
   the app iframe count); `mateEnabled(prefs)` = on unless `mateOn === false`.
   **Chatter** (`MATE_SAYINGS`, 70 templates, verify pins 60–100): a friendly
   line on his own every `mateChatterMin` minutes (Settings "Grady's mate —
   chatter": off / 10 / 20 (default) / 30 / 60; `mateChatterMs`), never while
   asleep, never over a bubble, never within two minutes of the last one.
   Every template is `{t, needs, pose}` and a `{placeholder}` is filled ONLY
   from `sayingFacts(raw)` — the welcome facts (the project last worked on
   and when, its element count, the quotes due today / this week, the queue
   counts, the weekday), the projects opened this session (the shell keeps
   them off the `open` events), the current project with its done / total /
   next, the signed-in first name, the time of day and the weather chip's
   reading (`MATE_WEATHER`) — and a line is eligible only when every need is
   known (`eligibleSayings`), so with nothing known only the fact-free lines
   play and he never names a project or a figure he was not given.
   `mateSaying(raw, seed, lastText)` → `{text, pose, sig}` picks by the minute
   slot, never repeats the previous line back to back, capitalises the first
   letter. Verify pins every placeholder declared, every pose known, no brace
   left after filling, the eligibility and the no-repeat.
2. **The apps send events, the shell plays them.** `src/lib/mate.js`
   `mateEvent(kind, detail)` is ONE localStorage write under `MATE_EVENT_KEY`
   = `gradcon-mate-event` (the blob: iframe shares the shell's origin, so the
   shell's `storage` listener gets it); `countUnpricedQuoteRows` is the
   handover's test. `App.jsx` sends `open` (once per project, after its row
   has loaded), `done` (an effect on the done count rising), `checklist` (the
   progress turning complete), `saved` (after the manual version), `status`,
   `rfq` and `jump`. Nothing is read back; nothing on a quote changes.
3. **Quiet by design** (Clippy was hated for interrupting): one bubble at a
   time, only on an event or the chatter interval, `MATE_BUBBLE_MS` = 9 s
   then back to idle, a ✕ on the bubble (`mate-close`), hidden on the login
   screen, a still figure under `prefers-reduced-motion`, and the switch
   "Show Grady's mate" (`settings-mate`, `mateOn`, default on,
   `BOOL_FIELDS`). Clicking him opens the Gradcon AI chat (`ai-chat-fab`).
   **A ✕ sits over his head** (Grady, 8 Nov 2026: "add a close mark over his
   head so user can close it"): `#mate-hide` (`.hide`, centred above the
   figure; its pointerdown never starts a drag) closes him for the rest of
   THIS TAB'S SESSION — `sessionStorage[MATE_CLOSED_KEY]` =
   `gradcon-mate-closed`, `mateClosed(storage)` the ONE reading, folded into
   the driver's `visible()` — never the lasting off (that stays the Settings
   switch); the next sign-in in a new tab starts fresh. **His Settings live in
   a block of their own** (same day: "add a dedicated block for settings
   concerning this in the settings tab"): the section
   `settings-section-mate` "Grady's mate" — the switch, "Closed with the ✕ for
   this session · Show him again now" (`settings-mate-show`, shown only while
   he is closed; `gradconMate.show()`), "Change pose on his own every"
   (`settings-mate-cycle`), chatter, size, transparency; nothing of his is
   left under App behaviour (`verify.mjs` pins the block and the absence).
   **He changes pose on his own while idle** (same day: "reduce the time it
   takes for the image to change"): every `mateCycleSec` seconds
   (`MATE_CYCLE_OPTIONS` 0 / 10 / 20 (default) / 45 / 90, `mateCycleMs`,
   `STR_FIELDS`) the 5 s driver tick moves him through `MATE_CALM_POSES`
   (idle, hips, clipboard, measure, thumbs — the poses with no mark over his
   head; `cyclePose(prev, slot)` never repeats the pose he is in), never
   while a bubble is up and never asleep; an event still sets its own pose.
   `gradconMate.cycle()` / `.close()` / `.show()` are the test seams.
4. **He is dragged anywhere, sized and faded from Settings.** Pointer drag
   on `#mate` (a press that moves under 6 px is the click); the spot is
   `prefs.matePos = {x, y}` (per browser, `clampMatePos` keeps him on screen
   at any viewport, null = the bottom-left corner); the bubble goes above him
   when there is room, else beside him (`data-side` above / right / left).
   `--mate-h` is the height: Settings "size" (`mateSize`, `MATE_SIZES` 120 /
   180 / 240 (default — "twice what we had") / 320, `STR_FIELDS`); Settings
   "transparency" (`mateOpacity` 20–100, a range in `NUM_FIELDS`,
   `mateOpacity(prefs)` → CSS opacity on the figure only, never the bubble).
   `applyAllPrefs` → `gradconMate.refresh()` applies all three at once.
   `window.gradconMate` (`react`, `refresh`, `chatter`, `facts`, `screen`,
   `state`, `sleepNow`) is the test seam.
`verify.mjs` covers every reaction, the trim, the dedupe, the idle, the switch,
the sayings, the size / opacity / chatter readings, the clamp, the writer and
the wiring (shell, assembler, App events, the pose styles, the eight WebP
files, the Settings ids); `test-mate.mjs` proves the login hide, the sign-in
wave, the 240 px figure with eight WebP poses, the drag to the top-right with
the bubble beside him and the spot surviving a reload, the Settings
transparency / size / chatter, two different chatter lines from the facts, the
Done nod and celebrate from inside Quotes, the jump, the ✕, the dedupe, the
click, the Settings switch and the sleep, with a screenshot of every pose.

## Clearable notices (every banner has a ✕)

Grady, 22 Oct 2026: "i should be able to clear these and other notifications
used and unused". `src/lib/notices.js` (pure, verify-covered). Every band at
the top of a project — the supplier-rate alarm (`RateValidityBanner`), the
where-you-left-off strip, the Rates Library prompt (`RateChangesPrompt`),
"Previous rates kept" (`KeptRatesBanner`), "Rates pinned" and the handover
prefill (`HandoverBanner`) — carries `ClearNoticeButton` (`atoms.jsx`,
`data-testid="notice-clear"`). Rules:

1. **A clear records WHAT the notice said, not just that it was closed.**
   Each banner computes its `noticeSig(...)` — the rate keys with their
   figures and dates, the pending changes with their new figures, the kept
   figures beside the library's, the pin stamp with the drift count, the
   handover stamps with the issue counts; the trail strip's is the constant
   `"trail"` — and `isNoticeCleared(store, id, sig)` hides it ONLY while the
   signature matches. A later expiry date, another library move, a new kept
   rate or a new handover issue brings the band back on its own.
2. **Clearing decides nothing.** A kept rate stays kept, a prompt still waits,
   the pin stands; only the band is hidden. The decisions remain where they
   were (the Dashboard's "rate-changes-waiting" list, the Rates modal).
3. **The record lives on the quote** (`quote.clearedNotices[id] = {sig, at}`
   through `clearNotice` / `restoreNotices`), so a cleared band stays cleared
   on every device; the Dashboard's alarm, which has no project, keeps the
   same record in this browser (`BROWSER_NOTICES_KEY` =
   `gradcon-notices-cleared`, `readBrowserNotices` / `writeBrowserNotices`).
4. **"N notices cleared … Show again"** (`data-testid="notices-cleared"` /
   `notices-show-again`, under the banners in the editor and under the alarm
   on the Dashboard) restores every cleared notice at once.
`ImportFlagsBanner` keeps its own one-shot dismiss (the flags are deleted).
`test-notices.mjs` proves the Dashboard alarm (clear, reload, a changed date,
show again) and, in a project, the strip, the alarm and the pinned banner.

## The handover pass (Completed Estimating → Grady)

Grady, 8 Oct 2026: "model how grady assigns the works after i have marked
the projects as completed … implement all these for the next projects that
will be tagged completed estimating but still retain the freedom for Grady
to be able to change all cell entries". Modelled on the 12 Submitted projects
and 8 version histories (read-only, anon REST); `lib/handover.js` is pure
and verify-covered. Rules:

1. **It runs LIVE, in the editor, as the quantities are typed** (Grady,
   13 Oct 2026: "i want the prefill to happen realtime and automatically as
   the values are entered"): `liveHandover(quote, rates)` re-plans from the
   current quantities on every change to `quote.items` (App.jsx's effect; the
   Dashboard never writes items — its copies are stripped of drawings) and
   returns the SAME quote object when nothing moves, so the effect cannot
   loop. It writes where a crew cell is blank or still holds the figure the
   pass wrote last time (`handoverPlan(items, rates, prev)` reads the previous
   record); a cell retyped by hand is the estimator's for good; a cell they
   CLEARED is recorded `cleared: true` and never refilled; a cell the new plan
   no longer wants (the concrete was removed) is cleared again while it still
   holds the pass's figure; a spare row the pass named and nobody touched is
   re-used, never duplicated; the steel mode is set when unset and followed
   while it is still the pass's own choice. `liveHandoverApplies(quote)`:
   `handoverLive !== false`, a working status (`LIVE_HANDOVER_STATUSES` =
   Queued, Estimating, Completed Estimating, Quoting — a quote that went out,
   won, lost, missed or on hold never re-prices itself) and, on a finished
   status, `completedAt >= HANDOVER_SINCE` = 2026-10-08 (a project Grady worked
   through by hand before the prefill existed is never touched on its own).
   `undoHandover` also sets `handoverLive: false` (or it would refill at
   once); the banner's "Turn live prefill on" / "Prefill crew sheets now" sets
   it back. `applyHandover` / `shouldAutoHandover` remain the one-shot form
   (blank cells only) for a project the live rule does not cover.
   **ONE writer at a time** (12 Nov 2026, 41 Wildcoast Road — Grady: "entering
   figures here disappears from no3 … the entered value is flashing on and
   off"): a tab left open on a build from before 9 Nov did not know a precast
   panel never digs, so it kept writing "Excavation & prep base: 4 crew days,
   1 excavator day" onto the precast element while the current build kept
   clearing them; the row was re-saved every few seconds and each copy that
   arrived replaced what was being typed (the live row showed the two cells
   and the record's 62 / 64 entries flipping). Three guards, all
   verify-covered: (a) `HANDOVER_RULES_VER` is stamped on the record
   (`handover.rules`) and `liveHandoverApplies(quote, {stale})` stands down
   when the record's rules are NEWER than the tab's — **bump it whenever a
   band, a category set (`NO_DIG` …) or a row rule changes what the plan
   writes**; (b) builds from before the guard read only `handoverLive`, so the
   live pass stores `handoverLive: false` beside `handoverMode: "live"`
   (`HANDOVER_LIVE_ON`; Undo stores `HANDOVER_LIVE_OFF`) and every such tab
   stops re-planning the moment it receives the project —
   `handoverLiveOn(quote)` is the ONE reading of the switch (the mode when
   set, else the old flag), never `quote.handoverLive` inline; a project with
   no element is never stamped (a blank draft stays a draft); (c) the editor
   runs the pass once when the project opens and then after a LOCAL edit only
   — `setQuote` in `ProjectEditor` counts every write made in this tab
   (`localEdits`), the hook's own remote apply and the pass's own write
   (`setQuoteStored`) are not counted, and `handoverRanFor` skips a run when
   nothing was typed here since the last one — and never in a tab the shell
   has found to be on an older build (`window.gradconStaleBuild`, set by the
   stale-build check; `staleBuild()` in App.jsx reads the parent window).
   **An idle tab must never rewrite a project in reaction to someone else's
   save** — a new rule-based recompute follows the same pattern.
   **(d) The switch sticks in the DATABASE** (same day, an hour later: the
   flashing went on — two tabs on builds from before the guards were still
   re-planning at each other, ~84 whole-row saves a minute by the Supabase
   logs, and each was mid-save whenever a stamped copy landed, so it wrote its
   stale copy straight back over the stamp; a client-side stamp cannot win
   that race). `supabase/migrations/0005_estimator_kv_keep_handover_switch.sql`
   (applied to the live project 12 Nov 2026 with Boma's approval): a BEFORE
   UPDATE trigger on `estimator_kv` — when a `gradcon-quote-%` row that
   carries `handoverMode` is replaced by a value with none (only a build from
   before the rule writes one) and that value does not say `handoverLive:
   false` itself, the stored mode is carried over and `handoverLive` is held
   false. Nothing else in the value is touched; a value stating its own mode
   (the current build: live, off) and the old-style off are stored as sent;
   other rows are never looked at. So the first older-build save after a stamp
   reaches the other tab WITH the stamp and both stand down — the saves
   stopped the second 41 Wildcoast Road was stamped. `scripts/
   verify-handover-switch-sql.mjs` proves it in an isolated PGlite (15 checks:
   200 alternating stale saves, the Dashboard merge, non-project rows, a 3 MB
   row); `verify.mjs` pins the migration's conditions. A project is stamped
   the first time a current-build tab opens it; one that only frozen tabs
   hold open needs the stamp set by hand (`value || {"handoverLive": false,
   "handoverMode": "live"}`, an approved write).
   `test-two-builds.mjs` runs the REAL pre-9-Nov `handover.js` against the
   build before the fix (12 arrivals, 12 writes, the cells flipping) and the
   fixed build (the old tab stands down, typed figures hold through six round
   trips); `probe-crew-vanish.mjs` types into 180 crew cells of three elements
   and samples them for ten seconds.
2. **Blank cells only, every cell stays an ordinary typed cell.**
   `handoverPlan` writes only where the crew cell is blank, renames only a
   blank "Additional labour / plant" row, sets the Steel fix tonnage only
   when that qty is blank. `quote.handover = {at, cells, rows, qtys, steel,
   addedRows}` records exactly what was written; `prefilledCells` tints a
   cell on the crew sheet (`data-prefilled`, amber) only while it still holds
   the prefilled figure — retype it and the tint goes; `undoHandover` clears
   only cells / rows / qtys that still hold the prefilled figure and marks
   `handover.undoneAt`.
3. **The bands are production rates** (`PRODUCTION_RATES` "Handover: …"
   rows, keys `ho_*`, read through `handoverRate` → `lookupRate`), so Grady
   tunes them in the Rates modal like any production rate. What they encode
   (fitted to 25 elements; concreter cells are man-days, whole numbers):
   site setup 1 man-day on elements over 20 m³ (2 from 100 m³; the largest
   element always gets one); excavate & prepare base — ground elements only
   (`NO_DIG` = vertical / suspended / roof / prelims / finishes) — concreters
   3 + m³ ÷ 30, excavator 1 day to 45 m³, 2 to 150 m³, then m³ ÷ 75, bobcat
   the same on FOUNDATIONS / RETENTION / EARTHWORKS; tie reinforcement by
   `steelModeFor` — suspended → **subcontract** (tie row 0, tonnes on the
   `Steel fix` quote row = `STEEL_FIX_KEY`, UNPRICED until the quote is
   typed), ≤ 1 t → **concreters** tie (2 + 2.2 per t), else **steel crew**
   1 + 2.3 per t (min 2); pour 4 + m³ ÷ 15 man-days, pump 8 hrs from 25 m³
   or on suspended work; finish 0 and washout 0 typed (so the auto rule
   stops adding its own days); the two spare rows become "Material D+C" 2
   and "Boxing and Rebates" 2 (ground work) or "Tool D+C" 1.
4. **Steel fixing is a per-element switch** on the crew sheet (`Steel
   fixing` select, `item.steelMode`: auto / crew / concreters / subcontract;
   `applySteelMode` DOES overwrite the Tie row's crew cells and the Steel
   fix tonnage — that is the point of switching; an unpriced memo tonnage
   leaves with the mode, a priced quote stays).
5. **`HandoverBanner`** (every locked status, or whenever a prefill exists)
   says what was filled, offers Undo (two clicks) / Prefill again, and lists
   `handoverIssues`: subcontract quote rows with a qty and no amount (they
   price at $0 — five submitted elements carried steel tonnage that way),
   additional items typed halfway, estimator-note names with a one-click
   rename ("SCOPE REQUEST - X" → "Provisional Sum - X", "*** EXTERNAL QUOTE
   ITEMS ONLY ***" → the element type's name, "… - Receive Quote" stripped,
   a trailing "?" dropped) and the on-cost presets Grady uses (0 / 0,
   0 / 10, 8 / 5 — no rule was derivable, so they are one-click, never
   automatic).
6. **Tender Quote line items itemise EVERY element** (13 Oct 2026, Grady: "i
   dont want this statement, i want a very professional itemization of them
   rather than an approximate given"): `seedTenderItems` gives a level one dot
   point per element — count, run, area, concrete in the Project Geometry
   order — with no cap and never a "plus N further items — approx. X m³
   combined" roll-up; the editor shows every point plus one spare box
   (`patchPoint` appends) and the print lists them all. **The reword step
   applies here too** (Grady, same day: "apply the reword concept to tender
   quote also"): "✎ Reword for tender" above the line items asks the AI
   provider (`api/ai-engine.js` action `tender-wording`, `kind: "items"` →
   `tenderItemsPrompt` / `parseTenderItems` / `requestTenderItemsWording` in
   `lib/tenderWording.js` — same ids, the SAME number of points, every figure
   kept, no prices) and shows every title and point beside its struck-through
   original, editable, one tick per line, with a warning when a proposal's
   point count differs from the typed one; only "Use ticked wording" writes
   titles and points — prices are never touched, and "Reseed" still rebuilds
   from the quote. **The wording is industry language specified from the
   project's own records** (Grady, same day: "refine the language … to proper
   industry standard jargon … get specifications where needed from the
   corresponding quote line items and the estimates sections corresponding in
   name to the project"): `lib/tenderSpecContext.js` (pure) builds the
   context one request carries — for every dot point the matching quote
   element (`elementForPoint`: the point's leading name against the element
   labels with the level stripped, `elementNameForTender`), its priced
   catalog rows in a tender-minded band order (`quoteElementSpec`, fee rows
   left out, subcontract quotes named) and its free-text description, and
   the same-named elements (`takeoffMatches`) of the Estimates takeoff whose
   project name matches the quote's (`findTakeoffEntry`: exact, then
   containment, newest wins), each as its calculator fields and register
   lines (`takeoffElementSpec`; `takeoffSnapshot` reads v1 and v2 rows);
   `tenderSpecContext` trims line and row lists to `maxChars`, never a point,
   and reports `matched`. `lib/estimatesRead.js` reads the takeoff index and
   row from the cloud, then this browser (`readTakeoffForProject`; deps are
   the test seam). The prompt tells the model to fold ONLY those facts in
   (grade, section, bars and spacing, mesh, cover, finish, formwork, blinding,
   membrane, subcontract items) and never to invent one; the review note
   says what matched. The same request rewords the Additional Options (text
   only, every $ figure kept, prices never sent) and the Inclusions /
   Specific exclusions / General exclusions sections line for line
   (`parseTenderExtras`), each with its own tick in the review; one `onChange`
   writes items, options and sections together. A tender seeded before this
   still holds the roll-up line: `rolledUpItems` finds it and the red check strip's
   "Itemise" (`itemiseRolledUp`) replaces only those lines' points from a
   fresh seed, titles and prices kept. `test-tender-items.mjs` proves the
   itemisation, the repair and the review.
   **The Tender Quote is laid out in STAGES** (Grady, 13 Oct 2026, from his
   colour-coded printed quote and spreadsheet: "the stages in quote should not
   change but use the api calls to place those line items in the proper.
   vertical structures should be only for each level. per element prices
   should be printed under the right category"): `TENDER_STAGES` in
   `tenderQuoteDefaults.js` is the ONE fixed list — Retention, Basement, Lower
   Ground, Ground Floor, First Floor, Second Floor, Roof, External Works, in
   print order, a stage with nothing under it left off, NO Vertical Structure
   stage (a column or wall goes under the level it rises from). A line item is
   `{id, stage, title, price: "", lines: [{id, elementId, name, text, price}]}`
   — one row per element with ITS OWN price (`fmtTenderPrice` of its
   `computeExternalScopeLines` share); the stage total is NEVER typed
   (`itemPriceValue` = the rows' sum whenever any row carries a price, else the
   item's typed price — a hand-added item, or a tender saved before this).
   `itemLines(item)` is the ONE reading of an item's rows (a pre-stage item's
   `points` read as rows with no element and no price); `normalizeTenderItems`
   gives every item `lines` and mirrors the texts onto `points` for a build
   that still reads them — `lines` is canonical. Placement:
   `defaultStageFor(item, allItems)` is the rule — the level named ANYWHERE in
   the label or the element type's name (`levelStage`: "Strip Footings -
   Basement", "RC Columns - Basement to Ground floor" → the FIRST level named
   is the one the column rises from; a level above the second lands on Second
   Floor), retention work by name (piles, piers, capping beams, shotcrete,
   retaining) or band, roof / external / suspended by band, everything else on
   `lowestLevel` (the basement when the quote has one) — and
   `tenderQuote.elementStages` ({elementId: stage key}) is the recorded
   decision that `stageForElement` prefers, written by `regroupByStage` on
   every move (the row's own stage select in the editor, `moveRow`) and
   honoured by Reseed, refresh and the roll-up repair. **The AI places the
   elements in the reword step**: `requestTenderItemsWording` sends
   `elements` (id, name, type, category, description, current stage) and
   `stages`; `tenderItemsPrompt`'s PLACEMENT rule asks for `placement` by key
   from the fixed list only (columns never a stage of their own);
   `parseTenderPlacement` keeps known elements and keys only; the review's
   "Placement under the stages" block (`items-placement-review`) shows every
   element with its current → proposed stage as a select (orange when it
   moves) and "Use ticked wording" regroups by what the selects say whatever
   the wording ticks; a stage title is never changed by the reword. The print
   lists each row's text with its price (`print-row`) under its stage with the
   stage total on the heading; drift is per element row (`title` "Stage ·
   Element") and `refreshTenderPrices` moves row prices and adds a new element
   to its stage (creating the stage item in order). `test-tender-stages.mjs`
   proves the seed, the move, the placement review, the apply, Reseed, a typed
   row price and the legacy tender's itemise.
   **The "+ GST" after every price is a toggle** (`tq.gstSuffix`, default on,
   beside the GST-lines toggle in the Project Sum editor; Grady, 13 Oct 2026:
   "we need to toggle if we want to remove the gst or not"): off, the print
   reads every price — stage totals, rows, options, the project sum — through
   `printedPrice(str, tq)`, which drops the suffix; stored strings never change.
   **Tender Quote prices are a snapshot** (`seedTenderItems` on first open;
   `pricesAt` stamped). `tenderPriceDrift` compares each stored line's price
   with a fresh seed by title; the red check strip at the top of the Tender
   Quote lists the drift and `refreshTenderPrices` moves ONLY the prices
   (titles and dot points kept, new groups appended). Both the Tender and
   External quotes show the $0 quote rows in the same strip. `tenderPrefill`
   seeds the attention company from `quote.clientName`; the External Quote
   does the same on its first open.
`test-handover.mjs` proves the whole pass through the UI; `verify.mjs`
covers the plan, undo, tint, steel switch, bands and the tender drift.

## Tender Notes carry the project's Assumptions

Grady, 8 Oct 2026: "entered assumptions should automatically be entered in
the external tender quote under the relevant section inside the Tender
Notes cell well bulleted and formatted accordingly". `lib/tenderNotes.js`
(pure, verify-covered): `tenderNoteLines(quote, typedText)` is the ONE
reading both the External Quote and the Tender Quote use, on screen and in
print — the project's `quote.assumptions` texts first (recorded order, blanks
dropped), then the report's own typed notes one per line with a leading
bullet mark stripped, and a typed line that repeats an assumption or an
earlier line printed once. `components/TenderNotesCell.jsx` is the shared
cell: the assumptions sit at the top, bulleted and READ-ONLY (they are edited
in one place — the Assumptions list under Project Geometry — and flow here
live), the textarea below holds the report's extra notes. Nothing is ever
copied into `externalQuote.tenderNotes` / `tenderQuote.tenderNotes`: they
hold only what was typed on that report, so a later assumption still
appears and a deleted one disappears. The printed "Tender Notes:" section
(`data-testid="tender-notes-print"`) renders when either list has a line.
`test-tender-notes.mjs` proves both reports.

**Tender wording** (Grady, 11 Oct 2026: "language reconstruction for the
assumptions before pushing to the tender quote"): the estimator's shorthand
is rewritten as tender qualification lines by the AI provider and REVIEWED
before any of it is used. `lib/tenderWording.js` (pure, verify-covered): an
assumption gains `tenderText` (the accepted line) and `tenderSource` (the
typed text it was written from); `assumptionTenderLine(a)` is what the
Tender Notes print (`assumptionLines` / `assumptionNoteItems` in
`tenderNotes.js` read through it), `wordingState(a)` = none / reworded /
stale (the typed text changed after the rewording — the accepted line still
prints, the cell and the Assumptions list say "original changed since" until
it is redone or cleared), `tenderWordingPrompt` (same ids, no new facts, the
trade's forms: "Allowance has been made for …", "… is excluded from our
price", "… to be confirmed", "Please confirm …") and `parseTenderWording`
(by id, then by position) are what `api/ai-engine.js` action
`tender-wording` runs through `callText`; `requestTenderWording` posts it
from the Quotes bundle to `location.origin + "/api/ai-engine"` with the
browser's provider choice (`preferredProvider`). `TenderNotesCell` carries
"✎ Reword for tender": every proposal beside its struck-through original,
editable, each with its own tick, and only "Use ticked wording" writes
(`applyTenderWording`) through `onChangeAssumptions`, which both reports take
from App. The typed assumption text is never changed — the quote report and
the Assumptions list keep it; the list shows the tender wording under each
with a "clear" (`clearTenderWording`). `test-tender-wording.mjs` proves the
review, the apply, the stale flag, the clear and the no-provider error.

## Roof is its own element category (both apps)

Grady, 6 Oct 2026: "INCLUDE ROOF as an element category to include all roof
concrete elements, including box gutters, suspended slabs propped and
cantilevered". Quotes: `ROOF` in `ELEMENT_TYPES`, right after SUSPENDED
STRUCTURE (the roof sits on it; `verify.mjs` pins the order), sections ROOF
SLABS (propped roof slab, cantilevered roof slab / canopy, plant deck, lift
overrun), ROOF BEAMS (roof / band beam) and ROOF GUTTERS & PARAPETS (concrete
box gutter, parapet / upstand, roof plinth / plant kerb / hob) — 8 types, all
on the `slab_suspended` crew sheet except the parapet (`wall`). Estimates: the
`Roof` library group carries the same eight (`roofslab` keeps its id, its
label is now "RC Roof Slab (propped)"; `roofslabcant`, `plantdeck`,
`liftoverrun` are suspended `slab`s; `roofbeam` is a `beam` with
`beamCategory: "Roof"`; `parapet` a `wall`; `roofplinth` a `kerb`). **The box
gutter is its own CROSS-SECTION calculator** (`boxgutter`: `boxGutterDefaults`
/ `boxGutterGeom` / `renderBoxGutter` / `computeBoxGutter` / `diagBoxGutter` —
Grady, 6 Oct 2026: "BOX gutter should be cross sectional. we determine
everything as per the cross section and it multiplies by the length"): the
section is typed once — internal width and depth, base thickness, wall A / B
thicknesses, wall A / B heights (blank = the internal depth; a taller wall is
the upstand against a parapet), cover — and EVERY quantity is a per-metre
figure of that section × run length × runs: concrete area (plus typed closed
ends), formed faces (soffit = external width, outer faces = full external
height for 2 / 1 / 0 faces, inner faces = both wall heights), the membrane
girth (width + both wall heights, 10% laps), waterstop on both base/wall
joints, longitudinal bars counted in the section, and transverse U-bars at a
spacing (run ÷ spacing + 1, each the developed length = base + both legs
inside the cover, or a typed length) or a mesh bent to the section (girth ×
run, whole sheets). `boxGutterGeom(d)` is the ONE reading. Suspended at roof
level: never digs or blinds; a blank run prices NOTHING (completeness
warning); `autoGeometry` publishes the run. `DEFAULT_COVERS.boxgutter` = 40.
`DEFAULT_COVERS` also carries the new slab categories and the Roof beam; the
library's `EST_WASTE_TYPES`
mirror and `ESTIMATE_TYPE_MAP` (every roof label → its Quotes id) are
verify-covered; the CSV importer's label rules match box gutter / parapet /
plant deck / overrun / cantilever / roof beam before the generic slab and
wall rules.

## Estimates opens on the takeoff last worked on

Grady, 18 Oct 2026: "opening estimates should default to the last project
worked on". `initTakeoffRegistry` picks, in order: (1) a one-shot request in
`gradcon-estimate-open` (`ESTIMATE_OPEN_REQUEST_KEY`) — written beside
`gradcon-estimate-active` by the shell's welcome cards / "Coming up" rows,
the Gradcon AI chat's open-takeoff button and the AI Engine mirror's
`openInPortal`, and REMOVED the moment it is read so it can never apply
twice; (2) `lastWorkedTakeoff(live)` — the live registry entry with the
newest `savedAt` (every save, autosave, tab-hide and unload stamps the open
takeoff; the registry is the cloud-merged list, so "last worked on" is
across devices and matches the welcome panel's "Last worked on"); (3) this
browser's `gradcon-estimate-active`; (4) the first live entry. Before this
the boot opened whatever this browser last left open, else the FIRST entry
in the list. `test-last-worked.mjs` proves the stale-active case, the
request, an unknown request and the welcome card. **The Saved Takeoffs bar
is ONE dropdown** (Grady, 22 Oct 2026: "i want the saved takeoffs rolled up
with a drop down to select the projects and it should default to opening the
last project worked on"): `renderTakeoffsBar` renders `#takeoffSelect`
(`data-testid="takeoff-select"`) — every live takeoff newest-saved first,
each option "name — saved <when> · N elements", the open one selected, AI
drafts in their own optgroup, an "Unsaved new takeoff" option while the open
draft is not yet registered — beside "+ New takeoff", "✕ Delete this takeoff"
(the open one) and a `takeoff-current` line; picking an option runs
`switchToTakeoff` (the open takeoff is saved first). The header's
"📁 Projects ▾" picker and the cloud versions list are unchanged.
`test-takeoff-select.mjs` proves the order, the switch and the reload
opening on the takeoff last worked on.

## Welcome panel (portal sign-in)

Grady, 10 Oct 2026: "when Grady logs in, it welcomes him and gives random
excited messages about his work for that day and displays links to projects
he left off and when he left it off." `portal-shell.html` → `renderWelcome()`
(run on sign-in, on a restored session that lands on the dashboard, and on
Back to portal): the hero's eyebrow becomes today's date, the heading
"Good morning, Grady." (`firstName` from the email; `projects@` is "team"),
and the paragraph one of `EXCITED` — lines built from REAL facts
(`welcomeFacts`: quotes due today / within 7 days among the open statuses in
`OPEN_WORK`, counts in Estimating and Queued, the most recently saved item
and when) plus a few generic ones, picked at random and never the same as
the previous sign-in (`sessionStorage` `gradcon-welcome-last`). The "Pick up
where you left off" cards are the six most recently saved Quotes projects
and Estimates takeoffs with `whenLabel` ("30 min ago", "today at 4:12 pm",
"yesterday at …", "Mon 9 Oct at …"); a quote card writes
`gradcon-active-project` and opens Quotes with a forced reload (the same
handoff the Planner tile uses), a takeoff card writes
`gradcon-estimate-active` and opens Estimates. Facts come first from what the
browser holds (`gradcon-cache:gradcon-projects`, the `gradcon-cache:summary:`
mirrors, `gradcon-estimate-projects-index`, else the bare localStorage-mode
keys), then the cloud stamps refine the "when" and the summaries function
names up to three projects this browser never opened. The shell carries its
own copy of the Supabase URL and anon key (`CLOUD`) for those two reads —
the same public key the Estimates app ships. Offline, the local paint
stands. **Grady's account sees Quotes only** (`QUOTES_ONLY_USERS` /
`seesTakeoffs(email)`, 10 Oct 2026: "grady's account doesnt have to display
estimates. he only works on quotes"): no takeoff cards, no takeoff facts, no
cloud read of the Estimates index; `projects@` sees both. **Both accounts get
the "Coming up" strip** (`#welcome-upcoming`, painted by `paintWelcome`):
every open quote (`OPEN_WORK` = Queued, Estimating, Quoting — Grady, 10 Oct
2026: "completed and deadline missed should not be here"; the cards obey the
same set, takeoffs are not filtered) whose deadline is overdue, today or within 7
days, soonest first, with a red chip for overdue / today, amber up to 3 days
out (`dueLabel(deadline, now)` → `{text, cls, n}` off `dayDiff`, local
days), each row opening the quote; "No quote deadlines in the next 7 days"
otherwise; then "Last worked on: <name> <when>" — the most recently saved
item (a takeoff only for an account that sees them). `openFromWelcome` is
the ONE click handler for cards, rows and that link (`data-kind` +
`data-id`). `test-welcome.mjs` proves both accounts.

**The welcome panel is ONE centred column** (Grady, 23 Oct 2026: "format
this well and rearrange these items as they are too scattered"): `--welcome-col`
= 880 px in the shell's CSS; the greeting block (`.dash-hero`), the chips row
(`.welcome-badges`, now UNDER the greeting line: weather then storage, one
row), "Coming up" and the pick-up cards (`.welcome-recent`, `auto-fit` columns)
all take `width:100%; max-width:var(--welcome-col); margin:auto`. The
`width:100%` is load-bearing — `#screen-dashboard` is a flex column and a flex
item with auto side margins shrinks to its content (the cards once collapsed
to a 300 px stack). The storage pill is short ("Google Drive · <folder>"; the
account and "Dropbox soon" ride on its hover) and the weather chip drops the
word "today" so both fit one row; an empty chip never paints (`:empty`).
`test-welcome-layout.mjs` measures the column at 2000 px wide.

**The welcome line is a MARQUEE that changes every 30 minutes** (Grady,
23 Oct 2026: "the every tender... bit should be a marquee centred horizontally
with a different quote every 30 mins"): `#welcome-line` is a centred 640 px
strip (overflow hidden, edges faded by a mask) whose `.track` scrolls right to
left on the `welcome-marquee` animation (duration from the line's length,
paused on hover; `prefers-reduced-motion` gets a static centred line).
`excitedLine(facts, now)` is no longer random: it is the half-hour clock SLOT
(`welcomeSlot` = floor(now / 30 min)) modulo the lines that apply, so the next
slot is always the next line and every device shows the same one in the same
half hour; `paintWelcomeLine(now)` repaints only when the line changes and
`scheduleWelcomeRotation` fires it on the next boundary. The old
`gradcon-welcome-last` sessionStorage key is gone. `window.gradconWelcome` is
the test seam.

**"Industry updates" rail** (Grady, same day: "give construction related
updates on the side especially from the VBA and recent updates and some
business related specification snippets"): `api/_news.js` (pure,
verify-covered) + `api/industry-news.js` (GET, own-origin check, a 30-minute
server copy, `?refresh=1` re-reads; `vercel.json` maxDuration 30). **Every
item is a real published article** — nothing is composed. `NEWS_SOURCES`:
the VBA / Building and Plumbing Commission, the NCC / ABCB, "Standards &
specs" (AS 3600 / AS 2870 / AS 3610 / Standards Australia / specification),
"Industry & business" (insolvency, security of payment, building contracts,
tenders, Master Builders), WorkSafe Victoria — each a Google News RSS search
(`GNEWS(q)`, en-AU) because the VBA's own site answers server fetches with a
Cloudflare challenge (403, checked 23 Oct 2026) — and CCAA's own RSS feed.
`parseFeed` reads RSS 2.0 and Atom (CDATA, `<source>`, Google News' "Title -
Outlet" suffix → `outlet`), `mergeNews` dedupes by title, ages out items older
than 120 days, sorts newest first and caps at 30, `fetchNews(sources,
fetchImpl)` reports every source's ok / count so one dead feed never empties
the panel. The shell: `#welcome-news` (an `<aside>` in `.welcome-grid` beside
`.welcome-main` — a 330 px right column from 1180 px, below the cards under
it; `no-news` keeps the single centred column when nothing could be read),
`paintIndustryNews(force)` (sessionStorage `gradcon-news`, 30 min; "refresh"
forces), `renderIndustryNews` (source chips as a filter, 14 newest shown, each
item a link to the outlet's own page in a new tab with a source chip, the
outlet — `outletName` turns a URL into its host — the day and a two-line
snippet). `test-welcome-layout.mjs` proves the marquee, the slot, the rail
beside / below and the filter on a mocked `/api/industry-news`.

**The tiles, the pick-up cards and the updates rail on a wide screen** (Boma,
6 Dec 2026, on the ninth tile dropping to a line of its own, the six pick-up
cards in two rows and the rail: "just a row", "make a row", "make wider"):
`.panel-grid` is `repeat(var(--tiles), …)` with `--tiles:9` — every tile in
ONE row from 1600 px (five and four to 1280, three by three to 900, then two,
then one); a tile added later is that one number (`verify.mjs` counts the
`panel-btn`s against it). From 1500 px `.welcome-grid` is `minmax(0,1fr)
460px`: the Industry updates rail is 460 px (360 px from 1180 px, where it was
330) and the welcome column takes the rest, `.welcome-recent` drops its
880 px cap and its grid is one row (`grid-auto-flow:column`, a card at most
300 px, centred); the greeting, the chips and Coming up keep their centred
`--welcome-col`. The cards' "Open" button sits at the card's foot
(`margin-top:auto`) so a row of them lines up. **A snippet never shows raw
markup**: `stripTags` in `api/_news.js` strips, decodes and strips again (a
Google News description is entity-encoded HTML) and a description that only
repeats the headline is no snippet. `test-dash-rows.mjs` measures 2400, 1720,
1366, 1000 and 420 px (13 checks).

**Weather at the top of the dashboard** (Grady, 22 Oct 2026: "show weather
and temperature on the top of the dashboard upon loggin in"): `paintWeather`
in the shell (run by `renderWelcome` and on every Settings save) reads
Open-Meteo straight from the browser — no key — for the place in Settings →
App behaviour "Weather on the dashboard — place" (`weatherPlace`, blank =
Melbourne; the first Australian geocoding hit, cached in localStorage
`gradcon-weather-geo:<place>`; the reading cached 15 min per tab in
sessionStorage) and paints `#welcome-weather` beside the storage badge: sky
(`WMO` code → icon and words), temperature, feels-like, today's min–max,
rain chance and wind. Nothing shows when it cannot be read; the chip opens
Settings. `test-weather.mjs` proves it on a mocked Open-Meteo.

## Sign-in: a device is APPROVED once by an emailed code, then the PIN (stage 1 — the server functions)

Two outside reviews (10 Dec 2026) found the app open to anyone holding its address: the database rule lets the
public key read, write and delete every row, the server functions checked only where a request SAID it came from,
`api/parse-assist.js` checked nothing, the login ran in the browser alone and the shared default PIN (2580) was in
the page. Boma: "i love the easy pin but i just want the app unaccessible by outsiders"; then "go ahead with stage
1". **Stage 1 is the server functions; the database and the file store are stage 2 and are NOT yet locked.** Rules:

1. **The lock is the DEVICE APPROVAL, never the PIN.** A 4-digit PIN is 10,000 guesses, kept per browser. What makes
   a browser trusted is a Supabase Auth session it holds for a portal account, earned once by typing a 6-digit code
   emailed to that account's own address. The PIN stays as the daily screen on an approved device — a convenience.
2. **`api/_auth.js` is the ONE place a session is checked** (verify-covered). Three modes, decided by the Vercel
   project's variables, server-side only (`authMode(env)`): **off** — no `SUPABASE_SECRET_KEY` (a local copy, a
   preview, the app as it was): nothing can be approved, nothing is asked; **ready** — the key is set: devices can be
   approved, nothing is refused yet (the days in which both accounts approve their devices); **on** —
   `PORTAL_AUTH=on`: every function refuses a call that carries no approved session. `requireUser(req, res)` is the
   gate every handler calls after its origin check (`null` = it already answered 401 `{error, needsSignIn: true}` /
   403 / 503); `verifySession(token)` asks `GET /auth/v1/user` (publishable key + the caller's Bearer token; a checked
   token is trusted `VERIFY_CACHE_MS` = 60 s) and a session counts ONLY when the service says it is live, its email is
   one of `portalUsers(env)` (`PORTAL_USERS`, default grady@ and projects@) AND the user carries
   `app_metadata.gradcon_portal === true` (`PORTAL_MARKER`) — a marker only this server writes with the secret key,
   so an account somebody signed up themselves is never a portal account whatever email it claims. The sign-in
   service not answering is a 503, never "signed out". **A new function goes behind `requireUser` and into the
   `calls` table of verify's "EVERY server function refuses" check** (it fails on a function it does not know).
   Not behind it, on purpose: a scheduled call (`isCronCall`, answered before the gate — set `CRON_SECRET` in Vercel,
   `authStatus().warning` says when it is missing) and Google's consent redirect and callback (navigations; they
   carry no token, and only projects@ itself can complete them).
3. **`api/auth.js`** (the twelfth function — a Hobby deployment takes no more): `GET` → `{auth: authStatus()}` (mode,
   enforce, canApprove, users, missing, warning — never a key); `POST {action:"start", email}` → `startApproval`:
   a portal account only (403), throttled per address (`codeThrottle`: one per `CODE_MIN_GAP_MS` = 30 s,
   `CODE_MAX_PER_HOUR` = 6, kept in row `gradcon-auth-codes`), then `POST /auth/v1/admin/generate_link {type:
   "magiclink"}` with the secret key — which makes the code WITHOUT Supabase sending mail (its built-in mailer only
   delivers to the Supabase organisation's own members, read off Supabase's SMTP guide that day). An account that is
   not yet marked is first made the portal's own (`markPortalUser`: the marker, a confirmed address and a random
   password nobody knows — so a password somebody set on the address beforehand can never sign in) and a NEW code is
   made after that. The code is emailed from the projects@ connection (`sendCodeMail` → `Gm.sendMessage`) and is
   NEVER in the reply (`{ok, sentTo: masked, waitSec}`). `POST {action:"whoami"}` answers for the caller's session.
   **The code email is the ONE message the app sends that nobody approved on a screen first**: only to the portal's
   own addresses, only when one asks to approve a device, nothing in it but the code (`codeEmail`: no link).
   A new-style secret key (`sb_secret_…`) goes on the `apikey` header ONLY (`secretHeaders`; Supabase refuses it as a
   Bearer token); a legacy service_role JWT goes on both. The key is never logged, never in the repository, never
   `VITE_`.
4. **`portal/auth-client.js` is the browser half, placed by the assembler as the FIRST script of EVERY page**
   (`withAuthClient` — the shell and the six app pages, asserted exactly once each; blanked in the offline copy).
   It keeps the approvals (`localStorage["gradcon-auth-sessions"]` = `{email: {access_token, refresh_token,
   expires_at, user, approvedAt}}` — one per account, so both accounts can be approved on one device), refreshes a
   token ONE at a time (a per-frame promise AND a Web Lock `gradcon-auth-refresh`, re-reading first: a refresh token
   is single-use, and two frames spending the same one would sign the device out), and **wraps `fetch` so every call
   to this site's own `/api/…` carries `Authorization: Bearer <token>`** — relative or `location.origin + "/api/"`,
   never another site, a static file or the database (stage 1 leaves the data calls exactly as they were); a caller's
   own Authorization is never replaced. A refresh the service refuses (400 / 401 / 403) forgets the approval; the
   service not answering keeps it. A 401 that says `needsSignIn` is retried once on a token refreshed NOW, and a
   second refusal tells the shell (`localStorage["gradcon-auth-lost"]` + the `gradcon-auth-lost` event); any other
   401 (Gmail's, a provider's) is passed through untouched. `window.gradconAuth` = `{token, refresh, verifyCode,
   signOut(email, "local" | "others" | "global"), session, approved, forget, nativeFetch, …}`. **No call site adds
   the token itself, and a new page of the portal must go through `withAuthClient`.**
5. **The shell** (`portal-shell.html`, block "sign-in: device approval, then the PIN"): `askAuthMode()` reads
   `GET /api/auth` on every load (cached in `gradcon-auth-mode`; a server with no sign-in block — a local copy — is
   "off"; a server that does not answer leaves what the browser last heard). The login form: **off** → the PIN
   alone, as before; otherwise an approved device with a PIN to check → the PIN is the whole sign-in; else the
   approval step (`approve-panel`: the code `approve-code`, and on a device with no PIN of its own
   `approve-pin-fields` — prefilled with the PIN just typed —, `approve-resend` held for the server's wait,
   `approve-back`, and `approve-skip` "Not now" ONLY while the mode is ready). `pinFor(email)` = the device's own PIN,
   else the default — **and no default at all once the mode is on** (`DEFAULT_PIN` is honoured only in off / ready);
   `login-forgot` re-approves the device and picks a new PIN. `mustApprove` / `enforceApproval` send a remembered
   sign-in on an unapproved device back to the sign-in screen once approval is required; in ready mode the dashboard
   shows `approve-banner`. `onAuthLost` (the server refused as not approved) re-asks the mode, refreshes, asks
   `whoami`, and on a refusal forgets the approval and returns to sign-in with the reason. Settings → **Sign-in &
   devices** (`settings-signin`): the mode, whether THIS device is approved, **Sign out my other devices**
   (`signin-others`), **Remove this device's approval** (`signin-remove`, two presses). "Log out" leaves the device
   approved (the PIN is asked next time). `window.gradconSignIn` is the test seam.
6. **Switching it on is the office's, in this order** (nothing in code does it): (a) Supabase → Settings → API Keys →
   a SECRET key; (b) Vercel → Environment Variables → `SUPABASE_SECRET_KEY` (Production) and `CRON_SECRET`, redeploy
   — mode becomes ready; (c) both accounts approve their devices; (d) `PORTAL_AUTH=on`, redeploy. **The way out if
   nobody can sign in** (every device signed out AND the mailbox disconnected, so no code can be mailed): unset
   `PORTAL_AUTH`. A tab on an older build carries no token and is refused until it reloads.
7. **A backup was taken first** (10 Dec 2026 03:20 UTC, live build df81a26): schema `backup_20261210` inside the
   database (`estimator_kv` — 120 rows, checked identical —, `file_listing` — the 3,895 files' names and sizes, NOT
   the files —, `about`), which the public key cannot reach (406), and the same rows as a file handed to Boma.
   Never restore from it on its own; never put a data backup in the repository.
8. **Not done yet (stage 2, each needs its own go-ahead)**: the database rule and the file store still answer the
   public key — the data calls must first carry the session, then the rules are tightened one evening after a
   backup; the contact list is still inlined in the page (`register-seed.js`) and in the repository; the repository
   is public; previews still talk to the live database.
`verify.mjs` covers the modes, the session test (live, account, marker, cache, service down), every function's
refusal by calling each handler, the scheduled and Google paths left outside, the code (account made ours first, a
new code mailed, never returned, throttle, a service that will not make a link, the mail failing, a wrong key), the
browser client in a fake window (token on /api only, one refresh, a refused refresh, offline, the retry, the lost
signal, somebody else's 401, the code, both sign-outs) and the wiring; `test-device-approval.mjs` proves the three
modes in the browser — the PIN alone with no sign-in server, the optional days (Not now, the dashboard notice, a
wrong code, mismatched PINs, approval, the token on a call, the old shared PIN refused, Settings), and required (a
remembered sign-in sent back, no skip, the token from inside an app's frame, one refresh for three calls, an
approval withdrawn elsewhere, removal, no default PIN, both accounts on one device) — 46 checks.

## AI provider keys live on the server (api/)

Grady, 10 Oct 2026: "code in the environment variables so i can add the api
keys." `api/_providers.js` is the ONE place a provider key is read — a Vercel
function module (the underscore keeps it from being an endpoint), never
imported by `src/` or `portal/`. Variables, set in the Vercel project under
Settings → Environment Variables and NEVER prefixed `VITE_` (that prefix
bundles a value into the public browser code): `ANTHROPIC_API_KEY` /
`ANTHROPIC_MODEL` (default `claude-opus-5-5`), `OPENAI_API_KEY` /
`OPENAI_MODEL` (default `gpt-5`), `DEEPSEEK_API_KEY` / `DEEPSEEK_MODEL`
(default `deepseek-chat`), `AI_PROVIDER` (the default provider; else the
first with a key). `providerStatus(env)` reports what is set without key
material, `defaultProviderId`, `callText(id, {system, prompt, maxTokens})`
runs one prompt on one provider (Anthropic through `@anthropic-ai/sdk` with
the server-side refusal fallback; OpenAI and DeepSeek through their shared
chat-completions shape), `pingProvider` is the one-word test. Every future
job that reads a drawing or a tender document goes through `callText`, so the
provider is a config choice. `api/ai-providers.js` (GET status, POST
`{provider, action:"test"}`) backs Settings → "AI providers" in the shell
(`loadAiProviders`); it checks the call comes from the portal's own origin,
which deters a drive-by page but is not a security boundary.
`api/parse-assist.js` now calls the adapter on the default provider.
`.env.example` documents the variables; `verify.mjs` covers the status,
default and the 503 on an unconfigured provider.

## Gradcon Storage: the office's Google Drive project files, inside the app

Grady, 21 Oct 2026: "the office uses dropbox and i have introduced google
drive … so Grady doesnt have to leave the app to locate stored files … lets
use the gmail account linked to projects@ … i already have the folders in
the drive, i want that folder accessible to grady … inside the app and should
sync across everywhere". Google first; Dropbox is a second adapter behind the
same drawer, later. Rules:

1. **One Google connection carries both scopes.** `DRIVE_SCOPE`
   (drive.readonly) joins `GMAIL_SCOPE` in `consentUrl`; `connectionStatus`
   reports `drive` (the stored `scope` includes it). A mailbox connected
   before this reconnects ONCE (Settings → Google mail & Drive → "Reconnect
   for Drive"); until then `api/drive.js` answers 409 `needsReconnect` and
   every surface says so. The token stays encrypted server-side as for mail.
2. **`api/_google.js` is the ONE Drive adapter** (read-only, never writes to
   Drive): `driveFile`, `driveChildren` (folders first), `driveAncestors` /
   `withinRoot` (the parent chain, memoised per request), `driveSearch` (name
   + fullText, then KEPT under the root by ancestry — Drive cannot search a
   subtree itself), `driveDownload` (a Doc / Sheet / Slides exported as PDF,
   capped `DRIVE_COPY_MAX_BYTES` = 30 MB), `normalizeFile` / `fileKind`
   (folder / pdf / image / doc / sheet / slides / cad / other),
   `matchProjectFolder` / `scoreFolderMatch` (pure: shared name tokens over
   the project's, a street number counting double, stop words dropped;
   `best` only when one folder scores ≥ 0.6 and leads by 0.2),
   `driveFolderIdFrom` (a folder link or bare id). Shared drives are
   included on every call.
3. **`api/drive.js` reads ONLY under the root folder.** The root is the
   office folder Grady gave (`DEFAULT_DRIVE_ROOT_ID`, a folder id is not a
   secret) unless the shared `gradcon-storage` row (`STORAGE_ROW_KEY`,
   `{drive: {rootId, rootName, chosenAt}}`, written by action `setRoot` from
   Settings) names another; every `folder` / `list` / `search` / `file` /
   `copy` id must be the root or beneath it (403 otherwise). Actions: `status`
   (GET too — the Dashboard badge), `roots`, `setRoot`, `folder`, `list`,
   `search`, `match`, `file`, `copy` {target: preview | markup | job}. A copy
   goes to the `gradcon-files` bucket — `drive/<id>/<md5|modified>/<name>`
   for previews (cached by content) or `ai-engine/<jobId>/<name>` for a job,
   exactly as a mail attachment — and returns its public URL with `fromDrive`.
   Same-origin check as the other functions; `maxDuration` 60.
4. **A project remembers its folder and its attachments ON THE QUOTE** (so
   they sync with it): `quote.storageFolders.drive = {id, name, webViewLink,
   chosenAt}` and `quote.files[] = {id, provider: "drive", fileId, name,
   kind, mimeType, size, modifiedTime, webViewLink, attachedAt}` —
   `src/lib/driveFiles.js` (pure helpers + the browser client `driveApi`):
   `setProjectDriveFolderPatch`, `attachFilePatch` (idempotent by Drive id),
   `detachFilePatch`, `driveFiles`, `projectAddress`. **Attachments are
   LINKS; a file is copied only when it is used** — "Use" in the picker
   (a markup, an AI Engine job) or a preview.
5. **`DriveFilesDrawer`** (Quotes, `mode: "attach"` from the editor's
   **Files** button — count of attached files on it — or `mode: "pick"` as
   the picker) opens on the project's folder; with none, `match` offers the
   fitting folders (the best is taken when clear) or the root to browse, and
   "This is the project's folder" records the choice. Breadcrumb browse,
   search within the folder (or the whole root), preview in place (PDF
   `<embed>` / image from the preview copy), "open in Drive", Attach /
   Attached, the attached list with remove. `pickDriveFile(accept)` in
   `ProjectEditor` resolves with the copied file: an element card's **From
   Drive** button feeds it through `addMarkupFiles` like a dropped file;
   the Project Folder's "Google Drive files for this project" opens the
   project on its drawer (`gradcon-open-drive`, one-shot).
6. **The AI Engine's "From Google Drive"** (`openDrivePicker`) browses /
   searches the same folder (the job's project folder when matched) and
   copies a PDF / Doc into the job as a mail attachment is.
7. **Gradcon Cloud Storage** (Grady, 22 Oct 2026: "use that space and name it
   Gradcon Cloud Storage and let the gradcon vault and its parameters be under
   this"): the Quotes tab that was "Gradcon Vault" is now `CloudStorageView`
   — the office folder browsed IN PLACE (`DriveFilesDrawer inline mode=
   "browse"`: no project, no attach / use, breadcrumb / search / preview /
   open in Drive) with `ProjectFolderView` (the Vault, unchanged) beneath.
   The portal nav reads "Cloud Storage" and carries a dedicated **Google
   Drive** button (`MENU_ROUTES.drive` → Quotes initial view `drive`, which
   `takeInitialView` maps to `folder`); the welcome tile 06 is "Gradcon
   Cloud Storage". `test-cloud-storage.mjs` proves it.
8. **Settings → Google mail & Drive** shows the folder the app reads under
   (open in Drive, default or chosen) and "Change folder…" (a pasted link,
   or one of projects@'s top-level folders / shared drives). The **Gradcon
   Storage badge** on the portal dashboard (`#welcome-storage`,
   `paintStorageBadge`) states Drive connected + folder, Drive access to
   grant, or not connected. **Connected, it opens the DRIVE** (Grady, 6 Nov
   2026: "this opens settings instead of the drive"): the click takes the
   nav's Google Drive route (`MENU_ROUTES.drive` → Quotes on the Cloud
   Storage view, the office folder browsed in place; `storageBadgeTarget(b)`
   is the ONE reading — the `on` class), and Settings only while there is
   nothing to browse (not connected, or Drive access still to grant);
   `verify.mjs` pins both and `test-storage-badge.mjs` proves the three
   states. Dropbox reads "soon".
`verify.mjs` covers the scopes, the matching, every `runDrive` action on a
fake Drive (root scoping, the 403s, the copy paths, a chosen root) and the
quote helpers; `test-drive-files.mjs` proves the drawer, the card picker, the
Settings panel, the badge and the AI Engine picker against a mocked
`/api/drive`.

## The Register (tile 08): contractors, suppliers, consultants and clients

Grady, 23 Oct 2026: "i want the register included in the gradcon app. same
level as the quotes, estimating, etc. … fully editable and well categorised";
then "the foundation contractors, make sure you highlight the ones that dont
do screw piles and vice versa or both. so you understand the level of details
that i seek". `portal/register.html` is its own vanilla app (payload
`__REGISTER_B64__`, menu key `register`, tile 08, Settings "open after
sign-in" option), inlined by `scripts/assemble-portal.mjs` with its seed
`portal/register-seed.js` (the way `estimates-schema.js` is). Rules:

1. **One cloud row, merged per organisation.** `gradcon-register` in
   `estimator_kv` = `{version, orgs, tombstones, log, updatedAt, updatedBy}`
   with a localStorage mirror under the same key. `mergeStates(a, b)` is the
   ONE merge: the newer `updatedAt` copy of each organisation wins, a
   tombstone newer than the organisation removes it (so a removal never
   comes back from another device), the change log is the union. The tab
   never writes before it has read the cloud row (or a positive "no row");
   `pushNow` re-reads and merges before every write (never a blind
   overwrite); a 20 s stamp poll pulls another device's edits. A failed
   fetch is never "no row". `readLocal()` answers null when nothing is
   stored — on 23 Oct 2026 a blank-normalised local copy once hid the seed.
2. **The seed is a starting point, read once.** `register-seed.js`
   (`REGISTER_SEED`, `REGISTER_CAPABILITIES`, `REGISTER_TRADE_GROUPS`) was
   built by a one-off script from three READ-ONLY sources: the projects@
   mailbox (818 messages, drafts and system mail excluded, the estimators'
   own personal addresses excluded — `verify.mjs` checks), the 23 Oct 2026
   contractor/supplier workbook (trades, websites, projects, people where the
   mailbox read did not reach) and the Project Management register's seed
   rows (the two `RegisterTab`s in `PlannerView.jsx` stay, with a note
   pointing at the Register). It is used only on an install with no row;
   "Add missing from list" adds seed organisations that are absent and not
   tombstoned, never overwriting. Regenerate the file from the script, never
   hand-edit it.
3. **Supply chain and clients are kept apart.** `category` ∈ subcontractor /
   supplier / consultant / service (side `supply`) · builder / client (side
   `client`) · other. The tabs are Supply chain · Clients · Everyone · People
   (every contact across organisations) · Follow-ups · How this register
   works. Supply-side organisations also carry a `tradeGroup` (piling,
   formwork, concreting, pumping, pt, screed, waterproofing, earthworks, reo,
   premix, foam, consumables, plant, estimating, other).
4. **Capabilities are what THEY said, never what Gradcon asked for.**
   `org.capabilities[key] = {status: "yes" | "no" | "unknown", evidence, by}`
   over the sixteen `REGISTER_CAPABILITIES` (screw piles, bored piers, CFA,
   retention piling, shotcrete, capping beams, anchors, formwork, pumping,
   placement, PT, waterproofing, screed, reo, premix, excavation). The seed
   reads a contractor's own sentences (the part before any quoted reply) and
   quotes the sentence with its date; stated facts are pinned by hand
   (`CAPABILITY_FACTS` in the build script): BCS "It does have 15 screw piles
   which we do not install" → screw `no`; Allstate quotes screw piles as the
   alternative wherever bored piers are specified → screw `yes`, bored `no`;
   DMAC bored / CFA / retention / shotcrete / capping `yes`, screw `unknown`
   (no screw-pile correspondence). **Mining is limited to the contractor's
   own trade family** (`CAP_FAMILY` in the build script → each
   `REGISTER_TRADE_GROUPS` entry's `capGroups`; 23 Oct 2026: a foam supplier
   had been tagged "screed", a piler "reo"). A piling-group organisation
   always carries the four piling keys, `unknown` when unstated. The seed
   carries `version`; `resyncSeedCapabilities` runs ONCE per version on a
   stored register (`state.seedVersion`): mailbox-read (`by: "mail"`) and
   placeholder (`by: "seed"`) entries follow the new seed, a capability set
   by hand is never touched, and the move is logged. The list row shows
   ✓ / ✗ (struck through) / ? chips; the **piling matrix** (shown when the
   Piling trade chip or a piling capability chip is on) puts the foundation
   contractors side by side; a change in the row's grid is stamped with the
   account and logged. **Filtering is one click** (Grady, same day: "if
   screw piles clicked, only screw piles contractors should appear and not
   this multi choice filtering"): every chip row — Category, Trade, Does —
   is a single choice (click to see only those, click again to clear), and a
   capability chip shows ONLY the organisations recorded as DOING it; who
   does NOT is read off the matrix and the row chips, never a sub-filter.
   **The expanded row is compact** ("reduce details given under the dropdown
   when each item clicked"): the organisation's own fields, its people with
   the last contact and subjects, and the capabilities of its own trade
   family ("Every capability" shows all 16); compliance, projects / address /
   risks, the evidence basis and the change log sit behind "More ▾"
   (`UI.more`, `UI.allCaps`, session-only).
5. **The evidence score is correspondence, never performance.** 0–100 =
   volume (6·ln(1+emails), ≤30) + threads (5 each, ≤20) + two-way (15) +
   their median reply time (≤24 h 15 / ≤72 h 10 / else 5) + recency (≤30 d
   20 / ≤90 d 14 / ≤180 d 8 / else 2); tiers A ≥80, B ≥60, C ≥40, D. The
   basis is printed on every row (`scoreBasis`). **Grady's star rating** is
   separate and never computed. "Ball with Gradcon" = their email is the last
   in the thread, 3+ days; "Waiting on them" = Gradcon wrote last, 3+ days
   (7+ on Follow-ups); "Going cold" = 90+ days. Compliance (ABN, GST,
   insurances, licences, payment terms, last rate) is Grady's to fill —
   the register states it is unverified until then.
6. **Mail is read only when asked, and never written.** "Check mail now" on a
   row and "Check mail for N shown" POST `/api/gmail` `{action: "list", q:
   "{from:@domain to:@domain cc:@domain …}", max: 8}` through the portal's
   Google connection (read-only), move `lastContact` / `lastContactDir` /
   `lastMailId` to the newest message, add its subject to `threads` and log
   the move. Nothing runs on a timer. Gmail links open the mailbox
   (`#all/<id>`, `#search/<q>`). The Gradcon AI chat context carries the
   register (`register` in `assistantContextWith`: category, trade, does /
   does not, last contact, primary contact) — read-only.
`test-register.mjs` proves the tile, the matrix facts, the filter, the edit
trail, the mailbox check, the three tabs and the cloud round trip on a mock
cloud; `verify.mjs` pins the seed facts, the shapes, the wiring and the
merge.

## RFQs and emails sent from the app (one message per contractor, approved first)

Grady, 23 Oct 2026: "when i am working on an estimate and require an RFQ to
be sent, i want the app to draft this email and i should be able to select
from the contractors for that particular item and the email draft will be
made for my approval and sent each of the selected contractors without mixing
up their details, their contact and their specific trades … industry standard
formatting for the subject … a separate one should be sent to each rather
than a bcc or cc"; "email should have the name of the project, and also use
the details of what is available in the estimates sections as entered by the
estimator … options to attach the drawings"; "for each email with the
keywords, automatically attach the relevant files from the attached drive,
bare minimum should be archi, struct, soil report". Rules:

1. **Sending is the ONE write to Google, and only on approval.** `api/_google.js`
   `GMAIL_SEND_SCOPE` (gmail.send) joins the consent; `connectionStatus.send`
   says whether the stored connection carries it; a connection made before
   this reconnects ONCE (Settings → Google mail & Drive → "Reconnect for
   sending", `google-reconnect-send`) and until then `api/gmail.js` action
   `send` answers 409 `needsReconnect`. `buildMime` writes ONE `To:` (one
   contractor per message — never Bcc, never another contractor) and, since
   26 Oct 2026 (Grady: "add a cc copy to grady@gradcon.com.au and allow me
   to add other ccs"), a `Cc:` of GRADCON'S OWN copies — `DEFAULT_CC` =
   grady@gradcon.com.au, the composer's "Cc on every email" box (`rfq-cc`,
   remembered per browser `gradcon-rfq-cc`, `parseCc` splits commas /
   semicolons / spaces, lower-cases and dedupes) and the Register composer's
   Cc box; `api/gmail.js` takes `cc: [address…]` (≤ 6, each `isOneAddress`),
   `buildMime` drops a cc equal to the recipient — RFC 2047 headers (the en
   dash in "RFQ – …"), multipart/mixed with attachments; `isOneAddress`
   refuses "a, b"; attachments are fetched by the server from the portal's
   own bucket only (`ATTACH_URL_PREFIX`, ≤ 10 files, `ATTACH_MAX_BYTES` =
   18 MB raw — Gmail refuses 25 MB ENCODED, base64 adds a third —
   `fetchAttachments`), never an arbitrary URL. **Attachments are PLANNED
   before anything is built** (26 Oct 2026: a real round failed on both
   contractors with "attachments over 20 MB in total"): `planAttachments(
   files, ATTACH_PLAN_BYTES = 17 MB)` in `rfq.js` takes the ticked files in
   order while they fit and puts the rest in `link` — those go in the body
   under DOCUMENTS as "Too large to attach — download from these links"
   (the bucket copy's URL, with its size), the composer shows every file's
   size (`rfq-attach-bytes`, "as a link" on the oversize ones) and the
   running total against the cap (`rfq-attach-size`), and the draft header
   counts "N as download links". A send therefore never fails on size; the
   server cap is the hard stop behind it. **A Drive file too large to copy is a
   LINK, never an error that stops the build** (Boma, 19 Nov 2026, on a
   Formwork round that stopped at a red "file over 30 MB": "rather than say
   file over 30mb it should rather have the link attached a readable one"):
   the composer asks `api/drive` `copy` with `big: true` — a copy that is only
   ever LINKED may be `DRIVE_LINK_MAX_BYTES` = 200 MB (`driveDownload(…,
   {maxBytes})`; a preview, a markup and a job copy keep `DRIVE_COPY_MAX_BYTES`
   = 30 MB; `api/drive.js` runs up to 300 s and the browser waits 280 s for a
   big copy), so the email links the portal's own PUBLIC copy, which anyone
   can open. A file even that cannot take, one the storage refuses (413) or a
   copy that fails for any reason but a Drive reconnect becomes
   `driveLinkFile(opt, reason)` (`{driveLink: true, url: the file's Drive
   link, linkShared}`): `planAttachments` always puts it under the links, the
   body line reads "- <name> (<size>) — Google Drive: <link>", and the drafts
   step shows `rfq-drive-links` — each file by name with whether a contractor
   can open it (`linkShared`, read off Drive's `permissionIds` including
   "anyoneWithLink": true / false / null = Drive did not say, e.g. a
   shared-drive item) and, when it is not known to be shared, "open it in
   Drive → Share → General access → Anyone with the link · Viewer" (the app
   reads Drive only and cannot change sharing; contractors had been sending
   "Share request" mails for Drive links they could not open).
   `test-rfq-biglink.mjs` proves the build going through, the three link
   copies asked as `big`, the body line, the note in both sharing states and
   the storage link when the copy fits. The done screen claims the
   record ("Recorded on this project … checklist step 05 ticked …") ONLY
   when at least one RFQ went; with none it reads "Nothing was sent …" in
   red and "Nothing was recorded" (`onSent` was never called). Reply-To is
   the mailbox. Nothing is composed server-side; the function sends what the
   browser shows after a person ticked "Approve" on THAT draft.
2. **`src/lib/rfq.js` is pure and verify-covered.** `RFQ_PACKAGES` (Screw
   Piling, Bored Pier Works, CFA Piling, Retention Piling & Shotcrete,
   Formwork, Steel Fixing, Reinforcement Supply, Excavation & Earthworks,
   Concrete Pumping, Post-Tensioning, Waterproofing, Screed & Toppings,
   Premixed Concrete Supply, Concrete Works, Other) each name a Register
   trade group and capability; `suggestPackages(items, typeNameOf)` reads the
   elements' SUB CONTRACTORS rows and type names; `contractorsFor(orgs, pkg)`
   → `{does, unknown, not}` from the Register (supply side, that trade, the
   capability's yes / unstated / no — "says they don't" is folded away, never
   hidden); `rfqContact(org)` = the primary contact with an email (a team
   inbox is never greeted by first name); `rfqSubject` = `RFQ – <Package> –
   <Project name>` (Gradcon's own form in the mailbox); `elementScope(item,
   rates, scope, typeName, takeoffInstances)` = the element's measures (no. /
   lm / m² / m³ through `computeElementCost`), its subcontract rows, the
   estimator's description and, through `takeoffMatches` /
   `takeoffElementSpec` (`tenderSpecContext.js`), the same-named Estimates
   takeoff element's fields and register lines ("As taken off (pier): depth
   6000, diameter 450 …", "Concrete: N32 — 9.54 m³"); `rfqText` lays out the
   RFQ (project, site, package — never the builder / client, Grady 23 Oct
   2026 —, "Request issued", "Quotation required by … (N days from this
   request)" + "If you can submit sooner, please do. If that date cannot be
   met, please reply with the date you can submit by.", SCOPE OF WORKS,
   NOTES, DOCUMENTS naming every attachment with what it is —
   `attachmentLabel`: "(architectural drawings)", "(structural drawings)",
   "(soil / geotechnical report)" — and, with nothing attached, "No documents
   are attached to this email — they will follow separately" (never
   "available on request": documents are always attached), what to include
   — rates ex GST, inclusions / exclusions, validity, lead time, site
   requirements, insurances and ABN — and the signature). **The scope is the
   package's OWN work, and carries no measurement unless it is ticked on**
   (Boma, 19 Nov 2026, on a Formwork RFQ that listed "Items to price: Steel
   fix", every concrete volume, every bar run and the formed areas: "dont give
   too much details. dont give measurements especially for formwork so we dont
   preempt … don add elements that are not related. formwork scope should be
   for formwork only"): `scopeLines(scopes, {pkgKey, pkgLabel, showQuantities})`
   is the ONE writer of SCOPE OF WORKS. `packageTakesLine(pkgKey, line)` says
   which takeoff lines are the package's (`PACKAGE_LINE_TESTS`: Formwork →
   the Formwork group; Steel Fixing / Reinforcement Supply → steel in
   Reinforcement / Connections / Joints, never a counted joint; pumping /
   premix / concrete works → Concrete; excavation, waterproofing, screed, PT
   their own; the piling packages concrete, steel and the dig; "other" or no
   key → every line) and `packageItems(pkgKey, items)` keeps only the
   subcontract rows the package's `rows` pattern names. With the composer's
   **"Include our measured quantities"** tick OFF (`rfq-show-qty`, off on every
   open — `showQty` in `RfqModal`, passed to `rfqDrafts` and the re-draft as
   `showQuantities`) a line is the element's name and the KINDS of its work
   (`scopeKinds` / `workKind`: "- Suspended Slab - Roof: Soffit formwork,
   Edgeform" — a material name with any dimension stripped, each once), under
   "Please price the <package> package for the following, measured by you from
   the documents provided." — no count, run, area, volume, depth, takeoff
   field or typed description. Ticked, the round states Gradcon's figures as
   "for guidance only": the element's measures (its m³ only where the package
   prices concrete — `packageTakesConcrete`), the package's rows, the typed
   description and the package's takeoff lines with their quantities (the
   takeoff FIELDS only on a piling or "other" package). `elementScope` now
   carries up to 80 takeoff lines so a package's own are never cut off by
   another trade's. `verify.mjs` runs the Formwork example (no digit in the
   scope, nothing of another trade), steel, premix and the ticked form;
   `test-rfq-scope.mjs` proves the tick off and on in the composer. `RFQ_LEAD` is the
   lead time Grady picks per round ("How heavy is this quote?": simple 3
   days, complex 7 — business days through `dayPlus`, the date still
   editable); `rfqDrafts` builds ONE
   independent draft per organisation from the same facts, so no name,
   address or trade of one contractor can reach another (verify checks the
   DMAC draft holds no BCS and vice versa). **The greeting is locked and the
   body is shared** (26 Oct 2026: a body edited by hand on BCS's draft was
   carried into Trevor's at DMAC with "invites BCS Piling" still in it —
   Grady: "there is a name mix up and i dont want this happening again"):
   `rfqHead({pkgLabel, org, contact})` = "Dear <first name>," + the
   invitation line — the ONLY lines that name the contractor — is written
   per draft (`d.head`) and shown READ-ONLY above the textarea
   (`rfq-head-lines`); `rfqBody(...)` (`d.body`, from "Project:" down) is
   ONE text per PACKAGE (`bodies[pkgKey]` in `RfqModal`), edited once for
   every contractor of that package (an edit clears their approvals; Re-draft
   rebuilds the package's body and this draft's head); `rfqText` =
   `joinDraft(head, body)` and the send posts `textOf(d)`. **The name guard
   `draftNameIssues(draft, allDrafts)`** searches a draft's subject, head and
   body for ANOTHER contractor of the round — organisation name and each
   part of an "A / B" name, contact name, email, email domain (free-mail
   domains excepted); a word that belongs to the draft's own contractor is
   never a hit — and the composer shows the hit in red (`rfq-name-issue`),
   disables Approve, skips the draft on Approve all and refuses it at the
   moment of sending ("not sent — the text names …"). Verify-covered;
   `test-rfq.mjs` pastes BCS's name into the shared body and proves DMAC's
   draft is held while BCS's goes. `rfqRecord` / `rfqPatch` keep the
   round on `quote.rfqs[]` (package, elements, due, attachments, every
   recipient with status, message and thread ids).
3. **Auto-attach from the project's Drive folder.** `ATTACH_CLASSES` — archi
   (architectural / A-101 / floor plan …), struct (structural / S01 /
   engineer …), soil (geotech / soil / site investigation / Civil Test …) are
   REQUIRED on every package, `PACKAGE_WORDS` add the package's own words
   (pile / pier, formwork, reo, membrane …); `classifyFile(name, folderName,
   pkgKey)` tags a file, `driveFolderOptions(files, pkgKey)` lists the
   folder's attachable files with the tagged ones ticked (`auto`), and
   `missingAttachClasses(options, ticked)` names a required class nothing
   ticked covers — the composer prints "Not found in the folder, not
   attached: …" rather than skipping it. `RfqModal` reads the folder
   (`quote.storageFolders.drive`, else `match` by project name), one level of
   subfolders and a search for the three words; a ticked Drive file is copied
   into the bucket ONCE per build (`api/drive` copy, target preview) and the
   same URLs ride on every message of the round; drawings dropped on the
   chosen elements (`markupSrc`) are offered too.
   **A document the folder does not hold is added BY HAND, and the note never
   stops a build** (Grady, 4 Nov 2026, on the amber "Not found in the folder,
   not attached: Soil / geotechnical report": "i would like this error message
   to not stop the progress of works. rather add a button so i can add local
   files too or drive links to the files i want to attach"): the note reads
   "Not attached yet: … — add it below from this computer or as a Drive link,
   or say so in the notes. The RFQ goes without it if you choose." in plain
   grey (`rfq-attach-missing`; the "nothing is ticked" line is amber, not
   red); Build is gated on contractors and elements ONLY, never on the
   attachments (`verify.mjs` pins both). Under the list, `rfq-add-files`:
   **"Add files from this computer"** (`rfq-add-local` / `-input`, multiple;
   `localFileCheck` — PDF, images, DWG / DXF, Word / Excel / CSV, zip, under
   `LOCAL_FILE_MAX_BYTES` = 50 MB, never empty; a refused file is named in
   `rfq-add-error` and the rest still go) uploads each file through
   `uploadRfqFile(projectId, file)` (`markupStore.js`) into the portal's own
   bucket at `rfqFilePath` = `rfq-files/<projectId>/<stamp>-<safe name>` —
   the ONLY place `api/gmail.js` fetches an attachment from, so nothing
   server-side changes — and lists it as a `kind: "local"` option
   (`localFileOption`: "from this computer", tagged by name, ticked at once;
   at build its URL is used as a markup's is, never copied again). **"Paste a
   Google Drive file link…" + Add link** (`rfq-add-link` / `-button`, Enter
   works): `driveFileIdFrom(text)` reads `/file/d/<id>/`, `/d/<id>/` (a Doc),
   `?id=<id>` and a bare id — a FOLDER link is null (folders stay
   `driveFolderIdFrom`'s) — then `api/drive` action `file` (root-scoped) and
   `driveLinkOption(meta)` lists it as a Drive option ("Drive link", tagged,
   ticked; a file already in the list is just ticked); a folder, a file
   outside the office folder (403), a reconnect-needed connection and a
   non-link each show their reason in `rfq-add-error` and add nothing. The
   linked file is copied into the bucket at build exactly like a folder file.
   Verify covers the id forms, the file check, the path, both options, the
   note satisfied by a local file and the upload on a fake client;
   `test-rfq-attach.mjs` (cloud build) proves the grey note with Build
   enabled, two uploads, the refused .exe, the four link outcomes and the
   three documents in the draft.
4. **`RfqModal.jsx`** (editor header "RFQ (n)" button `rfq-button`, every
   element card's **"✉ RFQ" pill** `element-rfq` opening on that element — a
   white-on-translucent pill with the word on it since 2 Nov 2026, Grady:
   "the RFQ button is not legible"; it had been a bare 16 px envelope in the
   band's muted chrome shade, near-invisible on the charcoal band): step 1
   elements, PACKAGES as chips — several at once (Grady, 23 Oct 2026: "i
   should be able to select more than one package"; suggested ones first,
   ★), each ticked package with its OWN contractor section and search
   (`picks`: pkgKey → orgIds), so a contractor ticked under two packages
   gets two RFQs each about its own package; one `quote.rfqs` record per
   package; due date (`dayPlus(7)`, business
   day), signatory (default "Boma Ipalibo / Gradcon Concrete Constructions /
   projects@gradcon.com.au" — `DEFAULT_SIGNATORY`, Grady 23 Oct 2026; a
   retyped name is remembered per browser, `gradcon-rfq-sender`), notes for
   all, attachments, the contractors (search adds any Register organisation;
   one without an email cannot be ticked); step 2 one draft per contractor —
   subject and body editable (an edit clears its approval), Approve / Approve
   all, Re-draft, Copy, "Send N approved" (disabled with a read-only mailbox,
   the warning `rfq-mail-warning` says to reconnect); each send is its own
   POST, results per contractor; step 3 the summary. `onSent` in App records
   the round (`rfqPatch`), ticks checklist step 05 with the package and
   names (`checklistPatch`), and `recordRegisterContacts`
   (`src/lib/registerStore.js`: the Register row read from the cloud, else
   this browser's mirror; merged per organisation) moves each contractor's
   last contact to today (Gradcon wrote), adds the subject and logs it.
   **Attaching is fast by construction** (26 Oct 2026, Grady: "attaching
   documents to the RFQ email seems too slow" — every Build re-copied every
   drawing, one after another, through a Drive download and a bucket upload
   each): `api/drive.js` `copy` (preview / markup targets) reads the file's
   metadata first and, when the bucket already holds that version (the path
   carries the md5 / modified stamp — `Gm.driveCopyName(meta)` is the ONE
   name rule, shared with `driveDownload`), answers it from a HEAD of the
   public URL with `cached: true` — no download, no upload; a job copy is
   always fresh. In `RfqModal` the folder read fans the subfolder lists and
   the keyword searches out at once (`Promise.all`), the copies run FOUR at a
   time through `runPool` with "Copying N of M — <file>" on the Build button
   (`copyNote`), and the approved sends go THREE at a time (results kept in
   the drafts' order, each still its own POST and its own result);
   `fetchAttachments` in `api/_google.js` fetches every attachment at once
   and checks the 18 MB total afterwards. `verify.mjs` proves the cached
   copy (no re-download, no re-upload) and that a file the bucket lacks is
   still copied.
5. **The Register's own "✉ Email"** (`register.html`, `data-compose-open`): a
   drafted message to one chosen contact (`emailTemplate` — subject from the
   trade, a body with a bracketed prompt), editable, Approve, Send (one
   message, `/api/gmail` send), recorded on the organisation the same way.
   Nothing is sent without the approval tick; an edit after approval clears
   it.
6. **A contractor's OWN copies are a tick on the Register** (Trevor, DMAC
   Contracting, 17 Nov 2026: "Can you please add the following emails on your
   end for when you send us RFQs — danny@dmacpiling.com.au,
   estimating@dmacpiling.com.au"; Boma: "code in the following instructions"):
   a Register contact carries `rfqCc: true` — the "RFQ copy" column of an
   organisation's people table (`rfq-copy`, `data-rfqcc`; the primary contact,
   who the RFQ goes TO, is disabled; a tick or untick is logged).
   `rfqCopies(org)` in `rfq.js` is the ONE reading (ticked contacts with a
   valid address, once each, never the To address); `rfqDrafts` puts them on
   THAT contractor's draft as `d.cc`, and `draftCc(draft, gradconCc)` is what
   one message carries — the contractor's own copies first, then Gradcon's
   (the composer's Cc box), deduped, never the To address, at most 10
   (`api/gmail.js` takes ≤ 10 cc). Still ONE `To:` per message and one
   message per contractor; a contractor's copies never ride on another
   contractor's email (verify: nothing of DMAC anywhere in BCS's draft), and
   the name guard counts a draft's copy addresses as that contractor's own
   names — so DMAC's copy address typed into BCS's text holds BCS's draft.
   The composer shows them on the contractor's row (`rfq-org-copies-<id>`,
   "+ cc …") and in the draft header (`rfq-own-cc`, "Cc (their own): …");
   `rfqRecord` keeps `cc` per recipient. **A request coded in is a STANDING
   copy**: `RFQ_STANDING_COPIES` in `rfq.js` (`{orgId, domain, emails, asked}`,
   today DMAC's two addresses) with a MIRROR in `register.html` (`verify.mjs`
   fails on drift). The Register page ticks them ONCE per `RFQ_STANDING_VER`
   on the stored register (`applyStandingRfqCopies(state)` on load —
   `state.rfqStandingVersion`, kept through `mergeStates`, logged with who
   asked; the organisation found by id, else by its mail domain; a missing
   contact is added), after which the ticks govern: untick one there and it
   stays unticked. The composer reads through the pure
   `applyStandingRfqCopies(register)` in `rfq.js`, which gives the same answer
   for a register the page has not moved yet and never writes. A new request
   of this kind is a new entry in BOTH lists and a bump of the version in
   both. The seed file is not edited. **`register.html`'s script is
   parse-checked by `verify.mjs`** (an apostrophe inside a single-quoted
   string stopped the whole Register loading that day; only a browser run
   showed it). `test-rfq-copies.mjs` proves the Register's ticks, the
   composer's row and header, the two sends (DMAC's with its copies, BCS's
   without), the record and an untick surviving a reload.
7. **The composer carries an editable Cc box per ticked contractor** (Boma,
   17 Nov 2026, on the static "+ cc …" line under DMAC: "make it a cc like the
   one to grady and prefill those information when Dmac is chosen so that if
   others give emails, we would manually input them and the option of saving
   the manually inputing them should be coded in"): ticking a contractor opens
   "Cc at <organisation>" under its row (`rfq-org-cc-<pkg>-<id>`, the input
   `rfq-org-cc-input-<id>`), PREFILLED with `rfqCopies(org)` — DMAC opens on
   estimating@ and danny@ — and editable; an unticked row keeps the static
   "+ cc" preview. `contractorCc(org, typed)` is the ONE reading of the box
   (valid addresses, lower-case, once each, never the To address) and
   `rfqDrafts({…, ccByOrg})` puts the boxes' lists on the drafts in place of
   the Register's. **An address that belongs to ANOTHER organisation on the
   Register is refused** — `ccConflicts(org, emails, orgs)`: that
   organisation's own address or its company domain (free-mail domains never
   count; the contractor's own domain never conflicts) — shown in red
   (`rfq-org-cc-conflict-<id>`: "… belongs to DMAC Contracting — contractors
   are never copied on each other") and left off the message. **Save to
   Register** (`rfq-org-cc-save-<id>`, shown only while the box differs from
   the Register — `ccDiffersFromRegister`) calls `saveRfqCopies(orgId, emails,
   by)` in `registerStore.js`: the row is read fresh, the standing copies are
   applied first when the Register page has not moved the row yet (so the
   one-off move can never undo a save), `setRfqCopies(org, emails)` (pure)
   ticks the contacts that hold the addresses, ADDS a contact for an address
   not on record and unticks the rest, the change is logged ("… saved from the
   RFQ composer") and every organisation touched takes a new `updatedAt` so
   the Register page's per-organisation merge keeps it; the box then reads
   "✓ Saved on the Register — filled in next time", or says so when the
   Register could not be read or the cloud did not take the write. Addresses
   typed and NOT saved still go on that RFQ. The contractor row is a plain
   function (`orgRow`), never a component defined inside the modal — that
   would remount the box and drop the cursor on every keystroke (`verify.mjs`
   pins it). `test-rfq-copies.mjs` proves the prefill, typing with the cursor
   kept, the refused address, the save, the drafts, the two sends and the
   record.
`test-rfq.mjs` proves both buttons, the suggestion, the contractor groups,
the auto-attach from a mocked Drive folder (match → list → subfolder; the
missing-class note), the two independent drafts, the read-only block, the
two separate sends with attachments, the record, the checklist tick, the
Register's last contact and the Register's direct email; `verify.mjs` covers
the library, the MIME, the scope, the 409 and the refusals.

## The tender inbox: a daily scan that makes projects from requests for quote

Grady, 28 Oct 2026: "automatically crawl my inbox and if an email for request
for tender or quote is observed, create a project in the quotes section with
a deadline of 2 weeks if none was given in the email and notify each time one
logs in with the details of the created project … it should only be for
projects@ and should also pick up tender requests from grady's email. i want
a daily scheduled scan and yes create the project straight away making sure
no duplicate projects are present and yes copy email attachments". Rules:

1. **`src/lib/tenderInbox.js` is pure and verify-covered; `api/tender-inbox.js`
   runs it.** `vercel.json` `crons` fires `GET /api/tender-inbox` EVERY 15
   MINUTES through the day (Boma, 16 Nov 2026: "let the scan be at least twice
   during work hours melbourne time"; 18 Nov 2026: "i want the mailbox scanned
   for new emails always" — Grady's takeoff request landed nineteen minutes
   after the 10 am scan and would have sat three hours): 56 once-a-day entries
   on the same path, :00 / :15 / :30 / :45 of 20:00–09:45 UTC = 7 am–9 pm
   Melbourne in daylight time, an hour earlier in winter (Vercel schedules are
   UTC). **Every entry is a once-a-day expression** — read off Vercel's cron
   usage page that day: every plan takes 100 cron jobs a project, a Hobby
   account refuses an expression that runs more than once a day (the deploy
   FAILS) and fires each within its hour, not on the minute; the plan of this
   project cannot be seen from here, so never write `*/15`. `verify.mjs` pins
   the quarter hours, 8 am–5 pm covered in both seasons and the count under
   100; Settings states the times (`inbox-scan-times`). **The portal asks too**:
   while someone is signed in the shell posts `{action:"scan", auto:true,
   by:"portal"}` every `INBOX_AUTO_MS` = 3 min (`inboxAutoScan`: on sign-in, a
   minute tick, the tab becoming visible; ONE tab of a browser — the stamp
   `gradcon-inbox-auto-at` is shared; never hidden, never on a copy that is not
   the live site, never with the hosting off; `window.gradconInboxAuto` is the
   test seam). The server decides: `autoScanHold(record, now)` stands an
   automatic scan down inside `AUTO_SCAN_MIN_MS` = 3 min of the last scan and
   outside 6 am–9 pm Melbourne (`melbourneHour` — nobody is texted at night
   because a tab was left open; the cron keeps its own hours and "Scan now"
   always runs), and an automatic scan is answered WITHOUT the record
   (`{created, flagged, summary, lastScanAt}` — a few hundred bytes every few
   minutes, never the handled list); a project it creates repaints the band.
   **Two scans never run at once**: a scan reads the record WITH its stamp
   (`readRecordRow` — a read that fails is a 502 and nothing is scanned, never
   an empty record saved over the real one), stands down when `scanLockHeld`
   (`record.scanning = {at, by}` younger than `SCAN_LOCK_MS` = 6 min) and takes
   the record with a CONDITIONAL update on that stamp (`takeScanLock`) before
   the mailbox is listed — of two that start together one goes on, the other
   answers `skipped: "another scan is running"`; `applyScan` clears the lock
   and an early failure releases it. Without this the cron and a signed-in tab
   would each read the same unhandled email, make the project and send the
   texts. A re-scan is safe by rule 5 — a handled message or thread never makes
   a second project. `isCronCall` accepts the
   `CRON_SECRET` bearer when that variable is set (set it in Vercel — then
   nothing else can start a scan from outside), else Vercel's `vercel-cron/`
   user agent. The portal's own origin may `POST {action:"scan"}` ("Scan now"
   in Settings → Google mail & Drive, `inbox-scan-now`) and `GET` the record
   (`{record, configured}`). `maxDuration` 300.
2. **The ONE mailbox is projects@** (`allowedMailbox`, unchanged — no second
   Google connection). A tender that reached grady@ is caught when it is
   forwarded or copied to projects@: `forwardedFrom` / `effectiveSender` read
   the forwarded header block ("From: … / Subject: …" after the "Forwarded
   message" marker or an "Fwd:" subject) and the ORIGINAL sender becomes the
   client, `source.via` = grady@. **A colleague's request to the estimators IS
   a request** (Boma, 18 Nov 2026: "flag projects even if it is from within the
   organisation" — Grady's "Takeoff - 22 Junction Rd, Merricks … can I please
   get you to measure / mark up the following areas" was skipped as Gradcon's
   own message): `isInternalRequest(msg, {mailbox})` = an own-domain sender
   that is NOT the scanned mailbox (`isMailboxAddress`; the scan passes the
   connected mailbox, `DEFAULT_MAILBOX` projects@) and is not passing on an
   outsider's request; such a message is also read against `INTERNAL` (a
   takeoff, "can I get you to measure / mark up / price …", "please measure",
   "need a quote", "a new job to price") and, when it is a candidate, carries
   `internal: true` and `requestKind` ("takeoff" when it says takeoff /
   measure / mark up, else "internal"; a tender is "tender") on the candidate,
   the created entry and `quote.source`; its client is BLANK (a colleague is
   not the client; the AI review is told what "internal" means and may never
   answer Gradcon as the client) and "Takeoff -" is subject furniture
   (`LEADS`), so the project is named by its address. The band, the editor's
   inbox band (`inbox-source-internal`) and the texts say "takeoff request
   from within Gradcon". Only the MAILBOX's own mail (the app's RFQs and
   notifications, the estimator's replies) is "Gradcon's own message" — a
   colleague's ordinary mail simply scores no request; `wasHandled` re-reads a
   colleague's message the rule before 18 Nov 2026 recorded under that reason.
   `parseAddress` reads a bare address whole (it used to split
   "projects@gradcon.com.au" into a name and "s@gradcon.com.au"). An image
   under `SIGNATURE_IMAGE_MAX_BYTES` = 100 kB is a signature or logo and is
   left in the email (`isSignatureImage`). "Re: RFQ – …" is a
   contractor's reply to Gradcon's own RFQ and is skipped. To cover grady@
   automatically, a Gmail filter in grady@ forwarding tender mail to projects@
   is the office's setting; the app reads nothing but projects@.
3. **`classifyMessage(msg)` is the ONE test** of a request: STRONG phrases
   (RFQ / RFT / ITT / EOI, "request for quote / tender", "invitation to
   tender", "please provide a quote", "quotation required", "tender closes",
   "would like you to quote" — 3 each, two counted), WEAK words (tender,
   quote, drawings attached, concrete scope — 1 each), +1 when the subject
   carries a strong phrase, +2 for drawing / document attachments, −3 per
   NOISE phrase (unsubscribe, invoice, remittance, purchase order, "your
   quote was accepted", "thank you for your quote"), −1 for a reply or an
   automated sender; a candidate needs a strong hit and a score ≥ 3. The
   server reads headers since the watermark (first time: 14 days; afterwards
   an hour before the newest message seen), reads IN FULL only the messages
   whose subject + snippet already score ≥ 2 and were not handled before (40
   per run), then `candidateFromMessage`.
   **An informal price request is a request, and a missed one is read again
   on a button** (Boma, 23 Nov 2026: "a new project came through but the
   system didnt pick up" — a builder's "3 Wimbledon Crt Portsea … Looking to
   get some indicative costs together for the attached boat house garage",
   sent on the 21st and forwarded by the director two days later, made no
   project; a tender headed "NEW TENDER" that morning was picked up two
   minutes after it arrived). Four causes, four fixes: (a) STRONG gained the
   words builders use — a request verb with "indicative / budget / ballpark /
   rough costs | pricing | quote", "looking / hoping / needing to get … costs |
   a price | a quote", "can / could you price | quote", "a price for the
   attached" — never the bare noun, which a supplier sending ITS "budget
   estimate" also writes; NOISE gained "attached our … quote | estimate |
   pricing" ("a quote sent to Gradcon") and "your quotation" no longer
   penalises "receiving / submitting / providing your quotation" (a lookbehind
   on the request verbs — that tender had passed at exactly the threshold);
   (b) `forwardedFrom` strips the "> " quote marks first — Apple Mail's
   "Begin forwarded message" quotes every line, so "> From: …" never matched
   and the builder's request read as the director's own; (c)
   `isColleagueForward(msg, mailbox)` (a Fwd subject from an own-domain sender
   that is not the mailbox) always earns the full read — a forward's snippet
   is its header block, never the request; (d) "Crt", "Circle / Cir", "Chase",
   "Cove", "Glen", "Heights" are street types, and `siteAddressOf` reads the
   original subject and the subject each on its own (joined, the suburb read
   "Portsea Fwd"). **Re-check**: a message the rules did not recognise was
   never recorded, so `scanQuery(record, now, {lookbackDays})` reads from N
   days back instead of the watermark (`lookbackDaysOf`, ≤
   `LOOKBACK_MAX_DAYS` = 14); `POST {action:"scan", lookbackDays}` — never an
   automatic scan — and Settings → Tender inbox scan → **Re-check the last 3
   days** (`inbox-rescan`). A handled message or thread still makes no second
   project, and a project it creates is texted as usual. The new rules were
   run over 54 real headers of the mailbox: the one new candidate was the
   missed request. `verify.mjs` covers the request, the quoted forward, the
   one project for both, the supplier's estimate and rate notice, the
   quotation wording, the window and the wiring.
4. **Name, client, deadline, files.** `projectNameFrom`: the site address
   (`addressIn` — "<number> <Street> <Type>[, <Suburb>[ VIC][ <postcode>]]",
   the subject's, or the body's fuller spelling of the same street —
   `streetKey`) with the rest of the cleaned subject after " — ", else the
   subject stripped of Fwd / Re / RFQ furniture; `orgFromSender` = the
   company domain's label, else the display name. `extractDeadline`: a date
   (`datesIn`: d/m/yyyy, "14 November 2026", "Nov 14", "6th November" with
   the next year, "3/11", ISO, "within 2 weeks") within 90 characters after a
   closing / due / submit-by / no-later-than word, then a bare "by" / "before"
   as last resort, on or after receipt and within a year → `source: "email"`;
   else receipt + `DEFAULT_TENDER_DAYS` = 14 → `"default"`. `tenderQuoteFrom`
   → a **Queued** project (status, items [], `projectDate` today,
   `planner.deadline`, `siteAddress`, `source = {kind: "mail", messageId,
   threadId, from, via, subject, receivedAt, deadlineSource, deadlineText,
   snippet, reasons}`) with the email's PDF / DWG / DXF / Word / Excel / CSV /
   ZIP / image attachments (≤ 12, ≤ 25 MB each) copied by `copyAttachments`
   into the bucket under `quote-files/<projectId>/<name>` as `quote.files[]`
   entries with `provider: "mail"` (`mailFiles(quote)`; `allProjectFiles`
   counts them on the Files button; the Files drawer lists them under "From
   the tender email", `mail-files`).
5. **No duplicates, ever.** `findDuplicate(cand, existing)` against EVERY
   project (`existingProjects`: name, client, status and `source` selected
   from each quote row — never the items): the same message or thread already
   on a project's `source`, the same street address in any spelling (suburb
   must agree when both state one), or the same normalised name; also within
   the batch. A duplicate is recorded, never created. The record row
   `gradcon-tender-inbox` (`INBOX_ROW_KEY`, `applyScan`) keeps `handled`
   per message (outcome created / duplicate / skipped / failed, the thread),
   the `created` list (project, name, client, deadline + source, sender, via,
   subject, received, files, `at`), the watermark and `lastResult`;
   `wasHandled` skips a handled message or a thread that already created a
   project, so a re-scan (or the hour's overlap) can never make a second
   project. The index is appended through `appendProjectEntry`: a PATCH
   conditioned on the row's `updated_at`, re-read and retried, never a blind
   overwrite of another browser's write.
6. **The AI second opinion refines, the rules decide.** With a provider
   configured, ONE `callText` per batch (`tenderReviewPrompt`: tender yes /
   no with confidence, an address-convention name, the client, a STATED
   closing date only; "never invent an address, a street number, a date or a
   company"); `parseTenderReview` keeps known ids and valid dates;
   `applyReview` drops a candidate only on a confident "not a tender", takes
   the AI's client and an address-form name, and takes its deadline only when
   the rules found none (`deadlineSource: "ai"`). A provider error is logged
   and the rule-based candidates stand.
7. **Everyone is told at sign-in.** The portal dashboard's "New from the
   inbox" band (`#welcome-inbox`, `paintInboxBand`, painted by
   `renderWelcome` from `GET /api/tender-inbox`) lists every project the scan
   created since THIS account last pressed Dismiss on this device
   (`gradcon-inbox-seen:<account>`, `INBOX_SEEN_PREFIX`): name, client,
   sender (and "via grady" on a forward), received, file count and the
   deadline chip (`*` = the 14-day default); a row opens the project
   (`openFromWelcome`). In the editor the quote shows "Created from the inbox"
   (`inbox-source`: sender, subject, received, how the deadline was set —
   `DEADLINE_SOURCE_LABEL` —, attachments, "Open the email"), clearable
   (`NOTICE_IDS.inbox`, signature = the message id); the Dashboard row carries
   an "✉ inbox" chip (`dashboard-inbox`, the sender on hover). **The band's
   deadline chip follows the project's CURRENT status** (Grady, 6 Nov 2026:
   "what is labelled submitted or deadline missed should not persist as
   overdue"): `PROJECT_STATUS` (projectId → status / deadline / submittedAt)
   is filled by `paintWelcome` from this browser's copies (`localQuotes` now
   carries `submittedAt`) and, for a listed project this browser never
   opened, by one `summariesInBatches` read (`INBOX_STATUS_ASKED`, once per
   id); `frozenDueLabel(status, deadline, submittedAt)` gives a grey `done`
   chip — "Submitted <day it went out>" for `SUBMITTED_WORK` (Submitted /
   Tendered / Successful / Unsuccessful), "Deadline missed <deadline day>" for
   Deadline Missed, the same words `lib/planner.js` gives the Dashboard — and
   every other status keeps the live `dueLabel` countdown (Completed
   Estimating with a passed deadline IS still overdue: nothing went out).
   `test-tender-inbox.mjs` proves both frozen chips beside a live one. Settings →
   Google mail & Drive → "Tender inbox scan" (`settings-inbox`) shows the last
   scan's counts, errors and created projects and the "Scan now" button.
8. **Read-only on Google.** Nothing is labelled, moved, replied to or sent;
   the attachment copies are the app's own (the same bucket as a mail
   attachment the AI Engine reads). A project the scan got wrong is deleted
   like any other; its message stays `handled`, so it is not recreated.
`verify.mjs` covers the classifier (requests, forwards, Gradcon's own RFQ,
the reply, a newsletter, an invoice), the name / client / deadline / files,
the duplicate test, the quote shape, the record, the AI review, the whole
scan on a fake mailbox and store (three projects, the files, the conditional
index append, every outcome, a second scan creating nothing, the review
dropping one), the cron check and the lost-race append;
`test-inbox-auto.mjs` proves the sign-in check (one automatic POST, the band
repainted with the takeoff request, no second ping inside three minutes, the
guards, Settings, the editor band); `verify.mjs` runs Grady's email through
the rules and the scan (one project, both texts, the lock, the throttle, the
night hours, the unread record, the flag on an existing project).
`test-tender-inbox.mjs` proves the band, Settings and Scan now, the editor
band, the Files drawer, the Dashboard chip and Dismiss across a reload.

## AI Engine (tile 07) and the Gradcon AI chat

Grady, 10 Oct 2026: "dont touch the existing app. rather create another
category called AI takeoff on the dashboard … compliance and specification
reader … let the api have access to all sections but must not be autonomous
except asked by me … more like a chat bot … visible on all user accounts upon
login and on the main dashboard". Rules:

1. **`portal/ai-engine.html` is its own app** (payload `__AIENGINE_B64__`,
   menu key `aiengine`), with its own storage — job index `gradcon-ai-jobs`,
   one row per job `gradcon-ai-job::<id>` (estimator_kv + a localStorage
   mirror, union-merged by `updatedAt`), PDFs in the `gradcon-files` bucket
   under `ai-engine/<jobId>/` (public URLs the model reads). It never reads a
   quote or a takeoff to write it. API calls go to `location.origin + "/api/…"`
   (`API_BASE`): the app runs from a blob: URL where a relative path fails.
   `AI_TYPES` MIRRORS the Estimates `LIBRARY` ids (`verify.mjs` fails on
   drift) — the model may only propose those types. Two job kinds: **takeoff**
   (drawings → `result.elements` in a generic shape: type, label, mark, sheet,
   qty, length/width/depth/height/diameter mm, area m², grade, cover, bars
   main/cross/top/ligatures/mesh, confidence, evidence, notes) and **spec**
   (standards by designation + family code, requirements by category and
   element, defaults — grade and cover per element bucket, exposure, reo
   grade, laps, minimum member sizes — and unusual items, every one with its
   page and quoted sentence). The model's `result` is kept as read; every edit
   and tick lands on `job.review` (`takeoffReviewFrom` / `specReviewFrom`), and
   `profileFromSpecJob` is the ONE reading of a ticked specification.
2. **The ONLY way anything leaves the AI Engine is Export** (`exportToEstimates`):
   a hand-off blob in `localStorage["gradcon-ai-handoff"]` + `gradcon:open-app
   estimates`. Estimates' `applyAiHandoff()` (end of boot, before
   `syncFromCloud`) makes a NEW takeoff through `newTakeoff()` — the open one is
   saved and untouched — maps each element with **`aiProposalToInstance`, the
   ONE mapping** onto the calculator's own fields (pier, pilecap, strip and pad
   footing, beam, slab, column, wall, retwall, stairs, kerb, generic; anything
   else keeps its defaults), seeds `PROJECT.standards` / grade / cover / spec
   and drawing revisions from the ticked profile, stamps `PROJECT.aiImport`
   and writes `gradcon-ai-handoff-result` back for the job. The index entry
   carries **`group: "ai"`**: `renderTakeoffsBar` and `renderProjectMenu` list
   those apart under "AI drafts — review before use", the cloud index merge
   keeps the group. Every element carries `data.__aiImport = {jobId, sheet,
   mark, confidence, evidence, notes}` and reads **"AI draft — verify"**
   (`elementStatus`; `fieldProvenance` treats it like `__csvImport`;
   `templateDataFrom` strips it).
3. **Server functions** (`api/ai-engine.js`, `vercel.json` maxDuration 300):
   POST `{action: "takeoff"|"spec", provider?, files:[{url,name}], types,
   projectName, profile}` → `runAiJob` validates (PDF https URLs only, ≤ 12
   files, the type list for a takeoff), resolves the provider, runs
   `callDocuments` (Claude: document URL blocks; OpenAI: Responses API
   `input_file`; DeepSeek: 501 "switch provider") with `takeoffPrompt` /
   `specPrompt`, reads the reply with `parseJsonLoose`. Same-origin check as
   `ai-providers`. Keys stay in `api/_providers.js`; `OPEN_AI_KEY` /
   `OPENAI_KEY` are accepted spellings of `OPENAI_API_KEY`.
4. **The provider is a Settings choice** (`aiProvider` in `gradcon-preferences`,
   per browser): Settings → AI providers shows "Use" per configured provider
   and "in use" on the one that applies, and the AI Engine header carries the
   same switch as pills (`#providerToggle`, `setPortalPref`); `resolveProviderId(requested, env)`
   honours it only when that provider has a key, else the server default.
   Every AI request from the browser passes `provider`.
5. **Gradcon AI chat** (`#ai-chat-fab` / `#ai-chat` in the shell; `show()` shows
   the button on every screen but login, for every account; no provider name
   in its header and no footer line, by request): `assistantContext()` (async)
   gathers EVERY section — what the browser holds first, then the cloud for
   what it never opened (`chatCloudData`, kept 5 min: the quotes index, the
   stamps, the summaries function for every project without a local copy, the
   takeoff index, the rates, the AI jobs — 10 Oct 2026, projects@'s browser had
   never opened Quotes and the chat saw no projects) — quotes summaries (name,
   client, status, deadline and days to it, elements, scope, pinned rates),
   takeoffs (elements, review status, AI drafts), rates validity, the Rates
   Library global block, Cost Planner projects, AI jobs — capped at ~60 kB and
   READ-ONLY; `api/ai-chat.js` (`runChat`, `chatSystem`, `callChat`) answers
   from it and may end with an `ACTIONS:` line that `parseReply` turns into at
   most three buttons (open an app / a project / a takeoff —
   `runChatAction`, never a write). **Nothing runs until the person clicks.**
   History is per tab (`sessionStorage` `gradcon-ai-chat`, 30 turns).
6. **The AI Engine mirrors the rest of the system** (`loadMirror` /
   `renderMirror`, Home → "What the system holds"): the Quotes projects
   (local mirrors, then the cloud index + stamps + the summaries function for
   the rest) and the Estimates takeoffs (local + cloud index), read-only,
   refreshed on demand and kept 5 min; a takeoff job's "Quotes project" select
   (`job.projectId` / `projectName`) names the job after the project and rides
   on the hand-off into `PROJECT.aiImport`.
7. **Quality checks** (`src/lib/qualityChecks.js`, pure, verify-covered;
   shipped to the browser as `dist/assets/gradcon-qa.js` = `window.GradconQA`
   by `vite.qa.config.js`, asserted by the assembler, fetched on demand like
   the 3D bundle): `runQualityChecks(quote, liveRates, {today, benchmarks})`
   is the DETERMINISTIC layer — unpriced subcontract quote rows (high), steel
   kg/m³ and formwork m²/m³ outside their bands, concrete against the recorded
   measures, duplicated / empty elements, crew days against the handover
   bands, rates past validity (read off the LIVE rates — a pinned copy never
   gains a date), pinned-rate drift with its $ impact, $/m² against the
   median of the submitted projects (`benchmarksFrom`), project fields,
   excluded scope money, the handover's own issues — every finding `{id,
   check, severity, itemId, element, message, evidence, fix}`. The AI Engine's
   Quality checks tab picks any project (Completed Estimating & quoting
   first), reads its row and the live rates from the cloud, benchmarks against
   the mirror's other summaries, stores the run as a `kind: "qa"` job with
   `acks` (ticked = reviewed, with when) and asks `api/ai-engine.js` action
   `qa` (`qaPrompt` → `callText`, plain prose) to explain the OPEN findings.
   Nothing on the project is written. The automatic run on Completed
   Estimating is still to come. **Takeoff mode's documents are both
   optional** (Grady, 11 Oct 2026: "i dont need the specification becoming a
   problem"): a takeoff alone runs; with no drawing reading
   `compareTakeoffToDocuments` compares nothing to the drawings and flags
   nothing as missing from them, with no specification it runs no spec
   check, and the takeoff's own completeness / sanity warnings are always
   listed as `takeoff-warning` findings (`summary.documents` says what was
   used).
8. **A cut-off reply is salvaged** (`salvageArrays` in `_providers.js`): every
   element / standard / requirement that closed before the output limit is
   kept and returned with `partial: {reason, kept, advice}`, which the job page
   shows as a banner; the prompts ask for compact JSON (no null keys, short
   evidence) so a full set fits (10 Oct 2026: a 6.7 MB preliminary set lost the
   whole run).
9. **Google mail** (`api/_google.js` — the ONE place Google credentials are
   handled; `api/google-auth.js` for status / start / callback / disconnect;
   `api/gmail.js` for list / read / attachment): Grady, 10 Oct 2026,
   "projects@gradcon.com.au and i want it read everything". OAuth client in
   `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` (redirect URI
   `https://<host>/api/google-auth`, consent screen Internal to the Workspace,
   scope `gmail.readonly` only); only `allowedMailbox` (default
   projects@gradcon.com.au) may connect — any other account is revoked and
   refused. The refresh token lives in estimator_kv row `gradcon-google-mail`
   encrypted AES-256-GCM under `GOOGLE_TOKEN_SECRET` (default: the client
   secret), so the public anon key cannot use it; the OAuth state is an HMAC
   of the time, valid 10 minutes. `parseMessage` is the ONE reading of a Gmail
   message. Settings → Google mail connects / disconnects; the AI Engine's
   Mail tab searches and reads the mailbox and turns a PDF attachment into a
   takeoff or specification job (`api/gmail.js` copies it into the bucket
   under `ai-engine/mail/<messageId>/`); the chat's context gains `mail` (the
   newest 25 of 14 days, headers and snippets) through `mailForContext`, and a
   `mail` action opens that message in the Mail tab
   (`gradcon-ai-open-mail`). Read-only everywhere: nothing is sent, replied
   to or deleted.
10. **Automatic quantities** (`src/lib/aiQuantities.js`, pure, in the
   `gradcon-qa.js` bundle; Grady, 11 Oct 2026: "can we not have an estimator
   that can actually give the quantities automatically?"):
   `elementQuantities(el, calc)` turns a reviewed drawing element's geometry
   and bars into indicative concrete m³, steel kg (d²/162, `MESH_KG_M2`),
   formed m² and excavation m³ per calculator family — DETERMINISTIC, never
   a figure the model wrote; an element with no formula gives zeros and a
   note. The review table shows the three figures per row (`qtyCells` /
   `refreshQtyCells`, live on every edit) and `proposalTotals` under it,
   labelled geometry only. On export Estimates computes the exact lines and
   writes `quantities: {totals, perElement}` (concrete m³ of its Concrete
   lines, `steelKg`, `formworkTotals().m2`) into `gradcon-ai-handoff-result`,
   which the job's export banner shows as "Estimates computed".
11. **Geotech and contract readers** (job kinds `geotech` and `contract`,
   `geotechPrompt` / `contractPrompt` in `api/ai-engine.js`, `geotechReviewFrom`
   / `contractReviewFrom` and their renderers in the page): the geotech
   report's site conditions, constraints, implied allowances and missing
   items; the contract's responsibility matrix, obligations with money or
   risk, exclusions, suggested qualifications and risks — every item with
   page and quote, ticked for review. A takeoff job may pick a geotech job
   (`geoJobId`); `specProfileFor` folds its ticked items in as `profile.site`
   for the drawing reading. The drawing reading also returns `details`
   (plan callouts matched to the sheet that draws them, missing ones flagged)
   and `scales` (each sheet's stated scale against a measured dimension
   string), both model-read and shown under the elements.
12. **Roadmap tab** (`ROADMAP` in `ai-engine.html`): Grady's 10 Oct 2026
   specification as capability-group tabs, each item Live (with a link to
   where it runs) / Partial / Planned — the ONE place the plan is stated in
   the product; update an item's status in that array when it ships, never
   claim more.
`test-ai-engine.mjs` proves the tile, both job kinds with a mocked server,
the review edits, the export into AI drafts with the field mapping and the
profile, the chat on both accounts and the provider switch.

## Scope finder (Estimates): the scope checklist read from the documents

Boma, 19 Nov 2026: "i want extra accuracy and would like to build in a scope
finder and analyser and place it in the estimates section. so i can upload
project drawing and emails chats etc and it should hightlight all the scope
items and their specifications where applicable. it should live behind a
button i can press and possibly tick a checklist. it should list all the
salient and obvious scope items required and if possible flag something that
could possibly be missing or overlooked". Rules:

1. **It lives behind the Estimates header's "🔎 Scope finder" button**
   (`#scopeBtn`, `scope-button`; panel `#scopeFinder`, `scope-finder`) and is
   about the OPEN takeoff. The button counts that takeoff's checklist
   ("🔎 Scope 2/7 · 1 to check", `data-state` none / open / attention /
   complete; `scopeBtnRefresh`, called from `renderTakeoffsBar` too, reads
   this browser's copy only).
2. **Its document is its OWN row, never the takeoff.** `gradcon-scope::<takeoffId>`
   in `estimator_kv` with a localStorage mirror under the same key
   (`scopeDocKey`; `{files, notes, result, runs, custom, review, removed,
   updatedAt, updatedBy}` — `portal/estimates-scope.js`, the third pure module
   inlined by the assembler, asserted, and run in Node by `verify.mjs`).
   Nothing of it is in `estimateStateSnapshot`, it never calls
   `saveEstimateState` / `pushTakeoffToCloud`, and a tick cannot touch the
   takeoff's sync rules. Its cloud write is read → `mergeScopeDocs` → write
   (ticks by time per item, lists by id less the `removed` tombstones, both
   devices' readings unioned); a cloud read that FAILS is never "no row" (the
   local copy stands and the next change tries again). **The ONE thing that
   changes the takeoff is the estimator's own "+ Add to takeoff" click**
   (`scopeAddElement` → `addInstance(type)`, the element named after the
   item); `verify.mjs` pins that the block calls `addInstance` exactly once.
3. **Sources** (left column): PDFs and images are uploaded to the bucket
   under `scope-finder/<takeoffId>/…` (`scopeUpload`; PDF ≤ 32 MB, image ≤
   5 MB — `scopeFileClass` names what is refused and what to do: .msg, Word /
   Excel, CAD); .eml / .txt / .html files and pasted emails, chats and notes
   are TEXT (`scopeTextFromFile`), each kept as a named note; "From the
   projects@ mailbox" searches (`/api/gmail` list, prefilled with the
   project's street) and adds the ticked emails' text (`read`) — read-only,
   nothing else. `scopeRunText` sends every text under a header naming it
   ("=== EMAIL — <subject> — from … ===") so the reader can cite it.
   **Over-long text is REFUSED, never cut** (`SCOPE_TEXT_MAX_CHARS` 150,000 =
   the server's `SCOPE_MAX_TEXT_CHARS`; verify pins the mirror).
4. **The read** (`api/ai-engine.js` action **`scope`**, rules in
   `src/lib/scopeFinder.js`): files optional (text alone runs through
   `callText`; with files `callDocuments`, where a `kind: "image"` document
   is an image block — `api/_providers.js`), `scopeRequestError` (nothing to
   read / over 12 files / not an https PDF or image / over-long text → 400),
   no provider → 503, a cut-off reply salvaged (`SCOPE_RESULT_KEYS`) with
   `partial`. `scopePrompt` holds three rules: a specification is ONLY what
   is written (never a typical value) and every item carries document, page
   and quote or is "implied" with what implies it; a scope asked for in an
   email or message counts as a drawing does; **a gap is a QUESTION**,
   labelled `documents` (a conflict, a referenced detail / schedule not in
   the set, an element with no size or grade, unclear responsibility) or
   `practice` (work that normally accompanies a listed item and no document
   mentions). `parseScopeResult` → `{items, gaps, exclusions, questions,
   documents, unreadable}`: categories from `SCOPE_CATEGORIES` (else
   "other"; the page's `SCOPE_CATS` is a verify-checked mirror), `type` only
   from the Estimates `LIBRARY` ids the page sent, strings capped, the same
   item twice merged, gaps deduped and sorted high first, and **ids that are
   STABLE across runs** (`scopeId` — a hash of category and title), so a tick
   survives the next read.
5. **A read ADDS to the checklist** (`mergeScopeResult`): a known item keeps
   its place and its tick and gains new specifications / a source; the run
   button reads only the sources not read yet ("🔎 Read the N new"), "Read
   everything again" sends the lot; files go twelve at a time, the text with
   the first set.
6. **The checklist** (right column): tiles (allowed for, possibly missing,
   in the documents and not on the takeoff, by others), filters and a search,
   the items grouped by category — each a tick ("allowed for"), an N/A, a
   note, its specification chips, quantity only where a document states one,
   "implied by …", "by others" / "responsibility unclear", and the source
   line; then **Possibly missing or overlooked** (severity, basis, "→ Add to
   the checklist"), the takeoff's elements no scope item accounts for,
   exclusions as stated, the questions to send (Copy), what was read and what
   could not be; an item can be typed by hand; **Export checklist (CSV)**
   (`scopeCsvRows`). `scopeProgress` counts a tick or an N/A as settled and
   never counts a by-others item.
7. **Against the takeoff** (`scopeCompareToTakeoff`, deterministic — never
   the model's opinion): an item with an element type is "on" (the takeoff's
   elements of that type, or one whose name carries most of the item's words)
   or "off" — in the documents and not taken off — with the Add button; an
   item with no element (a membrane, a test) is not compared; by-others is
   never "off".
8. A server reply that is not JSON reads as what it is ("hosting switched
   off by Vercel (402 …)"), never as "not configured".
9. **A long set is read IN PARTS, never cut off** (Boma, 20 Nov 2026, pasting
   the panel's own words after a five-file read: "The reply was cut off at the
   model's output limit — 45 items were kept … Run again with fewer documents
   at a time" — everything after the 45th item was lost, the whole "possibly
   missing" list included, because that list comes last in a reply). One reply
   is 16,000 output tokens (the function's 300 s limit bounds it, and the
   model's thinking is spent from the same allowance), so the READ is split,
   not the reply lengthened: `scopePrompt` asks for at most
   `SCOPE_ITEMS_PER_REPLY` = 30 compact items (no confidence figure; `basis` /
   `party` / `type` left out at their defaults; quotes under 100 characters),
   `"more": true` while scope remains — with NO gaps, exclusions or questions,
   which belong to the last part and answer for the WHOLE set — and takes
   `already` (`scopeAlreadyList`: the titles earlier parts listed, deduped,
   capped `SCOPE_MAX_ALREADY` = 400) under "ALREADY LISTED … Do NOT repeat
   them". `parseScopeResult` returns `more`; a continuation with nothing new
   (`items: []`, `more: false`) is an answer, a reply with nothing and no flag
   is still null. The server passes `body.already` to the prompt, returns
   `more`, turns a cut-off part into `{…salvaged, more: true}` (its complete
   items are kept and the rest asked for) and sends the documents with
   `cacheDocuments: true` (`callDocuments` puts `cache_control` on the last
   document block, so parts 2+ re-read the set at the cached rate). The page's
   `scopeRun(all, resume)` loops per set of twelve files: merge, save, send the
   checklist's titles (`scopeAlreadyTitles`) as `already`, up to
   `SCOPE_MAX_PARTS` = 8, the busy line reading "part N (M items so far; a
   long set is read in parts)"; a part that adds nothing ends the read. A run
   is recorded with `parts` and `partial` (set only when the list could not be
   finished). **`scopeLastReadPartial(doc)`** — the newest run is partial, as
   every read cut off before this rule is — shows `scope-partial-note` and
   **🔎 Finish the read** (`scope-run-finish` → `scopeRun(true, true)`: every
   source again with the checklist's own titles as already listed, so only
   what is missing and the gaps come back; ticks are kept). The estimator is
   never told to run again with fewer documents (`verify.mjs` pins the phrase
   out).
10. **The project's OWN emails and Drive folder are looked for on every open,
   and scanned on one button** (Boma, 20 Nov 2026: "the scope finder should
   also automatically scan email box for that project and also the project
   folder in drive. it should have a checkbox to select scopes from emails
   only or drive only or both and clearly itemsie the found scope mentions
   and directions on where and how to find the requested scope document
   references"). `scopeOpen` ends with `scopeDiscover(false)`: the mailbox is
   LISTED for the project's street as an exact phrase (`scopeMailQuery` —
   "12 Beach Road", max 25) and the project's Drive folder is matched by name
   (`/api/drive` `match`; several candidates → a select, `scope-folder-pick`;
   the choice is kept on `doc.drive`) and listed with one level of subfolders;
   the result is `doc.found = {at, mail, mailQ, drive: {folder, files,
   subfolders}, errors}` (kept on the scope row, the newer look winning a
   merge). The block "This project's own sources — found automatically"
   (`scope-auto`) lists both with a tick each: every email is ticked, and of
   the Drive files the drawings, reports and specifications
   (`scopeDriveClass` / `scopeDriveAutoPick`, newest first, at most
   `SCOPE_DRIVE_AUTO_MAX` = 12; a photo is not ticked, a spreadsheet or CAD
   file cannot be — `scopeDriveReadable`). **🔎 Scan N emails + M Drive files**
   (`scope-scan`) reads each ticked email in full (`/api/gmail` `read` → a
   text note carrying `mailId`), copies each ticked Drive file into the
   portal's own bucket (`/api/drive` `copy`, target `preview` → a file source
   carrying `driveId`) and runs ONE ordinary read over what is new. Everything
   is READ-ONLY — match, list, read, copy, search; nothing is sent, labelled
   or written to Drive, and the scan never touches the takeoff (`verify.mjs`
   pins the action set). **The two source ticks** (`scope-src-mail` /
   `scope-src-drive`, mirrored above the checklist as `scope-via-mail` /
   `scope-via-drive`; `doc.auto`, never neither) decide what is looked for AND
   filter the checklist: `scopeViaAllows(it, auto)` keeps an item when one of
   its mentions is of a ticked kind (an item both mention stays under either;
   one typed by hand is never filtered away). **Every mention is itemised**:
   the reader marks each item `via` "email" | "document" and lists up to two
   other places in `also`; `parseScopeResult` builds `item.mentions[]`
   (`{doc, page, quote, via}`, the same place once; `viaOf` reads a source
   headed as an email as one), a later read ADDS mentions
   (`unionMentions`), the item row prints each (`scope-mentions`), and the
   "By source" view (`scope-view-source` → `scope-by-source`,
   `scopeMentionsBySource`) lists under each email and each document what it
   asks for, emails first, the words quoted. **Documents the scope refers to**
   (`scope-refs`): the reader returns `references[]` (`{ref, what, kind, doc,
   page, quote, via, found}` — a sheet, detail, schedule, report or
   specification another source points at; with the last part of a long read,
   for the whole set), the parser merges the same reference cited twice
   (`cited[]`, ids stable — `rf_…`), and **`scopeLocateReference(ref, doc)`
   is the ONE answer to where it is and how to get it** — deterministic,
   never the model's: `read` (the reader found it in the set, or a source's
   name carries the sheet number), `drive` (a file in the project's folder —
   its path, a link, **+ Add it and read it** `scope-ref-add` copying and
   reading that one file), `mail` (attached to a project email — which one,
   from whom, when, a link to it, "download the attachment…") or `missing`
   ("Not found in the Drive folder … or N project emails", who to ask — the
   sender of the email that cites it, else whoever issued the citing
   document — and **🔎 Search Drive and the mailbox for "L-03"**
   `scope-ref-search`, listing what turns up with links). `scopeRefKeys`
   reads a sheet number in any spelling (S-05 / S05 / S 5), never inside
   another number; with nothing scanned it says so, never "not found". The
   CSV export carries the mentions and the references.
`verify.mjs` covers the prompt's rules, the parser, the request refusals, the
server's 400 / 503, the image blocks, the pure module (merge of results and of
documents, the comparison, progress, file classes, the run text), the mirrors,
the wiring and the read in parts (prompt, parser, server, page loop, the
button); `test-scope-finder.mjs` proves the whole flow on a mocked server,
storage and mailbox, a two-part read with the first part cut off, and Finish
the read (32 checks); `verify.mjs` also covers the
scan (mentions, the source filter, by-source groups, the four reference
states, the merges, the read-only action set) and `test-scope-scan.mjs`
proves the look on open, the ticks, the scan, the filter, the by-source view,
the references and a reload (22 checks).

## Compile assumptions (Estimates → the Quotes Assumptions list)

Boma, 21 Nov 2026: "in estimates, i want to include a button that compiles
assumptions, exclusions and what was measure so we can push to the
assumptions section of the quotes. what was measured should derive from the
actual take off". Rules:

1. **`portal/estimates-basis.js` is the ONE compiler** (the fourth pure
   module inlined by the assembler, asserted, run in Node by `verify.mjs`).
   `compileBasis({project, elements, scope})` → `{lines, notes}`; a line is
   `{id, kind: "measured" | "assumption" | "exclusion", text, plain, sure,
   elementId?}`. **Nothing is composed and no figure is invented** — every
   line is a reading of something the takeoff holds:
   - **What was measured**: "Measured from: drawings …; specification …" (the
     standards profile's revisions), ONE line per element summed from ITS OWN
     register lines (`elementMeasure`: concrete by grade, steel — every
     Reinforcement line plus a Connections / Joints line that weighs —, mesh
     m², formwork m² / lm, excavation / spoil / backfill, base / blinding,
     vapour barrier, any other group by material) with its published geometry
     (`elementGeometry`: no., lm, m²), and a totals line. **Quantities are
     NET** (`qty`; a manual override IS the figure; the kg comes back off the
     waste) — the waste and laps the price carries are stated once, as an
     assumption. An element with nothing measured is not listed; the panel
     says so (`notes`), as it says which elements are not marked reviewed.
   - **Assumptions**: net quantities + the waste / lap allowances; spoil
     bulking; a concrete grade / cover still on the DEFAULT
     (`fieldProvenance === "default"`, grouped by value, elements named);
     reinforcement by rate (kg/m³) or by area in place of a schedule; a
     concrete volume override; every manual override with its reason; every
     "Scoped allowance" line.
   - **Exclusions**: excavation switched off on an element that digs
     (`excOn === false`), a retaining wall's stem or base left out, a pad
     footing assembly item decided Excluded (N/A is not an exclusion), and —
     from the Scope finder's document for the same takeoff — the exclusions
     the documents state and the items "by others". **Inferred lines** (a
     ground element with concrete and no excavation, concrete with no steel,
     concrete with no formwork — "none measured on the takeoff") carry
     `sure: false` and START UNTICKED: a line read from a switch or a figure
     starts ticked, one read from an absence never.
   `id` is a hash of the kind and the rule (and the element / value), so a
   tick or a rewording survives the next compile; `plain` is the line with no
   quantity (the "State the measured quantities" tick; the totals line drops
   out).
2. **The estimator's ticks, wording and own lines are their OWN row** —
   `gradcon-basis::<takeoffId>` in `estimator_kv` with a localStorage mirror
   (`{showQty, edits: {id: {on, text, base, at}}, custom: [{id, kind, text}],
   removed, pushed}`; `basisLines` lays them over the compile, `basisEditPatch`
   / `basisAddCustom` / `basisRemoveCustom` are the writes, `mergeBasisDocs`
   the cloud merge — read → merge → write, a failed read is never "no row").
   Never inside the takeoff snapshot: the block calls no `saveEstimateState`,
   `pushTakeoffToCloud`, `addInstance` or `computeAllAndRefresh` (verify pins
   it). A reworded line whose takeoff wording later moves reads "reworded —
   the takeoff changed since" with "use the takeoff's wording".
3. **The panel** (`estimates-app.html`, block "COMPILE ASSUMPTIONS"): header
   button **📋 Assumptions** (`basis-button`) → `basis-panel`: the notes, the
   quantities tick (`basis-show-qty`), three sections (`basis-section`), each
   line a tick + an editable textarea (`basis-line`, `data-kind` / `data-on` /
   `data-sure`) with its chips (inferred, Scope finder, typed, reworded),
   "+ Add …" per section (`basis-add-<kind>`), **Copy ticked**, the counts and
   **➜ Push N lines to Quotes assumptions** (`basis-push`). `basisInput()`
   builds the compiler's input from `INSTANCES` AS THEY STAND (results, or a
   compute when absent). A reworded line is saved WITHOUT repainting
   (`basisTextChanged`) — the change event fires on blur, and a repaint there
   would replace the button being clicked.
4. **The push is ONE hand-off; Quotes asks WHERE, writes through the open
   editor, and only adds and updates** (`src/lib/estimateBasis.js`, pure):
   `localStorage["gradcon-estimate-basis"]` = `{takeoffId, estimateSessionId,
   projectName, at, by, lines: [{id, kind, text}]}` (the TICKED lines) +
   `gradcon:open-app` quotes. Three rules, each from the first push on a real
   project (57 Back Beach Road, 21 Nov 2026 — "29 added" was shown and Boma
   could not find a line: "i pushed and they dont exist. always ask what
   package to send it to and dont delete already existing ones"):
   - **The write is the OPEN EDITOR's own.** The first build patched the row
     from the App level (`patchQuoteFields`) while `ProjectEditor`, restored on
     the same load of the Quotes frame, already held the project — its next
     save put its older copy back and all 29 lines were gone within the minute
     (the live row was read afterwards: none left anywhere, every assumption
     there was typed by hand — nothing was removed by hand). Now `App.jsx`
     (`receiveBasis`, on mount and on the storage event) ONLY finds the
     project — `matchBasisProject`: the takeoff's own published project
     (`importMeta.estimateSessionId`), else the ONE project of that name (as it
     reads now or as first typed, `nameSource`); none or several →
     `BasisPushNotice` stage `choose` (`basis-push-choose` / `-select` /
     `-add`), never a guess — sets `basisPush = {stage: "apply", payload,
     projectId}` and opens it. `ProjectEditor` (`applyBasis`) applies it
     through its own `setQuote` once the row has loaded (`basisReady`), so the
     lines are in the state the editor saves. **Never patch a quote row for a
     project the editor may have open** (`verify.mjs` pins that the App level
     calls no `patchQuoteFields` / `writeQuote` for a push).
   - **A project with packages is ALWAYS asked where the lines go**
     (`basisNeedsDestination`; stage `where`, `basis-push-where`): a radio per
     package and "Whole project — the project-wide assumptions"
     (`basisDestinations`: each with how many are there now; `basis-push-dest`,
     `data-dest`), nothing preselected on a first push, the destination of the
     last push from that takeoff suggested afterwards (`basisLastDestination`)
     — it still asks —, **Add N lines here** (`basis-push-apply`, disabled
     until one is picked) and Discard. Nothing is written while it is being
     asked and the hand-off waits in localStorage. A plain project has the one
     list and is not asked. `applyBasisToQuote(quote, payload, packageId)` is
     the ONE write — `{assumptions}` for the project-wide list
     (`BASIS_PROJECT_WIDE`), `{packages}` with that one package's
     `assumptions` otherwise; a package that is not on the quote is never
     written. The destination is then UNFOLDED and its Assumptions list
     scrolled into view (`openPkg` / `setProjGeoOpen` + `ProjectGeometryPanel`
     `openToken`, a one-shot), and `basis-push-note` says where: "the package
     MAIN BUILDING — its Assumptions list … is open below".
   - **A push never deletes.** `mergeBasisAssumptions(existing, payload)` →
     `{assumptions, added, updated, kept, unchanged, left, total}`: every entry
     already in the list keeps its PLACE; a line pushed before and sent again
     takes the new wording unless it was RETYPED in Quotes (`text !==
     pushedText` — it stands, `kept`); a line pushed before and not sent this
     time stays (`left`) — it is removed in Quotes by hand, like any
     assumption; a line the list has never held goes on the END, after
     everything there; an assumption typed in Quotes is never touched;
     accepted tender wording is kept (the existing "original changed since"
     flag says when to redo it). A push to another destination only adds
     there. Entries are `{id: "est:<line id>", text, source: "estimates",
     kind, pushedText, takeoffId, pushedAt}`, the text prefixed "Measured: " /
     "Excluded: " (`basisEntryText`; the tender reads one flat list); the
     Assumptions list marks each "from Estimates · measured / assumption /
     exclusion" (`assumption-from-estimates`). From there the lines flow to
     the quote report and both Tender Notes like any assumption (a package's
     prefixed with its name).
`verify.mjs` runs the compiler on a five-element takeoff (every line's
wording, net steel, the override, the unticked inferred lines, stable ids),
the document (edit, stale, quantities off, merge), the payload, the Quotes
merge (first push, same push twice, reworded / unticked-and-left / retyped /
tender wording, an empty push removing nothing, places kept), the
destinations (a package, the project-wide list, the suggestion, an unknown
package), the project match and the wiring (no App-level row write, the
editor's apply, the ask). `test-basis.mjs` proves the panel on a real takeoff,
the push to a plain project, the notice, the stored assumptions and the
list's chips, a second push after a retype in Quotes, the takeoff left
untouched, a reload of Estimates and the project picker (35 checks);
`test-basis-packages.mjs` boots Quotes ALREADY on the project (the case that
lost the lines) and proves the ask, nothing written until picked, the lines
after the package's own assumption, the unfolded list, the lines still there
eight seconds on, a second push asking again with the suggestion, an unticked
line left in place, the project-wide destination, a plain project not asked
and Discard (23 checks).

## Version history for the chat (what changed, who changed it)

Grady, 11 Oct 2026: "I want this chat to not have this limitation … i want to
monitor what Grady will input so we can collect data for future projects.
check for 145 Harrisons road and see changes". The copies already existed —
every Save, autosave and restore keeps a full immutable version
(`quote-versions/<projectId>/` from `lib/quoteVersions.js`,
`estimate-versions/<takeoffId>/` from Estimates' `keepEstimateVersion`) — what
was missing was a reader. Rules:

1. **`src/lib/quoteDiff.js` is the ONE diff** (pure, verify-covered):
   `diffQuotes(before, after, liveRates)` → project fields (status, client,
   scope, on-costs, planner, assumptions, rates pin, handover, the two report
   blobs as "edited"), elements added / removed / changed — on a changed
   element every `qtys` key, `rateOverrides` amount, crew cell (by task and
   resource NAME, keyed by `key`), additional row, label / scope / steel mode
   and the drawing count — with the element's direct cost before and after
   (`computeElementCost`, priced through `effectiveRates(after, liveRates)`
   so a pinned project reads off its pin) and the $ each band moved. An
   element added ABOVE the others is not "every other element moved": order
   is compared among the elements both copies hold. `handoverDrift(quote)`
   lays the handover's prefilled cells / rows / tonnages against what the
   sheet holds now — kept, changed (to what) or cleared — the record future
   bands are tuned from. `diffTakeoffs` does the same per instance for
   Estimates (`data` fields, label, type, review stamp, tags; `_`-flags and
   `results` ignored). `historyFromVersions(docs, kind, liveRates)` walks
   consecutive copies oldest → newest, counting unchanged steps;
   `describeDiff` renders the one-liners the chat is given.
2. **`api/_versions.js` are the chat's history tools** (read-only;
   `deps.cloud` = `{list, getJson, kvGet}` is the test seam): `list_versions`
   (both apps' file-name schemes through `parseVersionName`, `savedBy` read
   from the newest documents, the live row's `updated_at`), `compare_versions`
   (`from` / `to` = "live", "latest", "oldest", an index with 1 = newest, a
   date-time prefix, a path; defaults = the newest version → live; the quote
   diff is priced on the live `gradcon-rates` row), `project_history` (the
   newest N versions then the live row, with who saved each) and
   `handover_changes` (the drift off the live row). `api/ai-chat.js` offers
   them on EVERY call beside the mail tools (`HISTORY_TOOL_NAMES` routes the
   call) and `chatSystem` tells the model to CALL them rather than say it
   cannot see earlier values or who changed what. The anon key reads the
   bucket as any browser does; nothing is written. Older versions carry
   inline drawings (7 MB each on 145 Harrisons Rd), so a history walk is
   bounded (default 12, max 20, six fetches in flight; `api/ai-chat.js` runs up to 120 s). A model that ends a tool round with no prose is asked once more, tools withheld, for the written answer (`callChatWithTools`, `stopReason` in the reply).
3. **Every new version is stamped `savedBy`** — `signedInUser()` in
   `quoteVersions.js` and `portalSignedInUser()` in Estimates read the
   portal session (`gradcon-portal-session.currentUser`, shared localStorage
   under the blob: iframe) and `buildQuoteFile` / `keepEstimateVersion` write
   it (`null` outside the portal). Versions saved before 11 Oct 2026 carry
   none — the chat says "not recorded", never invents a person.
`test-saved-by.mjs` proves both apps stamp the account; `verify.mjs` covers
the diff, the drift, the takeoff diff, the history, every tool on a mock
cloud and the tool loop through `runChat`.

## Quick Quote — cost per m² (its own tab)

Boma for Grady, 6 Dec 2026: "i want to add a cost per sqm tab … rather than run a
full estimate, Grady can just at the field input area or other options and tick
some boxes to include some elements and a best educated calculation is done
considering rates and elements in the main app"; "i dont want lengths of elements
entered, it should just ask what elements are part of the slab … and it will give
the rate per sqm with the graded confidence levels"; "i want it as simple as
possible"; "cards under 20sqm are one of the main reasons why the easy quote was
conceived"; "show both side by side" (the figure at the typed area AND a fixed
rate card); "a seperate tab and conspicious … we should later use it to create an
app for him to use. but that will be stage two"; "visually appealling with no too
much noise and all that would have caused noise should be rolled up in buttons".
Rules:

1. **`src/lib/easyQuote.js` is pure, verify-covered and self-contained** (stage
   two is a standalone app built on this same module — keep React, the DOM and
   the network out of it). **No quantity, ratio or price in it comes from
   memory**: every figure is a reading of Gradcon's own past TAKEOFFS, today's
   RATES and Gradcon's own past QUOTES; with nothing to read it answers
   `ok: false` with why, never a made-up figure.
2. **The question is three inputs**: the slab kind (`EASY_GROUPS` — "Ground
   slab" = raft / slab on ground / basement / waffle pooled, because what tells
   them apart IS the ticks; "Suspended slab"), the AREA, and for a ground slab
   the yes / no ticks (`EASY_TICKS`: edge beams, internal beams (strips), edge
   thickening). Never a length.
3. **Quantities come from similar past slabs.** `slabFact(inst, takeoffName)`
   reduces one takeoff slab to `{group, area, ticks, per: {concM3, blindM3,
   barKg, meshM2, trenchLm, edgeLm, formM2, membraneM2, excM3, spoilM3}, grade,
   mesh, trench}` — the register's FINAL quantities per m² (waste and laps in);
   base course, backfill, insulation and counted items are not in it; a precast
   panel is not a slab. `slabFacts(takeoffs)` counts a copied takeoff's slab
   once. `matchSlabs(facts, {group, area, ticks})` = the same parts ticked AND
   similar size — within 2.5× either way (5 needed), else 5× (4), else every
   slab with those parts; with fewer than 3 slabs carrying exactly those parts
   the thickening tick is let go, then the beams (`relaxed`: "thickening" /
   "parts" — said in the reason, and the grade is Low). **Slabs under 20 m² are
   IN** — they are the point; size-similar matching is what stops them
   distorting a large slab's rate. `recipeFrom(matches, p)` = each measure's
   percentile (0.5 = the typical slab) and the grade / mesh / trench product
   most of them used.
4. **It is priced through the real costing.** `easyElement(input, recipe)`
   lays recipe × area on the catalog's own rows as a real element
   (`newElementItem` of `raft_foundation` when a beam is ticked, else
   `slab_on_ground`; `suspended_slab`): the concrete grade row, "Blinding
   concrete", PROCESSED BAR N12 metres (bar kg ÷ the catalog's kg/m), SQUARE
   MESH m², TRENCH MESH metres (marked `qtyBasis "m"`), FORMWORK "Edgeform" /
   "Edgeform >400mm deep" (suspended: "Edgeform (suspended)" / "Conventional"),
   "Vapour barrier", OTHER ALLOWANCES "Excavation" and "Soil removal" (typed).
   `priceElement(item, rates, marginPct, labour)` → `computeElementCost` (so
   minimum cartage, the Holcim fees and whole sheets / lengths are billed at
   THAT size) and `computeElementSell` at the one margin (no overheads or
   contingency).
5. **Labour & plant is what similar past slabs were actually priced with** —
   NOT the live crew prefill. On the live quotes that day the handover plan
   matched Grady's labour overall (median 1.08×) but was two to three times
   his figure on slabs under 20 m² (he cuts the crew days by hand).
   `pricedSlabs(quotes, liveRates)` = every past quote's slab element with an
   area, full scope only, a copy once: `{group, m2, m3, total, perM2, labour}`
   (`total` at the rates the quote was priced with; `labour` = its crew sheet
   at TODAY's crew rates). `labourFit(priced, group)` FITS the size trend from
   those slabs (slope of ln labour on ln m³, clamped 0–1, null under
   `LABOUR_FIT_MIN` = 6 — about 0.4–0.5 on the live data; never an assumed
   exponent) and `labourFor(priced, group, m3)` = the slabs of similar concrete
   volume (2.5×, else 5×, else all; 3 needed), each one's labour moved to this
   volume along the trend (no trend: taken as it is), then the typical one.
   The driver is the slab's CONCRETE, so the ticks reach the labour through the
   recipe. The figure rides on ONE custom row (`EASY_LABOUR_ROW`), the crew
   sheet left empty. With fewer than 3 priced slabs the crew prefill plans it
   (`liveHandover`), the reason says "automatic crew plan" and the grade is Low.
6. **The grade is High / Medium / Low with its reason in words**
   (`gradeEasy`, `EASY_GRADE_RULES`): High = 8+ similar past slabs, 5+ priced
   slabs of this size (`historyNear`: 2.5×, else 5×) and the direct cost per m²
   within 15% of their median; Medium = 4+, 3+ and within 35%; Low = anything
   else (few slabs, a tick let go, labour from the crew plan, or the figure and
   the history disagree). The reason states the counts and the deviation. Past
   prices mix slabs with and without beams (quotes do not record the ticks) —
   the grade panel says so. The likely range is the recipe and the labour at
   their 25th and 75th percentiles.
7. **Both answers, side by side** (`easyQuote(input, ctx)` → `{at, card}`):
   `easyQuoteAt` at the typed area, and the SAME question at
   `EASY_CARD_SIZES` = 5, 10, 20, 50 m² — the fixed rate card, each row with
   its own grade, the row nearest the typed area marked. A fixed rate is only
   right near its own size, and the card's note says so.
8. **The tab** (`EasyQuoteView.jsx`, `easy-*` test ids): Quotes view `easy` —
   its own ringed tab beside the Dashboard (`quotes-tab-easy`), a ringed
   **Cost per m²** button in the portal's top navigation (`data-menu="easy"`,
   `.menu-loud`, `MENU_ROUTES.easy`) and portal tile 09
   (`data-initial-view="easy"`; `takeInitialView` accepts it). One row of
   inputs (kind pills, area, tick chips, margin — blank = the Settings
   default), then two cards: **At your area** (the sell rate per m² large, the
   likely range, total sell, direct cost small, the grade chip and reason, and
   two small pies — direct cost = materials / labour & plant; sell = direct
   cost / margin — through `MarginPie`'s exported `Pie`) and the **Rate card**
   (size, rate with a bar, total, grade). "ex GST | + GST" re-states every $.
   **Everything else is folded behind four buttons**, one panel at a time,
   all closed on open: What's in a m² (`recipeRows`, and where the labour came
   from), Similar past slabs (the list it used), How the confidence is graded,
   Not included. The screen draws the library and prices nothing itself
   (`verify.mjs` pins it).
9. **The READINGS are read-only.** `lib/easyQuoteData.js` `loadEasyData(projects, liveRates)`
   reads every live takeoff (`readAllTakeoffs` in `estimatesRead.js` — the
   index, then the rows four at a time, cloud then this browser; never one
   select of them all) and the drawing-free quote summaries
   (`readQuoteSummariesDetailed`). Working a figure out writes nothing: no
   takeoff, quote or rate is touched (`verify.mjs` pins the absence of every
   writer in the two library files). Refresh reads again. Only the three
   buttons of rule 12 write, each on a press.
10. **It is called Quick Quote** (Boma, 6 Dec 2026: "change the name too to
    Quick Quote") on the Quotes tab, the screen's heading, the portal's top
    navigation and tile 09; the keys stay `easy` (view, menu key, test ids,
    `lib/easyQuote.js`). **It is priced on standard products** (same day:
    "concrete should be N32 and steel should be N16"): `EASY_GRADE` = 32 and
    `EASY_BAR` = "N16" — the past slabs give the QUANTITIES (m³, kg), whatever
    grade or bar they used; `recipeFrom` answers `grade: 32, bar: "N16"`,
    `easyElement` lays the concrete on "32 mpa" and the bar kg on PROCESSED
    BAR "N16" by that row's kg/m. Mesh and trench mesh are still the product
    most similar slabs used. **The area is m² of slab, never m³** (same day,
    208 typed as an area and read as 208 m³ of concrete): the box is labelled
    "Slab area (m², not m³)" and the card states the concrete that area allows
    for (`easy-concrete`: "allows for 4.5 m³ of N32 concrete · 150 mm average
    over 30 m²").
11. **The three confidence levels are on the card** (same day: "show the
    different confidence levels"): `GradeLevels` (`easy-levels`, three
    `easy-level[data-level][data-on]` cells — High, Medium, Low, each with
    what it takes from `EASY_GRADE_RULES`, the one this figure earned lit and
    marked "this figure"), under the reason. The folded "How the confidence is
    graded" panel stays for the detail.
12. **Save, print, turn into a full quote** (same day: "Saving or printing a
    budget, and turning one into a full quote"). The actions row
    (`easy-actions`) carries **For** (`easy-name`, the project or address) and
    three buttons. **Save budget** (`easy-save`; "Save changes" once a saved
    budget is open, with "save as new" `easy-save-new`; a blank name is asked
    for and nothing is saved): `budgetRecord({name, group, area, ticks}, at,
    {id, by, now, marginPct, quoteProjectId})` → `{id, name, group, area,
    ticks, marginPct, savedAt, savedBy, quoteProjectId, figures: {sellPerM2,
    sell, cost, costPerM2, low, high, margin, grade, reason}}` into the ONE
    shared list `gradcon-easy-budgets` (`EASY_BUDGETS_KEY`, App's
    `useStoredState`, so it syncs like any id-keyed list) through
    `saveBudgetPatch` (same id replaced in place, a new one on top);
    `dropBudgetPatch` deletes (two clicks). A saved budget keeps the INPUTS and
    the figures as they stood; **Open** (`easy-saved-open`, in the "Saved
    budgets (N)" fold `easy-panel-saved`) puts the inputs back and works the
    figure out again at today's rates, saying what it was saved at.
    **Print budget** (`easy-print-button` → `window.print()`): the screen is
    `print:hidden` and `EasyPrint` (`easy-print`, `hidden print:block`) is the
    page — Gradcon, "Budget estimate", the name, the slab, the budget rate per
    m², the total ex GST / GST / inc GST, the likely range, what a m² allows
    for (`recipeRows` + labour), what is not included, "not a tender price: a
    firm quotation follows a takeoff from the drawings", prepared by. **It is
    client-safe: never the direct cost, the margin, the pies or the grade's
    reason (which quotes past direct prices)** — `verify.mjs` pins those
    fields out of the component. **Turn into a full quote** (`easy-make-quote`
    → says what it will do → `easy-make-quote-confirm`): `easyProjectQuote(at,
    {name, status, by, today, now, budgetId})` → App's `createFromEasy(quote)`
    (the row written through `writeQuoteChecked` FIRST, then the index entry,
    then the project is opened; a row that did not land adds nothing and says
    so). The project is the slab as ONE real element (`easy: true`, label =
    `budgetTitle`, `measureM2` = the area, the recipe's quantities on the
    catalog rows) **priced to the cent as the budget was**: the labour read
    off past slabs is ONE custom lump row (`EASY_LABOUR_ROW`) on a blank crew
    sheet with `labourAuto: false`, and the project carries
    `HANDOVER_LIVE_OFF` — or the live crew prefill would count the labour
    twice (a budget whose labour came from the crew plan keeps that crew sheet
    and the prefill stays on); overheads and contingency are 0 and the margin
    is the budget's; an unnamed budget is "Budget — <slab>"; status = the
    Settings new-project status. `quote.easyBudget` records where it came from
    and `quote.importFlags` (five lines: quantities are a budget not a takeoff,
    the lump row and how to replace it, the on-costs, the grade and its
    reason, what is not in it) show once in `ImportFlagsBanner`, titled "Made
    from a Quick Quote budget — check these before you price it" (its `title`
    prop). `pricedSlabs` skips an `easy` element, so a quote made from a
    budget is never read back as priced history. A named budget is saved with
    the `quoteProjectId` it became ("quote made" in the list).
13. **Two figures, side by side: from past jobs, and from FIRST PRINCIPLES**
    (same day: "i want two values, the one referenced from the tenders and
    estimates we have worked on and then secondly, another system that
    calculates from first principles in the background"; "use a default slab
    thickness of 175mm"). `easyQuote` answers `{at, card, fp, fpCard}`:
    `easyFirstPrinciples(input, {rates, marginPct, fp})` reads NO past job — it
    stands even when no similar slab has been taken off (`easy-fp-alone`).
    `fpBuildUp(input, overrides)` builds the slab from its AREA and a stated
    set of assumptions: the plan is a SQUARE of the typed area (side √A,
    perimeter 4√A — no length is asked, and the workings say the shape is
    assumed); slab concrete = area × thickness; an edge beam runs the
    perimeter and internal beams run both ways at the spacing (at least one
    each way when the box is ticked), each run × width × depth BELOW the slab,
    with N16 bars along it and N10 ligatures round the full section; the edge
    thickening is triangular; SL82 mesh over the area; the edge form by the
    metre, or by area once the face (slab + edge beam) is 400 mm or deeper;
    the vapour barrier with laps; the beam trenches as the Excavation quantity
    (it drives the dig days — spoil is not carted, as on any new element). A
    suspended slab is N16 top and bottom each way, the soffit ("Conventional")
    and the edge. `fpElement` lays it on the catalog's rows as a real element
    and `priceElement(item, rates, margin, null)` prices it — **the labour &
    plant is the app's own crew plan** (`liveHandover`), never a past job;
    `fp.crew` lists what it booked. **No default is a remembered figure**
    (`EASY_FP_DEFAULTS`, each listed in `EASY_FP_FIELDS` with where it is
    from): 175 mm is Boma's; N32 / N16 are rule 10; SL82 × 1 layer, edge beam
    300 × 300 below, internal beam 300 × 150 below, 4 bars a beam, N10
    ligatures at 300, thickening 300 × 150 and bars at 200 are the Estimates
    slab calculator's own defaults (`slabDefaults` — `verify.mjs` reads them
    off the page and fails on drift); waste 2.5% concrete / 5% steel, laps 8%
    bar / 5% mesh are the Estimates allowances; **the internal beam spacing,
    4 m, is an ASSUMPTION and its row says so** ("assumed — change to the
    engineer's grid"). Every one is a box in the **First principles** fold
    (`easy-fold-fp` → `easy-panel-fp`: `easy-fp-field[data-key]` with
    `easy-fp-input-<key>`, only the fields the slab kind and ticks use —
    `fpFieldsFor`; "back to the defaults" `easy-fp-defaults`; the workings
    line by line `easy-fp-line`, the crew plan `easy-fp-crew`, materials,
    direct cost, sell); `fpAssumptions(overrides)` lays a typed number ≥ 0
    over the default. On the card the two sit side by side (`easy-two`):
    **From past jobs** (`easy-history`: `easy-rate`, `easy-total`, the range,
    the concrete line, the direct cost — the figure the grade, the pies, Save,
    Print and the full quote all use) and **From first principles** (`easy-fp`:
    `easy-fp-rate`, `easy-fp-total`, `easy-fp-diff` "N% above / below past
    jobs" — `fpAgainstHistory`, `easy-fp-concrete`, `easy-fp-cost`); the rate
    card carries the first-principles rate at each size (`easy-card-fp`). A
    saved budget keeps `firstPrinciples` (the figure as it stood) and
    `fpOverrides` (Open puts the typed assumptions back). **Known and said on
    the screen**: the crew plan books whole crew and machine days, so on a
    small slab the first-principles figure sits well above past jobs (the
    panel's first sentence); it is a cross-check, not the budget.
14. **Not built (stage two / later)**: the standalone app; footings, piers,
    walls; base course; site conditions; a productivity-based labour build-up
    for small slabs (needs Grady's own rates — none is in the app).
`verify.mjs` covers the facts, the dedupe, the matching and its relaxations,
the recipe, the element's catalog rows, both labour paths, the priced slabs,
the fitted trend, the grade's thresholds and wording, the rate card and the
wiring; `test-easy-quote.mjs` proves the tile, the nav button and the tab, the
figures against the library, the pies, the rate card beside it, each tick, a
6 m² slab, the margin, GST, the four fold-away panels, the suspended kind and
the three confidence levels, the concrete line, N16 bar, save / save changes / save as new / open / delete, the client-safe print, the quote made and opened at the budget's cost and sell, the first-principles figure beside it (its rate, total and difference, the rate-card column, the assumptions and workings, 250 mm typed and put back, the edge beam ticked), and that nothing was written before a button was pressed (69 checks). The method was also run read-only over
the live takeoffs and quotes that day (101 past slabs, 57 priced): with edge
and internal beams ticked (what most past slabs had) the figure sat within
about ±20% of what similar-size slabs had been priced at from 50 m² up, and
+30–40% at 20 m²; a PLAIN slab reads 30–45% under that history from 50 m² up,
as it should against prices that mix in slabs with beams; under 10 m² the
history is 3 priced slabs and the grade says so.

## Dashboard opens on the open work only

`OPEN_STATUSES` (`lib/planner.js`, used by `Dashboard.jsx`) = Queued, Taking Off, Estimating: the status filter
starts on the "Open — Queued, Taking Off & Estimating" tile, so a quote that has gone out
(or is finished, quoting, on hold, won or lost) leaves the main screen and
sits under its own status tile and under "All projects" — never deleted,
never hidden from the tiles' counts. Clicking the active tile again toggles
between Open and All. Session-local; every fresh load starts on Open.
Grady, 1 Oct 2026. **"Taking Off" splits the old Estimating step in two**
(Grady, 26 Oct 2026: "i want to split the status estimating to measuring and
estimating"; 27 Oct 2026: "i want to change measuring to taking off"):
`QUOTE_STATUSES` = Queued → Taking Off (the take-off from the drawings,
orange) → Estimating (the pricing, red) → Completed Estimating … Both are
OPEN work and alike everywhere a status is read: `OPEN_STATUSES`,
`LIVE_HANDOVER_STATUSES` (the live crew prefill runs), the Rates Library
prompts (not status-pinned), the shell's `OPEN_WORK` (welcome cards and
"Coming up"), its "New project status" setting and a welcome line
(`nTakingOff`), the AI Engine's Quality-checks "Open work" group; neither
enters `RATES_LOCKED_STATUSES`. A project saved as "Estimating" before this
keeps that status — nothing is renamed. **The status was "Measuring" for one
day**: `LEGACY_STATUS_NAMES` / `normalizeStatus(status)` in `catalog.js` is
the ONE alias reading — the Dashboard summaries (`projects.js`) and the
editor's status select show the current name, and `App.jsx` rewrites a loaded
quote's stored "Measuring" to "Taking Off" once (so the open-work, prefill
and pin tests all read the current name); a renamed status goes in that table,
never a second `if`. `verify.mjs` pins the order, the style, the sets, the
alias and the shell / AI Engine source; `test-taking-off-status.mjs`
proves the Settings select, the editor select (orange, no pin), the Dashboard
tile and row.

## Deadlines stop at submission

`lib/planner.js`: `SUBMITTED_STATUSES` (Submitted, Tendered, Successful,
Unsuccessful). `statusChangePatch` (`lib/rateFreeze.js`, the ONE status rule)
writes `quote.submittedAt` (a local "YYYY-MM-DD") the moment a status enters
that set, keeps it through the pipeline and clears it (`null`) on a move back
to an open status. `daysLabel` / `dashboardDueLabel` take `(deadline, status,
submittedAt)` and, for a submitted quote, show the FROZEN result
(`submittedLabel`: the text is the DAY it went out — "Submitted 1 Oct 2026",
Grady, 2 Oct 2026 — with how it landed against the deadline as the hover
`title` ("2d before / on the deadline day / 3d after the … deadline"), or
plain "Submitted" when no day was recorded — never a date or count
invented from today);
`isUrgent(planner, status)` and the Planner's "Projects overdue" tile
(`isOverdue`) ignore submitted quotes. Grady, 1 Oct 2026: "when a quote is
submitted, the days overdue should cease counting". **"Deadline Missed"**
(Grady, 9 Oct 2026: "in statuses, add deadline missed") is the closed
outcome for a tender date that passed with nothing submitted: it sits after
Unsuccessful in `QUOTE_STATUSES` (deep rose), is in `RATES_LOCKED_STATUSES`
(the figures stand as they were the day it was closed; `completedAt` is that
day) but NOT in `SUBMITTED_STATUSES` (no `submittedAt` is ever written);
`isDeadlineMissedStatus` / `missedLabel` in `planner.js` freeze its label to
"Deadline missed <deadline day>" (never "N d overdue") in both the Planner
and the Dashboard, and `isOverdue` / `isUrgent` treat it as finished work.
Reopening it (any open status) drops the pin like every other closed status.

## Project lists sort by ONE rule

`lib/projectSort.js` (pure): `PROJECT_SORTS` (date added, date completed,
date submitted, deadline, project date, name, client, status, and — Dashboard
only, `costed: true` — value, direct cost, elements), `sortProjects(rows, key,
dir)` (stable, ties by name, a row with no value for a DATE key sinks to the
bottom in either direction so "Date completed" never opens on the unfinished
work), `defaultSortDir`, `preferredSortKey` (the portal Settings "Dashboard
sort order", whose option list `verify.mjs` checks against `PROJECT_SORTS`).
The Dashboard sorts through its "Sort by" select, the Asc/Desc button and
every column heading (`SortTh`; click to sort, click again to flip); Project
Management (`PLANNER_SORTS` = its own "Priority, then deadline" + the
uncosted keys, applied inside BOTH sections) and the Vault use the shared
`ProjectSortBar` (`atoms.jsx`). Session-local everywhere. **`completedAt`**
(a local "YYYY-MM-DD") is the day estimating finished: `statusChangePatch`
writes it when a status first enters `RATES_LOCKED_STATUSES`, keeps it through
the pipeline and clears it (`null`) on a move back to an open status;
`completedDay(quote)` is the ONE reader — the recorded day, else the day the
rates were pinned (a project finished before the field existed), else null,
never today. The Dashboard shows it in its "Completed" column and the planner
card beside the deadline. Grady, 2 Oct 2026.

## Multi-project dashboard

The app has two views, switched in `App.jsx` by whether `activeId` points
at a project: the **Dashboard** (`components/Dashboard.jsx`) lists every
project with a live-computed summary row (direct cost, sell at the default
margin, $/m², element count) and a portfolio-wide totals footer; opening
one renders `ProjectEditor`, the original single-quote UI, scoped to that
project's own storage key. `lib/projects.js` holds a lightweight index —
`{ id, storageKey, createdAt }` per project — under `PROJECTS_INDEX_KEY`;
everything else (name, date, GFA, items) lives in the project's own quote
object, read via `readQuote`/`readQuotes`. An install that predates
multi-project support (a single quote under the old fixed `gradcon-quote`
key) auto-migrates into project #1 the first time the index loads empty —
see `migrateLegacyQuote`.

**A project can be DUPLICATED from its Dashboard row** (Boma, 17 Nov 2026: "i
want to be able to duplicate projects in quote section"): the Copy button
beside Open and Delete (`project-duplicate`; busy while it works). `src/lib/
projectDuplicate.js` is pure and verify-covered — `duplicateQuote(quote,
{existingNames, today, defaultStatus, by, sourceId, at})` → `{quote, name,
repriced, prefillOff}` is the ONE rule of what a copy is:
- **Kept — the work**: every element exactly as it stands (SAME element and
  crew-row ids, so the packages, tender stages, row margins and the prefill
  record that point at them still do; quantities, typed quote amounts, crew
  cells, drawings — the bucket path is shared, nothing is copied there — done
  ticks and who-typed stamps), packages, assumptions, margins, scope,
  on-costs, the Tender / External quote text, client, site address, deadline
  and planner fields, the Drive folder and attached files.
- **Dropped — what HAPPENED to the original** (`COPY_DROPS`): the checklist's
  ticks, RFQ rounds, notifications, `submittedAt` / `completedAt`, the inbox
  `source`, cleared notices, import flags. A new record field of that kind
  goes into `COPY_DROPS`.
- **Status**: a copy is open work — an open status (Queued, Taking Off,
  Estimating, On Hold) is kept, a rates-locked one becomes the new-project
  status (Settings), read through `normalizeStatus`.
- **Rates**: a STATUS pin is dropped, so the copy prices at today's live rates
  (`repriced` — the band says so; the original keeps its pin); a "library" pin
  (figures the project chose to keep) and its `ratesAck` travel with the copy.
- **Crew prefill**: where `liveHandoverApplies(source)` was false (sent,
  closed, on hold, switched off, or worked by hand before the prefill
  existed) the copy carries `HANDOVER_LIVE_OFF` (`prefillOff`) — otherwise
  opening it, now open work, would fill the original's blank crew cells.
  `HandoverBanner` shows on such a copy (`copyOff`, `handover-copy-off`) so
  "Prefill crew sheets now" can turn it on.
- **Name**: `copyName` — "<name> (copy)", then "(copy 2)" …, never "(copy)
  (copy)", never a name another project holds (the Dashboard passes its
  names); `nameReviewedFor` is set so the address review never asks.
  `copiedFrom = {projectId, name, status, at, by}` is recorded on the copy.
`duplicateProject` in App reads the FULL row (`readQuote` — never the summary
copy, which has no drawings), writes the copy through `writeQuoteChecked`
(`projects.js`, answers whether the row landed) and only THEN adds the index
entry; an unread source or an unsaved copy adds nothing and the band says why.
The Dashboard stays where it is and shows `project-duplicated` (what was
copied as what, the re-price / prefill sentences when they apply, **Open the
copy** `project-duplicated-open`). `test-duplicate-project.mjs` proves an open
project (same cost and sell, checklist / RFQ / notification not carried, the
original untouched), "(copy 2)", a submitted pinned project (Queued, no pin,
today's rates, prefill off, the original's status, pin and day kept), opening
the copy and its crew rows unchanged after it opens.
**Opening a project never rewrites it** (same day, found by that test): the
old-rows swap in `ElementCard` (elements from before the crew sheet, nothing
entered → the crew sheet's rows) tested the row NAMES, and the current
sheet's own "Blinding concrete" and "Stripping (formwork)" match it — so every
untouched element had its crew rows rebuilt with new ids each time its card
mounted, and merely opening a project saved it. The swap now returns first
on `item.tasksVer >= CREW_TASKS_VER` (`verify.mjs` pins the guard's place).

**Project names follow ONE address convention** (Grady, 22 Oct 2026: "use
the API to rename the projects maintaining a proper convention, full address
and suburbs. when project is entered, the actual address convention should
automatically apply. where details are scanty, ask the user to select address
options"): `<number> <Street name> <Street type>, <Suburb> VIC <postcode>[ —
<descriptor>]`, e.g. "19 Paringa Road, Portsea VIC 3944 — Tennis Pavilion".
`src/lib/projectNaming.js` (pure, verify-covered): `isConventionName`,
`needsAddressReview(quote)` (a typed name not in the convention and not yet
reviewed — `nameReviewedFor`), `addressPrompt` / `parseAddressReply` (known
ids only, options that pass the convention only, confidence high / medium /
low; the prompt forbids inventing a street number and asks for up to three
suburbs when none is typed), `autoApplies` (ONE option at HIGH confidence),
`applyNamePatch` (projectName, `siteAddress` — the Drive folder match reads
it — `nameSource` = the FIRST typed name, kept through later renames,
`nameReviewedFor`), `keepNamePatch`, `requestProjectNames` → `api/ai-engine`
action **`address`** (up to 40 names per call). In the editor the name
field asks when it is LEFT (blur / Enter; `reviewProjectName` in App): a
confident single answer is applied at once with a note, anything less opens
`AddressOptions` under the field (radios, "Use this name", "Keep …", "Back
to … as typed" when the name was renamed before); the pin beside the name
(`project-name-address`) asks again on demand. The Dashboard's
**Standardise names** (`RenameProjectsModal`, badge = the count not yet in
the convention) sends every unconventional name in one request, shows the
proposal (a select when there are several) with a tick — ticked by default
only at high confidence — and ONE button renames the ticked ones through
`patchQuoteFields`. The project column is `min-w-[18rem]` and wraps.
`test-project-naming.mjs` proves both paths on a mocked provider.

## Optional Supabase backend

`lib/storage.js`'s `useStoredState` — the one hook every piece of
persisted state goes through — transparently backs onto Supabase (a
single `estimator_kv(key, value, updated_at)` table, see
`supabase/migrations/0001_estimator_kv.sql`) when
`VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` are set, and falls back to
per-browser `localStorage` otherwise. This is exactly the "network-backed
implementation swapped in without touching any component" the hook's
`[value, setValue, status]` signature was originally kept generic for.
Components never check which backend is active. Both the Supabase load
and save paths are wrapped in `try/catch` — a network failure (not just an
API-level error) must still resolve `status` to `"error"`, never leave it
hung on `"loading"` forever (App.jsx blocks rendering on the projects
index finishing its load).

`lib/supabaseClient.js` reads the client only from env vars — never
hardcode a URL or key. `VITE_SUPABASE_ANON_KEY` must be the
anon/publishable key; the secret/service_role key bypasses every RLS
policy and must never ship in client code. See `.env.example`.

## How a project is persisted (read before touching storage.js, projects.js or quoteVersions.js)

Three layers, each with a rule that was learned the hard way:

- **The live row** (`useStoredState` in `lib/storage.js`, one `estimator_kv`
  row per key) is the moving copy: every edit lands there within 500 ms. A
  failed save **retries on its own** (5 s → 15 s → 30 s → every 60 s) and the
  editor shows a red banner until it lands — a project once vanished
  because a save failed silently and the badge was the only sign. The hook
  cannot save an edit made before its row has loaded, so `ProjectEditor`
  renders nothing editable while `quoteStatus === "loading"`; never remove
  that gate. `applyRemote()` is the ONE way a stored value enters state —
  it arms the "remote apply" flag only when React will actually re-render
  (a same-reference `initial` bails out, and an armed flag would swallow the
  user's first real edit). `localEditPending()` is the ONE definition of
  "this browser is mid-write" that the poll, the realtime push and the
  cache-first reconcile all consult.
- **Cache-first mirrors** (`lib/localMirror.js`, `cacheFirst: true` on the
  projects index and the rates only) paint the last-known copy instantly
  with status `"syncing"`, then reconcile on `updated_at`. One-off
  migrations in `App.jsx` wait for `"saved"` (see `settled()`). **A project's
  quote is never cache-first**: its mirror would have to drop the markup
  drawings to fit, and a save from that copy would delete them. The
  dashboard's summary mirrors (drawings' image data stripped) exist only to
  draw rows. Every quote row is prefetched in one like-query at boot; the
  FIRST `readQuotes()` consumes it, later calls hit the database.
- **Summary pages never hold a full quote.** The dashboard, Project
  Management and Vault read through `readQuoteSummariesDetailed()`
  (`projects.js`): a `key, updated_at` stamp query (the boot prefetch is
  this query and nothing more), the summary mirror for every row whose
  stamp is unchanged, and — ONLY for rows that changed — the
  `estimator_kv_quote_summaries` database function
  (`supabase/migrations/0004_estimator_kv_quote_summaries.sql`: read-only,
  SECURITY INVOKER, drops `items[*].markups[*].dataURL` before the row
  leaves the database, proven in an isolated Postgres by
  `scripts/verify-summaries-sql.mjs`). Where that function is not installed
  the fallback is ONE full row per request through `readFullRowBounded()`
  (one in flight for the whole app, shared per key) — never a single select
  of every row: the 16 rows are ~30 MB and that select trips the database
  statement timeout (57014, measured 17 Sep 2026). **The function is asked a
  FEW keys per call** (`src/lib/summaryBatches.js`, pure, verify-covered —
  26 Oct 2026, Grady: "projects are missing on this deployment": a browser
  with no summary mirrors asked for all 25 projects in ONE call, the function
  ran 2.95 s against the anon role's 3 s statement timeout, PostgREST answered
  500, and the dashboard fell back to ~37 MB of one-by-one full-row reads,
  showing only the projects that browser had seen before until they
  finished): `collectSummaries(keys, {rpc, readRow, onPartial})` —
  `SUMMARIES_BATCH` = 3 keys per call (the 7 MB rows cost ~0.6 s each inside
  the function), `SUMMARIES_IN_FLIGHT` = 4 calls at once, a failed call
  retried one key at a time, a key the function still cannot give read
  through `readFullRowBounded`, a key that still fails in `failed` (never
  missing), and `onPartial({key: value})` after every landing — the Dashboard
  passes it through `readQuoteSummariesDetailed(keys, {onPartial})` and
  paints rows as they arrive. The portal shell's welcome panel / chat
  context and the AI Engine mirror call the same function through their own
  `summariesInBatches(keys)` (three keys, four in flight, per-key retry).
  Never post the whole key list to the function in one call again.
  `test-summaries-batches.mjs` runs the CLOUD build against a mocked
  PostgREST that refuses more than three keys with 500 / 57014 and proves the
  25 rows, the nine calls, no full-row read and the progressive paint. Those copies are stripped
  of drawing data, so they are never written back whole: field edits from
  those pages go through `patchQuoteFields()` (the `estimator_kv_merge`
  database function when installed, see
  `supabase/migrations/0003_estimator_kv_merge.sql`, else a read-merge-write
  of the full row), and the mirror is patched to match. `readQuotes()` (full
  rows, bounded the same way) is only for callers that must write a whole
  quote; the Estimates import matches on summaries and reads the ONE matched
  row in full. The result separates `missing` (absent from a SUCCESSFUL
  stamp query — the only thing the dashboard ever prunes) from `failed`
  (could not be read: last-known copy stays on screen, a notice offers
  Retry, nothing is pruned, written or defaulted). A failed load must never
  be read as "this project does not exist". The 6 s poll in `storage.js`
  likewise asks for the timestamp first and fetches the row only when it is
  newer.
- **Versions** (`lib/quoteVersions.js`) are immutable full copies in the
  `gradcon-files` bucket under `quote-versions/<projectId>/` — one on every
  Save, one every N minutes (portal Settings `quotesAutosaveMinutes`, 0 =
  off) while the quote has changed, one "before-restore" ahead of any
  restore, **one "before-remove" the moment an element is removed**
  (`removeItem` in App.jsx keeps it FIRST, from the quote as it stands, so
  the removed element is in it — 5 Nov 2026, 14-16 Marine Pde: an element
  deleted by mistake had no copy of its own, and the user's own restore of
  the 29 Oct autosave then dropped a week's work; the Estimates removal net,
  brought to Quotes), and **one on leaving the project with changes no
  version holds** (`pendingVersionRef` — the quote as it stood when the
  changes were made, never the next project's row; flushed on unmount and on
  `pagehide`, best-effort). **The autosave timer depends on the project and
  on its row having loaded, never on the save status** (same day: every edit
  flipped `quoteStatus` "saving" → "saved", which re-ran the effect and
  restarted the ten-minute countdown, so a project worked on steadily never
  reached it and no autosave was kept between 29 Oct and 5 Nov). The
  Versions list labels them (`SOURCE_LABEL`: before-remove, before-reprice,
  restore, bundle). Nothing deletes a version. The same document shape is
  what "Save to computer" downloads and "Open .json" reads; filenames must
  stay ASCII (Chromium drops a download name containing an em dash or curly
  quote). `verify.mjs` pins the removal net, the timer's deps and the flush.

- **"Download project" is one zip — the reference manual** (Grady, 5 Nov
  2026: "a local download option … once Grady finishes his input and clicks
  on download project. it should export the estimates, the quotes etc and
  even the emails associated to that project as a reference manual"):
  `src/lib/projectBundle.js` is PURE (verify-covered, runs in Node) —
  `zipStore` / `unzipStore` (a store-method ZIP with CRC-32, UTF-8 names, no
  dependency), `manualHtml(ctx)` (README.html: cover facts, summary, packages,
  every element's priced lines and crew sheet through `buildElementLines`
  — now exported from `exportQuote.js` —, the margin register, the Tender
  Quote stages / options / inclusions / notes / project sum, the assumptions
  (project and package), the checklist, the RFQ rounds, the notifications,
  every email in full, the takeoff's elements and register lines, the files,
  drawings and versions, "What is in this bundle" and "Not included"; no
  script), `mailQuery(quote)` (every spelling of the name and address the
  quote carries plus the street alone, each an exact phrase, OR-ed; no name
  = no search), `takeoffCsv`, `emailText` / `emailFileName`, `safeName`,
  `bundleName` ("<project> - project bundle <day>"). `projectBundleBuild.js`
  gathers in the browser, READ-ONLY and best-effort (`deps` = the test seam:
  fetch, gmail, drive, readTakeoff, listVersions, markupSrc, now, by): the
  quote as `quote/quote.json` (a `buildQuoteFile` document, source "bundle",
  so "Open .json" restores it), `quote.xls` / `quote.csv`, the Estimates
  takeoff with the project's name (`readTakeoffForProject` on the convention
  name, then the name as typed) as `estimates/takeoff.json` + `register.csv`,
  the newest `EMAILS_MAX` = 60 matches in projects@ read in full (`api/gmail`
  list + read, five at a time) as `emails/<date> <n> <subject>.txt`, the
  drawings on the cards (`markupSrc`, or the inline data URL) under
  `drawings/<element>/`, the attached files (a mail attachment's bucket URL;
  a Drive file through `api/drive` copy, preview target) under `files/`, and
  `versions.json` (names only); anything that cannot be fetched is named in
  the manual's "Not included" and the modal's `download-issues`, never a
  silent gap; a mailbox that is not connected is one line, not a failure.
  `DownloadProjectModal.jsx` (the header's **Download project** button,
  `download-project-button`; ticks per optional part `download-part-*`,
  `download-project-build`, `download-progress`, `download-result`) saves the
  zip through `downloadBytes` (the Save-as picker where offered, else a plain
  download from the top window — the same two-window dance as
  `downloadQuoteFile`). Nothing on the project changes. **Saving into the
  project's Google Drive folder is NOT built**: the Drive connection is
  read-only by rule (`drive.readonly`); writing the zip there is a scope
  change on the projects@ connection (`drive.file`) and an `upload` action
  in `api/drive.js` — to be added only when Grady asks for it expressly.
  `test-download-project.mjs` proves the button, the modal, the zip (manual,
  quote files, two mocked emails, a drawing), the restorable quote document,
  the mailbox search and the project left untouched.

- **Markup drawings live in the `gradcon-files` bucket, never in the row**
  (`lib/markupStore.js`, 9 Oct 2026: a nine-element project carried 17
  drawings inline — 7.46 MB of a 7.48 MB row — and every keystroke
  re-uploaded the lot, so saves queued, timed out and the editor said "not
  reaching the cloud" for minutes). A markup is `{id, name, type, rotation,
  path}` with `path` = `quote-markups/<projectId>/<markupId>.<png|jpg|pdf>`
  (public URL, like the Vault's files); `dataURL` is only the in-flight form
  — just dropped onto a card, or an install with no Supabase, which keeps it
  inline as before. `ProjectEditor` runs `offloadMarkups` (the ONE uploader)
  as soon as the row has settled and whenever an inline markup appears, then
  `applyOffload` drops the data URL only where the bytes still match what
  went up (a markup that failed waits a minute before the next try).
  `markupSrc(m)` is the ONE reading for every `<img>`/`<embed>` (card,
  lightbox, print report); `markupDataURL(m)` fetches the bytes back for the
  PDF converter. Nothing deletes a bucket object — versions, "Save to
  computer" files and duplicated elements all point at the same path. The
  summaries function's `dataURL` strip stays (harmless on a path).
  Verify-covered with a mock storage client.

**An id-keyed LIST is merged THREE ways before it is saved** (13 Nov 2026,
Boma: "there is an untitled project clicking underneath the listed projects"
— the Supabase logs showed ~1,800 saves of the projects index in an hour).
`useStoredState` used to UNION an array value with the cloud copy whenever the
cloud row's stamp differed from the tab's last-synced stamp, and compared the
two as TEXT: PostgREST answers `2026-11-12T20:55:51.17+00:00`, the tab had
stored `2026-11-12T20:55:51.170Z` after its own save, so they never matched
and every save merged. A union cannot tell "I removed this" from "someone
else added this", so a deleted or pruned index entry was put straight back by
the tab's OWN save; the Dashboard pruned the row-less entry again, the save
put it back … an "Untitled project" row flickering under the list, for as
long as a Dashboard was open. `src/lib/arrayMerge.js` (pure, verify-covered):
`mergeById(local, remote, base)` — `base` = the ids the tab last knew to be
in the cloud (`baseIdsRef`, noted by `noteSynced` on the mirror paint, the
load, a poll, a push and every successful save): in base and gone locally =
removed HERE, stays removed; in base and gone from the cloud = removed
ELSEWHERE, dropped here; in the cloud and never seen = added elsewhere, kept;
only local = added here, kept; no base = the old union. A cloud copy missing
more than `REMOTE_REMOVALS_MAX` = 5 entries or half the list is a clobbered
row, never a clean-up — nothing is dropped. Entries with no id (the
rate-change log — which the old code EMPTIED on a merge) are this tab's list
as it stands. A merged list is put into state only when nothing was edited
while the cloud was being read. `stampNotNewer(remote, held)` compares
instants (`stampMs`), and is what the load, the poll and the realtime push
use — never `<=` / `!==` on stamp strings again. The Dashboard also never
LISTS an entry the database confirmed has no row (`orphanKeys`, older than
the hour's grace) and asks for its prune at most once in 20 s, ten times a
mount (`pruneTried`), so an older tab putting it back cannot make this one
thrash. `verify.mjs` runs the merge and the stamp cases and pins both files;
`test-untitled-loop.mjs` (cloud build, a mocked PostgREST that spells stamps
as Postgres does) proves the entry is never listed, one index save not a
loop, a delete that stays deleted after the tab's own save, a project added
on another device kept through a local delete, and an older tab's re-add.

**A project never drops off the list while its row is stored** (23 Nov 2026,
Boma: "the entire project went missing … grady was working on it and it got
missing … make sure this doesnt happen anymore where things will just go
missing randomly"). "3206 Point Nepean Road — NOV23" left the shared
`gradcon-projects` index at 23:13:31 UTC while both accounts had it open; its
row was intact (8 elements, every figure). The database logs showed the list
rewritten by one browser the instant its Dashboard mounted and read summaries
on stamps it ALREADY HELD (no stamp query went out first), two minutes after
the entry's one-hour grace ended; the other browser's editor was thrown to
the Dashboard by that save. The only path that removes an entry and leaves
the row is the Dashboard's prune of "entries with no data row", and it trusted
one reading — which could be the boot-time stamp prefetch, consumed whenever a
Dashboard is first shown, possibly hours after it was taken. The entry was put
back by a conditional write of the index (the row confirmed first, a private
copy of the list kept). `src/lib/listGuard.js` (pure, verify-covered), three
rules: (1) `prefetchUsable(pre, takenAt, keys)` — the boot-time stamps answer
the first summary read only while they are `PREFETCH_MAX_AGE_MS` = 15 s old
AND list every key asked for; otherwise `readQuoteStamps` asks fresh, so a key
is never called missing off an old reading; (2) the Dashboard's `suspects`
(missing + past the hour's grace) are asked for AGAIN, fresh and by their own
keys — `confirmRowsAbsent(keys)` in `projects.js` → `confirmedAbsent` — and
only the entries that query answers for and does not return reach
`applyOrphans` (hidden, pruned); a query that fails confirms nothing; (3) a
stored project with no list entry is OFFERED back: `readUnlistedProjects(
listedKeys)` (every `gradcon-quote-*` stamp, `unlistedRowKeys` — rows older
than `UNLISTED_GRACE_MS` = 2 min that no entry points at, a blank unnamed
draft left out — with their summaries) feeds the Dashboard band
`unlisted-projects` ("A stored project is not on this list. Nothing in it was
lost …": name, client, status, elements, last saved, **Put back on the list**
`unlisted-restore` → App's `restoreProject(entry)`, which only ever ADDS;
`restoredEntry` reads the creation time back out of the id — eight random
characters then `Date.now()` in base 36 — so rate prompts and "date added"
stay right; "Delete it instead" is two clicks). A deleted project has no row,
so a row with no entry is always a dropped entry. **Never remove a project
from the shared list on a reading that was not made fresh for that key, and
never restore or delete an unlisted row on its own.** A tab on an older build
still carries the old prune until it reloads. `verify.mjs` pins the three
rules and the wiring; `test-list-guard.mjs` (cloud build, mocked PostgREST
whose boot-time reading and first stamp answer both omit a stored project)
proves it stays listed and is asked for by its own key, a truly row-less entry
is still pruned, the band, the put-back and a reload (18 checks).

**A value painted from the remembered copy is never re-saved as an edit**
(23 Nov 2026, an hour later — Boma: "reloading the page makes it disappear
again"). The logs showed EVERY page load reading the projects index and
writing it back half a second later. `useStoredState` told a remote apply
from a local edit by a ONE-SHOT flag (`remoteApplyRef`), and on a cache-first
key it was spent too early: on mount the load effect paints the mirror, React
runs that updater at once (nothing else is queued) and arms the flag; the save
effect's own MOUNT run consumed it; the re-render carrying the mirror value
found no flag and was read as a local edit. So every load (a) re-saved the
index and the RATES from this browser's remembered copy and (b) held "a local
edit is pending", so the newer cloud copy landing a moment later was NOT
applied. The index is merged, the rates are a plain overwrite: **a reload
with an older remembered copy put it back over another device's rates** (run
against the build before the fix, the probe's cloud rates went from "v2" back
to "v1"). Fixes, all in `storage.js` / `arrayMerge.js`, verify-covered:
(1) what came from storage is remembered BY IDENTITY — `applyRemote` and the
save's merge set `remoteValueRef`, and the save effect returns when the value
in state IS that object, whatever order the effects ran in; `seenValueRef`
(seeded with the first render's value) makes a run that changed nothing — the
mount, a key switch — save nothing; (2) **an entry leaves an id-keyed list
only by a removal**: the save effect notes the ids a LOCAL edit removed
(`removedHereRef`; an id the edit put back is forgotten, a saved removal is
dropped from the set) and `mergeById(local, remote, base, removedHere)` reads
"in base, gone locally" as removed-here ONLY for those ids — any other entry
the cloud holds is put back (with no 4th argument the rule is as it was);
(3) the base never runs AHEAD of the tab: when a merged list could not be put
into state (an edit landed while the cloud was being read) the base becomes
the saved ids this tab actually holds, never `noteSynced(toSave)` — an entry
another device added would otherwise read as "removed here" on the next save
and be dropped for everyone. **Never decide "this was a local edit" from a
flag that an effect can consume out of order; compare the value.**
`test-boot-save.mjs` (cloud build, mocked PostgREST) proves no index or rates
write on a reload, another device's newer rates and added project standing
after a reload with older remembered copies, a project deleted elsewhere not
put back, and that real edits still save (a delete here, typing in an open
project) — 13 checks, of which four fail on the build before the fix.

A new project is a **draft** held only in `App` state until it has a name
or an element (`onPromote`); leaving it unpromoted discards it, so an
"Untitled project" never persists. The dashboard prunes index entries whose
row does not exist (older than an hour, and only when the fetch plainly
succeeded) — an entry with no row is the other way "Untitled project" used
to appear.

**A tab keeps running the build it loaded.** The Quotes bundle runs from a
blob: URL and every other panel is inlined, so switching panels never picks
up a newer deploy — only a page reload does (30 Sep 2026: a tab open across
three deploys kept showing subcontractor rates the live site no longer
had). The shell's stale-build notice (`#stale-build`, end of
`portal-shell.html`) asks its own address for `build.txt` (the bare commit,
8 bytes) on focus and every 3 minutes, compares it with the stamp baked in
(`__BUILD_STAMP__`) and offers "Reload now" when they differ. When a user
reports behaviour the current build cannot produce, check the Build number
in their footer first. **Never fetch the page itself to learn the build**
(13 Nov 2026): until then the check downloaded the whole page — about 1.9 MB
compressed — on every focus and every 3 minutes from every open tab, close to
1 GB of transfer a day for each tab left open, against a hosting plan with a
monthly allowance. A periodic check from the browser asks for bytes, not
megabytes.

**The hosting switched off is said in those words, never as "not
configured"** (13 Nov 2026, Boma: "this message has become too persistent … i
cant sent the emails for grady notification: Google mail is not configured on
the server"): Vercel was answering EVERY address of the project — the live
site, the git alias, `/api/*`, `build.txt` — with `402 Payment required /
DEPLOYMENT_DISABLED` in plain text (the account's billing or plan usage; only
the Vercel dashboard of the account that owns the project says which, and
nothing in the code can lift it). A tab already open keeps saving, because the
browser talks to the database directly, so the only sign was each surface
reading "no JSON came back" as "the variables are not set".
`src/lib/serverStatus.js` (pure, verify-covered): `serverDownReason(status)`
is the ONE wording for a server function that did not answer with JSON (402 →
"The app's hosting has been switched off by Vercel (402 Payment required) …
do not reload this tab until then"; 0 → could not be reached; else "did not
answer (N)"), `readServerReply(res)` → `{ok, status, body}` (body null when no
JSON) and `failureReason(reply, fallback)` (the server's own `error` when it
sent JSON, else the reason above). `mailSendStatus` returns `{unreachable,
status, reason}` and `requestEmail` / `requestSms` / `notifyStatus` /
`driveApi` / `driveStatus` / the RFQ composer's status read all go through
it; the checklist prints `mail.reason` BEFORE it may say "Google mail is not
configured" (`tender-email-problem`, `tender-sms-problem`), the RFQ warning
and the Drive drawer the same. A server that ANSWERS "not configured" in JSON
still reads as not configured. In the shell the build check treats a 402 on
`build.txt` as `hostingOff()` — the bar reads "The app's hosting has been
switched off by Vercel (Payment required) … do not reload or close this tab",
`data-kind="hosting-off"`, no button, `window.gradconHostingOff`; it never
marks the tab as an old build (the crew prefill keeps running) and
`hostingBack()` clears it the moment `build.txt` answers again. **A new
browser call to `/api/*` reads its reply through `readServerReply` /
`failureReason`, never `res.json()` with a "not configured" default.**
`test-hosting-off.mjs` proves the checklist, the Drive drawer and the bar
against a server that answers 402 in plain text; `test-not-live.mjs` covers
the build check on the five kinds of address and a frozen deployment with no
`build.txt`.

**A copy that is NOT the live site says so** (12 Nov 2026, 41 Wildcoast Road:
the two tabs above were not merely unreloaded — a reload could never update
them. One showed "Google is not configured — set GOOGLE_CLIENT_ID …" in the
Drive picker while the live site's `/api/drive` answered configured and
connected: it was a preview deployment, which has no Production variables, and
a deployment's own address stays on its build for good; the stale-build check
compares an address with ITSELF, so it saw nothing). `assemble-portal.mjs`
bakes `__DEPLOY_ENV__` (Vercel's `VERCEL_ENV`) and `__PROD_HOST__`
(`GRADCON_PROD_HOST`, else `VERCEL_PROJECT_PRODUCTION_URL`, else
estimating-website.vercel.app) into the shell and writes `dist/build.txt` (the
bare commit; `vercel.json` serves it with `Access-Control-Allow-Origin: *`,
no-store). In the shell, `checkAll` = the own-address check, then `checkLive`:
on any https host that is not the live host (never localhost) a PREVIEW build
shows "This is a preview copy of the app, not the live site … Mail, Google
Drive and SMS are not set up here" at once; any other address asks the live
site's `build.txt` and, when that differs, shows "This address is a frozen
copy … a reload here will not update it". Either way `gradconStaleBuild` (and
`gradconNotLive`) is set — the tab never re-plans a crew sheet — and the
button reads "Open the live site". An alias on the live build, an unreachable
live site and the live host itself show nothing. It protects builds from this
one on; a deployment frozen earlier carries no such check — the database
trigger above is what stops those. `window.gradconBuildCheck` is the test
seam; `verify.mjs` pins the wiring and `test-not-live.mjs` proves the five
kinds of address. **When someone reports an error naming a missing server
variable, ask for the address in the address bar before anything else.**

The Quotes bundle is inlined into the portal and runs from a blob: URL, so
a relative chunk import cannot resolve there: `scripts/assemble-portal.mjs`
rewrites each lazily-loaded chunk (today only the PDF renderer) to
`location.origin + "/assets/<chunk>"` and asserts every step — a build only
succeeds with a working lazy path. `vite.config.js` turns the preload
helper off so the import takes the plain form that rewrite targets.

## Estimates layout switch (Phase 1 of the UX redesign)

Estimates has two layouts over ONE DOM and one set of calculators:
**classic** (the default: every element card stacked in the Workspace) and
**blueprint** (opt-in: element navigator | the selected card | inspector,
tutorials in a Help drawer, cooler tokens). The switch is the portal
preference `estBlueprintShell` (Settings → "Estimates: new blueprint layout",
or the ⇄ button in the Estimates header, which writes the same key through
`setPortalPref`). `applyShellMode(mode)` sets `body[data-shell]`, relabels
the tabs from `SHELL_LABELS`, and re-renders the workspace; every blueprint
style is scoped under `body[data-shell="blueprint"]`, so the classic skin is
untouched while the switch is off. `renderWorkspace()` branches to
`renderBlueprintWorkspace()` which mounts ONLY the selected element's card
(`BP_SELECTED_ID`) and never writes to `inst._collapsed` — the fold state
belongs to the classic layout. No layout state is ever saved into the
takeoff (`estimateStateSnapshot` is unchanged); a takeoff edited in one
layout opens identically in the other. `refreshCardResults` is the one hook
that refreshes the inspector and the navigator row after an edit — keep
calling it rather than recomputing totals in the shell code.
**`rerenderCardKeepTab` builds the replacement card OPEN** (6 Oct 2026,
Grady: "slab reinforcement folds up and doesnt reveal options to enter until
a refresh is done"): a card being typed into is open by definition, but a
never-unfolded element stores `_collapsed: true`, so a rerendering control
(a slab bar block's Method, the rate basis, "Enter as bar sections", any
`data-rerender` select or box) rebuilt the card folded and its fields
vanished. It now clears the fold for the build — classic keeps the card
open (it is), blueprint restores the stored classic fold as
`renderBlueprintWorkspace` does — tolerates a missing active tab button
(falls back to `CARD_TAB_MEMORY`) and re-arms the blueprint sticky
observer. `test-card-rerender-fold.mjs` proves both layouts.

## Estimates 2.0 workspace (a THIRD layout — opt-in, off by default; live since 11 Dec 2026)

Boma, 10 Dec 2026, with the "Gradcon Estimates 2.0" brief (phase 2: "Modern application shell. Resizable workspace
panels. Project navigator. Command toolbar. Interactive inspector. Theme and animation improvements"): "lets start
phase 2 and make sure it will be easy to revert to the last backup incase we break something". The record of what is
built and what is not is `docs/ESTIMATES_2.md` — keep it truthful with each increment. Phases 1 and 2 were merged to
`main` on 11 Dec 2026 at Boma's word ("leave the stage 1 and do the rest but make sure nothing is broken" — the sign-in
stage 1 left dormant as it was), after the full suite and 32 browser tests on the merged build; later phases are built
on `feature/estimates-v2` again and merged only when he says so. Rules:

1. **It is a third layout over the blueprint layout's machinery, and the other two stay.** `body[data-ui="v2"]` is set
   BESIDE `body[data-shell="blueprint"]`: `SHELL_MODE` stays "classic" | "blueprint" (every existing branch reads it as
   before), the one-card workspace, the navigator and the inspector are the blueprint's own, and the workspace dresses
   them. Off unless the portal preference **`estUiV2`** is exactly `true` (Settings → "Estimates 2.0 workspace
   (preview)", `settings-est-v2`, `BOOL_FIELDS` default false; or the header's **✦ Estimates 2.0** button `v2-enter`).
   `EST_V2.setLayout("classic" | "blueprint" | "v2")` is the ONE switch (the bar's **Layout ▾** menu, `v2-layout-*`):
   leaving v2 restores the header exactly and returns to the layout `estBlueprintShell` names.
2. **Three files hold all of it** — `portal/estimates-v2.js` (PURE: `v2NormalizeLayout`, `v2Resize`,
   `v2GroupElements`, `v2ReviewProgress`, `v2Commands`, `v2Rank`, `v2StatTiles`; run in Node by `verify.mjs`),
   `portal/estimates-v2-ui.js` (the screen half; loads AFTER the page's own script and reads its globals) and
   `portal/estimates-v2.css` (after the page's styles). The assembler inlines the three (asserted, with the order).
   **Every CSS selector is under `body[data-ui="v2"]` or is a `.v2-` / `#v2` element that only exists while the
   workspace is on** (verify walks the file), so the file changes nothing when it is off.
3. **The page talks to it through ONE guarded call**: `v2Hook(name, a, b)` in `estimates-app.html` — a no-op unless
   `EST_V2.on`, wrapped in try / catch so a fault in the workspace can never stop a calculator, a save or a render.
   Six sites: `renderBlueprintWorkspace` (both exits, "workspace"), `renderBlueprintInspector` ("inspector"),
   `refreshCardResults` ("results"), `computeAllAndRefresh` ("computed"), the NAV click ("page"). **A new place the
   workspace must hear about is a new `v2Hook` call, never a `SHELL_MODE` branch and never a patched function.**
4. **It measures nothing.** Every figure is read through the page's own functions — `allLines`, `steelKg`,
   `formworkTotals`, `excavationSpoilTotals`, `blindingVapourTotals`, `summarizeReinforcement`, `summarizeByMaterial`,
   `bpTotalsOf`, `elementStatus`, `publishBlockers` — the figures the register shows (the browser test compares them
   before and after an edit). The screen half never calls `computeInstance`, `saveEstimateState`,
   `pushTakeoffToCloud` or `estimateStateSnapshot` (verify pins it).
5. **It saves nothing into a takeoff.** `estimateStateSnapshot` is unchanged (pinned). Panel widths, the dock height,
   what is open, the navigator's grouping and its folded groups live in this browser alone:
   `localStorage["gradcon-est-v2-layout"]`, always read through `v2NormalizeLayout` (limits, the calculator's 640 px
   minimum, rubbish = the defaults). The only takeoff changes it can make are the ones the cards already make — a
   review mark (`markReviewed` / `clearReview`, refused while assembly items are undecided), a tag (`setTag`),
   duplicate, add — through the same functions, followed by the ordinary `computeAllAndRefresh`.
6. **What it adds on screen**: the command bar (`v2-bar` / `v2-toolbar`: the existing header controls MOVED into two
   rows and put back on leaving — plus `v2-command`, `v2-review`, `v2-publish`, the panel toggles, `v2-focus`,
   `v2-layout`); the navigator's group-by select (`v2-group-by`), group headers (`v2-group`) and status dots, laid over
   the blueprint rows by MOVING the row nodes (their listeners stay); the inspector's action bar and tag boxes
   (`v2-insp-bar`, `v2-insp-tags`); two dividers (`v2-handle-nav` / `-insp`) and the results dock (`v2-dock`: tiles,
   tabs Lines / Warnings / Totals / Review, `v2-dock-grip`); the palette (`v2-palette`, Ctrl K); focus mode; drawers
   under 1100 px. "Drawings — phase 3" is shown greyed and says it is not built — never present a later phase as
   working.
7. **Going back**: the Layout menu (the look); `git revert` of the phase's commit or the checkpoint branch
   `backup/2026-12-10-estimates-v2-phase1` (the code); `backup/2026-12-10-pre-signin` (the live site before
   10 Dec 2026); the data snapshot `backup_20261210` is never restored on its own and nothing here needs it.
`verify.mjs` covers the layout limits, the grouping, the review progress, the commands and ranking, the tiles and the
wiring (tags and order, the hook's three behaviours run for real, the scoped CSS, the unchanged snapshot, the Settings
default); `test-est-v2.mjs` proves it on a synthetic takeoff with a mocked store (71 checks: off by default, on, the
bar, groups, inspector, review, tags, live tiles, the dock's four tabs, resize / hide / reload, the palette, focus
mode, a deliberate fault, 2560 / 1366 / 1024 px, reduced motion, and back to classic with the header and the takeoff
exactly as they were).

## Estimates cloud sync (read before touching saveEstimateState, syncFromCloud or kvPush)

Three rules, each learned from a real loss (18 Beach Road, 8 Sep 2026: a
second tab pushed its stale two-element copy over a five-element takeoff,
and the first tab pulled it back within six seconds):

1. **A tab never pushes a takeoff until it has reconciled with the cloud copy
   of that key this session** (`CLOUD_RECONCILED_KEY`, set by `syncFromCloud`).
   `pushTakeoffToCloud` is the ONE cloud writer for takeoff rows; edits made
   before reconciling are saved locally and go up afterwards
   (`PENDING_CLOUD_PUSH`). Pushes are serialised per key (`PUSH_STATE`) and an
   unchanged snapshot is never re-sent (`LAST_CLOUD_HASH`), so tabs cannot
   ping-pong echoes.
2. **Every push is conditional** on the row being unchanged since this tab
   last synced it (`kvPatchIfUnchanged`, PostgREST `updated_at=eq.`). On a
   conflict the other device's copy is kept as a cloud version
   (`other-device`) BEFORE this tab's live work goes up, and the estimator is
   told in the save-status line. This tab's in-memory work always wins — it is
   the human's latest intent — but nothing is discarded.
   **Takeoffs are compared by CONTENT** (`contentString` / `sameTakeoff` /
   `snapshotHash`): project, selected types, id counter and each instance
   minus its derived `results` and any `_`-prefixed UI flag, with keys
   canonicalised. Never compare raw JSON of a snapshot: different builds
   recompute `results` differently, and on 9 Sep 2026 two sessions re-saved
   and re-versioned each other every poll (288 "before-sync" versions in
   three hours) because of exactly that. `before-sync` versions are also
   capped at one per key per minute.
3. **Cloud versions are immutable and unlimited**: `keepEstimateVersion`
   writes `estimate-versions/<projectId>/<iso>-<source>.json` to the
   `gradcon-files` bucket on every 💾 Save, every N minutes while the takeoff
   changes (portal `quotesAutosaveMinutes`, 0 = off), before a cloud pull
   replaces local content that differs (`before-sync`), before any restore,
   and on every conflict. `📁 Projects ▾` lists them with restore. Nothing
   deletes a version. `scratchpad`'s `test-sync-safety.mjs` proves all three
   with two browsers on a mock cloud; keep it passing.
4. **A cloud fetch that FAILS is never "nothing in the cloud"** (9 Oct 2026,
   145 Harrisons Road: the Quotes tab was uploading a 7.5 MB row, the
   Estimates fetch of the open takeoff timed out at 8 s, `syncFromCloud` read
   the `null` as "no row" and pushed the blank placeholder over an
   18-element takeoff — restored from its 06:58 autosave version). `kvFetch`
   answers one of THREE things: a row, `null` (the cloud answered: no row),
   or `KV_FETCH_FAILED` (`kvFetchFailed(row)`: timeout, offline, 5xx — nothing
   is known). On failure `syncFromCloud` leaves the tab unreconciled (so no
   push can leave it), keeps a placeholder held from autosave, and
   `scheduleCloudRetry` asks again in 15 s; only a positive "no row" seeds the
   cloud from local state. `pushTakeoffOnce` with no `__syncedAt` stamp (this
   tab never synced the key) looks first and never writes blind: a failed
   look is no write, and a blank snapshot never replaces a cloud copy that
   has elements (kept as a `cloud-kept` version instead). Every other
   `kvFetch` caller treats the sentinel as "no row" harmlessly (it has no
   `.value`). A fresh browser's workspace is a PLACEHOLDER until that first
   answer (`awaitingCloudLoad`): `saveEstimateState` through the auto path
   (`computeAllAndRefresh` fires it on boot and on every edit) never commits
   an empty, unnamed placeholder — before this the boot recompute wrote a
   blank blob locally and lifted the hold before the cloud was even asked.
   `test-cloud-fetch-fail.mjs` proves all of it with a mock cloud whose fetch
   fails first and succeeds later. **The Quotes hook has the same rule**
   (`useStoredState`, 5th return `loaded`): a row that cannot be read, with
   no last-known copy standing in, leaves the hook NOT loaded — no save can
   run, the read retries on the save back-off — and `ProjectEditor` shows
   "could not be loaded … writes nothing until it has loaded" instead of an
   editable blank quote that the next keystroke would save as the whole
   project. `test-quote-load-fail.mjs` proves it.
5. **A blank workspace never replaces a takeoff with elements — with or
   without a sync stamp** (26 Oct 2026, Rye Fire Station: a tab held
   `<key>__syncedAt` = 08:55:19 but NO local copy; `syncFromCloud`'s "already
   current" shortcut trusted the stamp, lifted the placeholder hold, and the
   next save pushed the blank through the CONDITIONAL path, whose only check
   was the stamp — the 6-element takeoff became an 892-byte placeholder and
   "the last project is missing" from Estimates; recovered from the
   `before-sync` version). Four guards, all in `estimates-app.html`:
   `blankSnapshot(snap)` / `hasElements(v)` are the ONE readings;
   `pushTakeoffOnce` LOOKS FIRST whenever the snapshot is blank (not only
   when it has no stamp) and keeps the cloud copy as `cloud-kept` instead of
   writing, on the conflict path too (never the unconditional upsert with a
   blank); `syncFromCloud`'s stamp shortcut applies only when the tab holds
   the content (`!awaitingCloudLoad`, and never a blank workspace against a
   cloud row with elements) — otherwise the cloud copy is applied as for a
   fresh browser; `dropOrphanSyncStamp(key, loadedLocally)` deletes a stamp
   that has no local copy behind it, on boot and on `switchToTakeoff`.
   `test-blank-guard.mjs` proves all four on a mocked PostgREST holding the
   recovered takeoff.
6. **A browser copy OLDER than its own sync stamp never stands** (1 Nov
   2026, 425 Meakins Road: Boma HARD-REFRESHED mid-takeoff; the page booted on
   a `localStorage` copy that was older than the last push — three elements,
   id counter 4 — under a current `__syncedAt` stamp; `syncFromCloud`'s
   "already current" shortcut trusted the stamp, the stale copy stood and the
   next edit pushed it, conditionally and without conflict, over the
   four-element cloud row — Raft Slab B vanished; put back by merging the
   element from the 05:45 autosave into the live row). The shortcut now also
   requires the content on screen to BE the cloud copy: when
   `sameTakeoff(local, row.value)` is false, the local copy is kept only when
   it was SAVED AFTER the stamp (`LOCAL_LOADED_SAVED_AT[key]`, the copy's
   `savedAt` read in `loadEstimateState` BEFORE the boot's own first save
   rewrites it, then the stored `savedAt`; "newer" = more than a second after
   the stamp — those are edits the tab never managed to push), otherwise it is
   stale: the cloud copy is applied and the local one kept as a `before-sync`
   version, with a console warning. A `saveEstimateState` whose browser write
   FAILS (storage full) drops the stamp, so the next boot reads the cloud
   copy. `test-stale-local.mjs` boots the portal against a mocked PostgREST
   holding the recovered takeoff and proves the stale copy loses (the cloud's
   four elements on screen, a before-sync version, the first push carrying all
   four), an unpushed-edit copy still wins, and the dropped stamp.
7. **Derived `_` fields inside `data` are not content.** `takeoffContent`
   strips `_`-prefixed keys inside each instance's `data` (`_autoAreaM2`,
   `_concWasteAuto`, `_autoBlindArea`, `_autoInsArea`…) through
   `enteredData`, as it already stripped `results` and top-level `_` flags:
   the calculators write them on every compute and different builds write
   different values, so on 26 Oct 2026 a tab on the morning build and a tab
   on the afternoon build re-pushed the same takeoff at each other every
   second for half an hour (the `before-sync` cap held it to one version a
   minute). Every deploy day has two builds open somewhere; content must
   compare equal across them.

8. **The cloud check never pulls this tab's OWN save back over the typing**
   (22 Nov 2026, Boma: "while entering values, things jump out sometimes, in
   estimates changing or entering elements name and also typing values and
   also naming additional rebars and a whole cuts off and i have to retype
   sometimes 3 times before it stays"). `syncFromCloud` runs every 6 s and on
   every window focus, and two of its readings mistook the tab's live work for
   something older: (a) a write COMMITS in the database before its answer
   reaches the tab, and `__syncedAt` is only taken from the answer — a check
   landing in between saw "a row newer than this tab has synced", which was
   the tab's own save, applied it and rebuilt the card (`renderWorkspace`)
   under the cursor, dropping every character typed since that save went out;
   (b) the stale-browser-copy test of rule 6 ran on EVERY check, so a check
   landing while the screen was less than a second of typing ahead of the last
   save read "differs from the cloud and not newer" and put the cloud copy
   back. Three guards: `ownPushInFlight(key)` (`PUSH_STATE[key].running ||
   .queued`) ends the check right after the fetch, and again after the
   `before-sync` version is kept — the push's own conflict rule (rule 2)
   settles a real collision; the stale-copy test returns false once
   `cloudReconciled(key)` — it is a BOOT test, decided at the session's first
   reconcile of the key; and a cloud row whose CONTENT equals the screen
   (`sameTakeoff(localSnap, migratedRow)`) is adopted — stamp and
   `LAST_CLOUD_HASH` taken, `markReconciled` — with NO rebuild. A change made
   on another device is still pulled in when this tab is not mid-save.
   **A check that would rebuild the workspace must first rule out that it is
   looking at this tab's own work.** `verify.mjs` pins the three guards and
   their order; `test-typing-sync.mjs` runs a mock PostgREST whose PATCH
   commits at once and answers late (1.5 s, and 120 ms) while the check fires
   every 350 ms: before the fix every character of an element name was lost;
   after it the name, a dimension and an Additional Reinforcement description
   stay, the cloud ends on what was typed with no self-conflict, another
   device's change still arrives, an identical copy rebuilds nothing, and a
   stale browser copy still loses on a fresh load (13 checks).

9. **A full browser never fails a save** (Boma, 8 Dec 2026, on the header
   reading "Save failed — storage may be full/disabled": "what is this: i
   should be able to save files with no issues"). A browser gives one site
   about 5 MB of localStorage and EVERY app of the portal shares it (the
   Quotes frame, the library, the planner). The 53 live takeoffs were ~2.2 MB
   of state, but each also kept a local save history of up to ten FULL copies
   — one 280 kB takeoff's history alone was 2.8 MB — so the write of the open
   takeoff was refused. The work was never at risk (the cloud row and the
   cloud versions are written separately), but the line said "failed". Rules,
   all in `estimates-app.html` (block "ROOM IN THIS BROWSER'S STORAGE"):
   (a) **a save history is capped by SIZE as well as count** —
   `trimHistoryList(h, HISTORY_MAX_ENTRIES = 10, HISTORY_MAX_CHARS = 600000)`
   (pure: the newest that fit, always at least the newest), used by
   `pushSaveHistory`; `tidyBrowserStorage()` brings every history in the
   browser under the caps as Estimates opens, and the SHELL does the same on
   every page load (`tidyTakeoffHistories`, the same two caps —
   `window.gradconStorageTidy`), so the other apps get the room back without
   Estimates being opened. Every deliberate save also keeps an unlimited
   cloud version: the local history is a convenience, never the record.
   (b) **a refused write frees room and tries again** — `storeWithRoom(key,
   value, keepKey)` → `freeBrowserRoom(stage, keepKey)` over
   `roomPlan(stage, keys, keepKey, syncedKeys)` (pure, `ROOM_STAGES` = 5), in
   order of what is cheapest to lose: 1 other takeoffs' histories down to
   their newest copy; 2 those histories dropped (the open one's down to one);
   3 the Quotes dashboard's `gradcon-cache:summary:*` mirrors (re-read from
   the cloud); 4 the browser copy of ANOTHER takeoff the cloud holds, with its
   stamp (`localCopySynced`: a sync stamp, the cloud on, and no save after the
   stamp — it is read back from the cloud when opened); 5 the open takeoff's
   own history. **Never** the open takeoff, the saved-takeoffs list, the
   rates, a quote row, a scope / assumptions document, the pre-migration
   backup, or a takeoff copy the cloud does not hold yet (`verify.mjs` runs
   the plan). `saveEstimateState` and `saveProjectsIndex` write through it;
   `ROOM_LOG` is the test seam.
   (c) **the line says what is true.** When the browser still cannot take the
   takeoff, `showSaveStatus("cloud")` reads "Saving to the cloud — this
   browser's own storage is full" and `reportCloudOnlySave` follows the push:
   "Saved to the cloud <time> — this browser's own storage is full" once
   `LAST_CLOUD_HASH` is the snapshot's (a queued push is waited for), or "Not
   saved — this browser's storage is full and the cloud could not be reached
   …" — the ONLY case that is a failed save. The sync stamp is still dropped
   when the browser copy could not be written (rule 6), so a reload reads the
   cloud copy. "Save failed — storage may be full/disabled" remains only for a
   takeoff in recovery mode. The Rates Library and the Cost Planner carry
   their own save lines; they rely on (a) for room.
   `test-storage-full.mjs` (mock PostgREST, a browser filled to the brim)
   proves the histories trimmed on load, a 2.4 MB save going through with
   stages 2 → 3 → 4 freed in order, the unsynced takeoff / backup / list left
   alone, the cloud-only line, full-and-offline said as not saved, the next
   save landing, and a reload reading the cloud's copy (16 checks).

## Estimates provenance and status (Phase 2)

Data, not layout, so both layouts share it: `inst.entered[field] = true` is
recorded the moment a field is typed (`markEntered`); a field equal to
`defaultDataFor(typeKey)` and never typed reads as **Default**, never as
entered. `inst.review = {hash, at}` is written by "Mark reviewed"; the status
(Draft / Reviewed / Changed since review / Imported — verify) is DERIVED from
the hash on every read, so no edit path has to maintain it. `computeInstance`
normalises every warning to `{text, section}` and appends the generic checks
in `validateInstance` (cover vs section, spacing ≤ 0, openings ≥ host);
warnings never block a save. Manual overrides carry an optional `reason` next
to the quantity and `baseLine` copies it onto the line as `overrideReason`.
The blueprint-only chrome (header row 2, section rail, input chips, ↺ default,
inspector warnings/trace) all reads these; `refreshCardResults` → 
`refreshSectionRail` is the one refresh path.

## Estimates assembly checklist and 3D (Phase 2B, pad footing first)

The 3D model is a VIEW of the takeoff, never a second calculator.
`buildElementScene(inst)` (estimates-app.html) reads the same instance
fields and result lines the Quantity Register uses and returns a SceneModel
(`{units:"mm", nodes:[{id, role, geometry, included, ghost, visible,
fields}], dimensions, labels}`); the viewer in `portal/estimates-3d/main.js`
(Three.js 0.186.0, pinned, built by `vite.3d.config.js` into
`dist/assets/estimates-3d.js`) only draws it and never writes back. The
hosted portal fetches that file on demand from `location.origin + "/assets/…"`
the first time a 3D view opens; the standalone/offline copies embed it as
base64 through the `<!-- __GRADCON_3D_BUNDLE__ -->` placeholder (asserted by
the assembler). Run the full `npm run build` before `assemble-portal.mjs` —
the assembler rewrites dist/index.html in place and cannot run twice on it.

Two independent controls, by rule: **Include in estimate** is the card's own
canonical checkbox/field (the checklist's checkbox carries the same
`data-field`, so the calculator recomputes and only then is the scene
rebuilt); **Visible in 3D** (`VIS_3D`, session-only, never saved) hides the
object and can never change a quantity. `padComponents(inst)` is the one
component tree (Core / Suggested—review / Included / Excluded / N/A); a
suggestion becomes Excluded or N/A only through an explicit decision stored
in `inst.scope[id] = {decision, reason}`, and `markReviewed` is refused while
any suggestion is undecided — "not applicable" is never the same as "not
reviewed". `refreshCardResults` → `refresh3D` is the only scene refresh
path; `renderWorkspace`/`rerenderCardKeepTab` dispose the viewer first, so a
viewer never outlives its card. No WebGL → the SVG drawing and checklist
stay fully usable. `scratchpad/test-3d.mjs` proves parity, visibility,
decisions, disposal and the fallback; keep it passing. Extending 3D to other
element families waits on the owner's approval of the pad footing.

## Estimates data-entry power tools (Phase 3)

- **Numeric fields are `<input type="text" inputmode="decimal" data-num>`**,
  not `type=number`: `parseNumInput(raw, displayUnit)` is the ONE parser —
  a hand-written tokenizer/recursive-descent evaluator for `+ - * / ( )`,
  thousands separators and a trailing `mm|cm|m` suffix (converted into the
  field's display unit from `fieldDisplayUnit`). It never calls `eval` or
  `Function`; anything it cannot parse is shown red and NOT stored. The
  display normalises to the result on change. Arrow keys step (Shift ×10),
  Enter in a table row adds a row, Ctrl+D duplicates the row, pasting a
  column fills down. Manual-override cells stay `type=number`.
- **Undo/redo** is snapshot-based: `computeAllAndRefresh` calls
  `undoCommit(UNDO_CTX)`; keystrokes in the same field within 1.5 s coalesce
  into one step; `applyLoadedEstimateState` resets the history on any real
  load/sync/restore so undo never crosses another device's save. Undo runs
  through the normal save path, so the autosaved copy and the cloud follow.
  **Ctrl+Z inside ANY control is the browser's, never the app's** (1 Nov
  2026, 425 Meakins Road: Ctrl+Z pressed with the focus on a checkbox ran the
  whole-takeoff undo once per KEY REPEAT, stepped back past Raft Slab B's
  creation and the element vanished with no warning; the same tab kept
  pushing the row, so no `before-sync` copy was kept — it was put back from
  the 05:45 autosave by merging that element into the live row, with
  `before-restore` and `restore` versions kept): the document keydown
  handler ignores the key when the target is an INPUT, TEXTAREA, SELECT,
  BUTTON or contenteditable, undoes ONE step per press on the page itself
  (`e.repeat` does nothing more), and `undo()` / `redo()` — the key and the
  ↶ Undo button alike — run `confirmUndoRemoval`: a step whose snapshot
  lacks an element the takeoff holds (`undoWouldRemove`) asks first, naming
  the element(s), and keeps a `before-undo` version when confirmed; Cancel
  leaves the stack as it is. **The removal net**: `noteRemovedElements(key,
  snapshot)` runs on EVERY `saveEstimateState` — the first save that lacks an
  element the previous save or the loaded state held (`LAST_SAVED_SNAP`,
  baselined in `applyLoadedEstimateState`; `removedElementsBetween`) keeps
  that previous state as a `before-remove` cloud version and logs it
  (`REMOVAL_LOG`, the test seam), whatever removed the element — undo, the
  delete button, a bulk delete, a bug — so a copy seconds old always exists,
  never only the 10-minute autosave. `test-undo-guard.mjs` proves the
  checkbox / select / button cases, the held key, the question, Cancel and
  OK, and the net on an undo and on a delete.
- **Templates** (`gradcon-estimate-templates`, local + cloud row) copy
  configuration only (`templateDataFrom`: no overrides, import flags,
  derived `_` fields); adding one gives a new ID and no results/history.
  "Copy values from…" and "Duplicate — settings only" (`DIM_FIELDS` reset)
  live in the card's ⧉ Duplicate ▾ menu.
- **Tags** `inst.tags = {level, zone, pour}` are data (saved); the navigator's
  multi-select (`BP_MULTI`, session) drives `bulkApply` for tags, review,
  delete. Bulk review skips elements with undecided assembly items.
- **Register**: `registerFilteredLines()` is the one filter (the Elements
  picker — `REG_ELEMENTS`, a Set of instance ids or null for all, any mix of
  the workspace's elements ticked individually or per type group, carried in
  saved views as `els`, handed over from the blueprint bulk bar by
  `showElementsInRegister` — then selects, chips,
  search incl. warnings and tags); `regGroupKey` groups by element /
  material / category / level / zone / pour; totals show filtered vs whole
  project; rows jump to their source section (`openLineSource` →
  `lineSection`); saved views (`gradcon-estimate-register-views`) and hidden
  columns (`gradcon-estimate-register-cols`) are per-browser preferences;
  "Export filtered view" exports exactly the rows shown. **Materials
  Summary** (`summarizeByMaterial`, `renderMaterialSummary`): one row per
  group::material::unit for the rows shown — every concrete grade, bar size,
  mesh type, formwork type, blinding material… on its own line with net,
  final, kg and element count, an "All <group>" row when the units agree,
  a CSV export, and a click that sets the **Material** select
  (`filterMaterial`, `matKey(l)`, saved in views as `mat`).
  `concreteGradeStr` puts the per-grade split on element heads (card and
  register) and in the totals whenever more than one grade is present.
  **Formwork is totalled by UNIT** (`formworkTotals` → `{m2, lm, no}`,
  `formworkStr`): m² faces, lm edgeform / reveals / step-down faces and
  no. penetration trimmers are never added together — card head and tiles,
  register heads and tiles, the PDF totals and the m²-per-m³ sanity check
  all use it (before 23 Sep 2026 the metres and pieces were summed into
  "m²"). A Materials Summary group with mixed units closes with one
  "All <group> (<unit>)" row per unit.

## Estimates geometry options: wall shapes, stair forms, reinforcement by rate

- **Irregular shape — concrete volume override** (`concreteOverrideSection`,
  `applyConcreteOverride` in `computeInstance`, on EVERY element with a
  Concrete tab): `concVolOverride` > 0 replaces the element's own concrete
  line(s) with one entered-volume line (first line's material kept; blinding
  and "(reference only)" pointers untouched). It runs BEFORE `applyReoRate`,
  so a rate follows the entered volume. Formwork keeps its own override on
  the Formwork tab.
- **A slab's plan can be CIRCULAR** (26 Oct 2026, Grady: "slab area is
  currently rectangular assumed, allow for circular shapes also"): the slab
  Geometry tab's "Plan shape" select (`planShape`: `"rect"` = L × W, the
  default and every older takeoff; `"circular"` = `diameterM`, the Diameter
  box replacing L and W, `data-testid="circular-note"`; hidden on a precast
  panel set). `slabIsCircular(d)` is the ONE test — a sketched outline or a
  typed area wins over the select — and `slabChordM(d)` = π·Ø/4 the mean
  chord. Area = π·Ø²/4 (the concrete formula names it), `slabPerimM` = π·Ø
  (edge forms, the "Perimeter auto (π×Ø)" tick), a bar mat by spacing = Ø ÷
  spacing + 1 bars each the mean chord long (so its metres = area ÷ spacing,
  as on a rectangle; spec "(round slab — mean chord)"), joints across the
  diameter with dowels along the mean chord; the sketch draws a circle
  dimensioned "Ø N m". No diameter is a completeness warning, never a silent
  zero. `DIM_FIELDS` carries both fields. `test-circular-slab.mjs` proves the
  rectangle unchanged, the fields, the sketch, the area, edge forms, bars,
  joints, the warning and the mesh.
- **Strip footing footprint** (`footShape`: `"run"` = length × width, the
  default and every older takeoff; `"area"` = the plan area typed off the
  drawing, `footPlanArea` m² per footing — 30 Sep 2026). `stripGeom(d)` is
  the ONE reading (compute, render, diagram): in area mode concrete = area ×
  depth, blinding covers the area, the trench is the area widened by trench
  width ÷ width, while bars, cross bars, ligatures, formwork faces and
  starter runs follow the RUN LENGTH — the typed `length`, or area ÷ width
  when it is blank. Area mode with no area typed is a completeness warning,
  never a silent zero. **Footing formwork can be a typed perimeter** (strip
  and pad footings, `formMode`: `"faces"` = the ticked faces × run × depth,
  the default; `"manual"` = `formLm`, the formed perimeter / total formed
  length in lm per footing, × `formDepthMm` (blank = footing depth) —
  `manualFormworkUI` / `manualFormworkLines` are the ONE pair). Manual mode
  emits ONE m² line with the lm figure in its spec and notes — never an m²
  line AND an lm line for the same faces, which the order schedule and the
  Quotes bridge would price twice; no perimeter typed is a completeness
  warning.
- **In-ground tanks and pits dig and blind by default** (`TANKBOX_INGROUND`:
  Lift Pit, Sump Pit, Water Tank, Swimming Pool — 2 Oct 2026): the `tankbox`
  calculator is NATIVE excavation for those kinds (`hasNativeExcavation`),
  so the Excavation tab's option starts ticked and `computeTankbox` takes
  off "Bulk excavation" = (external footprint + `excWorkingSpace` each side)
  × (internal depth + base + blinding + `excExtraDepth`) plus bulked spoil
  (`NATIVE_EXC_LINE` strips both when unticked); blinding under the base
  slab is the external footprint (`tankboxExternal`, walls included; the
  generic `blindArea` override wins) and the presets seed 50 mm. A planter
  stays above ground: opt-in excavation, no blinding unless entered. A lift
  pit saved before this gains the dig on next open (no `excOn` = native =
  included) but keeps blinding off until it is entered — the card's
  Blinding tab turns it on.
- **A pad footing can be reinforced with TRENCH MESH STRIPS that fill its plan
  area** (18 Oct 2026, Grady: "pad footings should also have option of trench
  mesh to fill the area specified"): the Bottom Mat and Top Mat "Reinforcement
  type" selects carry a third choice, "Trench mesh strips — fill the plan
  area" (`botReoType` / `topReoType` = `"trench"`, fields `<p>TrenchType`,
  `<p>TrenchWidth`, `<p>TrenchLayers`, `<p>TrenchLayerTypes`,
  `<p>TrenchEachWay`, `<p>TrenchLap`). `trenchFillSel` offers the L-series
  meshes and square-mesh strips only (straight bars do not fill an area);
  `trenchStripWidthMm(type, typed)` is the ONE strip width — a typed width,
  else (bars − 1) × 100 mm for an L-series mesh (3 bar = 200 … 8 bar = 700),
  else 300 mm for a mesh strip; `trenchFillRun` is the ONE arithmetic: whole
  strips across the clear width (ceil((W − 2c) ÷ width)), each the clear
  length (L − 2c), "each way" adding the second set, a round pad taking
  π(Ø − 2c)²/4 ÷ width. The line is lineal metres of the product (unit `lm`,
  `massPerUnit` from `trenchReoMassPerM`), so the Reinforcement Summary, the
  orders schedule (6 m stock) and the Quotes bridge treat it exactly like a
  strip footing's trench mesh; `padComponents` reads the choice. No clear
  area is a completeness warning. `test-pad-trench.mjs` proves it.
- **A card's fields column clips its own overflow** (`.pane-fields`, `flex:2 1
  280px; min-width:0; overflow-x:auto`, beside the `.diag-host` sketch — 18 Oct
  2026, Grady: "the delete elements is hidden under the sketch and
  unclickable"): a table wider than the column used to slide under the sketch
  box, which then swallowed the clicks on its tail. The Additional
  Connections table (`table.rows.extra-conn`) is kept narrow enough to fit
  beside the sketch. **Its target can be TYPED** (`targetSelect(…, allowManual)`
  adds "✎ Type a name…" = `MANUAL_TARGET`, which reveals `extraConn[i].targetName`;
  `extraConnTargetLabel(r)` is the ONE reading the line, the duplicate-target
  warning and the "typed target with no name" completeness warning use), so a
  bar can connect to an element that is not on the takeoff.
- **Starter bars are set out as RUNS on slabs too, and any additional bar row
  can be set out along a run** (18 Oct 2026, Grady: "still not gotten the
  starter or additional bars part right. i want to be able to enter a length
  the starter runs, the spacing etc."). The slab calculator's Connections tab
  (raft, ground, suspended, roof slabs) now carries the shared
  `starterRunsUI` / `starterRunLines` the footings, beams and composites use
  — bar, "At a spacing along the run" (run m ÷ spacing mm + 1 end bar × rows)
  or "Total number", embedment, projection, cog, cast / epoxy — with the
  default run = `slabPerimM(d)` (the ONE perimeter reading: typed override,
  sketched outline, else 2 × (L + W); the 5th `starterRunsUI` argument names
  it in the placeholder). A slab saved with the old single "Starter bars in
  from footing/wall below" count is migrated lazily by `starterRunsOf` into
  one run by total number, so it prices as before. **Additional Connections**
  rows carry `mode` ("count", the default, or "spacing" with `runM`,
  `spacing`, `rows`): `extraConnCount(r)` is the ONE bar count
  (`extraConnSetOut` the words on the line), a spacing row with no run prices
  nothing and is a completeness warning. **Additional Reinforcement /
  Elements** rows carry `runM` and `spacing` columns ("Run (m)", "@ (mm)"):
  `addlRowSetOut(r)` = run ÷ spacing + 1 when both are typed and
  `addlRowCount(r)` = that × the typed count (blank = one run), else the
  count — `addlRowQty`, `addlRowEach` and the compute formula all read it, so
  "N12 starters @400 over 12 m, 900 each" is 31 × 0.9 m without counting by
  hand. **A TYPED numeric box that rebuilds the card (`inpNumR`, or any
  `data-num` input with `data-rerender`) rebuilds on blur / Enter, never per
  keystroke** (same day, Grady: "entering run cell is too tight and doesnt
  allow me see what has been entered and also doesnt allow decimals"): the
  card's `input` handler stores and costs the value at once and marks the box
  `rerenderPending`; the `change` handler runs `rerenderCardKeepTab`. A
  per-keystroke rebuild threw the focus away and normalised "5." to "5".
  Selects and checkboxes still rebuild on the event. The Additional
  Connections set-out shows "= N bars" live through `refreshExtraConnCount`.
  `test-slab-starters.mjs` proves all three, the typed decimal and the fit.
- **A dowel can be a bar, or a PIECE of trench mesh or sheet mesh cut to a
  typed section** (26 Oct 2026, Grady: "i want dowels to have option of sheet
  and trench reinforcement", then "i want an extra where i can specify the
  length and width of section where the sheets or trench meshes can be
  entered and used as dowels"): the slab's Joint dowels (`dowelDia`) and every
  step-down dowel (`sdDia` on the slab, beam, wall and stepped strip footing)
  are chosen through `dowelProductSel` — a bar size (spacing, bar length and,
  on a step, the bar-shape sketch as before), an L-series trench mesh, or a
  square-mesh sheet. `dowelProduct(v)` is the ONE reading of the stored value.
  A mesh product is a PIECE at every dowel position (the same positions a bar
  would take: joint width ÷ spacing + 1 per joint, step run ÷ spacing + 1 per
  step × the beam / wall count): `dowelProductFields` asks the piece length
  across the joint (`<prefix>PieceL`, blank = `DOWEL_PIECE_L_MM` 600) and, for
  a sheet, the piece width along it (`<prefix>PieceW`, blank =
  `DOWEL_PIECE_W_MM` 300; a trench mesh is its own width). `dowelPieceLine` is
  the ONE line: trench pieces = count × length in lm with `massPerUnit` from
  `trenchReoMassPerM` (so the kg totals, the orders schedule in 6 m lengths
  and the Quotes bridge treat it as a footing's trench layer); sheet pieces =
  count × length × width in m² with `sheets` (whole sheets after waste) and
  the mesh kg/m². `sdBarShapeIf` draws the sketch only for a bar. The kerb's
  joint dowels stay bars (a kerb joint is a profile wide). **The bridge
  prices an L-series line by NAME** (`estimateImport.js`): a Reinforcement /
  Connections / Joints line in lineal metres whose material is a TRENCH MESH
  catalog product ("4 Bar-L12TM") lands on that product in METRES, marked
  as metres (24 Nov 2026 — the Quotes row buys the whole `TRENCH_STOCK_M` =
  6 m lengths itself; until then the bridge wrote `ceil(lm ÷ 6)`), and a Joints / Connections m² line
  whose material is a sheet mesh lands on SQUARE MESH like a Reinforcement
  one; only an SL/RL sheet code on a trench line stays flagged.
  `test-dowel-products.mjs` proves the three products on the joints (the
  typed section too), the step-down of a slab, a beam ×2 and a stepped
  footing; `verify.mjs` the bridge.
  **Mesh dowel pieces are also a DISTINCT table on every element's
  Connections / Dowels tab** (Grady, same day, after looking there for them:
  "still not there, just make a distinct different line for it"):
  `renderMeshDowelRows(inst, where)` (`data-testid="mesh-dowels"`,
  `data-where`), rendered TWICE over the ONE `meshDowels` array — on the
  Additional / Allowances tab right under Additional Reinforcement (Grady,
  same day: "still missing" — the two places he named were "additional
  reinforcement or dowels") and on the Connections / Dowels tab after the
  Additional Connections, with a note that they are the same rows — one row per
  joint or step: a name, a product (`meshDowelProductSel`: sheet mesh and
  trench mesh ONLY, no bars), run (m) and spacing (mm), or a typed number
  (which wins — `meshDowelCount(r)` is the ONE count, `meshDowelSetOut(r)` the
  words), piece length and, for sheet mesh, piece width (blank = 600 × 300;
  a trench row's width cell reads "mesh width"), and the live piece count.
  `computeMeshDowels` in `computeInstance` emits ONE Connections line per row
  through `dowelPieceLineAt` (the core `dowelPieceLine` now wraps:
  `(inst, def, group, product, count, Lmm, Wmm, spec, formula)`), spec "Mesh
  dowel pieces — <name> — N × <product> …"; a row with no pieces is a
  completeness warning and no line. `inst.data.meshDowels[]` = `{name, type,
  runM, spacing, count, pieceL, pieceW}` (the `addRow` / `delRow` template
  rule, saved with the takeoff). Independent of the calculators' own joint
  and step-down dowel products above — a joint priced on one must not also be
  listed on the other. `test-mesh-dowel-rows.mjs` proves the table on seven
  element types, both products, the typed number, the warning, the delete and
  the save. **An Additional Reinforcement / Elements row can itself be mesh
  pieces**: its "Bar / mesh" select is `addlProductSel` (= `dowelProductSel`:
  bars, trench mesh, sheet mesh) and the table carries a "Width each (mm)"
  column (`widthMm`, shown for a sheet mesh, "mesh width" on a trench row,
  "—" on a bar). `addlMeshProduct(r)` is the ONE reading (a Reinforcement /
  Connections row whose product is not a bar); such a row is `count` pieces
  of `lengthMm` (× `widthMm`, blank = 600 × 300) through `dowelPieceLineAt`
  (sheet → m² + whole sheets; trench → lm), or — with a typed "Area each" on a
  sheet row in m², or typed metres on a trench row in m — that figure × the
  count; `addlRowEach` reads the piece section so the Total cell agrees. Bar
  rows are unchanged.
- **Retaining walls** also carry a plan shape (`planShape`: straight, curved —
  `planRadius` × `planAngle` gives the developed length, or irregular —
  the developed length is typed), a battered stem (`stemBatter`: mean of
  `stemT` and `stemTt`) and a footing footprint (`footShape: "area"` uses
  `footPlanArea` × depth; excavation oversizes that footprint).
- **Retaining wall stems** (`retStemGeom(d)`) come in four elevation shapes:
  uniform, tapered (`stemH` → `stemH2`), stepped (up to six `segL/segH/segT[/segTt]`
  segments — each its own height and thickness, lengths summed into the wall
  length, stem volume = Σ l × h × t) and manual (`stemArea`, an
  irregular face measured off the drawing). Stem concrete = face area ×
  thickness, stem formwork = 2 × face area, vertical bars = 2 faces × bars
  along the length × (average height + 0.4 lap), horizontal bars = 2 faces ×
  (face area ÷ spacing + one bottom row). A uniform wall reduces to L × H;
  before 17 Sep 2026 the stem bars counted one face vertically and used the
  wall length as the row count horizontally, so those two lines changed for
  existing takeoffs (review status flags it).
- **Wall elevation sketch** (`elevationSketchUI`, `elevGeom`, `elevSVG`,
  sketch-pad mode `"elev"`; fields `elevOn`, `elevDirs`, `elevLens` in mm —
  its own fields, never the slab's `outline*`): the concrete wall and the
  retaining wall stem (`stemShape: "sketch"`) price off a FACE drawn on the
  sketch pad and straightened into sides A, B, C… whose true lengths are
  typed; the labelled drawing shows every side's length, every corner's
  interior angle (editable through `data-elevang`, later sides turn with
  it), the overall length and height as dimension lines and the shoelace
  area, with a misclose warning over 25 mm. Concrete wall: concrete = face
  area × thickness, formwork = area per face, vertical bars along the
  overall length at the AVERAGE height, horizontal bars = area ÷ spacing +
  one bottom row. Retaining wall: the face area, overall length (straight
  plan) and tallest height come from the sketch. The generic closed-shape
  helpers (`shapePts`, `shapeArea`, `shapeBounds`, `shapeCornerAngle`,
  `setShapeCornerAngle`) are what any future face sketch should reuse.
  `straightenClosed(stroke, square, smart)` is the ONE stroke → polygon
  reader for closed sketches (slab outline and wall face): with `smart`
  (wall faces) a side within 15° of level or plumb is squared and any other
  side keeps its slope to 5°, so a raked top survives "Square corners"
  (23 Sep 2026: it used to flatten into a rectangle); the pad previews the
  reading over the stroke on pen-up. `elevAreaM2` is the face-area
  override: it beats the sketch and length × height, and with no sketch the
  wall's own length and height still set the bar counts. Typing a side
  length or the override refreshes `.elevHost` live through the field
  handler, like the slab's `.outlineHost`.
- **The retaining wall takes every parameter of a typical schedule** (Grady,
  19 Nov 2026, on the RW1–RW3 details — 140 / 190 mm core-filled blockwork on
  a keyed footing, with the schedule H1–H4, B1–B3, 'Y' bars, 'X' bars:
  "retaining walls take off should capture all of these parameters"). All new
  fields are off / blank on a new wall and absent on an older takeoff, which
  prices as it did but for the one correction below.
  **Stem construction** (`stemType`: "insitu", the default, or "block";
  `retIsBlock(d)`): a BLOCKWORK stem's thickness is its block (`blockUpper`,
  `RET_BLOCKS` — 140 mm 15.01, 190 mm 20.01, 190 mm H-block 20.48, 290 mm
  30.48), its only concrete is the CORE FILL = face area × the grout to fill
  1 m² of wall (0.054 / 0.083 / 0.100 / 0.180 m³, `BLOCKS_PER_M2` = 12.5 —
  **the Concrete Masonry Association of Australia's published figures, CM01
  Concrete Masonry Handbook 2019 section 7, never a remembered number**;
  `groutUpperM2` / `groutLowerM2` type a supplier's own, `coreFillPct` the
  share of cores filled, blank = 100) on its OWN concrete line at `coreGrade`
  (blank = the footing grade), the footing + key on another ("Footing + key
  (blockwork stem)"); the blockwork is listed by width under a `Masonry`
  group in m² with the block count in the notes (`blockList`, unset = on); it
  is never formed and takes no waterstop; the battered-thickness tick is
  hidden. **A thicker lower section** (`stemLowerH` — the schedule's H4 —
  with `blockLower` on blockwork or `stemLowerT` in-situ): `retStemGeom`
  returns `lowerArea` / `upperArea` / `Tlow` / `groutVol`, the bottom H4 of
  the stem at its own thickness (each stepped segment capped at its own
  height), 0 = one section. **Reinforcement**: `retStemFaces(d)` — the stem's
  'X' (vertical) and horizontal bars on one face or two (`stemReoFaces`; unset
  = two in-situ as before, one in blockwork); `yOn` 'Y' starter bars cast into
  the footing (`yDia`, `ySp`, `yLap` 600, `yLeg` 300, `yEmbed` blank = footing
  depth − cover: one bar per spacing along the wall, each leg + embedment +
  lap) — with Y bars on the vertical bars are the stem height only, off they
  keep the 400 mm into the footing; the older spec strings ("Stem vertical
  bars (both faces, incl. lap into footing)") are kept exactly where nothing
  new is chosen, because the manual-override key is built from the spec;
  `footMeshOn` a mesh over the footing footprint in whole sheets;
  `footBotXOn` / `footBotYOn` (unset = on) switch each bottom bar set.
  **Correction**: the footing's distribution bars ("Y", running along the
  wall) are counted ACROSS the footing width (`bars(..., spanM)` with
  `footW`) — until this day both bar sets were counted along the wall, so a
  10 m wall on a 1.8 m footing read 51 distribution bars × 10 m instead of
  10 × 10 m; an existing takeoff's distribution-bar metres drop accordingly
  (review status flags it). **Behind the wall** (the Excavation tab):
  `agiOn` / `agiRunM` an agi drain line in metres (`Drainage` group, blank =
  the wall length; kept when excavation is excluded); `backfillMat` names the
  backfill ("Backfill (behind wall) — free-draining granular" — the lead is
  kept so `NATIVE_EXC_LINE` still strips it); `backfillBaseW` and
  `backfillBatter` make it the wedge L × D × (base width + batter × D ÷ 2), a
  vertical cut over the heel when both are blank, as before; `batterExcOn`
  adds that wedge as "Bulk excavation — Batter behind the wall" with its
  bulked spoil. `stemXypex` adds the waterproofing additive line at the
  stem's (or core fill's) volume, as the shotcrete wall does. The Geometry
  labels carry the schedule's letters (H1 stem height, H2 footing depth, H3
  key depth, H4 lower section, B1 footing width) and say that engineers
  letter the remaining B dimensions differently; one element per schedule
  row. The bridge prices the core fill by grade and the bars and mesh as
  usual; the blockwork, agi drain and backfill lines arrive flagged for a
  manual pick (no catalog row). `verify.mjs` pins the published figures and
  runs `retStemGeom` out of the page source; `test-retwall-params.mjs` prices
  the RW1 1201–1600 row end to end.
- **Retaining wall scope** (`incStem`, `incBase`, both true when absent):
  the estimator prices the stem alone or the base alone — `baseOff` (a
  linked footing OR base excluded) drops the footing concrete, key,
  footing bars, footing formwork and excavation; `incStem` false drops the
  stem concrete, stem bars, stem formwork, waterstop and dowels out;
  backfill stays (site work); both off is a completeness warning.
- **Retention Walls** is its own library group (Retaining Wall, Shotcrete
  Wall — moved out of Ground Structure 22 Sep 2026; `stage` on their lines
  follows the group name). The shotcrete wall's Connections tab has two
  clickable ties: `slabTieOn` (horizontal bars into a slab — `targetSelect`
  filtered to `slab`, bars = L ÷ spacing + 1) and `pierDowelOn` (dowels
  into adjoining bored piers — filtered to `pier`, piers = typed or the
  linked pier element's qty via `shotPierCount`), each emitting one
  Connections line counted on the wall only.
- **A raft's extra edge / internal beam can start as a COPY of a beam
  already worked on** (11 Oct 2026, Grady: "RAFT edge or internal beam should
  have option to duplicate the beam already worked on rather than starting
  with a new beam"): the Edge Beams and Internal Beams tabs carry "⧉ Duplicate
  edge beam 1 (above)" beside "+ Add another" (only while that primary beam is
  switched on — `primaryBeamOn`) and every extra group's header carries
  "⧉ Duplicate this beam". `extraBeamGroupFromPrimary(d, arrName)` maps the
  primary beam's flat fields onto a group with the same mapping `computeSlab`
  prices it by; `duplicateExtraBeamGroup(g, idx, arr)` deep-copies a group.
  Both carry EVERYTHING — section, depth mode, cover, grade, bar sets, trench
  mesh layers, ligature zones, formwork, trench — except the run length,
  which is blanked: the runs ADD, so a copy that kept its run would buy the
  beam twice the moment it was added (a blank run prices nothing). Names go
  "<name> (copy)", "(copy 2)" … through `copyName`, never "(copy) (copy)".
  The `dupBeam` click action is next to `addRow` / `delRow`.
  `test-beam-dup.mjs` proves both tabs, the pricing once a run is typed and
  the independence of the copied bar sets.
- **Slab beam grades** (`slabBeamGrade(d, g, part)` is the ONE reading —
  26 Oct 2026, Grady: "raft beams concrete grade could be different from the
  slab grade"): an extra beam group's own `grade`, else the primary beam's
  own box on ITS tab (`edgeBeamGrade` on Edge Beams, `beamStripsGrade` on
  Internal Beams — `part` "edge" / "strips"; the box's label says what blank
  means), else the shared `beamGrade` on the Concrete tab (edge and wall
  thickenings read this one), else the slab `grade`; the slab line and the
  blinding keep their own grades, so the pour schedule separates the
  products. `test-raft-blinding.mjs` proves the three boxes and the
  fall-through.
- **Additional Reinforcement / Elements rows** (`addlRowQty` / `addlRowEach`,
  on every element): the COUNT multiplies whichever "each" value the unit
  reads — length each (m), area each (m², m³), else qty each (no., kg, item).
  A blank count is one; a count with nothing to multiply is pieces only on a
  "no." row; no description or no quantity = not on the takeoff. Before
  23 Sep 2026 the typed qty ignored the count on no./kg/item rows. **A steel
  row (Reinforcement / Connections with a bar size) counted in no. WITH a
  length each, or weighed in kg, is that bar's steel** (6 Oct 2026, Grady:
  "additional reinforcement doesnt seem to add up or shown in the material
  summaries"): material = the bar, `lengthM` = pieces × length, kg through
  `massPerUnit` (1 for a kg row), so the card kg, the Reinforcement Summary,
  the Materials Summary and the orders schedule all count it; a no. row with
  no length (chairs) stays a plain counted item. Selects in
  any `table.rows` keep their own width (`width:auto`, capped at 260 px) so a
  crowded row can never crush the bar-size dropdown to a sliver.
  **Every row carries a "×" MULTIPLIER, can be duplicated, and totals live**
  (1 Nov 2026, Grady, typing on this tab: "the final number doesnt add up
  realtime but takes time and that was what prompted me to refresh", "i
  should also be able to duplicate a row", "add a number multiplier that
  multiplies the row by the entered value"): `r.mult` (the "×" column before
  Total; blank or 0 = 1, so older takeoffs are unchanged) multiplies the WHOLE
  row — `addlRowMult(r)` is the ONE reading, applied in `addlRowQty` and on
  the mesh-piece count, and the register formula leads with it ("3×20×1200mm",
  "4×2=8 × 600 × 300 mm"); the row's ⧉ (`addlDup`) deep-copies the row right
  under itself, every cell kept; the Total cell (`data-addl-total`) is
  rewritten on every keystroke by `refreshAddlRowTotal` (the card's `input`
  handler, beside `refreshExtraConnCount`) instead of waiting for a card
  rebuild. **Hidden pages are not rebuilt per keystroke**: `computeAllAndRefresh`
  renders the Quantity Register and the Export summary through
  `renderPageIfOnScreen` — only while that page is `active`; otherwise
  `STALE_PAGES[id]` is set and the NAV handler's render on the tab switch
  clears it (`renderRegister` / `renderExportSummary` clear their own flag).
  Before this every keystroke on a 20-element takeoff rebuilt the whole
  register table and the export summary behind the workspace. The compute,
  the undo step, the head stats, Project Geometry and the save are still
  immediate. `test-addl-rows.mjs` proves the live Total, the stale flag and
  the single rebuild on opening the register, the multiplier on a bar and a
  mesh row, the duplicate and the save. **The table is in ONE view, never a
  sideways scroll** (same day, Grady: "i dont want to scroll sideways but see
  all entries in one view"): on the Additional / Allowances pane the sketch
  stacks UNDER the fields (`.pane[data-pane="addl"] > .pane-body` is a column;
  the fields pane's inline `flex:2 1 280px` basis is overridden with
  `!important`, or in a column it becomes a 280 px HEIGHT and clips the rows;
  since 19 Nov 2026 — "DETAILS CUT towards the right" on a raft's edge beam
  bar sets — the slab's Edge Beams and Internal Beams panes stack the same
  way, and both bar-set tables carry `class="rows barsets"` with the
  anchorage selects capped at 150 px so the lap tick and ✕ are never cut off)
  so the table takes the card's whole width, and `table.rows.addl` sizes each
  cell to its figure (52 px numbers, 62 px lengths, 42 px waste / ×, selects
  capped at 118 px, the description cell takes the rest). `test-addl-fit.mjs`
  measures no overflow and every row on the page at 1280 and 1366 px.
  **A run with NO spacing is the bar's own LENGTH, and a zero Total says why**
  (12 Nov 2026, Grady, on a capping beam's "Start Horizontal" row — count 4,
  run 16 m, × 2 reading 0: "total didnt update realtime as instructed before".
  The cell WAS live; the rules had nothing to multiply, because a run was read
  only with a spacing): `addlRunAsLength(r)` — a row in metres with a run
  typed and no spacing, no length each and no qty each — makes the run the
  length of each piece, so `addlRowEach` answers the run and the row is count
  (blank = 1) × run × the multiplier: 4 × 16 m × 2 = 128 m (register formula
  "2×4×16 m run"; a trench-mesh row the same in lm). With a spacing the run
  sets pieces out as before; a length each or a qty each beats the run; a
  no. row still counts pieces. `addlRowHint(r)` is the ONE reading of why a
  row with figures on it totals 0 ("type a Len each (mm), or a Run (m) with no
  spacing", "a spacing needs a Run", "type an Area ea", "type a Qty ea"): the
  Total cell shows "0 ⓘ" in amber (`td.tot.need`) with the reason on hover,
  painted by the card build and by `refreshAddlRowTotal` alike, so a zero is
  never mistaken for a stale figure. `verify.mjs` runs the real functions out
  of the page source; `test-addl-run-length.mjs` types Grady's rows.
- **Excavation is the estimator's decision on every ground element**
  (`isGroundElement` = library group Foundations / Retention Walls / Ground
  Structure / Ramps / External Works / Special Items, never the generic
  calculator; `excavationOptionSection` heads the Excavation tab,
  `applyExcavationOption` runs in `computeInstance` BEFORE
  `siteAllowanceLines` so an overbreak % follows it). Calculators that have
  always dug (`NATIVE_EXC_CALCS`: strip/pad footing, pile cap, pier,
  retaining wall) keep digging until `excOn` is false, which strips their
  excavation, spoil, drilled/bored spoil and backfill lines
  (`NATIVE_EXC_LINE`) — an existing takeoff is unchanged. Everything else
  (slabs, beams, tanks, kerbs, stairs) adds nothing until `excOn` is true,
  then ONE bulk excavation = (footprint from `elementFootprintM2`, or the
  typed `excAddArea`, oversized `excAddOversize` each side as a square of
  the same area) × `excAddDepth`, plus spoil at `excAddBulk` or the project
  bulking; a blank depth or unknown area is a completeness warning, never
  a silent zero.
- **Ligature zones ALWAYS cover the whole run** (`ligZoneSpans(zones, runMm)`,
  the ONE reading for the standalone beam, every slab beam group — edge
  beams, internal strips, extra groups — and both beam diagrams; 6 Oct 2026,
  Grady: "these bars in beam ligatures dont add up to the overall
  reinforcement counts. code it in to count always"): a typed zone length
  stands, zones with no length share the rest of the run equally, and when
  every zone is typed but they fall short of the run the remainder is
  counted at the LAST zone's spacing — the line's spec says "incl. N m
  uncovered run" and the formula shows zone + rest. Before this a lone
  "General 10000" zone on a 60 m run counted ligatures over 10 m and the
  other 50 m had none. `test-lig-zones.mjs` proves it.
- **Irregular Concrete Constructions** (library group; `composite`
  calculator — `compositeDefaults` / `renderComposite` / `computeComposite`
  / `diagComposite`; items hearth, plinth, compositeassembly): ONE element
  built from parts — `slabs[]` (each L × W or a plan-area override, thickness,
  own grade or the element grade, mesh × layers or bars each way, edge
  formwork by the metre with an entered-length override, optional soffit
  formwork and blinding) and `walls[]` (each L × H × T, own grade, vertical
  and horizontal bars × reinforced faces with the wall calculator's 0.4 m
  lap, formed faces 0/1/2 + ends), plus the SHARED starter runs
  (`starterRunsUI` / `starterRunLines`, elemLenM = the longest part) for
  starters in as many locations as the detail shows. One register line per
  part, labelled with the part's name; a part missing its dimensions is a
  completeness warning, never a silent zero. `addRow` templates `slabs` /
  `walls`; the group is a ground group (excavation option, footprint = the
  first slab). Starter runs everywhere gain `fix` = cast / epoxy: epoxy adds
  a "Drill & epoxy" Connections line in no. (one hole per bar,
  `massPerUnit: 0`) beside the bar line. A run also carries `cog` (mm, blank =
  straight) added to every bar's cut length, so the typical note "N16
  STARTER BARS @ 400 MAX CTS, ALL FACES, COG 300, DRILL & RAMSET CHEMSET REO
  502, 150 EMBEDMENT INTO SLAB" (Grady, 6 Oct 2026) is one run: N16, 400,
  2 rows, embed 150, projection = the lap, cog 300, epoxy. The bridge lands
  the holes line on the SAW CUTS & DOWELS "ChemSet hole only" allowance
  (`CHEMSET_HOLE_PRODUCT` in `estimateImport.js`, verify-covered) beside the
  bar metres on PROCESSED BAR; the band also carries cogged ChemSet starter
  bars N12–N24 each (150 / 200 embed, 300 cog) and N12–N20 per lm PER FACE
  @400 / @300 / @200 — "all faces" of a wall is 2 × the lm. Quotes mirrors the group as the
  `IRREGULAR CONCRETE CONSTRUCTIONS` category (hearth_fireplace_base,
  plinth_machine_base, irregular_concrete_assembly; `labour: "composite"`)
  and `ESTIMATE_TYPE_MAP` bridges the three Estimates labels onto them.
- **Concrete wastage goes by WORK TYPE** (2 Oct 2026, Grady's table):
  `CONC_WASTE_CLASSES` in `estimates-app.html` — large slabs / well-controlled
  pours 2.5% (typ. 2–3%), footings / pile caps / beams / walls 5%, concrete
  against excavated ground 7.5% (5–10%), bored piles 10% (5–15%+), shotcrete /
  irregular surfaces 15% (10–20%+) — each a whole percent edited in the Rates
  Library's "Concrete wastage by work type" panel (`global.concreteWaste*Pct`,
  `verify.mjs` keeps the two lists and defaults identical) and read LIVE by
  `refreshReoAllowances` into `CONC_WASTE`. `autoConcWasteClass(def)` is the
  class a calculator implies (pier → pile, shotwall → shotcrete, slab → slab,
  everything else formed), written to `inst.data._concWasteAuto` by
  `computeInstance` / `buildCard`; the Concrete tab's `concreteWasteClass`
  select overrides it per element and `concreteWasteOverride` (a typed %)
  beats both. `concWastePct(d)` is the ONE reading. `PROJECT.concreteWasteMode`
  = `"class"` (new projects) or `"flat"` (one `concreteWaste` % everywhere —
  `applyLoadedEstimateState` sets it on any takeoff saved without the field,
  so nothing re-prices on its own; the estimator switches the basis in
  Project Setup). The PDF prints `concWasteModeStr()`. **The rule is stated
  expressly in the library**: its "Concrete waste class by Estimates element
  type" table (`EST_WASTE_TYPES`, a MIRROR of Estimates' `LIBRARY` ids,
  labels, groups and built-in classes — `verify.mjs` fails on drift) shows
  every type's class and lets Grady move a type to another class
  (`global.concreteWasteClassByType`, only the moved types stored; "Reset
  all to built-in"); `autoConcWasteClass` reads that map (`CONC_WASTE_TYPE_MAP`,
  refreshed with the percentages) BEFORE its calculator rule, so a moved
  type re-prices every element still on Auto, live. **Re-applying later**:
  the Workspace toolbar's "♻ Apply library waste settings…" dialog
  (`openWasteApplyDialog` → `applyLibraryWasteSettings(ids, {clearOverrides,
  useClassBasis})`) and the blueprint bulk bar's "♻ Library waste class"
  (`bulkApply("waste")`) put chosen elements back on Auto, optionally clear
  typed % overrides, and can move a flat-basis project onto the work-type
  basis; nothing else on the element changes.
- **Precast / tilt-up panels are measured like a SLAB** (26 Oct 2026,
  Grady: "for precast panels, i want to be able to enter areas manually and
  also allow sheet materials and all types of reinforcements etc, more like
  the slab entries"): `precastpanelmeasured` ("Precast / Tilt-up Panel
  (measured — total area, mesh, bars, edge forms)", group Precast / Tilt-up,
  `calc: "slab"`, `slabCategory: "Precast Panel"`, `suspended: true`,
  `precast: true`) sits beside the old supply-and-fix allowance, which is
  unchanged. `slabDefaults("Precast Panel")`: `manualArea` on (the area typed
  is the TOTAL of all panels), `qty` = the number of panels (Project
  Geometry's count), no soffit formwork (cast on a bed), no joints, every bar
  block on the "area covered × layers" method, no top mat by default; being
  suspended it never blinds, lays base or membrane, and its group is not a
  ground group, so it never digs. The Geometry tab carries the precast note
  (`precast-note`), the panel count and the relabelled area / edge-length
  boxes. **Edge forms**: `slabPerimM` with no typed edge length on a manual-
  area panel set assumes n equal SQUARE panels (4·√(A/n)·n) and
  `computeSlab` flags it (`precastPerimAssumed` — completeness) until the
  total edge length is typed as the perimeter override. **Bars**: the bar
  blocks stay usable under manual area on a panel (`precastBlk` /
  `precastCalc` — elsewhere a manual-area slab forces the sections table):
  the only Method is "By area covered × layers" and `areaBarGeom` reads a
  blank area as the whole panel area; sections, by-rate, by-area, mesh,
  additional rows, starters and connections all work as on a slab. **Sheets
  and trenches** (same day, Grady: "bar type should allow for sheets and
  trenches … for the precast panels"): the Mesh block is the sheets; the
  panel's Reinforcement tab also carries "Trench mesh / strips / stock bars
  along the panels" (`panelTrenchOn`, `panelTrenchType` through the shared
  `trenchMeshTypeSel`, `panelTrenchRunM` blank = the panels' edge length,
  `panelTrenchLayers`, `panelTrenchLap`) — one `part: "extra"` line per
  product (trench / strip lm through `trenchReoMassPerM` at the panel
  thickness, stock bars through `stockBarLayerLine`), kept under every
  reinforcement method. Whole-sheet counts carry a 1e-9 epsilon
  (100.8 ÷ 14.4 once rounded up to 8 sheets). The
  generic spacing sanity check skips `jointSpacing` (metres) — before this
  every slab and kerb carried "Unusually tight spacing of 6 mm". The library's
  `EST_WASTE_TYPES` and `DEFAULT_COVERS.slab["Precast Panel"]` = 30 carry the
  type; `test-precast-panel.mjs` proves the defaults, the concrete / mesh /
  bars, the assumed edge, the typed edge and the by-area method.
- **Precast / tilt-up panels are wired through BOTH apps** (Grady, 9 Nov
  2026: "include precast panels in the estimates and the quotes with all
  geometry applicable etc and wire it in"). **Estimates**: the measured panel
  (`precastpanelmeasured`, the slab calculator's "Precast Panel" category)
  carries a **Panel schedule** on its Geometry tab (`panelSchedule` tick,
  `data-testid="panel-schedule"`; `panelRows[] = {mark, qty, hMm, wMm,
  openM2}` through the `addRow` template `panelRows`, which is matched BEFORE
  the generic `/Rows$/` rule): `panelScheduleTotals(d)` is the ONE reading —
  count = Σ qty, gross area = Σ qty × H × W, openings = Σ qty × openM2 (each
  panel's own), edge = Σ qty × 2(H + W), widthsM = Σ qty × W — and with the
  tick on it IS the geometry: `computeSlab` takes the gross area and the
  openings from it, `slabPerimM` answers its edge length (so the edge forms,
  the panel trench run and the starter run follow), `autoGeometry` publishes
  the count as the No. and, for EVERY precast panel set (schedule or total
  area), the edge length as the RUN (`runM`) beside the area — so the Quotes
  card shows $/no., $/lm and $/m². With the tick off the card is the 26 Oct
  2026 total-area entry, unchanged. A schedule with no complete row is a
  completeness warning. **Erection items** (`panelErectionSection`, heading
  the panel's Connections tab, `data-testid="panel-erection"`):
  `panelInsertsEach` (seed 2) and `panelPropsEach` (seed 2) × the panel
  count, and the grout bed under the panels (`panelGroutOn`, `panelGroutRunM`
  blank = the schedule's panel widths, `panelGroutBedMm` blank = 25) as
  20 kg bags = ceil(run × panel thickness × bed depth ÷ `GROUT_BAG_LITRES` =
  11 L, the SikaGrout-212 HP yield); each line is NAMED after its Quotes
  catalog row (`PRECAST_INSERT_PRODUCT` / `PRECAST_PROP_PRODUCT` /
  `PRECAST_GROUT_PRODUCT`, `verify.mjs` checks the three names against the
  catalog) under Connections / Temporary Works / Joints in `no.`. **Quotes**:
  the `PRECAST / TILT-UP` category sits right after VERTICAL STRUCTURE —
  `precast_wall_panel`, `precast_column_beam`, `precast_floor_plank`
  (section PRECAST PANELS) and `precast_stitch_grout` (PRECAST JOINTS &
  EMBEDS), `labour: "precast"` (= `CREW_SHEET_TASKS` today, its own key so a
  precast task list can be swapped in) — and the `PRECAST / TILT-UP` band is
  the THIRD `visibleFor` band (rule 1's exception, beside SPECIALIST
  FINISHING CONCRETE and PRELIMINARIES), `scopeBucket: "always"`: three
  SUBCONTRACT QUOTE rows (panel supply & delivery; crane, rigging & erection
  crew; stitch joints, dowels, weld plates & embeds — `unit: "quote"`,
  manual-only, the received amount typed on the element, NEVER a catalog
  price), the lifting insert ($15.19 ex GST — Reid / Ramset 5 t face lifter,
  cdaets.com.au, 9 Nov 2026) and the 20 kg non-shrink grout bag ($34.09 ex —
  SikaGrout-212 HP $37.50 inc, ProTrade Warehouse / Canterbury Timbers), and
  two rows no supplier publishes a rate for (props / braces hire, levelling
  shims) that seed $0 and SAY SO in their names. No Rates Library section
  lists the band yet — the catalog default governs and the Rates modal edits
  it. A precast element never blinds (`blindingPartsFor` → `[]`), finishes
  ONE face — the panel area from Project Geometry (`finishBuildUp`) — and the
  handover never digs for it (`NO_DIG`). **The bridge** (`ESTIMATE_TYPE_MAP`):
  both Estimates panel labels → `precast_wall_panel`, "Precast Stitch / Grout
  / Embeds" → `precast_stitch_grout`; a Connections / Temporary Works / Joints
  line in `no.` whose material names a PRECAST / TILT-UP `each` row lands on
  that row by exact name (the inserts, the props, the grout bags), the panel's
  concrete, mesh, bars and edge forms take their ordinary paths. `verify.mjs`
  pins the types, the order, the band (units, the null quote prices, the two
  $0 rows' wording, the two published seeds, visibleFor, the manual-only
  keys), the costing rules, the Estimates source (the schedule reading, the
  perimeter, the area and openings, the geometry publish, the add-row rule,
  the three names) and the bridge end to end (type, measures, the three rows
  unflagged, the band's $); `test-precast-wiring.mjs` proves the schedule
  (12 panels · 95.28 m² net · 141.6 m of edge · 12 grout bags), the
  warnings, the add-row button, the geometry, the publish into Quotes and the
  card's band at $773.64.
  **Every edge of a panel is its own choice** (Grady, 9 Nov 2026: "FORMWORK
  for precast should have all perimeter possible to select"): the panel's
  Formwork tab carries "Panel edges formed" (`panelEdgeFormSection`,
  `data-testid="panel-edges"`): Top edge (`panelEdgeTop`), Bottom edge
  (`panelEdgeBottom`), Side edges (`panelEdgeSides` "2" both / "1" one — the
  other shared in a gang casting or against the bed rail / "0" none), Opening
  reveals (`panelRevealsOn`; the run from the schedule's new "Reveals each
  (m)" column `openPerM` × the count, or the typed `panelRevealRunM` in
  total-area mode) and "Extra formed edges" (`panelEdgeExtraM` — rebates,
  steps, returns, its own Edgeform line). `panelEdgeSelection(d)` is the ONE
  reading (an unset tick is ON and unset sides are 2, so a takeoff saved
  before the choice forms all four); `panelScheduleTotals` prices `edgeM` =
  Σ panels × (ticked widths × W + sides × H) beside `edgeAllM` (all round)
  and `revealM`; in total-area mode the square-panel assumption forms only
  the selected FRACTION of each perimeter, and a typed edge length on
  Geometry stands as typed (the note says which applies). The edge run feeds
  the edge forms, the panel trench run, the starter run and Project
  Geometry's lm alike. `verify.mjs` pins the reading, the unset default, the
  arithmetic, the fraction, the select, the reveal column and the tab;
  `test-precast-wiring.mjs` proves top + one side = 70.8 of 141.6 m with
  23.2 m of reveals, no edge ticked, 12 m of rebates, and 75% of the square
  assumption with a typed reveal run.
  **A panel forms ONE soffit and the perimeter of each panel** (Grady, 12 Nov
  2026: "the precast panels formwork is still not covered as it should. i wan
  to have one open soffit and then perimeter of each panel"): `panelSoffit`
  (the Formwork section's first tick — "Soffit — the casting bed / mould base
  under every panel (one face, the top face is open)"; UNSET = ON, so a panel
  saved before this takes its soffit, and the review status flags the change)
  emits ONE `Formwork` "Soffit formwork" m² line over the GROSS panel area
  (Σ panels × H × W with the schedule, else the typed total area — the bed
  runs under the blockouts, so openings are not deducted; the concrete stays
  net), spec "Precast panel soffit — casting bed / mould base, one face (top
  face open)". The slab's own `soffit` tick is NOT shown or read on a panel
  (`computeSlab` branches on the category first). The section is titled
  "Panel formwork — one soffit and the perimeter of each panel" and states
  the soffit figure (`panel-soffit-note`); the perimeter is the edge
  selection above (all four edges of every panel by default). The bridge
  lands the soffit on FORMWORK "Conventional" (m², with its usual "switch
  product if another system applies" flag) and the edges on "Edgeform" (m).
  `verify.mjs` pins the default, the line, the hidden slab tick and the
  title; `test-panel-soffit-dig.mjs` proves 60 m² + 72 m on a total-area set,
  103.68 m² gross + 141.6 m on the schedule, the untick and the unset field.
- **Bulk excavation is a real DIG in Estimates and lands on the Quotes
  Excavation and Soil removal rows** (Grady, 12 Nov 2026: "also add bulk
  excavation in the quotes and estimation levels"). **Estimates**: every
  generic excavation item but Backfill (`digApplies(def)` — Bulk Excavation,
  Footing Excavation (standalone), Slab Trim / Cut-to-fall) carries "The dig
  — working space, batter, rock, spoil" on its Geometry tab
  (`excavationDigSection`, `data-testid="dig-options"`): `digWorkEach` (mm
  each side of an L × W dig), `digBatter` (horizontal per 1 vertical — the
  pit is then a prismoid D/3 × (A1 + A2 + √(A1·A2)) from the widened base to
  the battered top), `digRockPct`, `digSpoilOn`, `digBulkPct` (blank = Project
  Setup's bulking) and `digRetainM3` (bank m³ kept on site for backfill).
  `digGeom(d, def)` is the ONE reading (a typed volume wins, then a typed
  area × depth, then the pit); `computeGeneric` emits the item's own line for
  the ordinary ground (`material: def.label`, so an older line keeps its
  name), "Rock excavation" for the rock share and "Spoil disposal (loose,
  bulked)" = (dug − kept) × (1 + bulking) — the same name the footings'
  `spoilLine` uses. An L × W dig publishes its base plan area
  (`_autoAreaM2`) to Project Geometry. `digSpoilOn` is ON for a new item and
  UNSET = off, so an excavation saved before this is one line, unchanged.
  **The bridge** (`estimateImport.js`, before the Finishes block): once an
  element carries a dig — any `Excavation`-group m³ line named excavation /
  slab trim / cut-to-fall, never backfill — each dig line lands on OTHER
  ALLOWANCES "Excavation" (m3, the quantity-only row that drives the
  excavator, bobcat and crew days through the live handover) and each "Spoil
  disposal" line on "Soil removal" (m3, priced per m³; a typed figure, so
  `autoSoilRemoval` stands down); a rock line is counted on the Excavation
  row AND flagged ("… of the dig is ROCK — allow the breaking / ripping").
  This covers the standalone items and every calculator that digs (footings,
  pads, caps, retaining walls, tanks, the opt-in bulk excavation on slabs).
  A pier's "Drilled spoil" / "Bored spoil" is the piling rig's: with no dig
  line on the element nothing is mapped and the sweep still flags it;
  backfill stays flagged too. Before this every dig crossed as a "no catalog
  line" flag and the m³ was retyped. No new priced row: Excavation stays a
  quantity only (its cost is the crew sheet), Soil removal keeps its $/m³.
  `verify.mjs` pins the source and the bridge (300 m³ incl. 60 rock + 345
  spoil → $13,800 on the band, the crew quantities, a strip footing's trench
  and a bored pier left flagged); `test-panel-soffit-dig.mjs` proves the
  block, 300 → 346.5 → 383.57 m³, the rock and spoil lines, the unchanged
  older item, typed area / volume, Backfill, and the Quotes card.
- **Screed (standalone)** (`Floor Finishes` library group, calc `screed`:
  `screedDefaults` / `screedGeom` / `renderScreed` / `computeScreed` /
  `diagScreed` — 2 Oct 2026, Grady: "the screed is standalone. add it as its
  own element"): a floor screed priced on its own, not as a slab's topping.
  `SCREED_TYPES` MIRRORS the m² products of the Quotes `SCREEDS` catalog by
  exact NAME (`verify.mjs` fails if they drift) and every extra (bonding
  coat, galvanised mesh, fibres in kg, rails and joints in m, curing) is
  emitted under `materialGroup: "Finishes"` with the Quotes product name, so
  `estimateImport.js` prices each line 1:1 on `SCREEDS`
  (`findScreedProduct`) and picks the Quotes element type from the screed
  product (`screedQuotesTypeId`, `SCREED_TYPE_RULES`: unbonded before
  bonded; granolithic / epoxy land on TOPPINGS). An SL sheet mesh in the
  screed is an ordinary Reinforcement mesh line (whole sheets). Area = qty ×
  (L × W or an entered plan area), priced by the m² at the average
  thickness (min and max averaged when laid to falls); the m³ and tonnes
  ride on the line as notes, never as a second quantity. It sets
  `_autoInsArea` / `_autoInsPerim` so the shared insulation / acoustic-mat
  section and Project Geometry take the screed area; it is not a ground
  element (no excavation) and has no Concrete tab.
- **Blinding concrete is an express checkbox on slabs and every ground
  element** (6 Oct 2026): ground slabs (slab calc, not suspended) carry
  "Concrete blinding under slab" (`slabBlindOn`, `slabBlindT` blank = 50 mm,
  `slabBlindGrade` 20) beside the Base Course — its own Base/Blinding line
  over the net plan area, separate from the base-material line; pier / pile
  caps carry "Concrete blinding under the caps" (`capBlindOn`, on by default
  as the 50 mm seed always was) gating `capCapExcLines`' blinding; every
  other ground element uses the shared Blinding & Vapour Barrier section's
  `blindingOn` box, whose thickness now reads through `blindingThicknessMm(d)`
  (unticked = 0, blank-but-ticked = 50 mm, never a silent zero) in
  `blindingAndVapourLines`, the tankbox and the generic path; retaining
  walls (`_autoBlindArea` = footing footprint) and kerbs (`_autoBlindArea` =
  length × profile width) hand their footprint to that section so the box
  works without typing an area. **The blinding concrete grade is the
  estimator's**: every blinding line's grade field (`blindingGrade`,
  `capBlindingGrade`, `slabBlindGrade`, composite parts' `blindGrade`) falls
  back to Project Setup's `PROJECT.blindingGrade` (`blindGradeDefault()`,
  20 when unset) rather than a fixed N20.
- **A raft's blinding is decided PER PART** (22 Oct 2026, Grady: "clearly
  differentiate blinding for beams internally and edge beams and then the
  overall slab. these elements should have their individual checkboxes …
  when lengths are entered, user should be able to enter the depth of
  blinding and width then this autofills the volume in the labour section"):
  the slab keeps `slabBlindOn` ("Concrete blinding under the SLAB"); the edge
  beam (`edgeBeamBlindOn` / `edgeBeamBlindWidth` / `edgeBeamBlindT` /
  `edgeBeamBlindGrade`), the internal beam strips (`beamStrips…`) and every
  extra beam group (`g.blindOn` / `blindWidth` / `blindT` / `blindGrade`)
  carry their own tick, width (blank = that beam's trench width) and
  thickness (blank = 50 mm) on their tabs, and `raftBeamGroupLinesInner`
  emits ONE Base/Blinding line per beam = run × width × thickness, named for
  the beam (`part: "beam"`), once its run length is entered. **The run
  lengths are asked for** (same day: "request user to enter the lengths of
  internal beams, edge beams etc during slab element populating"):
  `slabBeamsNeedingLength(d)` / `slabBeamLengthPrompt(d)` put an amber prompt
  on the slab's Geometry tab (`data-testid="beam-length-prompt"`) naming every
  beam switched on with no run and the tab its length is typed on, and
  `computeSlab` carries a completeness warning per such beam. **The bridge
  lands blinding concrete on the Quotes blinding row**: `estimateImport.js`
  maps every Base/Blinding m³ line whose material is blinding concrete / mud
  slab / lean-mix onto CONCRETE "Blinding concrete" (sand, crushed rock and
  compacted base stay flagged for a manual pick), so the crew sheet's Blinding
  row takes the m³. `test-raft-blinding.mjs` proves the prompt, the four
  ticks, each beam's volume and the untick; `verify.mjs` the bridge. (Grady
  works the same split on the Quotes card's BLINDING band — see the crew
  sheet notes; the two meet on the CONCRETE "Blinding concrete" row.)
- **Slab bars can be measured by AREA COVERED × LAYERS** (6 Oct 2026,
  Grady: "some slabs dont have proper bars designed … lets use the area
  covered and include also layer … i should be able to select more than a
  layer"): each slab bar block (botX / botY / topX / topY) has a third
  Method beside "By spacing" and "By bar count" — "By area covered ×
  layers" (`<prefix>Method: "area"`, `<prefix>Area` m², `<prefix>Layers`
  whole number, blank = 1, the block's own `<prefix>Spacing`). `barMode(d,
  prefix)` is the ONE reading of the select (no value = spacing, so older
  takeoffs are unchanged) and `areaBarGeom(d, prefix)` the ONE arithmetic:
  the bars are taken per 1 m × 1 m BLOCK and multiplied by the entered area
  (Grady, 8 Oct 2026: "i want the calculation in 1m blocks then multiplied
  by the entered area. add the extra bar to one side only for instance
  1/0.2 = 5+1 and for the other side, dont add the extra bar. sum them up
  and multiply by the manually entered area"): `areaBarsPerM(spMm, extra)`
  = 1000 ÷ spacing (+ 1 when `extra`), UNROUNDED (150 mm = 6.67 bars/m, a
  rate not a count), each bar 1 m long, so metres per m² = bars per metre;
  × area × layers. The END BAR IS COUNTED ON ONE SIDE ONLY: the X blocks
  carry it (1 ÷ 0.2 = 5 + 1 = 6 m/m²), the Y blocks never do (5 m/m²), so
  a mat on the X and Y blocks is 11 m/m². Waste and lap as for every bar
  line, the spec reads "(area covered, N layers)", the formula shows the
  per-m² figure. (For an hour on 8 Oct 2026 this counted floor(L ÷ s) + 1
  bars over the slab's L × W; replaced by the 1 m block at Grady's
  instruction.) A blank area in that
  mode is a completeness warning and no line, never a silent zero
  (`computeSlab` now returns its own `warnings`). The Method select
  rerenders the card so only the chosen mode's fields show.
- **Cogs on reinforcement are a TYPED length** (Grady, 9 Nov 2026: "add cog
  option to reinforcement in estimates"): a cog is a 90° bend of the length the
  drawing states ("cog 300") at the end of a bar — never a diameter multiple
  and never the hooks' section-depth rule. The Reinforcement tab of every
  element carries a **Cogs** section (`cogSection(inst)`, inside the detailed
  block beside `reoMethodSection`): `cogMm` (the ONE length) and `cogEnds`
  (none / one / both — `cogEndsOf(d)`). (1) **Main bars**: `applyCogs(inst,
  def, out)` runs in `computeInstance` right after the calculator (so waste and
  lap cover the cogged length and a by-rate / by-area method still replaces the
  mat) and adds `bars × ends × cogMm` to every Reinforcement line in METRES
  that carries a `bars` count — slab bars by spacing, count or sections,
  strip-footing longitudinal and cross bars, pad / pile-cap / composite mats,
  wall and retaining-wall bars (the sites tag `bars:` on the line); never
  mesh, trench products, ligatures, starters, dowels, a by-area mat or a
  sketched wall's horizontals (a rate, not a count — `bars` 0). The spec is
  NEVER changed (the manual-override key is built from it); the cog is stated
  in the formula and the notes and `cogM` carries the metres added; cogs on
  with no length is a completeness warning, never a silent figure. (2) **Every
  anchorage select** (`ANCHOR_OPTS`: beam rows, raft beam groups, pier cage,
  caps, columns, connections) offers "Cog", priced by `hookLegOf` at the same
  `cogMm` (`hookLeg` falls back to the element's; the raft groups pass
  `inst.data.cogMm`); a Cog end with no length prices as straight. Starter
  runs keep their own `cog` field. `verify.mjs` pins the option, the length
  rule, the pass order, the tagged sites and the untouched spec;
  `test-cogs.mjs` proves the pad mats (4.4 → 6.8 m), one end, none, the
  warning, the mesh and by-area exclusions, the beam row's Cog end, the slab
  by spacing, the by-rate replacement and the saved fields.
  **R8 ligatures** (Grady, same day: "include r8 ligatures"): `BARSIZES` in
  Estimates carries R6 / R8 / R10 after the N sizes (every bar-size select, so
  a ligature, tie or stirrup can be a plain round), and the Quotes `PROCESSED
  BAR` catalog carries the same three rows at d²/162 kg/m (0.222 / 0.395 /
  0.617 — the nominal mass Estimates prices every bar at, so the two agree)
  at the flat mill rate, so the bridge lands an R-bar line on its own row
  instead of flagging it; the Rates Library's and the Cost Planner's
  "Processed Bar" tables list the same sizes (`verify.mjs` pins the list, the
  weights, both mirrors and the bridge; a stored library only gains the rows
  when its Processed Bar table is next saved — the catalog default governs
  until then). `test-cogs.mjs` prices R8 stirrups on a strip footing.
  **The STOCK BAR band carries them too** (Grady, 12 Nov 2026, with the
  STOCK BAR band open beside "N10 Ligatures": "i cant find the R8 previously
  asked to add" — it sat only on PROCESSED BAR, which was folded): "R6 / R8 /
  R10 Ligatures - 6.0m length" sit right under "N10 Ligatures - 6.0m length",
  entered in metres and bought in whole 6 m bars like every row there, weight
  = 6 × the PROCESSED BAR kg/m (1.332 / 2.37 / 3.702 kg) and $/bar = that
  weight × the band's flat $1825/tonne ($2.43 / $4.33 / $6.76). The Rates
  Library's Stock Bar table does not list them (nor N10 Ligatures), so the
  catalog default governs and the Rates modal edits it; the bridge still
  lands an R-bar line on PROCESSED BAR. `verify.mjs` pins the order, the
  weights, the price rule and 13 m of R8 = 3 bars = $12.99.
- **A selected hook spans the section depth less the cover** (`hookLegOf` /
  `hookLeg` / `sectionDepthMm` / `instCoverMm` beside `anchorLen`; 8 Oct
  2026, Grady: "when a user selects hooks, hooks should span the depth of
  the section minus the concrete cover"): every hook the estimator picks in
  an `anchorSel` (90° / 135° / 180° on pad-footing, pile-cap, tankbox and
  shared starters, the extra-connections table, a pier cage's top / bottom
  anchorage, a beam's or slab beam group's main-bar start / end anchorage)
  is priced as the element's section depth − its cover, never a
  bar-diameter multiple. `sectionDepthMm(inst)` is the ONE reading of the
  depth per calculator: pier = diameter, pile cap = D, strip / pad footing /
  beam / generic = depth, slab = thickness, wall / shotcrete = thickness,
  retaining wall = footing depth (else stem), column = depth (diameter when
  round), box gutter = base thickness; a slab beam group passes its own
  section (`g.secDepthMm`) and cover (`cvr`) to `hookLegOf` directly. The
  cover is the element's typed cover, else `defaultCoverFor`. An element
  with no section depth (stairs, kerb, tank, composite, screed) keeps the
  12d / 10d / 8d development of `anchorLen`; couplers, cast-in starters,
  chemical anchors and custom lengths are unchanged. Each connection line's
  notes state "hook N mm = section D − cover c" (`hookNote`); the hook
  options are labelled "(section depth − cover)". Ligature fitment hooks
  (always 135°, 10d) and starter-run cogs (typed mm) are not selectable
  hooks and are untouched. `test-hook-depth.mjs` proves it.
- **Column vertical bars = bars × qty × HEIGHT** (`computeColumn`, 5 Oct
  2026): the lap onto the starters from below sits inside the height (those
  starters are counted on their source element) and the bars continuing up
  are the column's own Connections line (embedment + projection, only with a
  "continues to" target). Before this every vertical bar carried the 900 mm
  `connProj` on top of H whether or not the column continued, and a
  continuing column counted that projection twice. Existing takeoffs with
  columns drop by bars × 0.9 m per column (review status flags it).
- **Stairs** (`stairGeom(d)`, `STAIR_SHAPES`): straight, L (quarter-turn),
  U / dog-leg, multi-flight, winder, spiral (newel + outer radius, turn), curved
  (centreline radius, turn) and irregular (measured overrides; an old
  `irregular: true` maps to it). Risers are split over `flights`; L/U/multi
  carry `flights − 1` landings of `landL × landW × landD`; spiral and curved
  measure the going on the centreline arc. `landReo` (off by default, so
  older takeoffs are unchanged) reinforces each landing as a slab.
- **Reinforcement by rate** (`reoMethodSection`, `applyReoRate` in
  `computeInstance`, on EVERY element with a Reinforcement tab): `reoMethod:
  "rate"` prices the element's steel as `reoRateKgM3` × its own concrete
  (blinding and reference lines excluded), converted to metres of one bar
  size (`reoRateDia`, kg ÷ d²/162) so orders, tonnage and the Quotes bridge
  keep working. It REPLACES the calculator's Reinforcement lines and keeps
  Connections; the detailed fields hide under `data-show-if="reoMethod_detailed"`.
  `validateInstance` flags a rate with no concrete (completeness) and always
  asks for the ratio to be confirmed (verify). **A slab with no proper bar
  design is taken BY AREA instead** (`reoMethod: "area"`, 6 Oct 2026, Grady:
  "i want the square meter alone and the spacing and bar type only"):
  one row per LAYER in `reoAreaRows[]` (`{area, dia, spacing, ways}` — area
  blank = the element's own plan area from `reoRateArea(d)` = `_autoAreaM2 ||
  _autoInsArea || _autoBlindArea`, the same area Project Geometry publishes;
  `ways` "each" = two directions or "one"; "+ Add layer" through `addRow`,
  whose template sits BEFORE the generic `/Rows$/` rule) and a lap tick —
  Grady: "it only has one layer" → "i want to be flexible with layers".
  `reoAreaLayerRows(d)` is the ONE reading: the stored rows, else the single
  field set a takeoff saved earlier on 6 Oct 2026 (`reoAreaM2`, `reoAreaDia`,
  `reoAreaSpacing`, `reoAreaWays`) repeated `reoAreaLayers` times, seeded
  into `reoAreaRows` the first time the table renders; `reoAreaRowMetres(r,
  planArea)` is the ONE row arithmetic — the same 1 m block as the slab bar
  blocks above (`areaBarsPerM`): each way = (1 m ÷ spacing + 1) + (1 m ÷
  spacing) bars per m² (the end bar on the FIRST direction only — 6 + 5 =
  11 m/m² at 200), one way = (1 m ÷ spacing + 1) alone (6 m/m² at 200), ×
  the area (typed, or the element's plan area when blank). The row carries
  `perM2` and the `formula` the register line prints; N12 @200 each way
  over 50 m² is 550 m (until 8 Oct 2026 it was area ÷ spacing × 2 = 500 m). `applyReoArea` emits
  ONE line PER LAYER, replacing the detailed lines like the rate does; the
  table's metres cells refresh live. **A layer is one of five PRODUCTS**
  (26 Oct 2026, Grady, on the precast walls' table: "i need the sheets and
  trench mesh here and it is not visible"): `reoAreaProduct(v)` is the ONE
  reading of the row's `dia` and `reoAreaProductSel` the ONE select — a bar
  size (as before); a SHEET mesh (the mesh name: the area once per layer in
  whole sheets, `unit: "m²"`, `sheets`, spacing and layout ignored; the cell
  reads "128.0 m² (10 sh)"); an L-series trench mesh or a square mesh cut as
  strips (`strip:<mesh>`, 300 mm wide) laid at the spacing exactly as a bar
  is, in lm with `massPerUnit` from `trenchReoMassPerM`; or stock bars
  (`<n> Bar-N<d>`, n bars at every position, priced as plain bar). The
  register line, the hint and `out.reoRate.rows` carry `kind`, `label`,
  `unit` and (for sheets) `m2` / `sheets`. **Beam steel always counts**: every line
  a slab's beam group emits (`raftBeamGroupLines` wrapper tags `part:
  "beam"`; the edge beam / internal strips / thickening concrete lines carry
  the same tag) survives both methods — the mat is replaced, the beams' bars
  and ligatures are kept — and `reoRateConcrete` applies a kg/m³ rate to the
  slab's own concrete only (6 Oct 2026, Grady: "it still doesnt acknowledge
  those reinforcements" — a by-area slab had dropped its beam ligatures). No layer, a layer with no area anywhere,
  or no spacing, is a completeness warning. `out.reoRate` carries `{basis:
  "m3" | "area", rate, conc, area, kg, metres, dia, layers, rows, kgPerM3,
  kgPerM2}` and `reoRateHintText` states the result both per m³ and per m²
  under either method (refreshed live by `refreshCardResults`); the card
  head and the Results totals show the element's steel rate in kg/m³ and,
  wherever a plan area exists, kg/m² — whatever the method. (A kg-per-m²
  RATE basis existed for an hour on 6 Oct 2026 and was replaced by this at
  Grady's "nope".) **Only the MAT is replaced** (8 Oct 2026, Grady: "i want
  the re entrant bar option available too whether slab is calculated by
  stock, volume or area. all other options available to slabs should be
  available too"): `isMatLine(l)` is the ONE test of what a rate / area
  method removes — a Reinforcement line that is neither `part:"beam"` nor
  `part:"extra"`. `computeSlab` tags its edge return / turn-down bars or
  strip and its re-entrant corner bars / strips / mesh pieces `part:"extra"`
  (and the wall-thickening trimmers `part:"beam"`), so they price under
  every method; `renderSlab` returns the mat (mesh + the four bar blocks) as
  `parts.reo` and everything else on the tab (edge return, re-entrant,
  joints & dowels, step-downs) as `parts.reoAlways`, which `buildCard`
  appends AFTER the method-gated block so it is visible and editable under
  "By rate" and "By area" too. `test-reo-extras-kept.mjs` proves it.
- **Re-entrant corner reinforcement is ONE shared block, in three materials,
  on slabs, walls and composites** (Grady, 10 Nov 2026: "I WANT rentrant bars
  to come in trench meshes and sheets also"): `reentrantSection(inst,
  autoCount, autoNote)` is the ONE renderer and `reentrantLines(inst, def,
  autoCount)` the ONE pricing — the slab's block (bars / "Trench mesh / mesh
  strip (cut to width)" / "Mesh sheet piece (SL/RL offcut, L × W)", with the
  Oct 2026 fields `reentrantOn`, `reentrantQty`, `reentrantMode`,
  `reentrantDia`, `reentrantPer`, `reentrantLen`, `reentrantStripType`,
  `reentrantStripW`, `reentrantSheetType`, `reentrantSheetW`,
  `reentrantLap`) lifted out of `renderSlab` / `computeSlab` unchanged and
  now also on the **concrete wall**'s Reinforcement tab (the default count is
  4 × its openings × qty — "openings give N" on the label; a typed count
  wins) and the **composite assembly** (typed count). Every line is
  `part: "extra"`, so a by-rate / by-area method keeps it. **A stock-bar
  choice in the strip selector** (`trenchMeshTypeSel` offers "2 Bar-N16")
  now prices through `stockBarLayerLine` as plain bar by the metre — before
  this it went out as an lm "trench product" the bridge could not name.
  `verify.mjs` pins the single markup, the three materials, the three
  callers and the stock-bar branch; `test-reentrant.mjs` proves bars /
  strips / stock bars / sheets on a slab, the wall's 8 corners from two
  openings and a typed 6, the untick, the composite and the saved fields.
- **Rebates are a table on every Formwork tab — where it runs is a choice,
  and every figure stays editable** (Grady, 19 Nov 2026, on the typical
  external beam detail with a brick rebate cast into the edge beam's outer
  top corner: "add rebates in the slab beams and all beams for that matter
  including the overlying slabs. ask for rebate dimensions and the run should
  ask if its the entire beam length or slab perimeter and option to add
  manually so we can capture the formwork right"; "user should be able to
  select rebate to slab and then the beams. this should be totally flexible
  to edit and select"): `inst.data.rebates[] = {name, on, runM, count,
  widthMm, depthMm, deduct}`, rendered by `rebateSection(inst, where)`
  (`data-testid="rebates"`, `data-where`) at the foot of EVERY element's
  Formwork tab and, on a slab, on its Edge Beams and Internal Beams tabs too
  (the same rows, one array — the note says so). `rebateTargets(inst)` is the
  ONE list of where a rebate can run: a slab → "Slab — whole perimeter"
  (`slabPerimM`) and "<beam> — entire run" for every beam switched on
  (`slabBeamsForFormwork`: the edge beam `beam:edgeBeam`, the internal strips
  `beam:beamStrips`, each extra group `beam:edgeBeamGroups.N` /
  `beam:intBeamGroups.N`); a standalone beam → "Entire beam length" (qty × L);
  a strip footing → "Entire footing run"; every element → "Typed length"
  (`REBATE_MANUAL`). `rebateCalc(r, targets)` is the ONE arithmetic: run = the
  typed Run when there is one (a rebate along PART of an edge — it always
  wins), else the chosen target's run (no `on` = the first option), × No.
  (blank = 1; both sides of a beam = 2); formed girth = width + depth; volume
  = run × width × depth. `applyRebates` runs in `computeInstance` right after
  `applyConcreteOverride` and before a steel rate reads the concrete: ONE
  Formwork line per row through `formworkLines` (material "Rebate formwork",
  face = the larger of width / depth, so an ordinary rebate is lineal metres
  with the girth's m² as `m2Equiv`, and a 400 mm+ rebate is m²; `rebate:
  true` on the line) and, unless the row's "Off concrete" tick is cleared or
  the element carries a concrete volume override, the volume comes off the
  concrete line of the part it sits in (a beam's rebate off THAT beam's line
  by its spec, else the element's first concrete line; waste re-applied,
  `rebateM3` and the formula state it). A row with nothing typed is nothing;
  a row with no run, no width / depth, or whose beam was removed is a
  completeness warning and no line. The add buttons name the run
  (`rebate-add`, action `addRebate` with `data-basis`; on a beam tab only
  that tab's beams), ⧉ duplicates a row (`dupRebate`), ✕ is the ordinary
  `delRow`; the Result cell (`data-rebate-out`) follows the typing through
  `refreshRebateRows`. **The table never creates the array on render** — an
  untouched element's content, and so its cloud hash, is unchanged. The
  bridge lands the lm line on FORMWORK "Edgeform" (m) and a 400 mm+ rebate on
  "Edgeform >400mm deep" (`EDGE_FACE_RE` carries "rebate"). `verify.mjs` runs
  the arithmetic out of the page source and pins the targets, the three
  tabs, the pass order and the bridge; `test-rebates.mjs` proves the raft
  (perimeter 60 m, edge beam 40 m, ribs × 2, the extra beam, a typed 25 m,
  three rows at once, a 450 mm rebate in m², a removed beam), a ground beam,
  a strip footing, the warnings and the real clicks (add on the Edge Beams
  tab, type, switch to the slab, duplicate, delete).
- **A slab's step-down EDGE is formed on the Formwork tab** (Boma, 22 Nov
  2026: "apply slab step down run edges to have formworks"). The step's face
  was always taken off, but only as a side effect of the dowel tick on the
  Reinforcement tab — the Formwork tab said nothing and nothing could shape
  it. The slab's Formwork tab now ends with "Step-down edge formwork"
  (`stepdownFormSection(d)`, `data-testid="stepdown-form"`): the SAME
  `stepdown` tick as the Reinforcement tab (both rebuild the card, so the two
  stay in step), "Form the edges along the step-down run" (`sdFormOn`, UNSET =
  ON — a takeoff saved before this forms its step as it did), "Edges formed
  along the run" (`sdFormEdges`: 1 = the step face, 2 = both edges of the run —
  a set-down strip or recess formed on both sides), "Run of the step edge"
  (`sdFormRunM`, blank = the total step-down length) and "Formed face height"
  (`sdFormFaceMm`, blank = the step depth), with a live result line
  (`stepdown-form-out`, `refreshSdFormNote`). `sdFormGeom(d)` is the ONE
  reading (run of one edge × risers × edges; `custom` false while nothing new
  is chosen) and `computeSlab` reads it: nothing chosen emits the line EXACTLY
  as before (same spec — the manual-override key), a choice emits "Step-down
  face formwork" through `formworkLines` (under 400 mm by the lineal metre,
  deeper in m²; "— both edges of the run" in the spec). A step to be formed
  with no run, or no face height, is a completeness warning. **The dowels are
  their own tick** (`sdDowels`, unset = counted, on the Reinforcement tab's
  step block, which points at the Formwork tab): unticked, the step is formed
  only and no dowel line is emitted — so ticking the step from the Formwork
  tab never forces dowels. The beam, wall and strip-footing step-downs are
  unchanged (they form their step faces as before). The bridge lands the lm
  line on FORMWORK "Edgeform" and a 400 mm+ face on "Edgeform >400mm deep".
  `verify.mjs` runs `sdFormGeom` out of the page source and pins the wiring,
  the old spec and the bridge; `test-stepdown-form.mjs` proves the tick on the
  Formwork tab, both edges, a typed run and face, two risers, dowels off, the
  warning, the untick, an older takeoff and the save (19 checks).
- **A slab's edge can be thickened to SEVERAL widths** (Boma, 25 Nov 2026, on
  the slab's Edge Thickening block: "i want to be able to add more edge
  thickenings as i have various widths"). Under the first thickening's fields
  sits "Further edge thickenings — other widths" (`edgeThickenRowsSection`,
  `data-testid="edge-thickens"`, **+ Add another edge thickening**
  `edge-thicken-add` → action `addEdgeThicken`, seeded from the first one's
  width / depth / shape; ⧉ `dupEdgeThicken` copies a row with its run blanked;
  ✕ is the ordinary `delRow`): `d.edgeThickens[] = {name, runM, widthMm,
  depthMm, shape, baseW}` — a name, the RUN it covers (always typed), its
  width, the extra depth below the slab, a section shape (rectangular /
  triangular / trapezoidal with a flat base / concave / convex — never a
  sketch; `etRowShapes()`). `edgeThickenRowCalc(r)` is the ONE arithmetic
  (run × `sectionAreaM2`), `extraEdgeThickenRunM(d)` the further runs' total,
  and **`etRunM(d, perim)` gives the first thickening the REST of the
  perimeter** (perimeter − the further runs, never below zero) unless its own
  run is typed — so the widths never overlap and adding a width never buys
  that run twice; `edge-thicken-run-note` states the run in words and follows
  the typing with the rows' Concrete cells (`refreshEdgeThickenRows`).
  `computeSlab` emits ONE Concrete line per row (`part: "beam"`, spec "Edge
  thickening — <name>", the slab-beam grade and waste class); the first
  thickening's spec is unchanged (the manual-override key). A row with a
  section and no run, or a run and no section, prices nothing and is a
  completeness warning; further runs longer than the perimeter are a sanity
  warning. The Edge thickening tick governs every width together; with no
  rows the slab prices exactly as before, and a render never creates the
  array. A helper that reads a `const` table declared further down the page
  must read it INSIDE a function — a top-level `const X = SECTION_SHAPES…`
  placed above the table stopped the whole page loading, and only the browser
  probe showed it. `verify.mjs` runs the arithmetic out of the page source and
  pins the wiring; `test-edge-thickens.mjs` proves the perimeter split (60 →
  40 + 20 → 32 + 20 + 8), the typed cursor, the live cells, duplicate, delete,
  the warnings, the save and the tick (19 checks).
- **A shotcrete wall blinds BETWEEN THE PILE FACES** (Boma, 26 Nov 2026, on a
  shotcrete-to-contiguous-piled-wall detail — 450 dia piles, "ALLOW TO
  PROVIDE N20 MPa BLINDING CONCRETE LAYER FOR FLUSH FINISH": "how do we
  calculate the blinding between the faces of the bored piers and the
  shotcrete wall"; then "i want it in and i want to be able to specify wall
  length and the total number of pile affected"). The Shotcrete Wall's
  Blinding tab LEADS with "Blinding between the pile faces (behind the
  shotcrete)" (`pileBlindSection`, `data-testid="pile-blinding"`, added in
  `buildCard` for `calc === "shotwall"`; the Concrete tab points at it):
  the tick `pileBlindOn`, **Wall length blinded** (`pileBlindLenMm`, blank =
  the wall's length), **Total number of piles affected** (`pileBlindPiles` —
  EVERY pile in the length, reinforced and mass-concrete alike), **Pile
  diameter** (`pileBlindDia`), Height blinded (`pileBlindHeightMm`, blank =
  the wall's height) and a grade (`pileBlindGrade`, blank = the project's
  blinding grade). `pileBlindGeom(d)` is the ONE reading: in plan the fill is
  the strip from the pile centreline out to the plane across the pile faces
  (length × D ÷ 2) less the half of every pile standing in it (N × πD² ÷ 8),
  × the height — touching piles average 0.107 × D (48 mm on a 450 pile),
  piles standing apart more. `computeShotWall` emits ONE `Base/Blinding` m³
  line "Blinding concrete N<grade>" (spec "Between the pile faces — flush
  finish behind the shotcrete", the centres and average thickness in the
  notes) at the WALL's concrete waste class (shotcrete / irregular — the
  piles are never perfectly in line), so the bridge lands it on the Quotes
  CONCRETE "Blinding concrete" row; the shotcrete keeps its own thickness,
  measured from that plane. Ticked with a figure missing is a completeness
  warning and no line; more pile than wall (N × D > length — the formula
  assumes piles that touch or stand apart) is a sanity warning. The result
  line (`pile-blinding-out`) follows the typing (`refreshPileBlindNote`).
  No field was added to `shotWallDefaults`, so an older wall's content is
  unchanged. `verify.mjs` runs the geometry out of the page source and pins
  the wiring; `test-pile-blinding.mjs` proves the tab, the tick, the warning,
  40 piles on 18 m × 3 m = 2.61 m³, a typed length / height / grade, the
  overlap flag, the cursor, the save and the untick (20 checks).
- **A shotcrete wall's dowels into the piers can be a VERTICAL RUN** (Boma,
  26 Nov 2026: "include vertical run rebars between piers and shotcrete
  wall" — the detail's "DRILL AND EPOXY GROUT 1 x N12 DOWEL BARS AT 900 CTS.
  VERTICALLY x 110mm EMBEDMENT … LAP 400mm WITH WALL REINFORCEMENT … TO EVERY
  'P1' CONCRETE PILE"). The Connections tab's "Dowel bars into adjoining
  bored piers" gains **Set out** (`pierDowelMode`, a rerendering select: "A
  number per pier" — no value, so a wall saved before this prices as it did,
  same spec and formula — or "At a spacing up each pier (vertical run)") and
  **Fixing** (`pierDowelFix`: cast in / drill & epoxy). In the vertical run
  the per-pier count is replaced by `pierDowelRunMm` (blank = the wall
  height), `pierDowelSpacing` (the box opens on 900) and `pierDowelAt` (bars
  at each position, 1). `pierDowelSetOut(d)` is the ONE reading: positions up
  one pier = run ÷ spacing + 1, × bars × piers (`shotPierCount` — typed, else
  the linked pier element's quantity), each embedment + projection (the lap
  with the wall reinforcement). The bar line's spec is "Dowels into bored
  piers (vertical run) → …"; epoxy adds a `Connections` "Drill & epoxy" line
  in no. (one hole per dowel, `massPerUnit: 0`) that the bridge lands on the
  ChemSet hole-only allowance, as a starter run's does. A vertical run with
  no piers, run or spacing is a completeness warning and no line; the result
  line (`pier-dowel-out`) follows the typing (`refreshPierDowelNote`).
  `verify.mjs` runs the set-out out of the page source; 
  `test-pier-dowel-run.mjs` proves an older wall unchanged, the detail (20
  piles × 4 positions = 80 × N12 × 0.51 m = 40.8 m and 80 holes), a typed run
  and two bars, 600 centres, the warning, cast in, the save and the switch
  back (19 checks).
- **A shotcrete wall takes VERTICAL blinding** (Boma, 26 Nov 2026: "allow
  vertical blinding in shotcrete walls"). Under the pile-face fill on the
  Shotcrete Wall's Blinding tab sits "Vertical blinding to the wall face"
  (`vertBlindSection`, `data-testid="vert-blinding"`): the tick `vertBlindOn`,
  Thickness (`vertBlindT`, blank = `VERT_BLIND_T_MM` 50), Length and Height
  blinded (`vertBlindLenMm` / `vertBlindHeightMm`, each blank = the wall's
  own), a typed Face area (`vertBlindAreaM2` — it replaces length × height)
  and a grade (`vertBlindGrade`, blank = the project's blinding grade).
  `vertBlindGeom(d)` is the ONE reading — the wall's FACE area × thickness,
  never a plan area — and `computeShotWall` emits ONE `Base/Blinding` m³ line
  "Blinding concrete N<grade>", spec "Vertical blinding to the wall face", at
  the wall's concrete waste class, which the bridge lands on the Quotes
  "Blinding concrete" row. It is independent of the fill between the pile
  faces: both ticked, both priced, two lines. Ticked with no face area is a
  completeness warning and no line; the result line (`vert-blinding-out`)
  follows the typing through `refreshPileBlindNote`. No new default, so an
  older wall is unchanged. `verify.mjs` runs the geometry out of the page
  source; `test-vert-blinding.mjs` proves the tick, 54 m² × 50 mm = 2.7 m³, a
  typed thickness / length / height / area / grade, both blindings together,
  the warning, the save and the untick (17 checks).
- **A shotcrete wall takes a VERTICAL VAPOUR BARRIER** (Boma, 26 Nov 2026:
  "cant find the vertical vapour barrier" — there was none; the wall only had
  the generic "under element" membrane, which needs a typed area). Third on
  the Shotcrete Wall's Blinding tab, under the two blindings: "Vertical vapour
  barrier / membrane to the wall face" (`vertVmSection`,
  `data-testid="vert-vapour"`): the tick `vertVmOn`, Membrane type
  (`vertVmType`, `VM_TYPES` — the ONE list every membrane select offers), Laps (`vertVmLap`, blank = 10 %, a typed 0 is 0), Length and
  Height covered (`vertVmLenMm` / `vertVmHeightMm`, each blank = the wall's
  own) and a typed Face area (`vertVmAreaM2`, replaces length × height).
  `vertVmGeom(d)` is the ONE reading — FACE area plus laps — and
  `computeShotWall` emits ONE `Vapour Barrier` m² line "Vapour barrier —
  <type>", spec "Vertical — to the wall face, incl. laps", which the bridge
  lands on OTHER ACCESSORIES "Vapour barrier" (Voltex on its own row — see
  the next bullet). **The three wall-face lines carry `shotFace: true`**
  and the generic under-element blinding / membrane path ignores them when it
  decides whether the element already blinds — before this, ticking either
  blinding switched the generic section off. Ticked with no face area is a
  completeness warning and no line; the result line (`vert-vapour-out`)
  follows the typing through `refreshPileBlindNote`. No new default.
  `verify.mjs` runs the geometry out of the page source and pins the wiring;
  `test-vert-vapour.mjs` proves the place on the tab, 54 m² → 59.4 m², typed
  laps / length / height / area / type, the line beside the blindings and the
  generic membrane, the warning, the save and the untick (18 checks).
- **Voltex is a membrane choice and a priced row** (Boma, 26 Nov 2026:
  "include voltex membrane in materials vapour barrier" — the piled-wall
  detail's "CETCO'S VOLTEX WATERPROOFING SYSTEM (OR EQUIVALENT)"). Quotes:
  two OTHER ACCESSORIES `m2` rows right after "Vapour barrier" — "Voltex
  bentonite waterproofing membrane (supply)" $38.64 and "Voltex DS bentonite
  waterproofing membrane (supply)" $43.91, SUPPLY only ex GST per m² of
  membrane (the laps are in the quantity). **The seeds are a published roll
  price, never a remembered one**: the WaterStop Shop (Oakleigh VIC), read
  26 Nov 2026, 1.1 m × 5 m roll = 5.5 m² — Voltex $233.75 inc GST → $212.50
  ex ÷ 5.5; Voltex DS $265.65 inc → $241.50 ex ÷ 5.5 (TradieCart listed the
  Voltex roll at $183.34 ex that day; the higher published figure is seeded,
  the top-of-range rule); the arithmetic is in the catalog comment.
  Installation and certification by the waterproofer is a subcontract quote,
  never these rows. The Rates Library's Other Accessories lists both by the
  same name (a stored library gains them through `backfill`), so its figures
  govern Quotes. Estimates: `VM_TYPES` is the ONE list behind the three
  membrane selects (`vmType` under an element, `capVmType` under a pier's
  caps, `vertVmType` on a shotcrete wall's face) and carries `VM_VOLTEX` /
  `VM_VOLTEX_DS` — the catalog names VERBATIM; `vmMaterial(type)` is the ONE
  reading of a membrane line's material (a Voltex line is named after its
  row, every other "Vapour barrier — <type>"). The bridge lands a Vapour
  Barrier m² line whose material IS an OTHER ACCESSORIES row on that row, and
  every other one on "Vapour barrier". **An Estimates "Shotcrete Wall" now
  maps to the Quotes `shotcrete_wall`** (`ESTIMATE_TYPE_MAP`): until this day
  it crossed as "a type this bridge doesn't know about yet" and none of its
  lines reached Quotes. The catalog is 440 products. `verify.mjs` pins the
  roll arithmetic, the order, the library rows, the one list, `vmMaterial`
  and the bridge; `test-voltex.mjs` proves the three selects, the lines and
  the Quotes band (59.4 m² × $38.64 = $2,295.22; 12 checks).
- **An opening or penetration can be entered by its PERIMETER** (Boma,
  25 Nov 2026: "i would like the option of entering openings and penetrations
  in perimeter lm also"). The Openings table on the slab and the wall
  (`data-testid="openings"`, `openingsHeadHtml` / `openRowHtml` — one row
  markup for both) keeps Width and Height / Length and gains **Perimeter (m)**
  (`perimM`, of ONE opening) and **Area (m²)** (`areaM2`, of one), beside Qty
  and a live Result cell (`data-open-out`, `refreshOpeningRows`).
  `openingCalc(o)` is the ONE reading and `openingsTotals(list)` the sum both
  calculators read (`openTot`): the PERIMETER is the typed one, else
  2 × (w + h) — it is what the reveal formwork runs along, so a typed figure
  also covers an opening against an edge with three sides formed; the AREA is
  the typed one, else w × h — it is what comes off the concrete (and a wall's
  formed faces). A row with a perimeter and no area forms its reveal and
  deducts NOTHING: the row says "no area — nothing off the concrete" and the
  element carries a verify-level note naming it — an area is never guessed
  from a perimeter. The reveal line runs whenever there is a perimeter (it
  used to need an area), its formula reads "Σ perimeter×qty (typed perimeter,
  else 2×(w+h))" only when a perimeter is typed, and a row with neither new
  box prices exactly as before. No calculator spells the reveal arithmetic
  itself any more. `verify.mjs` runs both functions out of the page source
  and pins the wiring; `test-openings-perim.mjs` proves the unchanged row, a
  typed perimeter, perimeter alone, area × qty, the cursor, a wall and the
  save (11 checks).
- **KingFlor is a formwork system and a FORMWORK row** (Boma, 25 Nov 2026,
  from a slab note — "300mm THICK N32 MPa SUSPENDED CONCRETE SLAB WITH SL92
  MESH TOP … AND KINGFLOR SHEETING, OR EQUIVALENT, BTM." — "INCLUDE kingflor
  in the formwork and other materials list"): Fielders' composite steel
  decking, a permanent soffit of the same kind as Bondek. Estimates:
  `FORMWORK_SYSTEMS` carries `["kingflor", "KingFlor (Fielders steel decking —
  permanent)"]` right after Bondek, so it travels on every formwork line's
  spec. Quotes: FORMWORK "KingFlor" (m², group Suspended, after Bondek).
  **No KingFlor price was read from a supplier**: the row is seeded at the
  Bondek figure ($150/m², Gradcon's own rate for a permanent steel deck
  soffit) and its label says so ("seeded at the Bondek rate, confirm with the
  supplier's quote") — never a remembered price. The bridge
  (`FORMWORK_SYSTEM_PRODUCTS`, `/kingflor/i`) lands a KingFlor soffit on that
  row. The Rates Library's Formwork table lists it by the same name (a stored
  library gains it through `backfill`, so its figure governs Quotes) and its
  position-based formwork list and the Cost Planner's two lists carry
  "KingFlor decking to suspended slab" / "KingFlor" at the Bondek figures, not
  marked established. The catalog was 438 products that day. `verify.mjs` pins the list
  order, the label, the four lists and the bridge (100 m² → $15,000).
- **A sheet mesh is measured in AREA whatever it is used for** (Boma, 27 Nov
  2026, on a strip footing's register row "SL81 · Trench mesh × 4 layers ·
  24 lm": "SL81 should have been measured in area regardless of use"; "sheet
  bars regardless of use should be in sqm"). An SL / RL sheet cut into strips
  — a footing's or beam's trench layers, a raft beam group's, a pad's fill
  strips, a precast panel's, the generic calculator's, an edge return, a
  re-entrant strip, a by-area strip layer — was emitted by the lineal metre
  of strip, which is how an L-series trench mesh is bought, never a sheet.
  `sheetMeshStripToArea(line)` runs at the top of **`baseLine`** (the one
  place a register line is built), BEFORE the manual override is read: a
  Reinforcement / Connections / Joints line in lm (or m) whose material is a
  `MESHTYPES` sheet and which carries `massPerUnit` becomes m² — area = the
  strip metres × the strip width, the width read back off the line's own
  kg per metre (kg/m ÷ the sheet's kg/m²), so NO calculator changed and the
  kg is exactly what it was — with `sheets` (whole sheets of the final area),
  `stripLm` / `stripWidthMm` kept on the line and the strips stated in the
  formula and the notes. The spec is untouched (the manual-override key is
  built from it); **an override on such a line is now typed in m²** and
  re-counts the sheets — one typed in lm before this day reads as m² and
  needs retyping (the review status flags the element as changed). An
  L-series trench mesh stays in lm; a sheet line already in m² is left
  alone. Downstream follows the unit on its own: the Reinforcement Summary
  lists the product under mesh sheets, not "Trench mesh / strips"; the orders
  schedule buys whole sheets; the bridge lands the line on SQUARE MESH (the
  "SL/RL code on a trench line" flag is no longer raised by a new publish).
  The by-area method's layer table still shows a strip layer's metres in its
  own cell — the register line is m². `verify.mjs` runs the conversion out
  of the page source (the screenshot's row, one exact sheet, what is left
  alone) and pins the place in `baseLine` and the bridge;
  `test-sheet-strip-area.mjs` proves the strip footing (19.2 m² net, 2
  sheets, the same kg, the summary, the register row, a 30 m² override), the
  L-series mesh still in lm, a ground beam, a pad's fill strips, a slab's
  re-entrant strips and no sheet line left in metres (15 checks).
- **A slab's edge beam can be DEEPENED** (Boma, 27 Nov 2026, on the "Typical
  deepened external beam connection detail" — brick veneer and stud wall
  versions: "how do we include deepened beams"; then "it should account for
  the concrete if selected"). Where the site levels make the external beam
  found lower than the slab (controlled fill, or retaining to the beam), the
  beam itself (EB1 on the footing schedule) sits at the bottom and a THROAT
  rises from it to the slab. The slab's Edge Beams tab ends with "Deepened
  edge beams — the throat down to a lowered beam" (`deepBeamSection`,
  `data-testid="deep-beams"`; **+ Add a deepened beam run** `deep-beam-add` →
  action `addDeepBeam`, ⧉ `dupDeepBeam` copies a row with its run blank, ✕ is
  the ordinary `delRow`): `d.deepBeams[]`, one row (`deep-beam-row`) per run
  with its own height, seeded from the detail (`DEEP_BEAM_SEED`: 200 mm
  throat, N12-200 each way cast 400 mm into the footing, N12-600 'L' bars
  300 each way, one N12 continuous top perimeter bar, outer face formed,
  inner face lost formwork). The beam stays in the Edge Beams fields over its
  WHOLE run; a row adds only what the deepening adds. `deepBeamCalc(r,
  dfltW)` is the ONE arithmetic and `deepBeamLines` (called once by
  `computeSlab`) the ONE set of lines, every one `part: "beam"` so a by-rate /
  by-area method keeps it: throat concrete = run × deepened height × throat;
  vertical bars = (run ÷ spacing + 1) × faces × (height + embedment),
  horizontal = (height ÷ spacing + 1) × faces × run — or the detail's
  alternative, a sheet mesh over run × (height + embedment) in m² with whole
  sheets; 'L' bars = (run ÷ spacing + 1) × two legs; the perimeter bar = bars
  × run with the lap; the outer and inner faces through `formworkLines` as
  "Beam formwork" (under 400 mm by the lineal metre, deeper in m² — the inner
  face's spec says "LOST formwork (left in place against the fill)"; the
  bridge lands both on the Edgeform rows). **Under the beam** (`under`, the
  second detail's note): "Deepen the footing 'D'" — run × width W
  (`footWMm`, blank = the edge beam's width) × `footExtraMm` of beam
  concrete — or "Blinding concrete under the footing (the alternative)" —
  run × W × `blindTMm` on a Base/Blinding line the bridge lands on the Quotes
  blinding row; whichever is selected is counted, selected with no depth is a
  completeness warning and no line. A row with a run and no height (or the
  reverse) prices nothing and warns; an untouched row is nothing; the render
  never creates the array, so an older slab's content is unchanged; the
  row's note (`deep-beam-out`) follows the typing (`refreshDeepBeamRows`).
  The controlled fill is not measured. `verify.mjs` runs `deepBeamCalc` out of
  the page source and pins the wiring; `test-deep-beams.mjs` proves the
  detail over 12 m (1.44 m³, 61 + 48 m of N12, 12.6 m of L bars, 12 m
  perimeter bar, 7.2 m² each face), a 300 mm throat by the metre, the mesh
  alternative, both under-beam choices, two faces, duplicate, by-rate, the
  save and the remove (33 checks).
- **A sheet-mesh line WEIGHS** (26 Oct 2026, Grady's pad footing PF1-3 with
  two layers of SL92 read "0kg reo"): `lineWeightKg` returns final m² ×
  `MESHTYPES[material]` (kg/m²) for an m² Reinforcement line, so the element
  head, the Results kg column, `steelKg`, the kg/m³ check, the Materials
  Summary strip and the orders `reoKg` all count mesh; `summarizeReinforcement`'s
  `mesh[type]` carries `kg` beside `sheets`. The SHEET count stays the order
  figure — a mesh is bought by the sheet, but it is steel on the truck and in
  the pour. **A pad footing's excavation oversize is PER SIDE** (same day:
  1200 mm typed on a 1200 × 700 pad dug 44.64 m³ for four footings — the
  arithmetic 4 × (1.2 + 2 × 1.2) × (0.7 + 2 × 1.2) × 1.0 was right, the
  figure was not): the field reads "(mm, each side of the footing)", the
  excavation line's spec and formula print the figures, and `computePadFooting`
  carries a SANITY warning when the oversize exceeds the footing's smaller
  dimension or 600 mm ("… EACH SIDE makes the pit 3,600 × 3,100 mm around a
  1,200 × 700 footing — typical working room is 150–300 mm a side").
  `test-pad-exc.mjs` proves both and cross-checks the concrete, spoil,
  blinding and membrane lines.
- **A bar size's total counts its steel from EVERY group** (8 Oct 2026, Grady:
  filtering N12 "the total should total the reinforcement, connections, etc"):
  `isBarSteelLine(l)` in `estimates-app.html` is the ONE test — every
  Reinforcement line, plus a Connections / Joints line that carries WEIGHT
  (starter bars, column starters, step and joint dowels are N12 / N16 bought
  from the same stock as the mat; a weightless line — "Drill & epoxy" holes,
  PVC waterstop, counted joints, chairs — is never steel) — and `steelKg(lines)`
  the ONE kg total built on it: the element head, group heads, the register
  totals tile, `bpTotalsOf` and the PDF all read it, so "kg reo" is one number
  everywhere. `summarizeReinforcement` folds those lines into `bars[size]`
  with a per-group split (`by`, printed by `barSplitStr` in an "Of which"
  column of both Reinforcement Summary tables only when a size came from more
  than one group) and counts steel entered by weight (an Additional "50 kg of
  N20" row) as kg with no metres. `estimates-orders.js` carries its own copy
  of the test (exported `isBarSteelLine`): `reinforcementByProduct` and
  `totalsOf` count the same lines and `procurementRuleFor` buys joint dowels
  in whole bar stock lengths. `lineWeightKg` now weighs the `Joints` group
  too (before this, joint dowels weighed 0 kg in every total while their
  notes said otherwise). The kg/m³ · kg/m² rate hint of the by-rate / by-area
  methods stays on the mat (a design ratio); the kg/m³ SANITY check and the
  Materials Summary's "All reinforcing steel" strip (`steelByGroup` /
  `steelSummaryStrip`, also in the summary CSV) count every bar in the pour
  — Grady, 11 Oct 2026: "reinforcment summing in estimates should include
  those of the connectors". The Quotes bridge
  already priced Reinforcement + Connections + Joints bars together on
  PROCESSED BAR, so Estimates now agrees with what Quotes charges.
  `test-steel-across-groups.mjs` proves it; `verify-estimates.mjs` covers the
  module.
- **Every calculator with a natural area publishes it** (`_autoAreaM2`,
  deleted by `computeInstance` before each compute and read FIRST by
  `autoGeometry`): a wall's face net of openings, a shotcrete face, a
  retaining-wall stem face (the base footprint when only the base is priced),
  a box gutter's plan footprint (external width × run), a composite's slab
  parts. Before 6 Oct 2026 those elements reached Quotes with no m², so their
  cards showed no $/m².

- **Additional Reinforcement rows are counted IN their bar size and MARKED there — and no takeoff element is left
  off a quote** (Boma, 10 Dec 2026: "all rebars in additional reinforcment dont show up in the quantity register. what
  else could have been left out"; with the Material group list open, "ADDITIONAL BARS also missing from this"; after
  typing N40 starters as a test, "they are not where to be found"; then "i dont need the additional bars back
  seperately though"). The live takeoff was read (read-only) and replayed in a browser: every one of its 11 additional
  rows WAS a register line — an additional bar row is `Reinforcement | <bar size> | <the row's description>`, summed
  into its bar size everywhere — but nothing on the screen said so, so they could not be told from the calculator's own
  bars. Rules: (a) `isAddlLine(l)` (`l.source==="addl"`) is the ONE test; such a line stays in its own group and bar
  size — **never a separate group, filter or chip** — and is only marked: a tag on its register row
  (`reg-addl-tag`, display only: the spec, which the manual-override key is built from, is untouched), "incl. N m
  additional (k rows)" on its Materials Summary row (`mat-addl`; `summarizeByMaterial` carries `addl` / `addlN`),
  "k from additional rows" on the element head (`reg-group-addl`), and the search word "additional" finds them.
  (b) **A row with figures and no description is said, never silent**: `addlRowUnnamed(r)` is the ONE test — the
  row still prices nothing (the 23 Sep rule), but its Total cell reads amber "ⓘ NOT counted yet — give this row a
  Description" (`addlRowHint`) and the element carries a completeness warning naming the row. (c) **The Quotes bridge
  drops no element** (`estimateImport.js`): 18 Estimates types — Capping Beam, Basement Slab, Ground Beam, Anchor
  Block, Lift Pit, and thirteen more — crossed as a flag only, so the element, its concrete and every bar on it never
  reached the quote (on that takeoff 744 m of N16 and 2,934 m of N12). `ESTIMATE_TYPE_MAP` now carries EVERY library
  label: a twin where Quotes has one (`capping_beam`, `basement_slab`, `anchor_block_strut`, `headwall`, `culvert`),
  else the nearest card (`NEAREST_TYPE_LABELS` — the import flag names the card it was put on; alteration items land
  on a Custom item card, temporary works on the preliminaries' Temporary Works / Cranage cards). `verify.mjs` reads
  the library off the page and fails when a label has no Quotes card — **a new Estimates type is added to the map in
  the same change**. (d) **Steel counted in pieces or weighed is priced**: a Reinforcement / Connections / Joints
  line in `no.` or `kg` whose material is a bar size lands on PROCESSED BAR as its `lengthM`, else the metres that
  weigh the same (kg ÷ the catalog kg/m — the tonnage, which is what the row prices on, is the takeoff's own), with a
  flag stating the conversion; before this a column's ligatures were a "no catalog line" flag and never priced. A
  bare count with no length and no weight is still flagged. `verify.mjs` covers the map, the capping beam with its
  additional starters, stirrups by number, a row by weight and the nearest-card flag;
  `test-register-addl.mjs` proves the register on the takeoff's copy (every row a line, the tags, no separate group,
  the N40 starters in both summaries, a changed bar size on return, Export and Order Schedule, the search, the
  unnamed row's amber cell and warning) — 15 checks.

## Estimates standards profile, allowances and review gate (Phase 4)

- **The generic calculator measures three ways** (26 Oct 2026, Grady: "it
  should also have option to input area manually not just volume"): qty × L ×
  W × depth, a typed TOTAL area × the depth (`manualArea` / `areaOverride`,
  the formula says so and the area becomes `_autoAreaM2` for Project
  Geometry), or a typed volume (`manualVolume` wins over a typed area). Every
  generic kind — excavation, alteration, temporary, the precast allowance,
  civil — has both boxes. **Its reinforcement is one of three products**
  (same day, Grady: "bar type should allow for sheets and trenches"):
  `reoType` "bar" (straight bar by total length, as before), "mesh" (sheet
  mesh by area × layers in whole 6.0 × 2.4 m sheets — `reoMeshType`,
  `reoArea` blank = the element's own area, `reoLayers`) or "trench" (the
  shared `trenchMeshTypeSel` — an L-series mesh, a square-mesh strip or
  straight stock bars — by `reoLength` metres of run × layers, priced as the
  footing's trench layer is: `trenchReoMassPerM`, or `stockBarLayerLine` for
  bars). **Its m³ IS concrete on a precast or civil item** (26 Oct 2026,
  Grady, on a Precast Walls allowance with 128 m² typed: "concrete is not
  calculated, check all other calculations are correct"): the volume line
  goes under the `Concrete` group as "N<grade> concrete" (the Concrete tab's
  grade, seeded `PROJECT.grade`; the type's name rides in the spec), with the
  concrete waste class, so the element head, the by-rate / by-area steel
  hints and the kg/m³ check, the pour schedule and the Quotes bridge all
  count it — before this the precast kinds sat under a "Precast" group and
  the civil kinds carried the type's label as their material, so no grade
  could be read. Excavation, alteration and temporary-works allowances keep
  their own groups (an allowance, not a pour; the Concrete tab's note says
  which). A typed bar COUNT multiplies the bar length (the "Qty" box was
  shown and never read). `test-generic-area.mjs` proves the three bases, the
  three products, the concrete on a precast and a civil item, the excavation
  staying out and the bar count.
- `docs/ESTIMATES_COVERAGE.md` is the coverage audit (brief §11.3): map a
  new real-world item to an existing calculator + modifier first; the
  generic calculator (`kind` excavation / alteration / temporary / precast /
  civil) is the universal measured item. The Civil / Bridge library group
  renders only when `PROJECT.standards.projectType` is civil, bridge or water.
- `PROJECT.standards` (jurisdiction, NCC class/edition, project type,
  drawing/spec revisions, engineer, governing standards by exact designation
  from `STANDARD_OPTIONS`, measurement rules, rate base, currency/GST,
  `checks` thresholds) is recorded with the takeoff and printed on the PDF
  and warnings export. Standards are designations only — no standards text,
  no invented clause references.
- **Site & Placement Allowances** (`siteAllowancesSection` /
  `siteAllowanceLines`) put overbreak, rock, dewatering, backfill, placement
  method, propping and testing on every element as register lines whose spec
  reads "Scoped allowance — estimating item, not design". Blank = nothing.
- `validateInstance` emits three levels: `completeness` (○, counted),
  `sanity` (⚠, counted, thresholds from `standards.checks`) and `verify`
  (ⓘ, never counted as a warning — cover/grade from defaults, reinforcement
  adequacy, formwork design, pile capacity are confirmed from the engineer's
  documents). Wording never asserts a design verdict.
- The deliberate **Publish** is held by `publishBlockers()`: acknowledgement
  (`PROJECT.reviewAck` = name, role, time, `linesHash()`), stale
  acknowledgement, manual overrides without a reason, undecided assembly
  items. The live auto-publish that follows a first publish is unchanged.
  `DISCLAIMER_SHORT` appears in Project Setup, the Publish page, the PDF and
  the warnings CSV.

## Estimates data safety (schema, migration, recovery, raw backup)

`portal/estimates-schema.js` is pure and DOM-free: the assembler inlines it
into `estimates-app.html` (asserted) and `scripts/verify-estimates.mjs`
runs the same file in Node against real takeoffs in `tests/fixtures/estimates/`.
Rules: a snapshot without `schemaVersion` is v1; `migrateEstimateSnapshot`
deep-copies, repairs STRUCTURE only (never a value, a name or a unit — mm
stay mm, blank stays blank, zero stays zero), is idempotent, keeps unknown
fields, and THROWS for anything it cannot read. Every load path (boot,
cloud sync, save-history restore, Load .json) goes through it. A throw on
the open takeoff puts the app in RECOVERY MODE: read-only banner, raw copy
downloadable, and `saveEstimateState`/`autosaveLocal` refuse to write that
key — before this an unreadable row silently became a fresh takeoff that
the next autosave wrote over the original. On first load of each schema
version, before anything is parsed, every raw `gradcon-*` key is copied to
`gradcon-pre-migration-backup::<timestamp>` (never overwritten by the app;
excluded from later backups); Project Setup offers "Download full backup"
(all raw keys, with checksum) and the pre-migration copy. JSON downloads
carry no BOM. `npm run verify` runs both suites.

## Estimates orders, export preview and reconciliation (Phase 5)

`portal/estimates-orders.js` is the second pure, DOM-free module (same
contract as `estimates-schema.js`: inlined by the assembler, asserted, and
run in Node by `scripts/verify-estimates.mjs`). It never measures anything
— it groups, rounds and totals the register lines the calculators already
produce. Three quantities are kept apart on every order line and never
merged: **net** (`line.qty`), **adjusted** (`line.finalQty`, waste + lap —
the register/export figure) and **order** (adjusted rounded UP by the
material's procurement rule, with the rule text on the row:
`procurementRuleFor`). `ordersCtx()` in the app hands the module the facts
it must not hard-code (bar stock length from Project Setup, sheet area,
trench/strip stock 6 m, concrete step 0.2 m³, the mesh/trench product
tables). `orderScheduleFrom` keeps the `group::material::unit` key that
`PROJECT.orderExclude` ticks are stored under; `reinforcementByProduct`
groups bars by diameter (ligatures join their bar size through `lengthM`),
trench mesh and strips by product, sheet mesh by type; `pourSchedule`
groups concrete by grade → the element's `pour` tag → element and rounds
each pour separately (a separate delivery). `reconcile(sources)` totals
several line sets independently and compares them to the metric's decimal
places plus an order-independent `linesFingerprint`; the Export page shows
element cards = register = export payload, plus the copy last published
from this browser (stale = publish again). The PDF prints the same block.

**Every export previews first** (`openExportPreview`): the exact rows and
columns, row count, and the report metadata from `reportMeta()` (project,
job, revision, drawing/spec revs, `PROJECT.preparedBy`, reviewer, date,
standards, fingerprint, build). `download()` still shows the copy fallback;
the preview uses `triggerDownload()` and reports in-dialog. Worksheet CSVs
stay pure tables (their Final Quantity is a live row-relative formula); the
order schedule, pour schedule and warnings CSVs append `reportTrailerRows()`.
`scratchpad/test-phase5.mjs` proves the schedule, preview, reconciliation,
both bridges (Quotes and Cost Planner pick up one publish) and the offline
local-only mode; keep it passing with `npm run verify`.

## PDF / print export

The "Print / PDF" button in `ProjectEditor` calls `window.print()`; the
browser's own print-to-PDF handles the export, no library needed. What
prints is **not** the on-screen editable UI — `components/PrintQuoteReport.jsx`
is a standalone report, hidden on screen and shown only under
`@media print` (via Tailwind's `print:` variant), built straight from
`computeElementCost`. Two reasons it's separate rather than just revealing
the existing cards: (1) collapsed `ElementCard`/`CategoryBlock` sections
are conditionally unmounted, not just visually hidden, so CSS alone can't
print their contents regardless of on-screen collapse state; (2) printing
the full catalog (114 products per element) would be useless — the report
lists only lines with a quantity entered. The rest of the editor gets
`print:hidden` (see `App.jsx`). `@page` sizing lives in `index.css`.

## Self-service element types (Element Types modal)

`ELEMENT_TYPES` in `catalog.js` stays a static, code-reviewed list — but
Grady can add his own element types from the app itself via the "Element
Types" button (`components/ManageElementTypesModal.jsx`), so a new job
that needs an element type nobody's coded yet doesn't have to wait on a
code change. Custom types are stored separately under
`gradcon-custom-element-types` (`{id, category, section, name, labour}`,
same shape as a built-in entry, `labour` restricted to the existing
`LABOUR_TEMPLATES` keys) and merged with the built-ins at render time in
`App.jsx` (`allElementTypes`/`allCategoryOrder`/`allSectionOrder`), which
is what actually gets threaded down to `AddElementBar`, `QuoteSummary` and
`PrintQuoteReport` as props — `data/catalog.js` itself is never written to.
If you add a new prop-consuming place that needs the element list, take
`elementTypes`/`categoryOrder` as props with the built-in exports as
defaults, the way those three components do, rather than importing
`ELEMENT_TYPES` directly.

## Estimates → Quotes import bridge

The separate "Estimates" tool (Gradcon Element Takeoff Engine, embedded
in the combined portal) computes generic quantities — a bar diameter +
length, a concrete grade + volume — that don't line up 1:1 with Quotes'
named catalog SKUs. "Publish to Quote" in that tool writes its live
Quantity Register (`{project, lines}`, i.e. its own `allLines()` output)
to `localStorage["gradcon-estimate-export"]` and asks the portal shell to
switch to the Quotes app; `App.jsx` picks that up on load, runs it through
`lib/estimateImport.js`'s `buildImportFromEstimate`, and creates a new
project from the result. That function is deliberately conservative: it
only prefills a catalog quantity where the match is unambiguous (an exact
element-type match, a bar diameter that exists in Processed Bar, a
concrete grade with exactly one product, wall formwork against the one
"Walls" product) and pushes a plain-English flag onto `quote.importFlags`
for everything else (ambiguous concrete mixes, formwork it can't
identify, element types Quotes has no equivalent for, trench mesh — see
the file's comments for why that last one can't auto-map even though it
reuses Square Mesh's SL/RL codes). `ImportFlagsBanner.jsx` shows those
flags once, on the freshly-created project; dismissing just clears
`quote.importFlags`. Extend `ESTIMATE_TYPE_MAP` there (not `catalog.js`)
if Estimates gains an element type Quotes already has a match for.

**A re-publish RECONCILES — it never replaces the bridge's cards (Estimates 2.0 brief, phase 1, 10 Dec 2026; live
since 11 Dec 2026, see `docs/ESTIMATES_2.md`).** Until then a second publish of the same takeoff swapped every
`fromEstimate` card for a freshly built one, so everything typed on those cards in Quotes went with them, and the
write was made from the App level behind an editor that might be holding the project. Rules:
1. **Estimates owns what it measured; Quotes owns everything else.** `buildImportFromEstimate` stamps each card with
   its SOURCE (`item.source = {kind: "estimate", typeId, elements: [{id, name, qtys, measure…}]}` — the takeoff
   elements combined into it, each with its own contribution) and with what Estimates wrote (`estQtys`,
   `estMeasure`, `estLabel`, `estDescription`). `src/lib/estimateReconcile.js` (pure, verify-covered):
   `estimateKey(item)` is the card's identity across publishes (one card per element type — never its name or
   place); `reconcileEstimateImport(prev, fresh, {rates, elementTypes, takeEstimate, removeIds, skipIds})` →
   `{quote, report}`. On a matched card only the quantities and geometry that are STILL Estimates' own
   (`qty === estQty`) move to the new figure; a figure retyped in Quotes is kept and, when Estimates has moved too,
   listed in `report.conflicts` (kept / estimate / was); a key Estimates never wrote is not looked at; the name and
   description follow Estimates only while they are still Estimates'. Everything else on the card — id, crew sheet,
   rate overrides, margins, package, stage, scope, provisional, drawings, custom rows, Done, the trail — is carried
   through. A card whose element type left the takeoff is KEPT (`estimateRemoved`, `report.removed`) until the
   estimator ticks it for removal. Hand-made cards are untouched; the quote's order is kept and a new card is slotted
   in by the catalogue (`insertIndexFor`). A quote from before `estQtys` existed takes Estimates' figure where the
   publish carries one and keeps-and-lists any other quantity (`report.keptUnknown`); one from before cards were
   tagged is matched by element type. **A new field the bridge writes on a card goes into the `est…` record too, or
   a later publish cannot tell it from a figure typed in Quotes.**
2. **Applied on its own only when safe** (`publishIsSafe(report)`): open work, no conflict, nothing removed, nothing
   unexplained. A quote in `RATES_LOCKED_STATUSES` (`isLockedQuote`) is NEVER changed on its own.
3. **The write is the open editor's, or a checked one.** `App.jsx` keeps the publish as PENDING
   (`localStorage["gradcon-estimate-pending"][projectId]`, `setPendingPublish` / `readPendingPublishes` /
   `clearPendingPublish`; **a browser whose storage is full holds the publish in the window's memory instead —
   `setPendingPublish` answers "memory" — because the Estimates hand-off key is removed once read and a publish must
   never be dropped silently**) and: the project open in the editor → the editor applies it through its own `setQuote`
   (`applyEstimate`, a `before-estimates` version kept first, never from a stale build); any other project → applied
   at the App level only when safe, through `writeQuoteChecked`; otherwise it waits and the project shows
   `EstimateUpdateBand` (`estimate-update`: why, the counts, direct cost before → after, **Review the changes**,
   Discard). `EstimatePublishReview` (`estimate-review`) lists conflicts (tick "Take Estimates'"), cards no longer
   in the takeoff (tick "Remove from this quote", with what Quotes-side work each carries — `quotesSideWork`),
   updated elements (each change from → to, a tick per element), new elements (a tick each), what was kept
   unexplained, and the cost with the choices ticked — the review prices nothing itself, it re-runs the reconcile.
   **Apply to this quote** (a locked quote needs the "Change this <status> quote" tick), **Apply to a copy (new
   revision)** (`createRevision` → `duplicateQuote`: the original is left exactly as it stands, the copy is open
   work at today's rates and is opened) or Not now. A takeoff with several projects publishes to the newest OPEN
   one, and to a finished one only when there is no other.
4. **A new import lands in the catalogue's construction order** (`src/lib/elementOrder.js`, pure): package (the
   quote's own order, unassigned last) → stage (`elementStage`) → `CATEGORY_ORDER` → `SECTION_ORDER` → the type's
   place in `ELEMENT_TYPES` → natural numbering (`naturalCompare`: PF2 before PF10) → the place it had.
   **Never a second order list.** An existing quote is never re-ordered on its own: **Auto-sort elements…**
   (`auto-sort-button` → `AutoSortModal`: the proposed order with what would move, Apply, a `before-autosort`
   version kept) moves cards and changes no figure.
5. **Save safeguards from the same review**: `writeQuote` IS `writeQuoteChecked` (the dashboard's copy moves only
   when the row landed; no list entry is added for a row that did not — the Estimates import and the .json import
   now check); `SaveBadge` knows `syncing` and shows an unknown status as "Checking…", never "Saved";
   Estimates' `localCopySynced` counts a browser copy as held by the cloud only when its own save time can be read.
`verify.mjs` covers the order, the reconcile (kept work, the conflict, the removed card, choices, a second publish
adding nothing, locked statuses, both older eras, geometry, the waiting list) and the wiring;
`test-republish.mjs` proves it in the browser on mock data — a new import in order, a safe update applied by the
open editor, a conflict reviewed and applied, Auto-sort, a Submitted quote left alone with the update on a copy, and
the next publish landing on that copy (32 checks).

## Known limitations, on purpose (not oversights)

- **The DATABASE has no auth yet (stage 2 of "Sign-in" above is not done).** The server functions
  require an approved device once `PORTAL_AUTH=on`; the data does not. The `estimator_kv` RLS
  policy allows the anon key to read/write every row — this matches the
  app's original "no login" design, just shared across devices instead of
  confined to one browser, not a security boundary. Anyone with the URL
  and the anon key can edit any project's rates and quotes. Fine for a
  single-team internal tool; tighten the policy (require `auth.uid()`) if
  this ever needs real per-user accounts.
- **No undo.** Every edit is immediate and only reversible by hand
  (or duplicating an element before making risky changes to it).

## Design conventions

- **Colour schemes** (Grady, 22 Oct 2026: "change the quotes colour theme to
  that of the rates library with options in settings to change the colour
  scheme"): the components keep the Tailwind classes below; `index.css`
  re-colours the chrome (`blue-9xx`) and accent (`orange-*`) utilities under
  `html[data-theme]` — `portal` (the DEFAULT since 23 Oct 2026 — Grady:
  "change the default quotes colour to the uploaded. background and accent,
  etc": the portal shell's own palette, #fafafa page, #231f20 charcoal
  chrome, the #d5de5d lime accent, Inter), `library` (the Rates Library's
  navy #0f2e4c / #1F4E78, #2f7fd6 accent, #eef2f6 page, Segoe UI), `classic`
  (the blueprint navy & orange, no overrides), `graphite` (charcoal &
  emerald). **A light accent needs three tokens of its own**: `accentInk`
  (the text on `bg-orange-600 / -500` buttons — dark #1c1c1c on the lime,
  white on the other three), `accentText` (`text-orange-600` money figures on
  white — a dark olive #6b7416 on the portal scheme, the accent itself
  elsewhere) and `accentHover` (`hover:bg-orange-700` — #c6d045 on the lime
  so the dark ink stays readable). index.css maps exactly those classes to
  them; every other orange utility still follows the accent shades.
  `verify.mjs` pins the portal values, the white ink on the older schemes and
  the three mappings.
  `applyQuotesTheme` / `readQuotesTheme` in App.jsx read the portal
  preference `quotesTheme` (Settings → App behaviour → "Quotes colour
  scheme") on mount and on every Settings save (the `storage` event reaches
  the blob: frame), so a change shows at once. A new chrome / accent utility
  class needs its override line in `index.css` or it stays orange / navy
  under every scheme. **Every colour is a named TOKEN** (Grady, same day:
  "the settings to change the colours and themes should get up to macro
  level so basically everything could be individually changed"):
  `src/lib/quoteTheme.js` — `THEME_TOKENS` (29: the chrome and accent shades, the ink / text / hover trio above,
  the five dark BANDS — labour sheet, labour header, Project Geometry,
  summary rail / grand total, category headers — and the page), `PRESETS`
  (every preset values every token; classic = Tailwind's own values),
  `resolveTheme(prefs)` = preset + `prefs.quotesThemeColors` ({token key:
  "#rrggbb"}, a bad value ignored, a value equal to the preset not an
  override) and `applyTheme(root, theme)` (data-theme + every `--t-*`
  custom property inline on <html>). The components tag their dark bands
  `data-band="summary|category|labour|labour-head|geometry"` and index.css
  maps each to its token, so the element lists, rails and bands follow the
  scheme. Settings → "Every colour, one by one" renders a picker per token
  from the shell's JSON mirrors `QUOTE_THEME_TOKENS` / `QUOTE_THEME_PRESETS`
  (verify.mjs fails on drift) with ↺ per token and "Reset all to the
  scheme". `test-quotes-theme.mjs` proves the three presets and the
  overrides.
- Tailwind utility classes throughout, no CSS-in-JS. Palette: `neutral-*`
  for structure, `blue-950`/`blue-9xx` for the "blueprint navy" header
  chrome, `orange-*` (safety/hi-vis) for money figures and primary
  actions, `amber-*` for the labour matrix (visually distinct from
  material sections). Numbers are `font-mono tabular-nums` throughout so
  columns of figures align — keep that convention for any new numeric
  display.
- **A band's price and weight columns say what they are PER** (13 Nov 2026,
  Boma, on the STOCK BAR row "N12 - 6.0m length · m · 112 · $9.96": "this cost
  doesnt add up" — the row was right, 112 m is 19 whole 6 m bars and 19 ×
  $9.96 = $189.24, but the head read "Unit $" beside a unit of "m", so it
  looked like 112 m × $9.96 = $1,115.52): `columnBasis(cat)` in `costing.js`
  is the ONE reading, mirroring the bases `computeRowTotal` prices by —
  STOCK BAR "$ / bar" · "kg / bar", SQUARE MESH "$ / sheet" · "kg / sheet",
  PROCESSED BAR "$ / tonne" · "kg / m", REINFORCEMENT BY RATE "$ / tonne",
  every other band "Unit $" · "Wt (kg)" — with the arithmetic on the head's
  hover (`col-unit-cost`, `col-weight`), and a whole-bar / whole-sheet row
  with a quantity prints the sum under its total (`row-sum`: "19 bars ×
  $9.96"). A new basis in `computeRowTotal` gets its words in `columnBasis`
  (`verify.mjs` fails a band with a basis flag that still reads "Unit $").
- Every material/labour input is a controlled `<input type="number">`
  via the shared `NumInput` component (`components/atoms.jsx`) — reuse
  it rather than writing a new number input, it already handles the
  "empty string vs. 0" distinction correctly (an empty cell means "not
  entered", not "zero").
- **Project Geometry carries three measures per element, plus the concrete:**
  `item.measureNo` (count — how many of the element, 12 screw piles →
  $/no.), `item.measureLm` (run) and `item.measureM2` (area); the m³ is the
  element's own poured concrete. `computeElementUnitRates` /
  `computeProjectUnitRates` show a rate for every measure that exists, in
  the fixed order no. → lm → m² → m³, never per element type. The Estimates
  takeoff publishes `elementGeometry[id] = {countNo, runM, areaM2}`
  (`autoGeometry`: the calculator's own Quantity, with `geomCountNo` /
  `geomRunM` / `geomAreaM2` as typed overrides) and `geometryForLabel` sums
  all three by name onto a card; a combined card sums them too.
- **The element row's side panel leads with the SELL** (Boma for Grady,
  6 Dec 2026: "on the line items rows, grady want to see the sell rate for
  each of the items and their measurements as entered in the geometry
  section"): `computeElementSellRates(item, rates, quote, scope)` in
  `costing.js` is the ONE reading — the element's sell from
  `computeElementSell` (its own margins, the figure the Margin Register and
  the tender carry) over the SAME measures `computeElementUnitRates` uses (the
  No., lm and m² typed in Project Geometry, then the poured m³). `ElementCard`
  takes the editor's quote as `sellBasis` and the panel (`element-rates`)
  shows "Sell $… ex GST · N%" (`element-sell`), then a two-column table
  (`element-rate-table`, one `element-rate-row[data-unit]` per measure) headed
  **Geometry | Sell rate** — the measurement ALONE on the left
  (`element-geometry`: "205 m²") and on the right the sell rate
  (`element-sell-rate`) with, small under it, the same rate at direct cost
  (`element-cost-rate`) — Boma, same day: "the geometry and measurements and
  quantities should be seperately shown so its easy for him to understand"; a
  measurement is never printed inside a price line. Priced with no measure it
  says to enter one in Project Geometry (`element-no-measure`).
  **It was asked for as a trial and is ONE commit**: without the `sellBasis`
  prop the card renders the cost benchmark panel exactly as before, so
  removing that one prop in `App.jsx` (or reverting the commit) puts it back —
  keep it that way until Boma confirms it stays. Verify-covered;
  `test-margin-pie-soil.mjs` proves the panel on a row with a pinned sub quote.
- **The editor fills the window** (Boma, 6 Dec 2026, on a wide screen with
  empty margins either side: "expand and fill the width more"): the editor's
  header row, toolbar rows and the two-column grid (`editor-grid`) are
  `w-full` — the 1900 px centred cap is gone — and the summary rail widens
  with the screen (380 px from `lg`, 460 px from `2xl`, 560 px from 2200 px).
  The Dashboard keeps its own width. Do not put a `max-w-[…] mx-auto` back on
  an editor row.
- Element cards can be put in any order at any time: the ▲ ▼ arrows on a
  card's header (`onMoveUp` / `onMoveDown` → `moveItem` in App.jsx) or
  dragging a header onto another card (`onReorder` → `reorderItems`, the
  same handler the Quote Summary rail's drag uses). The order is
  `quote.items` itself, so the rail, the print report and the export follow
  it — never keep a second, display-only order anywhere.
- **The element card's band is two blocks, and its controls line up from card
  to card** (Boma, 6 Dec 2026, on the band's right-hand side: "rearrange
  these as they look too jumbled up" — Stage, Provisional and Scope sat on
  one line, Done, a "TOTAL" label stacked over the figure, stacked arrows and
  the buttons on the next, and nothing was at the same place on two cards).
  `element-band` = LEFT (the breadcrumb over the name, which grows) and RIGHT
  (`element-controls`, flex-none, right-aligned): the **settings** row
  (`element-settings`: Stage, Package, Scope — fixed-width selects) over the
  **state · total · buttons** row (`element-actions`: `element-ticks` =
  Provisional and Done, Done a fixed width so "✓ Done" never shifts it;
  `element-total` = "Total" and the figure on ONE line in a fixed-width,
  right-aligned cell; `element-buttons` = RFQ, the two move arrows side by
  side, copy, remove). The Total label is the same on every card — a scope
  that is not labour + materials is stated by the Scope select above it and
  on the figure's hover. On a narrow card the right block drops under the
  name and its groups wrap whole, never inside themselves. **An element with
  nothing priced keeps the side panel's place** (`element-rates-empty`, a
  dashed "Not priced yet" box) so every card is the same width. This
  supersedes the row-by-row placement described below (Scope "top-right
  corner", Done "beside the name"): Done is still on the name's row, to its
  right. `test-band-layout.mjs` measures the alignment at 2400, 1600 and
  1280 px and on a packaged project (36 checks).
- **The element card's blue band wraps** (`ElementCard.jsx`, 7 Oct 2026,
  Grady: "i want the blue bands responsive so that i can easily see the
  names of elements working on"): row 1 is the breadcrumb with the element
  Scope select tucked small and muted into the band's TOP-RIGHT corner
  (Grady, same day: "placed at the top right hand corner of each band so it
  is not imposing" — muted blue when it follows the project, orange when the
  element differs); row 2 is `flex-wrap`: the name block takes at least
  14 rem and grows, and the total / arrows / buttons travel as ONE
  right-aligned group that drops to a line below when the band is too
  narrow for both. The name itself is a `<textarea rows=1>`
  sized to its content (`labelRef`, refit on every label change and by a
  ResizeObserver), so a long name wraps onto more lines instead of being
  clipped; Enter blurs and any line break typed or pasted becomes a space,
  so `item.label` stays one line for the rail, the report and the exports.
  Before this the name was an `<input>` squeezed onto one row with every
  control and read "Lower Ground Strip Foot…".
- Category blocks and the whole element card are independently
  collapsible — this was a deliberate response to "the full catalog on
  every tab is a lot of rows"; don't remove the ability to collapse in
  the name of simplifying the DOM.

## Verifying a change before calling it done

1. `npm run verify` — must pass.
2. `npm run dev` and manually add one of each element-type "shape"
   (an excavation-type, a footing-type, a wall-type, a slab-type) and
   confirm quantities still roll up into the sticky total and the Quote
   Summary rail, folded under the right category and section.
3. If you touched `computeElementCost` or `computeMarginLadder`, add a
   new case to `scripts/verify.mjs` covering it before merging — that
   file is the project's only regression net and should grow with the
   logic, not stay static.
4. If you touched the Dashboard or multi-project flow: create a second
   project, add different elements to each, and confirm the Dashboard's
   per-row totals and "All projects" footer match what each project's own
   Quote Summary shows.
