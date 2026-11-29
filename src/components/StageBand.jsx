import { money2 } from "../lib/costing.js";
import { stageColour } from "../lib/elementStages.js";

/** The slim band that heads a stage's cards in the editor column (lib/elementStages.js). */
export function StageBand({ stage, totals }) {
  const colour = stageColour(stage.key);
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg px-3 py-1.5 bg-white border border-neutral-200 shadow-sm" style={{ borderLeft: `6px solid ${colour}` }} data-testid="stage-band" data-stage={stage.key}>
      <span className="flex items-center gap-2 min-w-0">
        <span className="text-[13px] font-bold uppercase tracking-widest truncate" style={{ color: colour }}>{stage.title}</span>
        <span className="text-[11px] text-neutral-500 flex-none">{stage.items.length} element{stage.items.length === 1 ? "" : "s"}</span>
      </span>
      {totals && (
        <span className="text-[12px] text-neutral-600 flex-none" data-testid="stage-totals">
          <span className="font-mono tabular-nums font-semibold text-neutral-800">{money2(totals.cost)}</span> direct
          {totals.sell > 0 && <> · sells <span className="font-mono tabular-nums font-semibold text-neutral-800">{money2(totals.sell)}</span></>}
        </span>
      )}
    </div>
  );
}

/** "View elements by: Stage | Type" — a view only, remembered per account on this browser. */
export function GroupByToggle({ value, onChange }) {
  const pill = (key, label, title) => (
    <button type="button" onClick={() => onChange(key)} title={title} aria-pressed={value === key} data-testid={`group-by-${key}`}
      className={`px-2.5 py-1 rounded-md text-[12px] font-semibold transition-colors ${value === key ? "bg-neutral-900 text-white" : "bg-white text-neutral-600 hover:bg-neutral-100 border border-neutral-200"}`}>
      {label}
    </button>
  );
  return (
    <div className="flex items-center gap-2 text-[12px] text-neutral-500 px-1" data-testid="group-by" data-view={value}>
      <span>View elements by</span>
      {pill("stage", "Stage", "Retention, Basement, Ground Floor … — each element under the stage chosen on its card")}
      {pill("type", "Type", "Foundations, Suspended Structure … — the element types, as before")}
      <span className="text-neutral-400">{value === "stage" ? "the Stage select on each card places it; the order within a stage is the quote's own" : "each card still carries its Stage select"}</span>
    </div>
  );
}
