import { Fragment } from "react";
import { ChevronDown, ChevronRight, Plus, X } from "lucide-react";
import { rateKey, money2, rowRate, computeRowTotal, rowContext, columnBasis, autoSoilRemoval, soilRemovalOffer, soilAutoOn, autoBlindingConcrete, blindingBuildUp, isQuantityOnlyKey, autoMinimumCartage, autoConcreteSurcharge, autoEnvironmentLevy, additionalRowsFor, additionalRowTotal, autoPigmentWashout, autoSpecialistShortLoad, productLabel, visibleProducts, isBlindingProduct, blindingIncluded, catalogRate, isUnconfirmedStockRow, shotcreteAllIn } from "../lib/costing.js";
import { SPECIALIST_CONCRETE_KEY, SHOTCRETE_ALLIN } from "../data/catalog.js";
import { NumInput, CommitNumInput } from "./atoms.jsx";
import { validityState, validityLabel, formatValidUntil } from "../lib/rateValidity.js";

/** Under the all-in shotcrete wall rate: what the one figure covers (the guide build-up, the inclusions, the
 * exclusions) and, once the row is priced, what else on the element the rate already allows for. */
function ShotcreteAllInNote({ info, colSpan }) {
  const A = SHOTCRETE_ALLIN;
  const o = info && info.overlap;
  const also = o ? [
    o.mixM3 > 0 ? `${Math.round(o.mixM3 * 100) / 100} m³ of concrete mix` : null,
    o.meshM2 > 0 ? `${Math.round(o.meshM2 * 100) / 100} m² of sheet mesh` : null,
    o.rateSteel ? "steel by rate (kg/m³)" : null,
    o.bars ? "bar / trench-mesh rows" : null,
  ].filter(Boolean) : [];
  return (
    <tr className="border-t border-neutral-100 bg-neutral-50/70" data-testid="shotcrete-allin-note">
      <td colSpan={colSpan} className="px-3 py-1.5 text-[11px] leading-snug text-neutral-600">
        <div>
          One rate for the whole sprayed wall, per m² of wall <b>face</b>, before margin: mix and rebound, the shotcrete pump &amp; air compressor, nozzleman and labour, surface prep, trimming, mobilisation, curing — and the wall&rsquo;s mesh, fixing and spacers <b>subject to confirmation</b>.
        </div>
        {also.length > 0 && (
          <div className="mt-1 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-amber-900" data-testid="shotcrete-allin-overlap">
            This element also prices {also.join(", ")}. The all-in rate already allows for the mix and the wall&rsquo;s reinforcement (subject to confirmation) — remove what it covers, or the wall buys it twice. Dowels into the piers, starters and the blinding are outside the rate and stay.
          </div>
        )}
        <details className="mt-1" data-testid="shotcrete-allin-covers">
          <summary className="cursor-pointer font-semibold text-neutral-700 select-none">What this rate covers — the ${A.total}/m² guide build-up, inclusions and exclusions</summary>
          <div className="mt-1.5 grid gap-x-6 gap-y-2 md:grid-cols-3">
            <div>
              <div className="font-semibold text-neutral-700">Indicative build-up ($/m²)</div>
              <table className="w-full">
                <tbody>
                  {A.buildUp.map(([name, amt]) => (
                    <tr key={name}><td className="pr-2">{name}</td><td className="text-right font-mono tabular-nums">${amt}</td></tr>
                  ))}
                  <tr className="border-t border-neutral-300 font-semibold"><td className="pr-2">Total direct cost</td><td className="text-right font-mono tabular-nums" data-testid="shotcrete-allin-total">${A.total}</td></tr>
                </tbody>
              </table>
              <div className="mt-1 text-neutral-500">{A.basis}. Typical range ${A.range[0]}–{A.range[1]}; the row is seeded at the top of the range and edited in Rates.</div>
            </div>
            <div>
              <div className="font-semibold text-neutral-700">Expected inclusions</div>
              <ul className="list-disc pl-4">{A.inclusions.map((t) => <li key={t}>{t}</li>)}</ul>
              <div className="mt-1 font-semibold text-neutral-700">Priced beside the rate</div>
              <ul className="list-disc pl-4">{A.separate.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
            <div>
              <div className="font-semibold text-neutral-700">Recommended exclusions</div>
              <ul className="list-disc pl-4">{A.exclusions.map((t) => <li key={t}>{t}</li>)}</ul>
            </div>
          </div>
        </details>
      </td>
    </tr>
  );
}

/** "valid to 30 Sep" beside a time-limited rate — grey while current, amber
 * in the last fortnight, red once it has lapsed (see lib/rateValidity.js). */
function ValidityChip({ validUntil }) {
  const v = validityState(validUntil);
  if (v.state === "none") return null;
  const tone = v.state === "expired" ? "text-red-700 bg-red-50 border-red-200" : v.state === "expiring" ? "text-amber-800 bg-amber-50 border-amber-300" : "text-neutral-500 bg-neutral-50 border-neutral-200";
  return (
    <span className={`ml-1.5 text-[10px] font-semibold tracking-wide border rounded px-1 py-0.5 ${tone}`} title={`This rate is published to ${formatValidUntil(validUntil)} — ${validityLabel(v)}. Update it (and its date) in the Rates Library when the supplier issues the next notice.`}>
      {v.state === "expired" ? "EXPIRED " : "valid to "}{formatValidUntil(validUntil)}
    </span>
  );
}

/**
 * Renders EVERY product in one catalog category as a line item, applicable
 * or not — this is the "roll everything down" behaviour Grady asked for.
 * Nothing here should filter products by element type; if a category
 * shouldn't apply to a given job, the estimator just leaves those rows
 * blank (blank quantities cost nothing — see computeElementCost).
 */
export default function CategoryBlock({ cat, item, rates, onQtyChange, onStockBasis, onSoilAuto, entryTone, onRateChange, onRowRateChange, onQuoteAmountChange, onLibraryRateChange, onOpenLibrary, libraryNote, catOpen, toggleCat, catTotal, onAddCustom, onRemoveCustom, onChangeCustom, charged = true, excludedTotal = 0, scopeName = "" }) {
  const hasWeight = cat.products.some((p) => p.unitWeight != null);
  // Custom rows the estimator added under THIS category (item.additional
  // rows carrying cat === this key). They sit after the last catalog product,
  // cost qty × rate through computeElementCost, and are part of catTotal.
  const customRows = additionalRowsFor(item, cat.key);
  const hasArea = !!cat.areaBasis;
  // STOCK BAR and TRENCH MESH: metres typed, whole bars / lengths bought (the count has its own column)
  const hasLength = !!(cat.lengthBasis || cat.metresEntry);
  const stockWord = cat.metresEntry ? (cat.stockName || "length") : "bar";
  // Reinforcement priced in kg/m³ needs the element's poured volume, both to
  // cost the row and to show the estimator the tonnage the rate works out to.
  const hasVolumeRate = !!cat.volumeRateBasis;
  const extraCols = (hasArea ? 1 : 0) + (hasLength ? 1 : 0) + (hasVolumeRate ? 2 : 0) + (hasWeight ? 2 : 0);
  const ctx = rowContext(item);
  // What the weight and the price are PER (13 Nov 2026, Boma, on "N12 - 6.0m length · m · 112 · $9.96": "this cost doesnt
  // add up" — the row was right, 19 whole bars × $9.96 = $189.24, but the column read "Unit $" beside a unit of "m", so it
  // looked like 112 m × $9.96). columnBasis(cat) in costing.js is the ONE reading; the Total cell prints the sum it made.
  const basis = columnBasis(cat);
  // A last delivered load under 4 m³ auto-applies Minimum cartage (amber ghost on its
  // row, like the crew sheet) — typing a Qty there takes the row manual.
  const minCartage = cat.key === "CONCRETE" ? autoMinimumCartage(item, rates) : null;
  // The production & transport surcharge auto-applies per m³ to the whole
  // poured volume ($2.59/m³ default) — same amber-ghost treatment.
  const surcharge = cat.key === "CONCRETE" ? autoConcreteSurcharge(item, rates) : null;
  const levy = cat.key === "CONCRETE" ? autoEnvironmentLevy(item, rates) : null;
  const soil = cat.key === "OTHER ALLOWANCES" ? autoSoilRemoval(item, rates) : null; // follows the Excavation line, bulked — only while the row's tick is on
  // what the tick WOULD add (the dig bulked), whether it is on or off — the spoil is optional (6 Dec 2026)
  const soilOffer = cat.key === "OTHER ALLOWANCES" ? soilRemovalOffer(item, rates) : null;
  // the BLINDING band's build-up is priced on THAT band (6 Nov 2026) — the CONCRETE "Blinding concrete" row shows no
  // auto figure any more; a figure typed on it is the estimator's own and overrides the band's build-up
  const blindAuto = cat.key === "CONCRETE" ? autoBlindingConcrete(item, rates) : null;
  // VicMix charges on the specialist band, same amber-ghost treatment: the
  // pigment washout per truck of pigmented mix, and one short-load charge
  // when the pour is under the published-price minimum.
  const washout = cat.key === SPECIALIST_CONCRETE_KEY ? autoPigmentWashout(item, rates) : null;
  const shortLoad = cat.key === SPECIALIST_CONCRETE_KEY ? autoSpecialistShortLoad(item, rates) : null;
  return (
    <div className="border border-neutral-200 rounded-lg overflow-hidden bg-white">
      <button
        onClick={toggleCat}
        data-band="category"
        title={cat.note || undefined}
        className="w-full flex items-center justify-between px-3 py-2 bg-neutral-800 text-white text-xs font-semibold tracking-wide uppercase hover:bg-neutral-700 transition-colors"
      >
        <span className="flex items-center gap-1.5">
          {catOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          {cat.label}
          {!charged && excludedTotal > 0 && (
            <span className="normal-case tracking-normal font-medium text-[10px] px-1.5 py-0.5 rounded bg-orange-200 text-orange-900" title="This band is not charged under the element's scope — its quantities are kept and still drive the crew days">
              not charged — {scopeName}
            </span>
          )}
        </span>
        <span className={`font-mono tabular-nums normal-case font-semibold ${charged ? "text-orange-300" : "text-neutral-400 line-through"}`} title={charged ? undefined : `${money2(excludedTotal)} would be charged under a labour + materials scope`}>
          {charged ? money2(catTotal) : money2(excludedTotal)}
        </span>
      </button>
      {catOpen && (
        <div className="overflow-x-auto">
          {cat.note && <p className="px-3 py-1.5 text-[11px] text-neutral-500 border-b border-neutral-100" data-testid="band-note">{cat.note}</p>}
          {/* A band the Rates Library governs: its Unit $ is typed in place and written to the library (Boma, 21 Nov 2026). */}
          {cat.librarySection && onLibraryRateChange && (
            <p className="px-3 py-1.5 text-[11px] text-neutral-600 border-b border-neutral-100 bg-neutral-50 flex flex-wrap items-center gap-x-2 gap-y-1" data-testid="band-library">
              <span>Type a <b>Unit $</b> to change a rate — it is saved to the Rates Library, and other open projects are asked whether to take it.</span>
              {onOpenLibrary && <button type="button" onClick={() => onOpenLibrary(cat)} className="underline text-blue-800 hover:text-blue-950" data-testid="band-library-open">Open this section in the Rates Library</button>}
              {libraryNote && <span className={libraryNote.ok ? "text-emerald-700" : "text-amber-700"} data-testid="band-library-note">{libraryNote.text}</span>}
            </p>
          )}
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-neutral-50 text-neutral-500 text-[11px] uppercase tracking-wide">
                <th className="text-left px-3 py-1.5 font-medium">Product</th>
                <th className="text-left px-2 py-1.5 font-medium">Unit</th>
                <th className="text-right px-2 py-1.5 font-medium w-28 min-w-[7rem]">Qty</th>
                {hasArea && <th className="text-right px-2 py-1.5 font-medium w-20">Sheets</th>}
                {hasLength && <th className="text-right px-2 py-1.5 font-medium w-20" data-testid="col-stock-count">{cat.metresEntry ? "Lengths" : "Bars"}</th>}
                {hasVolumeRate && <th className="text-right px-2 py-1.5 font-medium w-20">On m³</th>}
                {hasVolumeRate && <th className="text-right px-2 py-1.5 font-medium w-20">Steel (t)</th>}
                {hasWeight && <th className="text-right px-2 py-1.5 font-medium w-20" data-testid="col-weight" title={hasLength ? `Weight of one whole ${stockWord}` : hasArea ? "Weight of one whole sheet" : undefined}>{basis.weight}</th>}
                {hasWeight && <th className="text-right px-2 py-1.5 font-medium w-20">Total (t)</th>}
                <th className="text-right px-2 py-1.5 font-medium w-28 min-w-[7rem]" data-testid="col-unit-cost" title={basis.priceNote}>{basis.price}</th>
                <th className="text-right px-3 py-1.5 font-medium w-28 min-w-[7rem]">Total $</th>
              </tr>
            </thead>
            <tbody>
              {visibleProducts(cat, item).map((p, pi, list) => {
                const qKey = rateKey(cat.key, p.name, p.unit);
                const groupHead = p.group && (pi === 0 || list[pi - 1].group !== p.group) ? p.group : null;
                // The shared rate with this element's own figure laid over it —
                // a subcontract "quote" row's amount belongs to THIS project.
                const rate = rowRate(item, rates, qKey, catalogRate(p));
                const pinnedHere = !!(item.rateOverrides && item.rateOverrides[qKey]);
                const isQuoteRow = p.unit === "quote";
                // A quote row types its figure onto the element, never the shared rate.
                const setRowRate = isQuoteRow && onRowRateChange ? (v) => onRowRateChange(qKey, v) : (v) => onRateChange(qKey, v, p.unitCost ?? 0);
                const qty = Number(item.qtys[qKey]) || 0;
                const sheets = hasArea && rate.sheetArea ? Math.ceil(qty / rate.sheetArea) : null;
                // a trench mesh row saved before metres entry: priced as metres like every row, and asked about once
                const unconfirmed = !!cat.metresEntry && isUnconfirmedStockRow(item, qKey);
                const bars = hasLength && rate.barLength ? Math.ceil(qty / rate.barLength - 1e-9) : null;
                const totalWeight = rate.unitWeight
                  ? ((sheets != null ? sheets : bars != null ? bars : qty) * rate.unitWeight) / 1000
                  : null;
                const isAutoCartage = minCartage && minCartage.key === qKey;
                const isAutoSur = surcharge && surcharge.key === qKey;
                const isAutoLevy = levy && levy.key === qKey;
                const isAutoWashout = washout && washout.key === qKey;
                const isAutoShort = shortLoad && shortLoad.key === qKey;
                const isAutoSoil = soil && soil.key === qKey;
                const isAutoBlind = false; // never a placeholder on the CONCRETE row — the BLINDING band prices its own build-up
                const onBlindingBand = blindAuto && blindAuto.key === qKey; // the band carries a build-up and this row is blank
                const autoRow = isAutoCartage ? minCartage : isAutoSur ? surcharge : isAutoLevy ? levy : isAutoWashout ? washout : isAutoShort ? shortLoad : isAutoSoil ? soil : null;
                const rowTotal = autoRow ? autoRow.total : computeRowTotal(cat, rate, qty, ctx);
                // kg/m³ × the element's poured m³ — the tonnage this rate buys
                const rateTonnes = hasVolumeRate ? (qty * ctx.concreteM3) / 1000 : null;
                // the spoil of the dig is SHOWN on its row whenever there is a dig, priced only when its tick is on (10 Dec 2026)
                const soilShown = !autoRow && !(qty > 0) && soilOffer && soilOffer.key === qKey ? soilOffer : null;
                const filled = qty > 0 || !!autoRow;
                const blindingOut = isBlindingProduct(cat, p) && !blindingIncluded(item);
                return (
                  <Fragment key={qKey}>
                  {groupHead && (
                    <tr className="border-t border-neutral-200 bg-neutral-50" data-testid="product-group">
                      <td colSpan={99} className="px-3 py-0.5 text-[10px] font-semibold uppercase tracking-widest text-neutral-500">{groupHead}</td>
                    </tr>
                  )}
                  <tr className={`border-t border-neutral-100 ${filled ? "bg-orange-50/40" : ""}`}>
                    <td className="px-3 py-1 text-neutral-700">
                      {productLabel(p)}{p.legacy && <span className="ml-1 text-[10px] text-neutral-400">retired</span>}
                      {p.allIn && <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700" data-testid="allin-tag" title="One rate for the whole sprayed wall — enter the wall face area in m²">all-in · m² of wall face</span>}
                      {onBlindingBand && <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500" title={`The BLINDING band above prices its build-up (${blindAuto.qty} m³ at ${money2(blindAuto.unitCost)}/m³ = ${money2(blindAuto.total)}). Type a figure here only to price blinding by hand instead — it replaces the band's build-up.`} data-testid="blinding-on-band">on the BLINDING band — {blindAuto.qty} m³</span>}
                      {isBlindingProduct(cat, p) && qty > 0 && blindingIncluded(item) && blindingBuildUp(item).m3 > 0 && <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700" title="A figure typed here replaces the BLINDING band's build-up — the band's m³ is not charged while this row is typed" data-testid="blinding-typed-override">typed — replaces the band's build-up</span>}
                      {blindingOut && qty > 0 && <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-neutral-500" title="Tick 'Add blinding' on the crew sheet to charge it" data-testid="blinding-not-added">not added — crew sheet</span>}
                      {isAutoCartage && (
                        <span
                          className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700"
                          title={`The pour divides into ${minCartage.loads - 1} full ${minCartage.threshold} m³ load${minCartage.loads - 1 === 1 ? "" : "s"} with ${minCartage.remainder} m³ left over. That remainder is a part load, ${minCartage.qty} m³ short of the ${minCartage.threshold} m³ minimum. The load size is editable in the Rates modal ("Minimum cartage load size"); type a quantity here to price a known delivery split instead.`}
                        >
                          auto — {minCartage.remainder} m³ remainder, {minCartage.qty} m³ short of {minCartage.threshold} m³
                        </span>
                      )}
                      {soilOffer && soilOffer.key === qKey && (
                        <label className={`mt-0.5 flex items-center gap-1.5 text-[11px] leading-snug ${soilAutoOn(item) ? "text-amber-800" : "text-neutral-500"}`} data-testid="soil-auto" data-on={soilAutoOn(item) ? "true" : "false"}
                          title={`The spoil of the dig: ${soilOffer.excavationM3} m³ excavated + ${soilOffer.bulkingPct}% bulking = ${soilOffer.qty} m³ at ${money2(soilOffer.unitCost)}/m³ = ${money2(soilOffer.total)}. The quantity always shows; it is in the price (and trucks are booked) only while this is ticked — or type the m³ carted in the Qty box.`}>
                          <input type="checkbox" checked={soilAutoOn(item)} disabled={!onSoilAuto} onChange={(e) => onSoilAuto && onSoilAuto(e.target.checked)} data-testid="soil-auto-tick" />
                          <span>{soilAutoOn(item)
                            ? <><b>Add to the price</b> — spoil of the dig {soilOffer.excavationM3} m³ + {soilOffer.bulkingPct}% = <b>{soilOffer.qty} m³</b>, priced {money2(soilOffer.total)}. Untick to show it without pricing it.</>
                            : <><b>Add to the price</b> — spoil of the dig {soilOffer.excavationM3} m³ + {soilOffer.bulkingPct}% = <b>{soilOffer.qty} m³</b> is shown, not priced ({money2(soilOffer.total)} if ticked).</>}</span>
                        </label>
                      )}
                      {isAutoSur && <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">auto — per m³ of concrete</span>}
                      {isAutoLevy && <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700">auto — per m³ of concrete</span>}
                      {isAutoWashout && <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700" title={`${washout.pigmentedM3} m³ of pigmented mix at ${washout.truckM3} m³ per Maxi truck (editable in the Rates modal: "VicMix Maxi truck load size") = ${washout.qty} truck${washout.qty === 1 ? "" : "s"}. Type a quantity to set the truck count yourself.`}>auto — {washout.qty} truck{washout.qty === 1 ? "" : "s"} of pigmented mix ({washout.pigmentedM3} m³), + GST</span>}
                      {isAutoShort && <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-amber-700" title={`VicMix's published price applies to a minimum ${shortLoad.minimumM3} m³ delivery; this element pours ${shortLoad.volumeM3} m³ (${shortLoad.shortByM3} m³ short). VicMix does not publish the charge — enter it on this row's rate. Type a quantity to take the row manual.`}>auto — {shortLoad.volumeM3} m³ is under the {shortLoad.minimumM3} m³ minimum</span>}
                      {unconfirmed && (
                        <div className="mt-0.5 text-[10px] leading-snug text-amber-800 bg-amber-50 border border-amber-200 rounded px-1.5 py-1" data-testid="stock-unconfirmed" data-key={qKey}>
                          Now read as <b>{qty} m</b> = {bars} whole {cat.stockLengthM} m lengths ({money2(bars * rate.unitCost)}). It was priced as {qty} lengths ({money2(qty * rate.unitCost)}) until 24 Nov 2026.
                          {onStockBasis && (
                            <span className="ml-1 whitespace-nowrap">
                              <button type="button" className="underline font-semibold hover:text-amber-950" data-testid="stock-confirm-metres" onClick={() => onStockBasis(qKey, "m")} title="The figure is lineal metres — keep it and stop asking">✓ Metres is right</button>
                              <span className="mx-1 text-amber-400">·</span>
                              <button type="button" className="underline hover:text-amber-950" data-testid="stock-as-lengths" onClick={() => onStockBasis(qKey, "lengths")} title={`${qty} was a count of lengths: make it ${Math.round(qty * cat.stockLengthM * 100) / 100} m, priced ${money2(qty * rate.unitCost)} as before`}>It was {qty} lengths → {Math.round(qty * cat.stockLengthM * 100) / 100} m</button>
                            </span>
                          )}
                        </div>
                      )}
                      {rate.validUntil && <ValidityChip validUntil={rate.validUntil} />}
                      {isQuoteRow && qty > 0 && !pinnedHere && onRowRateChange && (
                        <span
                          className="ml-1.5 text-[10px] font-semibold uppercase tracking-wide text-red-700 bg-red-50 border border-red-200 rounded px-1 py-0.5"
                          title="Subcontract amounts are never taken from the shared rates or the Rates Library — this row costs nothing until the quote received for THIS job is typed into its amount cell."
                        >
                          quote amount needed — enter the received quote
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1 text-neutral-400" data-testid={cat.metresEntry ? "stock-unit" : undefined}>{cat.metresEntry ? "m" : p.unit}</td>
                    <td className="px-2 py-1">
                      <NumInput
                        value={item.qtys[qKey]}
                        placeholder={autoRow ? String(autoRow.qty) : soilShown ? String(soilShown.qty) : undefined}
                        className={autoRow ? "placeholder:text-amber-800 placeholder:opacity-100 placeholder:font-semibold border-amber-400" : soilShown ? "placeholder:text-neutral-500 placeholder:opacity-100 placeholder:italic" : ""}
                        data-soil-shown={soilShown ? "true" : undefined}
                        data-entry={entryTone ? entryTone(qKey) || undefined : undefined}
                        title={entryTone && entryTone(qKey) ? (entryTone(qKey) === "me" ? "Your entry" : `Entered by ${(item.entries && item.entries[qKey] && item.entries[qKey].by) || "someone else"}`) : undefined}
                        onChange={(v) => onQtyChange(qKey, v)}
                      />
                    </td>
                    {hasArea && (
                      <td className="px-2 py-1 text-right font-mono text-neutral-400 tabular-nums">
                        {sheets != null && qty > 0 ? sheets : "—"}
                      </td>
                    )}
                    {hasLength && (
                      <td className="px-2 py-1 text-right font-mono text-neutral-400 tabular-nums">
                        {bars != null && qty > 0 ? bars : "—"}
                      </td>
                    )}
                    {hasVolumeRate && (
                      <td className="px-2 py-1 text-right font-mono text-neutral-400 tabular-nums">
                        {ctx.concreteM3 > 0 ? ctx.concreteM3.toLocaleString("en-AU") : "—"}
                      </td>
                    )}
                    {hasVolumeRate && (
                      <td
                        className="px-2 py-1 text-right font-mono text-neutral-400 tabular-nums"
                        title={qty > 0 && !(ctx.concreteM3 > 0) ? "No concrete entered on this element yet — the rate costs nothing until there is a volume to apply it to." : undefined}
                      >
                        {rateTonnes != null && qty > 0 ? rateTonnes.toFixed(3) : "—"}
                      </td>
                    )}
                    {hasWeight && (
                      <td className="px-2 py-1 text-right font-mono text-neutral-400 tabular-nums">
                        {rate.unitWeight != null ? rate.unitWeight : "—"}
                      </td>
                    )}
                    {hasWeight && (
                      <td className="px-2 py-1 text-right font-mono text-neutral-400 tabular-nums">
                        {totalWeight != null && qty > 0 ? totalWeight.toFixed(3) : "—"}
                      </td>
                    )}
                    <td className="px-2 py-1 text-right font-mono text-neutral-500 tabular-nums">
                      {/* Editable-in-place rates, saved to the same
                          rates-library key the Rates modal shows (one figure,
                          everywhere): the small-load charge, and every
                          "quote"-unit row — those are subcontract items whose
                          price IS the quote received, so the estimator types
                          the quoted amount straight onto the row (qty 1 books
                          the whole quote). */}
                      {/* The kg/m³ reinforcement rows price at $/tonne — the
                          steel rate moves with the market often enough that
                          it's worth editing on the row rather than only in the
                          Rates modal. Same key either way, so one figure. */}
                      {isQuoteRow ? (
                        // A subcontract row has NO unit rate — nothing is shown or
                        // entered here; the received quote goes in the amount cell.
                        null
                      ) : isQuantityOnlyKey(qKey) ? (
                        // a quantity-only row: the dig is costed on the crew sheet, never here
                        <span className="text-[10px] font-sans uppercase tracking-wide text-emerald-700" title="This row is a quantity only — it drives the crew sheet (Excavation & prep base, excavator and bobcat days, the soil removal) and never costs anything here, whatever rate is saved against it" data-testid="quantity-only">crew sheet</span>
                      ) : cat.librarySection && onLibraryRateChange ? (
                        // the Rates Library's own figure, typed in place: one write on blur / Enter
                        <CommitNumInput
                          step="0.5"
                          value={rate.unitCost}
                          onCommit={(v) => onLibraryRateChange(cat, p, v)}
                          title="This is the Rates Library's rate. Type a figure and press Enter — it is saved to the library (and so to every project that follows it)"
                          data-testid="library-rate"
                          data-key={qKey}
                        />
                      ) : onRateChange && ((cat.key === "CONCRETE" && (/minimum cartage|small load/i.test(p.name) || /transport surcharge/i.test(p.name) || /environment levy/i.test(p.name))) || (cat.key === SPECIALIST_CONCRETE_KEY && (/washout|short-load|delivery beyond/i.test(p.name))) || cat.volumeRateBasis) ? (
                        <NumInput
                          step={cat.volumeRateBasis ? "25" : "0.25"}
                          value={rate.unitCost}
                          onChange={setRowRate}
                        />
                      ) : (
                        money2(rate.unitCost)
                      )}
                    </td>
                    <td className={`px-3 py-1 text-right font-mono tabular-nums font-medium ${filled ? "text-neutral-900" : "text-neutral-300"}`}>
                      {/* Subcontract "quote" rows: the TOTAL itself is where
                          the received quote lands — type the contractor's
                          figure straight in (qty books as 1, the rate becomes
                          the quote); clear it to zero the row again. */}
                      {p.unit === "quote" && onRateChange ? (
                        <NumInput
                          step="50"
                          value={qty > 0 ? rowTotal : undefined}
                          placeholder="quote $"
                          onChange={(v) => {
                            // one patch for qty + the element's own figure (see ElementCard.setQuoteAmount)
                            if (onQuoteAmountChange) { onQuoteAmountChange(qKey, v); return; }
                            const n = Number(v);
                            if (v === undefined || v === "" || !Number.isFinite(n)) {
                              onQtyChange(qKey, undefined);
                            } else {
                              const q = qty > 0 ? qty : 1;
                              if (!(qty > 0)) onQtyChange(qKey, 1);
                              onRateChange(qKey, n / q, p.unitCost ?? 0);
                            }
                          }}
                        />
                      ) : (
                        <>
                          {soilShown
                            ? <span data-testid="soil-not-priced" title={`${soilShown.qty} m³ of spoil at ${money2(soilShown.unitCost)}/m³ would be ${money2(soilShown.total)} — not in the price. Tick "Add to the price" to charge it.`}><span className="line-through text-neutral-400 font-normal">{money2(soilShown.total)}</span><div className="text-[10px] font-normal text-neutral-500 leading-tight">not priced</div></span>
                            : money2(rowTotal)}
                          {/* the sum behind a whole-bar / whole-sheet row, so the figure can be checked at a glance */}
                          {!autoRow && qty > 0 && (bars != null || sheets != null) && (
                            <div className="text-[10px] font-normal text-neutral-400 leading-tight" data-testid="row-sum">{bars != null ? bars : sheets} {bars != null ? (bars === 1 ? stockWord : stockWord + "s") : (sheets === 1 ? "sheet" : "sheets")} × {money2(rate.unitCost)}</div>
                          )}
                        </>
                      )}
                    </td>
                  </tr>
                  {p.allIn === "shotcrete" && <ShotcreteAllInNote info={shotcreteAllIn(item, rates)} colSpan={99} />}
                  </Fragment>
                );
              })}
              {customRows.map((a) => {
                const total = additionalRowTotal(a);
                const filled = total > 0;
                return (
                  <tr key={a.id} data-custom-row={a.id} className={`border-t border-dashed border-neutral-200 ${filled ? "bg-orange-50/40" : "bg-neutral-50/60"}`}>
                    <td className="px-3 py-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400 flex-none" title="Custom item added under this category">custom</span>
                        <input
                          type="text"
                          value={a.name || ""}
                          placeholder="Item name (e.g. Certification)"
                          onChange={(e) => onChangeCustom(a.id, "name", e.target.value)}
                          className="flex-1 min-w-[10rem] border border-neutral-200 rounded px-2 py-1 text-[13px] focus:outline-none focus:ring-2 focus:ring-orange-400"
                        />
                      </div>
                    </td>
                    <td className="px-2 py-1">
                      <input
                        type="text"
                        value={a.unit || ""}
                        placeholder="unit"
                        onChange={(e) => onChangeCustom(a.id, "unit", e.target.value)}
                        className="w-16 border border-neutral-200 rounded px-2 py-1 text-[13px] focus:outline-none focus:ring-2 focus:ring-orange-400"
                      />
                    </td>
                    <td className="px-2 py-1">
                      <NumInput value={a.qty} onChange={(v) => onChangeCustom(a.id, "qty", v)} />
                    </td>
                    {extraCols > 0 && <td colSpan={extraCols} className="px-2 py-1 text-right font-mono text-neutral-300 tabular-nums">—</td>}
                    <td className="px-2 py-1">
                      <NumInput step="0.25" value={a.rate} placeholder="$/unit" onChange={(v) => onChangeCustom(a.id, "rate", v)} />
                    </td>
                    <td className={`px-3 py-1 text-right font-mono tabular-nums font-medium ${filled ? "text-neutral-900" : "text-neutral-300"}`}>
                      <div className="flex items-center justify-end gap-1.5">
                        <span>{money2(total)}</span>
                        <button
                          type="button"
                          onClick={() => onRemoveCustom(a.id)}
                          title="Remove this custom item"
                          className="text-neutral-400 hover:text-red-600"
                        >
                          <X size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {onAddCustom && (
                <tr className="border-t border-neutral-100 bg-neutral-50/40">
                  <td colSpan={5 + extraCols} className="px-3 py-1">
                    <button
                      type="button"
                      onClick={() => onAddCustom(cat.key)}
                      data-add-custom={cat.key}
                      title={`Add your own line under ${cat.label} — name, unit, quantity and rate are all yours; it costs qty × rate into this category`}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-orange-700 hover:text-orange-800"
                    >
                      <Plus size={13} /> Add item under {cat.label}
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
