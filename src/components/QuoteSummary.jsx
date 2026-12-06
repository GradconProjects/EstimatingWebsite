import { useMemo, useState } from "react";
import { CATEGORY_ORDER, SECTION_ORDER } from "../data/catalog.js";
import { isDone } from "../lib/workTrail.js";
import { computeElementCost, computeGrandTotal, computeExcludedTotals, computeProvisionalTotals, isProvisional, computeMarginLadder, money, money2, getDefaultMargin, scopeLabel, computeMarginRegister, directCostBreakdown, inheritedMargin, projectMargin, pinnedMargin, elementMargin, markupFromMargin, marginFromMarkup } from "../lib/costing.js";
import { NumInput, PctInput } from "./atoms.jsx";
import MarginPie from "./MarginPie.jsx";
import { itemsByStage, stageColour } from "../lib/elementStages.js";
import { itemsByPackage, hasPackages, computePackageTotals, packageName, packageColour, inkFor, packageList, itemsInPackages } from "../lib/packages.js";

const pctLabel = (f) => `${Math.round((Number(f) || 0) * 1000) / 10}%`;

export default function QuoteSummary({
  items, onReorder, rates, categoryOrder = CATEGORY_ORDER, sectionOrder = SECTION_ORDER,
  gfa, setGfa, overheadPct, setOverheadPct, contingencyPct, setContingencyPct, scope,
  quote, setProjectMargin, setElementMargin, setRowMargin, setPackageMargin, requestAdvice,
  excludedPackages = null, onToggleSummaryPackage, groupBy = "type",
}) {
  // The rail's include ticks (Grady, 4 Nov 2026: "grand total summary on the right should have check boxes to include
  // packages in the summary or to exclude them"): an unticked package stays listed, greyed, but its elements leave the
  // grand total, the provisional / scope figures, the ladder and the register below. A view, never saved.
  const isPkgIn = (pkgId) => !(pkgId && excludedPackages && excludedPackages.has(pkgId));
  const summaryItems = useMemo(() => itemsInPackages(quote || {}, items, excludedPackages), [quote, items, excludedPackages]);
  // Variable margins (1 Nov 2026): the project margin is typed on the ladder,
  // every element and every subcontract quote row can pin its own under the
  // element's row, and the register prices the lot (lib/costing.js).
  const pm = projectMargin(quote || {});
  const reg = useMemo(() => computeMarginRegister(summaryItems, rates, quote || {}, scope), [summaryItems, rates, quote, scope]);
  // what the direct cost is made of — the left pie (the right one is the register's sell)
  const costParts = useMemo(() => directCostBreakdown(summaryItems, rates, scope), [summaryItems, rates, scope]);
  const sellById = useMemo(() => { const m = {}; reg.elements.forEach((e) => { m[e.id] = e; }); return m; }, [reg]);
  // Folded two levels deep — category (Foundations, Suspended Structure...)
  // then section within it — matching the Add-Element dropdown's grouping.
  // …and, on a packaged project, the packages fold OUTSIDE the categories (lib/packages.js, 4 Nov 2026)
  const groupCats = (list) => {
    const cats = {};
    categoryOrder.forEach((c) => { cats[c] = {}; });
    list.forEach((it) => {
      const cost = computeElementCost(it, rates, scope);
      cats[it.category] = cats[it.category] || {};
      cats[it.category][it.section] = cats[it.category][it.section] || [];
      cats[it.category][it.section].push({ item: it, total: cost.total, scope: cost.scope });
    });
    return cats;
  };
  const groups = useMemo(() => itemsByPackage(quote || {}, items), [quote, items]);
  const hasPkgs = hasPackages(quote || {});
  const pkgTotals = useMemo(() => (hasPkgs ? computePackageTotals(quote || {}, items, rates, scope) : []), [hasPkgs, quote, items, rates, scope]);

  const grandTotal = useMemo(() => computeGrandTotal(summaryItems, rates, scope), [summaryItems, rates, scope]);
  const provisional = useMemo(() => computeProvisionalTotals(summaryItems, rates, scope), [summaryItems, rates, scope]);
  const excluded = useMemo(() => computeExcludedTotals(summaryItems, rates, scope), [summaryItems, rates, scope]);
  const leftOut = useMemo(() => (hasPkgs ? itemsByPackage(quote || {}, items).filter((g) => g.pkg && !isPkgIn(g.pkg.id)).map((g) => packageName(g.pkg)) : []), [hasPkgs, quote, items, excludedPackages]); // eslint-disable-line react-hooks/exhaustive-deps
  const projectScope = scope && scope !== "both" ? scope : "both";
  // the on-cost subtotal, and what every line at the project margin alone sells for (no rungs any more — 6 Dec 2026)
  const { subtotal, rows } = useMemo(
    () => computeMarginLadder(grandTotal, overheadPct, contingencyPct, gfa, [pm]),
    [grandTotal, overheadPct, contingencyPct, gfa, pm]
  );
  const atProject = rows[0] || null;

  // one element row (its cost, then its margin rows): the same under a type section and under a stage
  const renderRow = (r) => (
                      <div key={r.item.id}>
                      <div
                        draggable={!!onReorder}
                        onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.item.id); }}
                        onDragOver={(e) => { if (onReorder) e.preventDefault(); }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const draggedId = e.dataTransfer.getData("text/plain");
                          if (draggedId && onReorder) onReorder(draggedId, r.item.id);
                        }}
                        className={`flex justify-between text-[13px] py-0.5 ${onReorder ? "cursor-grab active:cursor-grabbing hover:bg-neutral-50 rounded" : ""}`}
                        title={onReorder ? "Drag to reorder" : undefined}
                      >
                        <span className="text-neutral-600 truncate pr-2">{isDone(r.item) && <span className="mr-1 text-emerald-600 font-bold" title="Done">✓</span>}{r.item.label}{isProvisional(r.item) && <span className="ml-1 px-1 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold" title="Provisional sum">PS</span>}{r.scope !== projectScope && <span className="ml-1 text-[10px] text-orange-700 font-medium">({scopeLabel(r.scope)})</span>}</span>
                        <span className="font-mono tabular-nums text-neutral-800 flex-none">{money2(r.total)}</span>
                      </div>
                      {setElementMargin && r.total > 0 && (() => {
                        // the element's margin row, then one per subcontract quote row it carries
                        const e = sellById[r.item.id];
                        const pinned = pinnedMargin(r.item.marginPct);
                        return (
                          <div className="pl-4 pb-1.5 space-y-0.5 border-l-2 border-orange-200 ml-1" data-testid="element-margin" data-element={r.item.id}>
                            <div className="flex items-center gap-1.5 text-[11px] text-neutral-500">
                              <span className="uppercase tracking-wide text-[9px] font-semibold">Margin</span>
                              <PctInput value={pinned ?? undefined} placeholder={pctLabel(inheritedMargin(quote || {}, r.item))} onChange={(v) => setElementMargin(r.item.id, v)} className="!w-14 !py-0 !text-[11px]" title="This element's margin — blank follows the project margin on the ladder" />
                              <span>{pinned != null ? "pinned" : `inherits ${pctLabel(inheritedMargin(quote || {}, r.item))}`}</span>
                              {e && <span className="ml-auto font-mono tabular-nums text-neutral-700" title="Sell ex GST at this element's margins">sells {money2(e.sell)}</span>}
                            </div>
                            {e && e.lines.filter((l) => l.kind === "sub").map((l) => {
                              const rp = pinnedMargin(r.item.rowMargins && r.item.rowMargins[l.key]);
                              return (
                                <div key={l.key} className="flex items-center gap-1.5 text-[11px] text-neutral-500 pl-3" data-testid="row-margin" data-key={l.key}>
                                  <span className="text-[9px] font-semibold uppercase tracking-wide text-amber-800 bg-amber-50 rounded px-1 flex-none">sub quote</span>
                                  <span className="truncate" title={l.name}>{l.name} · {money2(l.cost)}</span>
                                  <PctInput value={rp ?? undefined} placeholder={pctLabel(elementMargin(r.item, inheritedMargin(quote || {}, r.item)))} onChange={(v) => setRowMargin(r.item.id, l.key, v)} className="!w-14 !py-0 !text-[11px] flex-none" title="This quote row's margin — blank follows the element" />
                                  <span className="flex-none">{rp != null ? "pinned" : "inherits"}</span>
                                  <span className="ml-auto font-mono tabular-nums text-neutral-700 flex-none">{money2(l.sell)}</span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                      </div>
  );

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-neutral-200 bg-white shadow-sm overflow-hidden">
        <div data-band="summary" className="bg-neutral-900 text-white px-4 py-2 text-xs font-semibold uppercase tracking-wide flex items-center justify-between gap-2">
          <span>Quote Summary</span>
          <span className={`normal-case tracking-normal font-medium text-[11px] ${projectScope !== "both" ? "text-orange-300" : "text-neutral-400"}`} title="The project's scope — set in the editor header; an element can differ on its own card">
            {scopeLabel(projectScope)}
          </span>
        </div>
        {(excluded.materials > 0 || excluded.labour > 0) && (
          <div className="px-4 py-1.5 text-[11px] text-orange-800 bg-orange-50 border-b border-orange-100">
            Not charged under scope: {excluded.materials > 0 ? `materials ${money(excluded.materials)}` : ""}{excluded.materials > 0 && excluded.labour > 0 ? " · " : ""}{excluded.labour > 0 ? `labour ${money(excluded.labour)}` : ""}
          </div>
        )}
        <div className="p-3 max-h-[40vh] overflow-y-auto space-y-3">
          {groups.map(({ pkg, items: gitems }) => { const byCategory = groupCats(gitems); const pt = pkgTotals.find((t) => t.id === (pkg ? pkg.id : null)); return (
          <div key={pkg ? pkg.id : "__unassigned"} className={`space-y-3 ${pkg && !isPkgIn(pkg.id) ? "opacity-50" : ""}`} data-testid="summary-package" data-package={pkg ? pkg.id : ""} data-included={pkg && !isPkgIn(pkg.id) ? "0" : "1"}>
          {hasPkgs && (
            <div>
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold uppercase tracking-widest rounded px-2 py-1" style={{ background: packageColour(quote || {}, pkg), color: inkFor(packageColour(quote || {}, pkg)) }} data-testid="summary-package-head">
                <span className="flex items-center gap-1.5 min-w-0">
                  {pkg && onToggleSummaryPackage && <input type="checkbox" checked={isPkgIn(pkg.id)} onChange={() => onToggleSummaryPackage(pkg.id)} className="flex-none" title={isPkgIn(pkg.id) ? "In the summary — untick to leave this package out of the grand total and the ladder" : "Left out of the summary — tick to include it"} aria-label={`Include ${packageName(pkg)} in the summary`} data-testid="summary-package-include" />}
                  <span className="truncate">{pkg ? "Package · " : ""}{packageName(pkg)}{pkg && !isPkgIn(pkg.id) ? " · not in the summary" : ""}</span>
                </span>
                <span className="font-mono tabular-nums flex-none">{money2(pt ? pt.cost : 0)}</span>
              </div>
              {pkg && setPackageMargin && (
                <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 px-1 pt-1" data-testid="package-margin" data-package={pkg.id}>
                  <span className="uppercase tracking-wide text-[9px] font-semibold">Package margin</span>
                  <PctInput value={pinnedMargin(pkg.marginPct) ?? undefined} placeholder={pctLabel(pm)} onChange={(v) => setPackageMargin(pkg.id, v)} className="!w-14 !py-0 !text-[11px]" title="This package's margin — its elements inherit it unless pinned; blank = the project margin" />
                  <span>{pinnedMargin(pkg.marginPct) != null ? "pinned" : `inherits ${pctLabel(pm)}`}</span>
                  {pt && <span className="ml-auto font-mono tabular-nums text-neutral-700" title="Sell ex GST at this package's margins">sells {money2(pt.sell)}</span>}
                </div>
              )}
            </div>
          )}
          {groupBy === "stage" ? itemsByStage(quote || {}, gitems, items).map((sg) => {
            // by STAGE (lib/elementStages.js): Retention, Basement, Ground Floor … with each stage's subtotal
            const rows = sg.items.map((it) => { const cost = computeElementCost(it, rates, scope); return { item: it, total: cost.total, scope: cost.scope }; });
            const stTotal = rows.reduce((t, r) => t + r.total, 0);
            return (
              <div key={sg.key} data-testid="summary-stage" data-stage={sg.key}>
                <div className="flex items-center justify-between gap-2 text-[11px] uppercase tracking-widest font-bold pl-2" style={{ color: stageColour(sg.key), borderLeft: `4px solid ${stageColour(sg.key)}` }}>
                  <span>{sg.title}</span>
                  <span className="font-mono tabular-nums" data-testid="summary-stage-total">{money2(stTotal)}</span>
                </div>
                <div className="pl-2 mt-1">{rows.map(renderRow)}</div>
              </div>
            );
          }) : categoryOrder.filter((c) => Object.values(byCategory[c] || {}).some((rows) => rows.length)).map((category) => {
            const sections = byCategory[category];
            const catTotal = Object.values(sections).flat().reduce((s, r) => s + r.total, 0);
            return (
              <div key={category}>
                <div className="text-[11px] uppercase tracking-widest text-neutral-600 font-bold">{category}</div>
                {sectionOrder.filter((s) => sections[s]?.length).map((section) => (
                  <div key={section} className="pl-2 mt-1">
                    <div className="text-[10px] uppercase tracking-widest text-neutral-400 font-semibold">{section}</div>
                    {sections[section].map(renderRow)}
                  </div>
                ))}
                <div className="flex justify-between text-[12px] font-semibold border-t border-neutral-100 mt-1 pt-1">
                  <span className="text-neutral-500">Subtotal</span>
                  <span className="font-mono tabular-nums text-neutral-700">{money2(catTotal)}</span>
                </div>
              </div>
            );
          })}
          </div>
          ); })}
          {items.length === 0 && (
            <div className="text-sm text-neutral-400 text-center py-6">No elements added yet.</div>
          )}
        </div>
        <div data-band="summary" className="px-4 py-3 bg-neutral-900 text-white flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide">Grand Total (ex GST){leftOut.length ? <span className="ml-2 normal-case tracking-normal font-normal text-[11px] text-neutral-300">— {leftOut.length} of {packageList(quote || {}).length} packages</span> : null}</span>
          <span className="font-mono tabular-nums text-xl font-bold text-orange-400">{money2(grandTotal)}</span>
        </div>
        {leftOut.length > 0 && (
          <div className="px-4 py-1.5 text-[11px] text-neutral-600 bg-neutral-50 border-t border-neutral-200" data-testid="summary-packages-excluded">
            Left out of this summary: {leftOut.join(", ")} — tick a package above to put it back. The margin card and the register below follow this choice; nothing on the quote changes.
          </div>
        )}
        {provisional.count > 0 && (
          <div className="px-4 py-2 bg-amber-50 border-t border-amber-200 text-[12px] text-amber-900 flex items-center justify-between gap-2" data-testid="provisional-sums">
            <span>Of which <b>provisional sums</b> ({provisional.count} element{provisional.count === 1 ? "" : "s"}) · firm work {money2(provisional.firm)}</span>
            <span className="font-mono tabular-nums font-semibold">{money2(provisional.provisional)}</span>
          </div>
        )}
      </div>

      <div className="rounded-xl border border-neutral-200 bg-white shadow-sm p-3 space-y-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">GFA &amp; on-costs</div>
        <label className="flex items-center justify-between text-[13px]">
          Total GFA (m²)
          <NumInput value={gfa} onChange={setGfa} className="w-28" step="0.1" />
        </label>
        <label className="flex items-center justify-between text-[13px]">
          Overheads %
          <NumInput value={overheadPct} onChange={setOverheadPct} className="w-28" step="0.01" />
        </label>
        <label className="flex items-center justify-between text-[13px]">
          Contingency %
          <NumInput value={contingencyPct} onChange={setContingencyPct} className="w-28" step="0.01" />
        </label>
        <div className="flex justify-between text-[13px] font-semibold pt-1 border-t border-neutral-100">
          <span className="text-neutral-500">Subtotal (+ OH + Cont.)</span>
          <span className="font-mono tabular-nums">{money2(subtotal)}</span>
        </div>
      </div>

      <div className="rounded-xl border border-neutral-200 bg-white shadow-sm overflow-hidden">
        <div data-band="summary" className="bg-neutral-900 text-white px-4 py-2 text-xs font-semibold uppercase tracking-wide">
          Margin
        </div>
        {/* The ladder of rungs is gone (Boma, 6 Dec 2026): ONE project margin, typed here as a margin on the sell price
            or as a markup on cost, the sell it gives, and the breakdown drawn as a pie from the margin register. */}
        <div className="px-3 py-2 space-y-1.5 text-[13px]" data-testid="margin-card">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-neutral-600" title="Every element follows it unless pinned at its own rate. Margin is on the SELL price.">Project margin</span>
            <span className="flex items-center gap-1.5">
              {setProjectMargin ? (
                <span className="flex items-center gap-1" data-testid="project-margin">
                  <PctInput value={pm} onChange={(v) => setProjectMargin(v)} className="!w-16 !py-0.5" title="The project margin — every element follows it unless pinned at its own rate" />
                  {pinnedMargin(quote && quote.marginPct) != null && (
                    <button type="button" className="text-[11px] text-neutral-400 hover:text-neutral-700" title={`Back to the Settings default ${pctLabel(getDefaultMargin())}`} onClick={() => setProjectMargin(undefined)} data-testid="project-margin-reset">↺</button>
                  )}
                </span>
              ) : <b>{pctLabel(pm)}</b>}
              <span className="text-[11px] text-neutral-400" title="What you add to COST to land that margin. They are not the same number — a 25% margin needs 33.3% on cost.">= markup on cost</span>
              {setProjectMargin
                ? <PctInput value={markupFromMargin(pm)} max={900} onChange={(v) => setProjectMargin(v === undefined ? undefined : marginFromMarkup(v))} className="!w-16 !py-0.5" title="Markup on COST — typing here sets the margin on the left (margin = markup ÷ (1 + markup))" data-testid="project-markup" />
                : <span className="font-mono tabular-nums">{(markupFromMargin(pm) * 100).toFixed(1)}%</span>}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-1 border-t border-neutral-100">
            {[["Sell (ex GST)", money(reg.totals.sell), "margin-sell-ex"], ["Sell (inc GST)", money(reg.totals.sellIncGst), "margin-sell-inc"], ["Blended margin", reg.totals.sell > 0 ? pctLabel(reg.totals.blended) : "—", "margin-blended-pct"], ["$/m² GFA", Number(gfa) > 0 && reg.totals.sell > 0 ? money2(reg.totals.sell / Number(gfa)) : "—", "margin-sell-m2"]].map(([label, value, tid]) => (
              <div key={tid}>
                <div className="text-[10px] uppercase tracking-wide text-neutral-500">{label}</div>
                <div className="font-mono tabular-nums font-semibold text-neutral-900" data-testid={tid}>{value}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="px-3 py-2 border-t border-neutral-100 text-[12px] flex items-center justify-between gap-2" data-testid="margin-blended">
          <span className="text-neutral-600">
            {reg.pinned > 0
              ? <>With the per-line margins ({reg.pinned} pinned) · blended <b>{pctLabel(reg.totals.blended)}</b></>
              : <>Every line at the project margin {pctLabel(pm)}</>}
          </span>
          <span className="font-mono tabular-nums text-neutral-500" title="What every line at the project margin alone would sell for">{reg.pinned > 0 && atProject ? <>all at {pctLabel(pm)}: {money(atProject.sellExGst)}</> : null}</span>
        </div>
        <MarginPie reg={reg} quote={quote} costParts={costParts} />
        {requestAdvice && setProjectMargin && items.length > 0 && (
          <MarginAdvice requestAdvice={requestAdvice} current={pm} onUse={(m) => setProjectMargin(m)} />
        )}
      </div>
    </div>
  );
}

/** The AI's suggestion under the margin card: advice with its reasons, applied only by Use. */
function MarginAdvice({ requestAdvice, current, onUse }) {
  const [state, setState] = useState({ busy: false, advice: null, error: null });
  const ask = async () => {
    setState({ busy: true, advice: null, error: null });
    try { const r = await requestAdvice(); setState({ busy: false, advice: r.advice, error: null, provider: r.provider }); }
    catch (e) { setState({ busy: false, advice: null, error: e.message || String(e) }); }
  };
  const a = state.advice;
  return (
    <div className="px-3 py-2 border-t border-neutral-100 bg-neutral-50 text-[12px] space-y-1.5" data-testid="margin-advice">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">AI suggestion, from what was entered</span>
        <button type="button" onClick={ask} disabled={state.busy} className="px-2 py-0.5 rounded bg-orange-600 text-white text-[11px] font-medium hover:bg-orange-700 disabled:opacity-50" data-testid="margin-suggest">
          {state.busy ? "Reading the quote…" : "Click here to suggest margin"}
        </button>
      </div>
      {state.error && <div className="text-red-700" data-testid="margin-advice-error">{state.error}</div>}
      {a && (
        <div className="space-y-1">
          {[["high", a.high, "High confidence", "the margin the quote's facts firmly support"], ["low", a.low, "Low confidence", "a higher margin that could still win, with less certainty"]].map(([k, m, label, why]) => (
            <div key={k} className="flex items-center gap-2 flex-wrap" data-testid={`margin-advice-${k}`}>
              <span className={`inline-block w-[6.5rem] text-[10px] font-semibold uppercase tracking-wide ${k === "high" ? "text-emerald-700" : "text-amber-700"}`} title={why}>{label}</span>
              <b className="font-mono text-[13px]" data-testid={`margin-advice-${k}-pct`}>{pctLabel(m)}</b>
              {Math.abs(m - current) > 1e-9
                ? <button type="button" onClick={() => onUse(m)} className={`px-2 py-0.5 rounded text-white text-[11px] font-medium ${k === "high" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-amber-600 hover:bg-amber-700"}`} data-testid={`margin-use-${k}`}>Use {pctLabel(m)}</button>
                : <span className="text-[10px] text-neutral-400">in use</span>}
            </div>
          ))}
          <div><button type="button" onClick={() => setState({ busy: false, advice: null, error: null })} className="px-2 py-0.5 rounded border border-neutral-300 text-[11px] text-neutral-600 hover:bg-white">Dismiss</button></div>
          {a.reasons && a.reasons.length > 0 && (
            <ul className="list-disc pl-4 text-neutral-600 space-y-0.5">{a.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
          )}
          <div className="text-[10px] text-neutral-400">Advice only — nothing changes until you press Use. Read from this quote's own figures and the margins recorded on other projects.</div>
        </div>
      )}
    </div>
  );
}
