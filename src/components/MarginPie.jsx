import { useMemo, useState } from "react";
import { marginBreakdown, money } from "../lib/costing.js";
import { packageList, packageColour } from "../lib/packages.js";

/**
 * The margin breakdown as a pie (Boma, 6 Dec 2026: "remove the old margin ladder but rather make a pie chart from the
 * new margin breakdown"). It DRAWS `marginBreakdown(reg)` (lib/costing.js) and prices nothing itself, so the slices
 * always add up to the register's sell. Two readings of the same sell, one toggle:
 *   make-up — direct cost of own work, subcontract quotes at cost, on-costs, margin on each;
 *   parts   — each package (in its own colour) or each element.
 * Identity is never colour alone: the legend under the pie lists every slice with its figure and share, and is the
 * table view of the chart. Colours are fixed per slice KEY (never by size), so a figure moving never repaints a slice.
 */
// a validated categorical order (light surface): blue, orange, aqua, yellow, magenta, green, violet, red
export const PIE_COLOURS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const MAKEUP_COLOUR = { "own-cost": PIE_COLOURS[0], "sub-cost": PIE_COLOURS[1], oncosts: PIE_COLOURS[2], "own-margin": PIE_COLOURS[3], "sub-margin": PIE_COLOURS[4] };
const OTHER_COLOUR = "#9ca3af";
const pct1 = (f) => `${Math.round((Number(f) || 0) * 1000) / 10}%`;

/** One slice's path: a wedge from angle a0 to a1 (radians, clockwise from 12 o'clock). */
function wedge(cx, cy, r, a0, a1) {
  const pt = (a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
  return `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}

export default function MarginPie({ reg, quote, fixedView = null, testId = "margin-pie" }) {
  const [view, setView] = useState("makeup");
  const [hot, setHot] = useState(null);
  const by = fixedView || view;
  const pkgs = useMemo(() => packageList(quote || {}), [quote]);
  const data = useMemo(() => marginBreakdown(reg, { by, packages: pkgs }), [reg, by, pkgs]);
  // parts: a package wears its own colour; elements take the palette in the quote's own order (never by size)
  const colourOf = useMemo(() => {
    if (by === "makeup") return (s) => MAKEUP_COLOUR[s.key] || OTHER_COLOUR;
    const order = new Map();
    if (pkgs.length) pkgs.forEach((p) => order.set(`pkg:${p.id}`, packageColour(quote || {}, p)));
    else ((reg && reg.elements) || []).filter((e) => data.slices.some((s) => s.key === `el:${e.id}`)).forEach((e, i) => order.set(`el:${e.id}`, PIE_COLOURS[i % PIE_COLOURS.length]));
    return (s) => order.get(s.key) || OTHER_COLOUR;
  }, [by, pkgs, quote, reg, data]);

  if (!data.slices.length) {
    return <div className="px-3 py-3 border-t border-neutral-100 text-[12px] text-neutral-400" data-testid={`${testId}-empty`}>Nothing priced yet — the breakdown appears once an element carries a cost.</div>;
  }
  const size = 168, c = size / 2, r = c - 4;
  let a = 0;
  const arcs = data.slices.map((s) => { const a0 = a; a += s.share * Math.PI * 2; return { s, a0, a1: a }; });
  const hotSlice = hot && data.slices.find((s) => s.key === hot);
  const partsWord = pkgs.length ? "By package" : "By element";
  return (
    <div className="px-3 py-2 border-t border-neutral-100" data-testid={testId} data-view={by}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Where the sell price goes</span>
        {!fixedView && (
          <span className="inline-flex rounded border border-neutral-300 overflow-hidden text-[11px] print:hidden">
            {[["makeup", "Cost & margin"], ["parts", partsWord]].map(([k, label]) => (
              <button key={k} type="button" onClick={() => { setView(k); setHot(null); }} className={`px-2 py-0.5 ${by === k ? "bg-neutral-800 text-white" : "bg-white text-neutral-600 hover:bg-neutral-50"}`} data-testid={`${testId}-view-${k}`} aria-pressed={by === k}>{label}</button>
            ))}
          </span>
        )}
      </div>
      <div className="flex items-start justify-center gap-3 flex-wrap">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Pie chart: the sell price of ${money(data.total)} ex GST, ${by === "makeup" ? "by cost and margin" : partsWord.toLowerCase()}`} className="flex-none" onMouseLeave={() => setHot(null)}>
          {arcs.length === 1
            ? <circle cx={c} cy={c} r={r} fill={colourOf(arcs[0].s)} data-testid={`${testId}-slice`} data-key={arcs[0].s.key} data-share={arcs[0].s.share.toFixed(4)} onMouseEnter={() => setHot(arcs[0].s.key)}><title>{`${arcs[0].s.label}: ${money(arcs[0].s.value)} (${pct1(arcs[0].s.share)})`}</title></circle>
            : arcs.map(({ s, a0, a1 }) => (
              <path key={s.key} d={wedge(c, c, r, a0, a1)} fill={colourOf(s)} stroke="#ffffff" strokeWidth="2" strokeLinejoin="round"
                opacity={hot && hot !== s.key ? 0.45 : 1} onMouseEnter={() => setHot(s.key)}
                data-testid={`${testId}-slice`} data-key={s.key} data-share={s.share.toFixed(4)}>
                <title>{`${s.label}: ${money(s.value)} (${pct1(s.share)})`}</title>
              </path>
            ))}
        </svg>
        <table className="flex-1 min-w-[11rem] text-[12px]" data-testid={`${testId}-legend`}>
          <tbody>
            {data.slices.map((s) => (
              <tr key={s.key} className={`border-b border-neutral-100 last:border-0 ${hot === s.key ? "bg-neutral-100" : ""}`} onMouseEnter={() => setHot(s.key)} onMouseLeave={() => setHot(null)} data-testid={`${testId}-row`} data-key={s.key}>
                <td className="py-0.5 pr-1.5 align-top"><span className="inline-block w-2.5 h-2.5 rounded-sm mt-1" style={{ background: colourOf(s) }} /></td>
                <td className="py-0.5 pr-2 text-neutral-700 leading-snug">{s.label}{s.margin != null && <span className="text-neutral-400"> · {pct1(s.margin)}</span>}</td>
                <td className="py-0.5 text-right font-mono tabular-nums text-neutral-900 whitespace-nowrap">{money(s.value)}</td>
                <td className="py-0.5 pl-2 text-right font-mono tabular-nums text-neutral-500 whitespace-nowrap">{pct1(s.share)}</td>
              </tr>
            ))}
            <tr className="border-t border-neutral-300 font-semibold">
              <td />
              <td className="py-0.5 pr-2 text-neutral-700">Sell (ex GST)</td>
              <td className="py-0.5 text-right font-mono tabular-nums" data-testid={`${testId}-total`}>{money(data.total)}</td>
              <td className="py-0.5 pl-2 text-right font-mono tabular-nums text-neutral-500">100%</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="mt-1 text-[11px] text-neutral-500 min-h-[1rem] print:hidden" data-testid={`${testId}-hover`}>
        {hotSlice ? <><b className="text-neutral-800">{hotSlice.label}</b> · {money(hotSlice.value)} · {pct1(hotSlice.share)} of the sell price</> : (by === "makeup" ? "The margin figures in the register, drawn — a rate beside a slice is its margin on the sell price." : "Each slice is that part's sell price; the rate beside it is its blended margin.")}
      </div>
    </div>
  );
}
