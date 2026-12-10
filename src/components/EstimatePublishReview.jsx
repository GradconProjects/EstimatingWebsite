import { useMemo, useState } from "react";
import { X, RefreshCw, AlertTriangle, Check } from "lucide-react";
import { money } from "../lib/costing.js";
import { reconcileEstimateImport, publishIsSafe } from "../lib/estimateReconcile.js";

/**
 * A publish from Estimates that was NOT applied on its own, and the review of it.
 * Presentation only: every figure is lib/estimateReconcile.js's (the same function the apply runs),
 * re-run here with the estimator's choices so the cost shown is the cost that will land.
 */
const qty = (v, unit) => (v === null || v === undefined ? "—" : `${Math.round(Number(v) * 1000) / 1000}${unit ? " " + unit : ""}`);
const when = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }); };
const countLine = (r) => [
  r.added.length ? `${r.added.length} new` : "",
  r.updated.length ? `${r.updated.length} updated` : "",
  r.removed.length ? `${r.removed.length} no longer in the takeoff` : "",
  r.conflicts.length ? `${r.conflicts.length} typed in Quotes and changed in Estimates` : "",
].filter(Boolean).join(" · ") || "no change to any element";

export function EstimateUpdateBand({ pending, report, onReview, onDiscard }) {
  const [armed, setArmed] = useState(false);
  if (!pending || !report) return null;
  const safe = publishIsSafe(report);
  return (
    <div className="print:hidden mb-3 rounded-xl border border-sky-300 bg-sky-50 px-4 py-3" data-testid="estimate-update">
      <div className="flex items-start gap-2.5">
        <RefreshCw size={18} className="flex-none mt-0.5 text-sky-700" />
        <div className="flex-1 min-w-0 text-sm text-sky-950">
          <div className="font-semibold">Estimates published an update to this takeoff{pending.at ? ` (${when(pending.at)})` : ""} — not applied yet</div>
          <div className="text-xs mt-1" data-testid="estimate-update-why">It waits for you because {safe.why || "it needs a look"}. Nothing on this quote has changed.</div>
          <div className="text-xs mt-1 font-mono tabular-nums" data-testid="estimate-update-counts">
            {countLine(report)}
            {report.totals.before !== null && <> · direct cost {money(report.totals.before)} → {money(report.totals.after)}</>}
          </div>
          <div className="flex flex-wrap gap-2 mt-2">
            <button type="button" onClick={onReview} data-testid="estimate-update-review" className="px-3 py-1.5 rounded-md bg-sky-700 text-white text-xs font-semibold hover:bg-sky-800">Review the changes</button>
            <button type="button" onClick={() => (armed ? onDiscard() : setArmed(true))} data-testid="estimate-update-discard" className="px-3 py-1.5 rounded-md border border-sky-300 text-xs text-sky-900 hover:bg-sky-100">
              {armed ? "Press again to discard this publish" : "Discard this publish"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function EstimateAppliedNote({ note, onClose }) {
  if (!note) return null;
  return (
    <div className="print:hidden mb-3 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 flex items-start gap-2.5" data-testid="estimate-applied">
      <Check size={17} className="flex-none mt-0.5 text-emerald-700" />
      <div className="flex-1 min-w-0 text-xs text-emerald-950">{note}</div>
      <button type="button" onClick={onClose} className="flex-none p-1 rounded hover:bg-emerald-200/60 text-emerald-800" title="Close"><X size={14} /></button>
    </div>
  );
}

const Tick = ({ checked, onChange, testid, children }) => (
  <label className="inline-flex items-center gap-1.5 text-xs text-neutral-700 cursor-pointer select-none">
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} data-testid={testid} className="accent-orange-600" />
    {children}
  </label>
);
const Section = ({ title, n, testid, children }) => (n ? (
  <section className="mt-4" data-testid={testid}>
    <h3 className="text-xs font-bold uppercase tracking-wide text-neutral-500 mb-1.5">{title} <span className="font-mono">({n})</span></h3>
    {children}
  </section>
) : null);

export default function EstimatePublishReview({ quote, fresh, rates, elementTypes, onApply, onApplyToCopy, onClose }) {
  const [take, setTake] = useState(() => new Set());
  const [removeIds, setRemoveIds] = useState(() => new Set());
  const [skipIds, setSkipIds] = useState(() => new Set());
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState("");
  const opts = useMemo(() => ({ takeEstimate: take, removeIds, skipIds }), [take, removeIds, skipIds]);
  // The untouched plan lists everything on offer; the live one prices the choices made here.
  const base = useMemo(() => reconcileEstimateImport(quote, fresh, { rates, elementTypes }).report, [quote, fresh, rates, elementTypes]);
  const live = useMemo(() => reconcileEstimateImport(quote, fresh, { ...opts, rates, elementTypes }).report, [quote, fresh, rates, elementTypes, opts]);
  const flip = (set, setter, id, on) => { const n = new Set(set); if (on) n.add(id); else n.delete(id); setter(n); };
  const locked = base.locked;
  const canApply = !locked || ack;
  const run = async (kind, fn) => { setBusy(kind); try { await fn(opts); } finally { setBusy(""); } };

  return (
    <div className="print:hidden fixed inset-0 z-50 bg-black/40 flex items-start justify-center p-4 overflow-auto" data-testid="estimate-review">
      <div className="w-full max-w-4xl rounded-2xl bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-neutral-200">
          <div>
            <h2 className="text-lg font-bold text-neutral-900">Update from Estimates</h2>
            <p className="text-xs text-neutral-600 mt-0.5">Only what Estimates measured is changed. Everything typed on this quote — crew days, quote amounts, margins, packages, stages, drawings, names — stays as it is.</p>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded hover:bg-neutral-100 text-neutral-500" title="Close" data-testid="estimate-review-close"><X size={18} /></button>
        </div>
        <div className="px-5 py-4 max-h-[66vh] overflow-auto">
          {locked && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 flex gap-2" data-testid="estimate-review-locked">
              <AlertTriangle size={15} className="flex-none mt-0.5" />
              <div>This quote is <b>{base.status}</b>. A finished or submitted quote is never changed on its own. Apply the update to a <b>copy</b> (a new revision, at today's rates) and this quote stays exactly as it went out — or tick the box below to change this one.</div>
            </div>
          )}
          <div className="mt-3 grid grid-cols-3 gap-3 text-sm" data-testid="estimate-review-totals">
            <div className="rounded-lg bg-neutral-50 border border-neutral-200 px-3 py-2"><div className="text-[11px] text-neutral-500">Direct cost now</div><div className="font-mono tabular-nums font-semibold" data-testid="estimate-review-before">{live.totals.before === null ? "—" : money(live.totals.before)}</div></div>
            <div className="rounded-lg bg-neutral-50 border border-neutral-200 px-3 py-2"><div className="text-[11px] text-neutral-500">With what is ticked</div><div className="font-mono tabular-nums font-semibold" data-testid="estimate-review-after">{live.totals.after === null ? "—" : money(live.totals.after)}</div></div>
            <div className="rounded-lg bg-neutral-50 border border-neutral-200 px-3 py-2"><div className="text-[11px] text-neutral-500">Difference</div><div className="font-mono tabular-nums font-semibold text-orange-600" data-testid="estimate-review-delta">{live.totals.delta === null ? "—" : `${live.totals.delta >= 0 ? "+" : "−"}${money(Math.abs(live.totals.delta))}`}</div></div>
          </div>

          <Section title="Typed in Quotes, and changed in Estimates" n={base.conflicts.length} testid="estimate-review-conflicts">
            <p className="text-xs text-neutral-600 mb-1.5">The Quotes figure is kept unless you take Estimates' figure.</p>
            <table className="w-full text-xs"><tbody>
              {base.conflicts.map((c) => { const id = `${c.id}|${c.key}`; return (
                <tr key={id} className="border-t border-neutral-100" data-testid="estimate-conflict">
                  <td className="py-1.5 pr-2 font-medium text-neutral-800">{c.label}</td>
                  <td className="py-1.5 pr-2 text-neutral-600">{c.name}</td>
                  <td className="py-1.5 pr-2 font-mono tabular-nums">Quotes {qty(c.kept, c.unit)}</td>
                  <td className="py-1.5 pr-2 font-mono tabular-nums">Estimates {qty(c.estimate, c.unit)} <span className="text-neutral-400">(was {qty(c.was)})</span></td>
                  <td className="py-1.5 text-right"><Tick checked={take.has(id)} onChange={(on) => flip(take, setTake, id, on)} testid="estimate-conflict-take">Take Estimates'</Tick></td>
                </tr>); })}
            </tbody></table>
          </Section>

          <Section title="No longer in the takeoff" n={base.removed.length} testid="estimate-review-removed">
            <p className="text-xs text-neutral-600 mb-1.5">These cards stay on the quote, still priced, unless you tick them for removal.</p>
            <table className="w-full text-xs"><tbody>
              {base.removed.map((r) => (
                <tr key={r.id} className="border-t border-neutral-100" data-testid="estimate-removed">
                  <td className="py-1.5 pr-2 font-medium text-neutral-800">{r.label}</td>
                  <td className="py-1.5 pr-2 text-neutral-600">{r.work.length ? `carries ${r.work.join(", ")}` : "nothing typed in Quotes"}</td>
                  <td className="py-1.5 pr-2 font-mono tabular-nums text-right">{r.cost === null ? "" : money(r.cost)}</td>
                  <td className="py-1.5 text-right"><Tick checked={removeIds.has(r.id)} onChange={(on) => flip(removeIds, setRemoveIds, r.id, on)} testid="estimate-removed-tick">Remove from this quote</Tick></td>
                </tr>))}
            </tbody></table>
          </Section>

          <Section title="Updated elements" n={base.updated.length} testid="estimate-review-updated">
            {base.updated.map((u) => (
              <div key={u.id} className="border-t border-neutral-100 py-1.5" data-testid="estimate-updated">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-medium text-neutral-800">{u.label}{u.costBefore !== null && <span className="ml-2 font-mono tabular-nums text-neutral-500">{money(u.costBefore)} → {money(u.costAfter)}</span>}</div>
                  <Tick checked={!skipIds.has(u.id)} onChange={(on) => flip(skipIds, setSkipIds, u.id, !on)} testid="estimate-updated-tick">Apply</Tick>
                </div>
                <ul className="mt-0.5 text-[11px] text-neutral-600 font-mono tabular-nums">
                  {u.changes.map((c) => <li key={c.key} data-testid="estimate-change">{c.band} · {c.name}: {qty(c.from, c.unit)} → {qty(c.to, c.unit)}</li>)}
                </ul>
              </div>))}
          </Section>

          <Section title="New elements" n={base.added.length} testid="estimate-review-added">
            <table className="w-full text-xs"><tbody>
              {base.added.map((a) => (
                <tr key={a.key} className="border-t border-neutral-100" data-testid="estimate-added">
                  <td className="py-1.5 pr-2 font-medium text-neutral-800">{a.label}</td>
                  <td className="py-1.5 pr-2 font-mono tabular-nums text-right">{a.cost === null ? "" : money(a.cost)}</td>
                  <td className="py-1.5 text-right"><Tick checked={!skipIds.has(`new:${a.key}`)} onChange={(on) => flip(skipIds, setSkipIds, `new:${a.key}`, !on)} testid="estimate-added-tick">Add</Tick></td>
                </tr>))}
            </tbody></table>
          </Section>

          <Section title="On the card, not in this publish — kept" n={base.keptUnknown.length} testid="estimate-review-kept">
            <p className="text-xs text-neutral-600 mb-1">This quote was imported before the app recorded what Estimates wrote, so these could be figures typed in Quotes. They are left alone; clear any that Estimates no longer measures.</p>
            <ul className="text-[11px] text-neutral-600 font-mono tabular-nums">{base.keptUnknown.map((k) => <li key={k.id}>{k.label}: {k.rows.map((r) => `${r.name} ${qty(r.qty, r.unit)}`).join("; ")}</li>)}</ul>
          </Section>

          {Array.isArray(fresh.importFlags) && fresh.importFlags.length > 0 && (
            <p className="mt-4 text-xs text-neutral-600" data-testid="estimate-review-flags">{fresh.importFlags.length} item{fresh.importFlags.length === 1 ? "" : "s"} Estimates could not place on a catalogue row {fresh.importFlags.length === 1 ? "is" : "are"} listed on the project after the update is applied.</p>
          )}
          {base.unchanged.length > 0 && <p className="mt-2 text-xs text-neutral-500">{base.unchanged.length} element{base.unchanged.length === 1 ? "" : "s"} unchanged.</p>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 border-t border-neutral-200 bg-neutral-50 rounded-b-2xl">
          <div>{locked && <Tick checked={ack} onChange={setAck} testid="estimate-review-ack">Change this {base.status} quote</Tick>}</div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={onClose} className="px-3 py-2 rounded-md border border-neutral-300 text-sm text-neutral-700 hover:bg-white" data-testid="estimate-review-cancel">Not now</button>
            <button type="button" disabled={!!busy} onClick={() => run("copy", onApplyToCopy)} className="px-3 py-2 rounded-md border border-neutral-300 text-sm text-neutral-800 hover:bg-white disabled:opacity-50" data-testid="estimate-review-copy">{busy === "copy" ? "Making the copy…" : "Apply to a copy (new revision)"}</button>
            <button type="button" disabled={!canApply || !!busy} onClick={() => run("apply", onApply)} className="px-4 py-2 rounded-md bg-orange-600 text-white text-sm font-semibold hover:bg-orange-700 disabled:opacity-40" data-testid="estimate-review-apply">Apply to this quote</button>
          </div>
        </div>
      </div>
    </div>
  );
}
