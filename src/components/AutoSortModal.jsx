import { useMemo } from "react";
import { X, ArrowUpDown } from "lucide-react";
import { autoSortPlan } from "../lib/elementOrder.js";

/**
 * "Auto-sort elements": the catalogue's construction order (lib/elementOrder.js), shown BEFORE it
 * is applied. A quote arranged by hand is never re-ordered on its own — only by this button, and
 * only after the proposed order has been seen. Sorting moves cards; it changes no figure.
 */
export default function AutoSortModal({ items, quote, elementTypes, onApply, onClose }) {
  const plan = useMemo(() => autoSortPlan(items, { quote, elementTypes }), [items, quote, elementTypes]);
  return (
    <div className="print:hidden fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-auto" data-testid="auto-sort">
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-neutral-200">
          <div>
            <h2 className="text-lg font-bold text-neutral-900 flex items-center gap-2"><ArrowUpDown size={18} /> Auto-sort elements</h2>
            <p className="text-xs text-neutral-600 mt-0.5">Package, then stage, then the catalogue's construction order, then the element's own numbering (PF2 before PF10). Only the order changes — no quantity, rate, margin or total.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-neutral-100 text-neutral-500" title="Close"><X size={18} /></button>
        </div>
        <div className="px-5 py-3 max-h-[60vh] overflow-auto">
          <p className="text-xs text-neutral-700 mb-2" data-testid="auto-sort-summary">
            {plan.changed ? <>{plan.moved} of {plan.rows.length} elements would move.</> : <>The elements are already in this order. Nothing would move.</>}
          </p>
          <table className="w-full text-xs">
            <thead><tr className="text-left text-neutral-500"><th className="py-1 pr-2 w-14">New</th><th className="py-1 pr-2">Element</th><th className="py-1 w-16 text-right">Was</th></tr></thead>
            <tbody>
              {plan.rows.map((r) => (
                <tr key={r.id} className={`border-t border-neutral-100 ${r.moved ? "bg-amber-50" : ""}`} data-testid="auto-sort-row" data-moved={r.moved ? "1" : "0"}>
                  <td className="py-1.5 pr-2 font-mono tabular-nums">{r.to}</td>
                  <td className="py-1.5 pr-2 text-neutral-800">{r.label || "(unnamed)"}</td>
                  <td className="py-1.5 text-right font-mono tabular-nums text-neutral-500">{r.moved ? r.from : "·"}</td>
                </tr>))}
            </tbody>
          </table>
        </div>
        <div className="flex justify-end gap-2 px-5 py-3 border-t border-neutral-200 bg-neutral-50 rounded-b-2xl">
          <button type="button" onClick={onClose} className="px-3 py-2 rounded-md border border-neutral-300 text-sm text-neutral-700 hover:bg-white" data-testid="auto-sort-cancel">Cancel</button>
          <button type="button" disabled={!plan.changed} onClick={() => onApply(plan.sorted.map((it) => it.id))} className="px-4 py-2 rounded-md bg-orange-600 text-white text-sm font-semibold hover:bg-orange-700 disabled:opacity-40" data-testid="auto-sort-apply">Apply this order</button>
        </div>
      </div>
    </div>
  );
}
