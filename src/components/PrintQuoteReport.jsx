import {
  CATEGORY_ORDER, SECTION_ORDER, FULL_CATALOG, RESOURCE_COLS,
} from "../data/catalog.js";
import { markupSrc } from "../lib/markupStore.js";
import MarginPie from "./MarginPie.jsx";
import {
  computeElementCost, computeGrandTotal, computeMarginLadder, computeMarginRegister, directCostBreakdown, projectMargin, markupFromMargin, rateKey, rowRate, computeRowTotal, rowContext, money, money2, getDefaultMargin, getMarginSteps, autoSoilRemoval, soilRemovalOffer, autoBlindingConcrete, autoMinimumCartage, autoConcreteSurcharge, autoEnvironmentLevy, additionalRowsFor, additionalRowTotal, autoSpecialistFees, categoryAppliesTo, computeExcludedTotals, categoryChargedUnder, scopeLabel, isProvisional, computeProvisionalTotals, isBlindingProduct, blindingIncluded, catalogRate, rowUnit, stockNote } from "../lib/costing.js";
import { itemsByPackage, hasPackages, computePackageTotals, packageName, packageColour, inkFor } from "../lib/packages.js";
import { GRADCON_LOGO_DATA_URI } from "../lib/logo.js";

/**
 * Print/PDF export — the "window.print() + @media print stylesheet" approach
 * CLAUDE.md flags as the cheapest way to add this. Deliberately NOT a
 * printout of the on-screen editable UI: that would either (a) only show
 * whatever categories/cards happen to be expanded on screen (they're
 * conditionally unmounted when collapsed, so CSS alone can't reveal them),
 * or (b) print all 114 catalog products per element regardless, which is
 * useless for a client-facing quote. Instead this is a standalone report,
 * built straight from computeElementCost, that lists only the lines an
 * estimator actually filled in.
 *
 * Two render paths share the same ReportContent: a `hidden print:block` copy
 * (what actually prints — invisible on screen, shown only under `@media
 * print`) and an on-screen preview modal (`visible` prop, from the Print/PDF
 * button in App.jsx). The modal exists because `window.print()` can be
 * silently blocked when this app is embedded in a sandboxed iframe (e.g.
 * hosted inside the portal shell inside an Artifact preview) — there's no
 * reliable way to detect that failure, so the button always opens this
 * preview too, telling the estimator to use their browser's own Print
 * command (Ctrl+P/Cmd+P), which works even when the script-triggered dialog
 * doesn't.
 */
// Portal Settings "PDF / print page orientation" — read at render time so a
// changed setting applies to the very next print, and it STAYS applied (the
// preference persists; the page never falls back to portrait on its own).
function pageOrientation() {
  try {
    const p = JSON.parse(localStorage.getItem("gradcon-preferences")) || {};
    return p.pageOrientation === "landscape" ? "landscape" : "portrait";
  } catch {
    return "portrait";
  }
}

export default function PrintQuoteReport({ quote, items, rates, categoryOrder = CATEGORY_ORDER, sectionOrder = SECTION_ORDER, visible = false, onClose, isPrintTarget = true }) {
  return (
    <>
      {isPrintTarget && (
        <div className="hidden print:block text-black text-[11px]">
          {/* overrides index.css's default `@page { size: A4 }` */}
          <style>{`@media print { @page { size: A4 ${pageOrientation()}; } }`}</style>
          <ReportContent quote={quote} items={items} rates={rates} categoryOrder={categoryOrder} sectionOrder={sectionOrder} />
        </div>
      )}
      {visible && (
        <div className="print:hidden fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-4xl w-full max-h-[90vh] flex flex-col shadow-2xl">
            <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-neutral-200 bg-amber-50 rounded-t-xl">
              <div className="text-[13px] text-neutral-800">
                <b>Print preview.</b> If the print dialog didn't open on its own (this preview's sandbox can silently
                block it), use your browser's own Print command now — <kbd className="px-1 py-0.5 bg-white border border-neutral-300 rounded text-[11px]">Ctrl+P</kbd> (Windows)
                or <kbd className="px-1 py-0.5 bg-white border border-neutral-300 rounded text-[11px]">Cmd+P</kbd> (Mac), or the browser menu — then choose
                "Save as PDF" for a file instead of a physical printout.
              </div>
              <button
                onClick={onClose}
                className="flex-none px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-900 text-white text-xs font-semibold"
              >
                Close
              </button>
            </div>
            <div className="overflow-y-auto p-6 text-black text-[11px]">
              <ReportContent quote={quote} items={items} rates={rates} categoryOrder={categoryOrder} sectionOrder={sectionOrder} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function ReportContent({ quote, items, rates, categoryOrder, sectionOrder }) {
  const grandTotal = computeGrandTotal(items, rates, quote.scope);
  const provisional = computeProvisionalTotals(items, rates, quote.scope);
  const excluded = computeExcludedTotals(items, rates, quote.scope);
  const pm = projectMargin(quote);
  const { subtotal } = computeMarginLadder(grandTotal, quote.overheadPct, quote.contingencyPct, quote.gfa, [pm]);
  const reg = computeMarginRegister(items, rates, quote, quote.scope);
  const pct = (f) => `${Math.round((Number(f) || 0) * 1000) / 10}%`;
  // packages fold outside the categories (lib/packages.js, 4 Nov 2026); their sums add up to the grand total
  const hasPkgs = hasPackages(quote);
  const pkgGroups = itemsByPackage(quote, items);
  const pkgTotals = hasPkgs ? computePackageTotals(quote, items, rates, quote.scope) : [];

  return (
    <>
      <div className="border-b-2 border-black pb-2 mb-3">
        <img src={GRADCON_LOGO_DATA_URI} alt="Gradcon Concrete Constructions" className="h-16 mb-1.5" />
        <div className="text-xl font-bold">{quote.projectName || "Untitled project"}</div>
        {quote.clientName && <div className="text-neutral-700">Client: {quote.clientName}</div>}
        <div className="text-neutral-600">Date: {quote.projectDate}</div>
        <div className="text-neutral-700 font-semibold">Scope: {scopeLabel(quote.scope)}{quote.scope === "labour" ? " — materials supplied by others" : quote.scope === "materials" ? " — supply only, no labour" : ""}</div>
        {(excluded.materials > 0 || excluded.labour > 0) && (
          <div className="text-neutral-600 text-xs">Not charged under scope: {excluded.materials > 0 ? `materials ${money2(excluded.materials)}` : ""}{excluded.materials > 0 && excluded.labour > 0 ? " · " : ""}{excluded.labour > 0 ? `labour ${money2(excluded.labour)}` : ""}</div>
        )}
      </div>

      {pkgGroups.map(({ pkg, items: gitems }) => { const pt = pkgTotals.find((t) => t.id === (pkg ? pkg.id : null)); return (
      <div key={pkg ? pkg.id : "__unassigned"} className="mb-3" data-testid="print-package-group" data-package={pkg ? pkg.id : ""}>
      {hasPkgs && (
        <div className="flex justify-between text-sm font-bold px-2 py-1 mb-2" style={{ background: packageColour(quote, pkg), color: inkFor(packageColour(quote, pkg)), borderLeft: `8px solid ${packageColour(quote, pkg)}` }}>
          <span>{pkg ? "PACKAGE — " : ""}{packageName(pkg).toUpperCase()}</span>
          <span>{money2(pt ? pt.cost : 0)}</span>
        </div>
      )}
      {categoryOrder.map((category) => {
        const catItems = gitems.filter((it) => it.category === category);
        if (catItems.length === 0) return null;
        return (
          <div key={category} className="mb-3">
            <div className="text-xs font-bold uppercase tracking-wide bg-blue-900 text-white px-2 py-1">{category}</div>
            {sectionOrder.map((section) => {
              const secItems = catItems.filter((it) => it.section === section);
              if (secItems.length === 0) return null;
              return (
                <div key={section} className="pl-2">
                  <div className="text-[10px] uppercase tracking-wide text-blue-900 font-semibold bg-blue-50 px-2 py-0.5 mt-1">
                    {section}
                  </div>
                  {secItems.map((item) => (
                    <ElementReportBlock key={item.id} item={item} rates={rates} projectScope={quote.scope} />
                  ))}
                </div>
              );
            })}
          </div>
        );
      })}
      {hasPkgs && pt && (
        <div className="flex justify-between font-semibold border-t border-black pt-0.5 text-[12px]" data-testid="print-package-subtotal">
          <span>{packageName(pkg)} — direct cost · sells {money2(pt.sell)} ex GST</span>
          <span>{money2(pt.cost)}</span>
        </div>
      )}
      {hasPkgs && pkg && (pkg.assumptions || []).some((a) => (a.text || "").trim()) && (
        <div className="mt-1 mb-2 break-inside-avoid" data-testid="print-package-assumptions">
          <div className="text-[10px] font-bold uppercase tracking-wide px-2 py-0.5" style={{ background: packageColour(quote, pkg), color: inkFor(packageColour(quote, pkg)) }}>Assumptions — {packageName(pkg)}</div>
          <ol className="px-4 py-1 list-decimal space-y-0.5">{(pkg.assumptions || []).filter((a) => (a.text || "").trim()).map((a) => <li key={a.id}>{a.text}</li>)}</ol>
        </div>
      )}
      </div>
      ); })}

      <div className="mt-4 border-t-2 border-black pt-2 flex justify-between text-sm font-bold break-inside-avoid">
        <span>Grand Total (ex GST)</span>
        <span>{money2(grandTotal)}</span>
      </div>
      {hasPkgs && (
        <div className="mt-2 break-inside-avoid" data-testid="print-packages">
          <div className="text-xs font-bold uppercase tracking-wide bg-blue-900 text-white px-2 py-1">Packages</div>
          <table className="w-full text-[11px] mt-1">
            <thead><tr className="text-left bg-blue-50 text-blue-900"><th className="py-1 px-1">Package</th><th className="py-1 px-1 text-right">Elements</th><th className="py-1 px-1 text-right">Direct cost</th><th className="py-1 px-1 text-right">Margin</th><th className="py-1 px-1 text-right">Sell (ex GST)</th></tr></thead>
            <tbody>{pkgTotals.map((t) => <tr key={t.id || "__unassigned"} className="border-b border-neutral-200"><td className="py-0.5 px-1">{t.name}</td><td className="py-0.5 px-1 text-right">{t.count}</td><td className="py-0.5 px-1 text-right">{money2(t.cost)}</td><td className="py-0.5 px-1 text-right">{pct(t.margin)}</td><td className="py-0.5 px-1 text-right">{money2(t.sell)}</td></tr>)}</tbody>
          </table>
        </div>
      )}

      {/* What the estimate assumed, recorded under Project Geometry. Printed
          straight after the total so the figure and its qualifications are
          never separated — a price without them is not defensible weeks on. */}
      {(quote.assumptions || []).some((a) => (a.text || "").trim()) && (
        <div className="mt-3 break-inside-avoid">
          <div className="text-xs font-bold uppercase tracking-wide bg-blue-900 text-white px-2 py-1">Assumptions</div>
          <ol className="px-4 py-1 list-decimal space-y-0.5">
            {(quote.assumptions || [])
              .filter((a) => (a.text || "").trim())
              .map((a) => <li key={a.id}>{a.text}</li>)}
          </ol>
        </div>
      )}

      <div className="mt-3 break-inside-avoid">
        <div className="text-xs font-bold uppercase tracking-wide bg-blue-900 text-white px-2 py-1">GFA &amp; On-Costs</div>
        <div className="px-2 py-1 flex justify-between">
          <span>Total GFA</span><span>{quote.gfa ? `${quote.gfa} m²` : "—"}</span>
        </div>
        <div className="px-2 py-1 flex justify-between">
          <span>Overheads</span><span>{Math.round((Number(quote.overheadPct) || 0) * 100)}%</span>
        </div>
        <div className="px-2 py-1 flex justify-between">
          <span>Contingency</span><span>{Math.round((Number(quote.contingencyPct) || 0) * 100)}%</span>
        </div>
        <div className="px-2 py-1 flex justify-between font-semibold border-t border-neutral-300">
          <span>Subtotal</span><span>{money2(subtotal)}</span>
        </div>
        {provisional.count > 0 && (
          <div className="px-2 py-1 flex justify-between text-neutral-700" data-testid="print-provisional">
            <span>Of which provisional sums ({provisional.count} element{provisional.count === 1 ? "" : "s"}; firm work {money2(provisional.firm)} direct)</span><span>{money2(provisional.provisional)}</span>
          </div>
        )}
      </div>

      <div className="mt-3 break-inside-avoid" data-testid="print-margin">
        <div className="text-xs font-bold uppercase tracking-wide bg-blue-900 text-white px-2 py-1">Margin</div>
        <table className="w-full text-[11px] mt-1">
          <thead>
            <tr className="text-left bg-blue-50 text-blue-900">
              <th className="py-1 px-1">Project margin</th>
              <th className="py-1 px-1 text-right">= Markup on cost</th>
              <th className="py-1 px-1 text-right">Blended</th>
              <th className="py-1 px-1 text-right">Sell (ex GST)</th>
              <th className="py-1 px-1 text-right">Sell (inc GST)</th>
              <th className="py-1 px-1 text-right">$/m² GFA</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b border-neutral-200 font-bold">
              <td className="py-0.5">{pct(pm)}</td>
              <td className="py-0.5 text-right">{(markupFromMargin(pm) * 100).toFixed(1)}%</td>
              <td className="py-0.5 text-right">{pct(reg.totals.blended)}{reg.pinned > 0 ? ` (${reg.pinned} pinned)` : ""}</td>
              <td className="py-0.5 text-right">{money(reg.totals.sell)}</td>
              <td className="py-0.5 text-right">{money(reg.totals.sellIncGst)}</td>
              <td className="py-0.5 text-right">{Number(quote.gfa) > 0 && reg.totals.sell > 0 ? money2(reg.totals.sell / Number(quote.gfa)) : "—"}</td>
            </tr>
          </tbody>
        </table>
        <MarginPie reg={reg} quote={quote} costParts={directCostBreakdown(items, rates, quote.scope)} fixedView="makeup" testId="print-margin-pie" />
      </div>

      {reg.lines.length > 0 && (
        <div className="mt-4 break-inside-avoid" data-testid="print-margin-register">
          <div className="font-bold text-[13px] mb-1">Margin register — overall {pct(pm)}, blended {pct(reg.totals.blended)}{reg.pinned > 0 ? `, ${reg.pinned} line${reg.pinned === 1 ? "" : "s"} pinned` : ""}</div>
          <table className="w-full text-[11px]">
            <thead>
              <tr className="text-left bg-blue-50 text-blue-900">
                <th className="py-1 px-1">Line</th>
                <th className="py-1 px-1 text-right">Cost</th>
                <th className="py-1 px-1 text-right">Loaded</th>
                <th className="py-1 px-1 text-right">Margin</th>
                <th className="py-1 px-1">Source</th>
                <th className="py-1 px-1 text-right">Sell (ex GST)</th>
              </tr>
            </thead>
            <tbody>
              {reg.lines.map((l) => (
                <tr key={`${l.elementId}:${l.key || "own"}`} className="border-b border-neutral-200">
                  <td className="py-0.5 px-1">{l.kind === "sub" ? `${l.name} — subcontract quote (${l.element})` : l.element}</td>
                  <td className="py-0.5 px-1 text-right">{money2(l.cost)}</td>
                  <td className="py-0.5 px-1 text-right">{money2(l.loaded)}</td>
                  <td className="py-0.5 px-1 text-right">{pct(l.margin)}</td>
                  <td className="py-0.5 px-1">{l.source === "project" ? "project" : `${l.source} · pinned`}</td>
                  <td className="py-0.5 px-1 text-right">{money2(l.sell)}</td>
                </tr>
              ))}
              <tr className="font-bold">
                <td className="py-0.5 px-1">Whole quote</td>
                <td className="py-0.5 px-1 text-right">{money2(reg.totals.cost)}</td>
                <td className="py-0.5 px-1 text-right">{money2(reg.totals.loaded)}</td>
                <td className="py-0.5 px-1 text-right">{pct(reg.totals.blended)}</td>
                <td className="py-0.5 px-1">blended</td>
                <td className="py-0.5 px-1 text-right">{money2(reg.totals.sell)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** The catalog band a report line belongs to, read back off its label —
 * "(CONCRETE)", "(FORMWORK — custom)", "(CONCRETE — auto, …)". */
function catKeyFromLabel(label) {
  const m = /\(([^()—]+?)(?: — [^()]*)?\)\s*$/.exec(label || "");
  return m ? m[1].trim() : "";
}
function ElementReportBlock({ item, rates, projectScope }) {
  const cost = computeElementCost(item, rates, projectScope);
  const chargedCat = (key) => { const cat = FULL_CATALOG.find((c) => c.key === key); return cat ? categoryChargedUnder(cat, cost.scope) : true; };

  const materialLines = [];
  const ctx = rowContext(item);
  FULL_CATALOG.forEach((cat) => {
    if (!categoryAppliesTo(cat, item)) return;
    cat.products.forEach((p) => {
      const qKey = rateKey(cat.key, p.name, p.unit);
      const qty = Number(item.qtys[qKey]) || 0;
      if (qty > 0) {
        const rate = rowRate(item, rates, qKey, catalogRate(p));
        const rowTotal = computeRowTotal(cat, rate, qty, ctx);
        const blindingOut = isBlindingProduct(cat, p) && !blindingIncluded(item);
        materialLines.push({ key: qKey, label: `${p.label || p.name} (${cat.key}${p.group ? " · " + p.group : ""})${stockNote(item, cat, qKey)}${blindingOut ? " — not added (crew sheet)" : ""}`, qty, unit: rowUnit(item, cat, p), total: blindingOut ? 0 : rowTotal });
      }
    });
    // custom rows added under this category — after its last catalog line, same band
    additionalRowsFor(item, cat.key).forEach((a) => {
      const qty = Number(a.qty) || 0;
      if (qty > 0 && a.name) materialLines.push({ key: `custom::${a.id}`, label: `${a.name} (${cat.key} — custom)`, qty, unit: a.unit || "", total: additionalRowTotal(a) });
    });
  });

  // the auto small-load charge is real money in the totals, so the report
  // must show the line even though its Qty cell on screen is only a ghost
  const minCartage = autoMinimumCartage(item, rates);
  if (minCartage) {
    materialLines.push({ key: `${minCartage.key}::auto`, label: `Minimum cartage (CONCRETE — auto, last load ${minCartage.lastLoad} m³, ${minCartage.qty} m³ short of 4 m³)`, qty: minCartage.qty, unit: "m3", total: minCartage.total });
  }
  const levy = autoEnvironmentLevy(item, rates);
  if (levy) {
    materialLines.push({ key: `${levy.key}::auto`, label: "Environment levy (CONCRETE — auto, per m³)", qty: levy.qty, unit: "m3", total: levy.total });
  }
  const surcharge = autoConcreteSurcharge(item, rates);
  if (surcharge) {
    materialLines.push({ key: `${surcharge.key}::auto`, label: "Production & transport surcharge (CONCRETE — auto, per m³)", qty: surcharge.qty, unit: "m3", total: surcharge.total });
  }
  const blindAuto = autoBlindingConcrete(item, rates);
  if (blindAuto && blindingIncluded(item)) {
    materialLines.push({ key: `${blindAuto.key}::auto`, label: `Blinding concrete (BLINDING band — build-up: ${blindAuto.parts.map((p) => `${p.label} ${p.m3} m³`).join(", ")})`, qty: blindAuto.qty, unit: "m3", total: blindAuto.total });
  }
  const soil = autoSoilRemoval(item, rates);
  if (soil) {
    materialLines.push({ key: `${soil.key}::auto`, label: `Soil removal (OTHER ALLOWANCES — auto, ${soil.excavationM3} m³ dug + ${soil.bulkingPct}% bulking)`, qty: soil.qty, unit: "m3", total: soil.total });
  } else {
    // the spoil of the dig is listed even when it is not priced (10 Dec 2026) — the quantity is known, the money is not in the quote
    const shown = soilRemovalOffer(item, rates);
    if (shown) materialLines.push({ key: `${shown.key}::shown`, label: `Soil removal — spoil of the dig, NOT priced (${shown.excavationM3} m³ dug + ${shown.bulkingPct}% bulking)`, qty: shown.qty, unit: "m3", total: 0 });
  }
  // VicMix charges on the specialist band, auto-applied like the Holcim fees above
  autoSpecialistFees(item, rates).forEach((fee) => {
    const washout = /pigment washout/i.test(fee.key);
    materialLines.push({ key: `${fee.key}::auto`, label: washout ? `VicMix pigment washout charge (SPECIALIST FINISHING CONCRETE — auto, ${fee.pigmentedM3} m³ pigmented mix, ${fee.qty} truck${fee.qty === 1 ? "" : "s"}, + GST)` : `VicMix short-load charge (SPECIALIST FINISHING CONCRETE — auto, ${fee.volumeM3} m³ under the ${fee.minimumM3} m³ minimum)`, qty: fee.qty, unit: washout ? "truck" : "load", total: fee.total });
  });

  const labourLines = RESOURCE_COLS.filter((res) => cost.resourceTotals[res.key] > 0).map((res) => ({
    key: res.key,
    label: res.name,
    qty: cost.resourceTotals[res.key],
    unit: res.unit,
    total: cost.resourceCosts[res.key],
  }));

  const customLines = additionalRowsFor(item, null).filter((a) => (Number(a.qty) || 0) > 0 && a.name);
  const noLines = materialLines.length === 0 && labourLines.length === 0 && customLines.length === 0;

  return (
    <div className="mb-2 break-inside-avoid">
      <div className="flex justify-between font-semibold border-b border-neutral-300 py-0.5">
        <span>{item.label}{isProvisional(item) ? " — PROVISIONAL SUM" : ""}{cost.scope !== (projectScope && projectScope !== "both" ? projectScope : "both") ? ` (${scopeLabel(cost.scope)})` : ""}</span>
        <span>{money2(cost.total)}</span>
      </div>
      {item.description && (
        <div className="pl-2 text-neutral-600 italic whitespace-pre-wrap py-0.5">{item.description}</div>
      )}
      {[...materialLines.map((l) => ({ ...l, charged: chargedCat(catKeyFromLabel(l.label)) })), ...labourLines.map((l) => ({ ...l, charged: cost.scope !== "materials" }))].map((l) => (
        <div key={l.key} className={`flex justify-between pl-2 ${l.charged ? "text-neutral-700" : "text-neutral-400"}`}>
          <span>{l.label} — {l.qty.toLocaleString("en-AU", { maximumFractionDigits: 2 })} {l.unit}</span>
          <span>{l.charged ? money2(l.total) : <span className="italic">not charged ({scopeLabel(cost.scope)}) — {money2(l.total)}</span>}</span>
        </div>
      ))}
      {customLines.map((a) => (
        <div key={a.id} className="flex justify-between pl-2 text-neutral-700">
          <span>{a.name} — {a.qty} {a.unit}</span>
          <span>{money2((Number(a.qty) || 0) * (Number(a.rate) || 0))}</span>
        </div>
      ))}
      {noLines && <div className="pl-2 text-neutral-400 italic">No quantities entered</div>}
      {(item.markups || []).map((m) =>
        m.type === "image" ? (
          <div key={m.id} className="pl-2 mt-1 break-inside-avoid">
            <div className="text-[9px] uppercase tracking-wide text-neutral-500">Markup: {m.name}</div>
            {/* saved rotation applies here too; a 90°/270° image is bounded on
                both axes so the rotated result can't spill over the page */}
            <img
              src={markupSrc(m)}
              alt={m.name}
              className={`object-contain border border-neutral-300 ${((m.rotation || 0) % 180 !== 0) ? "max-h-56 max-w-56" : "max-h-64 max-w-full"}`}
              style={{ transform: `rotate(${m.rotation || 0}deg)` }}
            />
          </div>
        ) : (
          // PDF markups can't be inlined by the print engine — list them so the
          // reader knows a marked-up drawing exists alongside this line item.
          <div key={m.id} className="pl-2 text-neutral-500 text-[10px]">
            Markup attached (PDF): {m.name}
          </div>
        )
      )}
    </div>
  );
}
