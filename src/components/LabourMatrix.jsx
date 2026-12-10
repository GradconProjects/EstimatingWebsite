import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { RESOURCE_COLS } from "../data/catalog.js";
import { STEEL_MODES } from "../lib/handover.js";
import { money2, labourResourceRate, taskRowMeta, rateKey, blindingIncluded, TASK_MATCHERS, finishBuildUp } from "../lib/costing.js";
import { NumInput } from "./atoms.jsx";

/**
 * The crew-sheet labour table, laid out exactly like Gradcon's paper sheet:
 *   # | Task | Qty | Unit | Concrete Crew (3+) | Steel Crew (3+) |
 *   General Labour Crew (3+) | Excavator | Bobcat | Pump hr | Pump m³ |
 *   Crane | Factory | Notes  — with TOTAL / RATE / COST footer rows.
 *
 * Each row's Qty draws DIRECTLY from the quantities entered on the element's
 * line items (pour = concrete m³, tie = reinforcement t, finish = mesh m²).
 * Crew days follow as Qty × the rate-of-work rate from the Rates library and
 * appear as amber values; type over a Qty or a crew cell to override it,
 * clear the cell to hand it back.
 */
export default function LabourMatrix({
  item, rates, onTaskQtyChange, onTaskMetaChange, onAddTask, onRemoveTask, onRenameTask,
  resourceTotals, resourceCosts, labourTotal, excludedLabour = 0, labourOpen, toggleLabour,
  labourAuto, autoQtys, onToggleAuto, onResetAuto, labourQtyCtx, onLabourRateChange,
  prefilled, steelMode = "auto", steelModeResolved, onSteelMode, onBlindingToggle, entryTone, onFinishField,
}) {
  const finish = finishBuildUp(item);
  const finishEdgeLm = finish.parts.find((p) => p.key === "edgeLm");
  const blindingIn = blindingIncluded(item);
  const modeLabel = (m) => (STEEL_MODES.find((x) => x[0] === m) || [m, m])[1];
  return (
    <div className="border border-amber-300 rounded-lg overflow-hidden bg-white">
      <button
        onClick={toggleLabour}
        data-band="labour-head"
        className="w-full px-3 py-2 bg-amber-800 text-white text-xs font-semibold tracking-wide uppercase flex items-center justify-between hover:bg-amber-700 transition-colors"
      >
        <span className="flex items-center gap-1.5">
          {labourOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          Labour / Equipment — crew, day &amp; hour counts
        </span>
        <span className={`font-mono tabular-nums normal-case font-semibold ${excludedLabour > 0 ? "text-neutral-400 line-through" : ""}`} title={excludedLabour > 0 ? "Crew sheet not charged — materials-only scope (days shown for information)" : undefined}>{excludedLabour > 0 ? money2(excludedLabour) : money2(labourTotal)}</span>
        {excludedLabour > 0 && <span className="normal-case tracking-normal font-medium text-[10px] px-1.5 py-0.5 rounded bg-orange-200 text-orange-900 ml-2">not charged — materials only</span>}
      </button>
      {labourOpen && (
      <>
      <div className="px-3 py-2 bg-amber-50 border-b border-amber-200 flex items-start gap-2">
        <label className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 whitespace-nowrap cursor-pointer">
          <input type="checkbox" checked={!!labourAuto} onChange={onToggleAuto} className="accent-amber-700" />
          ⚡ Auto from quantities
        </label>
        <p className="text-[11px] text-amber-800/80 leading-snug m-0 flex-1">
          {labourAuto
            ? "Figures draw live from the entered quantities (every 10 m³ of concrete or 1 t of steel = one crew's day, pump 6 hrs + the m³ pumped) and keep their decimals. Every row starts PER PERSON — cells are man-days costed straight at the day rate — and stays that way until you switch it to per crew, where cells become crew-days costed days × that row's own men-per-crew (blank = 3, Steel Crew 5). Type over any cell to override; clear it to hand it back."
            : "Off — every cell is manual. Turn auto back on to draw Qty and crew days live from the entered quantities again (typed cells keep their values)."}
        </p>
        {/* Steel fixing switch (lib/handover.js): who ties this element's steel.
            Changing it rewrites the Tie row's crew cells and the "Steel fix"
            quote tonnage for this element only — an explicit choice, so it does
            overwrite those cells. */}
        <label className="flex items-center gap-1 text-[11px] font-semibold text-amber-900 whitespace-nowrap" title={`Steel fixing on this element: ${modeLabel(steelMode === "auto" ? steelModeResolved || "crew" : steelMode)}${steelMode === "auto" ? " (handover rule)" : ""}. Subcontract puts the tonnage on the Steel fix quote row — type the received quote there.`}>
          Steel fixing
          <select value={steelMode} onChange={(e) => onSteelMode && onSteelMode(e.target.value)} aria-label="Steel fixing mode" className="border border-amber-400 rounded px-1 py-0.5 text-[11px] bg-white text-amber-950">
            {STEEL_MODES.map(([k, l]) => <option key={k} value={k}>{k === "auto" && steelModeResolved ? `Auto → ${modeLabel(steelModeResolved).replace(/ —.*$/, "")}` : l}</option>)}
          </select>
        </label>
        <button
          onClick={onResetAuto}
          title="Clear every typed Qty and crew cell on this sheet and re-derive everything live from the entered quantities"
          className="text-[11px] font-semibold text-amber-900 border border-amber-400 rounded px-2 py-0.5 hover:bg-amber-100 whitespace-nowrap transition-colors"
        >
          ↺ Reset to auto
        </button>
      </div>
      <div className="overflow-x-auto">
        {/* fixed minimum width: the sheet scrolls sideways rather than
            crushing its cells — every figure stays fully legible */}
        <table className="w-full min-w-[1330px] text-[13px]">
          <thead>
            <tr className="bg-neutral-50 text-neutral-500 text-[11px] uppercase tracking-wide">
              <th className="text-right px-2 py-1.5 font-medium w-8">#</th>
              <th className="text-left px-3 py-1.5 font-medium min-w-[180px]">Task</th>
              <th className="text-right px-2 py-1.5 font-medium min-w-[76px]">Qty</th>
              <th className="text-left px-1 py-1.5 font-medium w-10">Unit</th>
              {RESOURCE_COLS.map((r) => (
                <th key={r.key} className="text-right px-2 py-1.5 font-medium min-w-[84px]">
                  {r.name}<br />({r.crew ? "days" : r.unit})
                </th>
              ))}
              <th className="text-left px-2 py-1.5 font-medium min-w-[110px]">Notes</th>
              <th className="w-8"></th>
            </tr>
          </thead>
          <tbody>
            {item.tasks.map((task, idx) => {
              const filled = RESOURCE_COLS.some((r) => Number(task.qtys[r.key]) > 0);
              const meta = taskRowMeta(task.name, labourQtyCtx);
              const isBlindingRow = TASK_MATCHERS.blinding.test(task.name || "");
              const isFinishRow = TASK_MATCHERS.finish.test(task.name || "");
              const rowOut = isBlindingRow && !blindingIn;
              return (
              <tr key={task.id} className={`border-t border-neutral-100 ${rowOut ? "opacity-60" : filled ? "bg-orange-50/40" : ""}`} data-testid={isBlindingRow ? "blinding-row" : undefined} data-excluded={rowOut ? "1" : undefined}>
                <td className="px-2 py-1 text-right text-neutral-400 font-mono tabular-nums">{idx + 1}</td>
                <td className="px-3 py-1">
                  {isBlindingRow && onBlindingToggle && (
                    <label className={`flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wide cursor-pointer ${blindingIn ? "text-emerald-700" : "text-neutral-500"}`} title="Add the entered blinding to this element: ticked = its material row, this crew row and its delivery fees count; unticked = the figures stay typed but none of them is charged" data-testid="blinding-toggle">
                      <input type="checkbox" checked={blindingIn} onChange={(e) => onBlindingToggle(e.target.checked)} className="accent-emerald-600" aria-label="Add blinding" />
                      {blindingIn ? "Blinding added" : "Add blinding"}{!blindingIn && <span className="normal-case tracking-normal font-normal text-neutral-400">— material & labour not charged</span>}
                    </label>
                  )}
                  <input
                    value={task.name}
                    onChange={(e) => onRenameTask(task.id, e.target.value)}
                    title={meta.source ? `Qty prefills from ${meta.source} — type over it to override` : undefined}
                    className="w-full bg-transparent border-0 border-b border-dashed border-neutral-200 focus:border-orange-400 focus:outline-none text-neutral-700 text-[13px] py-0.5"
                  />
                  {/* Per-row crew mode: this row's crew cells are crew-days
                      (× its own men-per-crew) or straight man-days. */}
                  <div className="flex items-center gap-1 mt-0.5">
                    <select
                      value={task.crewMode === "crew" ? "crew" : "person"}
                      onChange={(e) => onTaskMetaChange(task.id, "crewMode", e.target.value)}
                      className="text-[10px] border border-amber-300 rounded px-1 py-0.5 text-amber-900 bg-amber-50 focus:outline-none focus:border-amber-500"
                    >
                      <option value="person">per person</option>
                      <option value="crew">per crew</option>
                    </select>
                    {task.crewMode === "crew" && (
                      <>
                        <span className="text-[10px] text-neutral-400">×</span>
                        <input
                          type="number" min="1" step="1"
                          value={task.crewSize ?? ""}
                          placeholder="men"
                          title="Persons in this row's crew — blank uses the column default (3; Steel Crew 5)"
                          onChange={(e) => onTaskMetaChange(task.id, "crewSize", e.target.value === "" ? undefined : e.target.value)}
                          className="w-12 text-[11px] border border-neutral-200 rounded px-1 py-0.5 text-right font-mono tabular-nums focus:outline-none focus:border-amber-500"
                        />
                        <span className="text-[10px] text-neutral-400">men</span>
                      </>
                    )}
                  </div>
                </td>
                <td className="px-2 py-1">
                  {isFinishRow && (
                    <div className="text-[10px] text-neutral-500 mb-0.5" title={finish.method} data-testid="finish-method">
                      {finish.parts.map((p) => `${p.label} ${p.m2} m²`).join(" + ")}
                    </div>
                  )}
                  {meta.unit ? (
                    <NumInput
                      step="0.01"
                      value={task.qty}
                      data-entry={entryTone ? entryTone(`task:${task.id}:qty`) || undefined : undefined}
                      placeholder={meta.autoQty ? String(meta.autoQty) : meta.shownQty ? String(meta.shownQty) : "—"}
                      className={meta.autoQty ? "placeholder:text-amber-800 placeholder:opacity-100 placeholder:font-semibold border-amber-400" : meta.shownQty ? "placeholder:text-neutral-500 placeholder:opacity-100 placeholder:italic" : ""}
                      data-shown-qty={!meta.autoQty && meta.shownQty ? "true" : undefined}
                      title={meta.autoQty ? `${meta.autoQty} ${meta.unit} from ${meta.source} — type over it to override` : meta.shownQty ? `${meta.shownQty} ${meta.unit} of spoil from the dig — shown only. It is not priced and no trucks are booked until "Add to the price" is ticked on the Soil removal row (OTHER ALLOWANCES).` : undefined}
                      onChange={(v) => onTaskMetaChange(task.id, "qty", v)}
                    />
                  ) : <span className="block text-center text-neutral-300">—</span>}
                  {isFinishRow && finishEdgeLm && onFinishField && (
                    /* the exposed edge depth sits UNDER the Qty so the Qty stays the row's first number box */
                    <label className="block mt-1 text-[10px] leading-tight text-neutral-500" title="Depth of the slab edge left exposed after stripping — the edgeform metres × this depth are finished faces; blank = the metres are listed, not counted">
                      <span className="block whitespace-nowrap">edge depth exposed (mm)</span>
                      <NumInput step="1" value={(item.finish && item.finish.edgeDepthMm) ?? ""} placeholder="mm" onChange={(v) => onFinishField("edgeDepthMm", v)} className="block mt-0.5 min-w-[4.5rem] text-[11px] px-1" data-testid="finish-edge-depth" />
                    </label>
                  )}
                </td>
                <td className="px-1 py-1 text-neutral-500 text-xs">{meta.unit}</td>
                {RESOURCE_COLS.map((r) => {
                  const autoVal = labourAuto && autoQtys && autoQtys[task.id] ? autoQtys[task.id][r.key] : undefined;
                  // Crew cells keep their decimals (0.5 crew-days is half a
                  // day, not a rounded-up whole crew); plant days/hours are
                  // whole; pump m³ is a true measured volume.
                  const whole = !r.crew && r.key !== "pump_m3";
                  const isPrefilled = !!(prefilled && prefilled[task.id] && prefilled[task.id][r.key]);
                  return (
                  <td key={r.key} className="px-2 py-1">
                    <NumInput
                      step={whole ? "1" : "0.5"}
                      value={task.qtys[r.key]}
                      placeholder={autoVal !== undefined ? String(autoVal) : "—"}
                      title={isPrefilled ? "Prefilled at handover from the Rates Library's handover bands — edit freely" : undefined}
                      data-prefilled={isPrefilled ? "1" : undefined}
                      data-entry={entryTone ? entryTone(`task:${task.id}:${r.key}`) || undefined : undefined}
                      className={isPrefilled ? "bg-amber-100 border-amber-400 text-amber-950" : autoVal !== undefined ? "placeholder:text-amber-800 placeholder:opacity-100 placeholder:font-semibold border-amber-400" : ""}
                      onChange={(v) => {
                        const n = Number(v);
                        const clean = whole && v !== undefined && v !== "" && Number.isFinite(n) && !Number.isInteger(n) ? Math.ceil(n) : v;
                        onTaskQtyChange(task.id, r.key, clean);
                      }}
                    />
                  </td>
                  );
                })}
                <td className="px-2 py-1">
                  <input
                    value={task.notes || ""}
                    onChange={(e) => onTaskMetaChange(task.id, "notes", e.target.value)}
                    placeholder="—"
                    className="w-full bg-transparent border-0 border-b border-dashed border-neutral-200 focus:border-orange-400 focus:outline-none text-neutral-600 text-[12px] py-0.5"
                  />
                </td>
                <td className="px-1 py-1 text-center">
                  <button onClick={() => onRemoveTask(task.id)} className="text-neutral-300 hover:text-red-500 transition-colors">
                    <Trash2 size={14} />
                  </button>
                </td>
              </tr>
              );
            })}
            <tr className="border-t border-neutral-200 bg-neutral-50 font-semibold">
              <td></td>
              <td className="px-3 py-1 text-neutral-600 text-xs uppercase tracking-wide">Total</td>
              <td colSpan={2}></td>
              {RESOURCE_COLS.map((r) => (
                <td key={r.key} className="px-2 py-1 text-right font-mono tabular-nums text-neutral-700">
                  {/* crew days and pump m³ keep decimals; plant days/hours whole */}
                  {r.crew || r.key === "pump_m3"
                    ? (resourceTotals[r.key] || 0).toLocaleString("en-AU", { maximumFractionDigits: 2 })
                    : String(Math.ceil((resourceTotals[r.key] || 0) - 1e-9))}
                </td>
              ))}
              <td colSpan={2}></td>
            </tr>
            <tr className="text-neutral-500 text-[12px]">
              <td></td>
              <td className="px-3 py-1 italic">Rate ($ per man-day per person for crews · $ / unit for plant) — editable, saves to the rates library</td>
              <td colSpan={2}></td>
              {RESOURCE_COLS.map((r) => (
                <td key={r.key} className="px-2 py-1">
                  <NumInput
                    step="1"
                    value={labourResourceRate(rates, r)}
                    onChange={(v) => onLabourRateChange && onLabourRateChange(r, v)}
                  />
                </td>
              ))}
              <td colSpan={2}></td>
            </tr>
            <tr className="border-t border-neutral-200 font-semibold">
              <td></td>
              <td className="px-3 py-1 text-neutral-700 text-xs uppercase tracking-wide">Cost ($)</td>
              <td colSpan={2}></td>
              {RESOURCE_COLS.map((r) => (
                <td key={r.key} className="px-2 py-1 text-right font-mono tabular-nums text-neutral-900">
                  {money2(resourceCosts[r.key])}
                </td>
              ))}
              <td colSpan={2}></td>
            </tr>
          </tbody>
        </table>
      </div>
      <button
        onClick={onAddTask}
        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-amber-800 hover:bg-amber-50 border-t border-amber-200 transition-colors"
      >
        <Plus size={13} /> Add task row
      </button>
      </>
      )}
    </div>
  );
}
