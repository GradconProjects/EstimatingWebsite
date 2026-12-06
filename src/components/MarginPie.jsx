import { useMemo, useState } from "react";
import { marginBreakdown, money, getGstRate } from "../lib/costing.js";
import { packageList, packageColour } from "../lib/packages.js";

/**
 * The margin breakdown as TWO pies side by side — the DIRECT COST and the SELL PRICE (Boma, 6 Dec 2026: "remove the old
 * margin ladder but rather make a pie chart from the new margin breakdown"; then "pie chart should be two … side by
 * side direct cost and sell cost … the margin should be the blended margin from the margin register … the bottom
 * analysis should toggle between ex gst and plus gst with ex gst as the default"). It DRAWS `directCostBreakdown` and
 * `marginBreakdown(reg)` (lib/costing.js) and prices nothing itself, so each pie adds up to its own total. One toggle,
 * two readings:
 *   Cost & margin — left: what the direct cost is made of (materials, labour & plant, subcontract quotes, other);
 *                   right: what the sell price is made of (direct cost, on-costs, the ONE margin at the blended rate);
 *   By element / package — the same parts on both pies, in the same colours: their direct cost, and their sell.
 * The analysis under the pies is the table view of both; "ex GST | + GST" re-states its figures (shares never move).
 * Identity is never colour alone, and a colour is fixed per slice KEY (never by size).
 */
// a validated categorical order (light surface): blue, orange, aqua, yellow, magenta, green, violet, red
export const PIE_COLOURS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const COST_COLOUR = { materials: PIE_COLOURS[0], labour: PIE_COLOURS[1], sub: PIE_COLOURS[2], other: PIE_COLOURS[3] };
const SELL_COLOUR = { cost: PIE_COLOURS[6], oncosts: PIE_COLOURS[4], margin: PIE_COLOURS[5] };
const OTHER_COLOUR = "#9ca3af";
const pct1 = (f) => `${Math.round((Number(f) || 0) * 1000) / 10}%`;

/** One slice's path: a wedge from angle a0 to a1 (radians, clockwise from 12 o'clock). */
function wedge(cx, cy, r, a0, a1) {
  const pt = (a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const [x0, y0] = pt(a0), [x1, y1] = pt(a1);
  return `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;
}

/** One pie: `slices` = [{key, label, value}], drawn by `value` of their own total. */
export function Pie({ slices, colourOf, size, hot, setHot, pie, testId, label }) {
  const total = slices.reduce((t, s) => t + s.value, 0);
  const c = size / 2, r = c - 3;
  let a = 0;
  const arcs = slices.map((s) => { const share = total > 0 ? s.value / total : 0; const a0 = a; a += share * Math.PI * 2; return { s, share, a0, a1: a }; });
  const tip = (x) => `${label} — ${x.s.label}: ${money(x.s.value)} (${pct1(x.share)})`;
  return (
    <svg viewBox={`0 0 ${size} ${size}`} style={{ width: "100%", maxWidth: 220, height: "auto" }} role="img" aria-label={`${label} pie chart, ${money(total)}`} onMouseLeave={() => setHot(null)}>
      {arcs.length === 1
        ? <circle cx={c} cy={c} r={r} fill={colourOf(arcs[0].s)} data-testid={`${testId}-slice`} data-pie={pie} data-key={arcs[0].s.key} data-share={arcs[0].share.toFixed(4)} onMouseEnter={() => setHot(`${pie}:${arcs[0].s.key}`)}><title>{tip(arcs[0])}</title></circle>
        : arcs.map((x) => (
          <path key={x.s.key} d={wedge(c, c, r, x.a0, x.a1)} fill={colourOf(x.s)} stroke="#ffffff" strokeWidth="2" strokeLinejoin="round"
            opacity={hot && hot !== `${pie}:${x.s.key}` && hot !== `*:${x.s.key}` ? 0.45 : 1} onMouseEnter={() => setHot(`${pie}:${x.s.key}`)}
            data-testid={`${testId}-slice`} data-pie={pie} data-key={x.s.key} data-share={x.share.toFixed(4)}>
            <title>{tip(x)}</title>
          </path>
        ))}
    </svg>
  );
}

export default function MarginPie({ reg, quote, costParts, fixedView = null, testId = "margin-pie" }) {
  const [view, setView] = useState("makeup");
  const [hot, setHot] = useState(null);   // "<pie>:<key>" (a slice) or "*:<key>" (a table row shared by both pies)
  const [gst, setGst] = useState(false);  // the analysis reads ex GST unless switched
  const by = fixedView || view;
  const k = gst ? 1 + getGstRate() : 1;
  const pkgs = useMemo(() => packageList(quote || {}), [quote]);
  const sell = useMemo(() => marginBreakdown(reg, { by, packages: pkgs }), [reg, by, pkgs]);
  const cost = costParts || { total: 0, slices: [] };
  // parts: a package wears its own colour; elements take the palette in the quote's own order (never by size)
  const partColour = useMemo(() => {
    const order = new Map();
    if (pkgs.length) pkgs.forEach((p) => order.set(`pkg:${p.id}`, packageColour(quote || {}, p)));
    else ((reg && reg.elements) || []).filter((e) => sell.slices.some((s) => s.key === `el:${e.id}`)).forEach((e, i) => order.set(`el:${e.id}`, PIE_COLOURS[i % PIE_COLOURS.length]));
    return (s) => order.get(s.key) || OTHER_COLOUR;
  }, [pkgs, quote, reg, sell]);

  if (!sell.slices.length) {
    return <div className="px-3 py-3 border-t border-neutral-100 text-[12px] text-neutral-400" data-testid={`${testId}-empty`}>Nothing priced yet — the breakdown appears once an element carries a cost.</div>;
  }
  const parts = by === "parts";
  const costSlices = parts ? sell.slices.filter((s) => s.cost > 0.005).map((s) => ({ key: s.key, label: s.label, value: s.cost })) : cost.slices;
  const costTotal = costSlices.reduce((t, s) => t + s.value, 0);
  const costColour = parts ? partColour : (s) => COST_COLOUR[s.key] || OTHER_COLOUR;
  const sellColour = parts ? partColour : (s) => SELL_COLOUR[s.key] || OTHER_COLOUR;
  const partsWord = pkgs.length ? "By package" : "By element";
  const size = 132;
  const hotKey = hot ? hot.slice(hot.indexOf(":") + 1) : null;
  const hotPie = hot ? hot.slice(0, hot.indexOf(":")) : null;
  const hotLine = (() => {
    if (!hot) return null;
    if (hotPie === "cost" || (hotPie === "*" && parts)) { const s = costSlices.find((x) => x.key === hotKey); if (s && hotPie === "cost") return <><b className="text-neutral-800">{s.label}</b> · {money(s.value * k)} · {pct1(costTotal > 0 ? s.value / costTotal : 0)} of the direct cost</>; }
    const s = sell.slices.find((x) => x.key === hotKey);
    return s ? <><b className="text-neutral-800">{s.label}</b> · {money(s.value * k)} · {pct1(s.share)} of the sell price</> : null;
  })();
  const pill = (on) => `px-2 py-0.5 ${on ? "bg-neutral-800 text-white" : "bg-white text-neutral-600 hover:bg-neutral-50"}`;
  const swatch = (colour) => <span className="inline-block w-2.5 h-2.5 rounded-sm mt-1" style={{ background: colour }} />;
  const gstWord = gst ? "inc GST" : "ex GST";
  return (
    <div className="px-3 py-2 border-t border-neutral-100" data-testid={testId} data-view={by} data-gst={gst ? "inc" : "ex"}>
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Direct cost &amp; sell price</span>
        {!fixedView && (
          <span className="inline-flex rounded border border-neutral-300 overflow-hidden text-[11px] print:hidden">
            {[["makeup", "Cost & margin"], ["parts", partsWord]].map(([v, label]) => (
              <button key={v} type="button" onClick={() => { setView(v); setHot(null); }} className={pill(by === v)} data-testid={`${testId}-view-${v}`} aria-pressed={by === v}>{label}</button>
            ))}
          </span>
        )}
      </div>
      {/* the two pies, side by side */}
      <div className="grid grid-cols-2 gap-2">
        {[["cost", "Direct cost", costSlices, costColour, costTotal], ["sell", "Sell price", sell.slices, sellColour, sell.total]].map(([pie, label, slices, colourOf, total]) => (
          <div key={pie} className="flex flex-col items-center" data-testid={`${testId}-${pie}`}>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">{label}</div>
            <Pie slices={slices} colourOf={colourOf} size={size} hot={hot} setHot={setHot} pie={pie} testId={testId} label={label} />
            <div className="font-mono tabular-nums text-[13px] font-semibold text-neutral-900" data-testid={`${testId}-${pie}-headline`}>{money(total * k)}</div>
            <div className="text-[10px] text-neutral-400">{gstWord}</div>
          </div>
        ))}
      </div>
      {/* the analysis: the table view of both pies, ex GST unless switched */}
      <div className="flex items-center justify-between gap-2 mt-2 mb-1">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">Analysis</span>
        {!fixedView && (
          <span className="inline-flex rounded border border-neutral-300 overflow-hidden text-[11px] print:hidden" title="Re-states the figures below with or without GST — the shares do not change">
            <button type="button" onClick={() => setGst(false)} className={pill(!gst)} data-testid={`${testId}-gst-ex`} aria-pressed={!gst}>ex GST</button>
            <button type="button" onClick={() => setGst(true)} className={pill(gst)} data-testid={`${testId}-gst-inc`} aria-pressed={gst}>+ GST</button>
          </span>
        )}
      </div>
      {parts ? (
        <table className="w-full text-[12px]" data-testid={`${testId}-legend`}>
          <thead>
            <tr className="text-[10px] uppercase tracking-wide text-neutral-500">
              <th /><th className="text-left font-medium pb-0.5">{pkgs.length ? "Package" : "Element"}</th>
              <th className="text-right font-medium pb-0.5">Direct cost</th><th className="text-right font-medium pb-0.5 pl-2">Sell</th>
            </tr>
          </thead>
          <tbody>
            {sell.slices.map((s) => (
              <tr key={s.key} className={`border-b border-neutral-100 ${hotKey === s.key ? "bg-neutral-100" : ""}`} onMouseEnter={() => setHot(`*:${s.key}`)} onMouseLeave={() => setHot(null)} data-testid={`${testId}-row`} data-section="parts" data-key={s.key}>
                <td className="py-0.5 pr-1.5 align-top">{swatch(partColour(s))}</td>
                <td className="py-0.5 pr-2 text-neutral-700 leading-snug">{s.label}{s.margin != null && <span className="text-neutral-400"> · {pct1(s.margin)}</span>}</td>
                <td className="py-0.5 text-right font-mono tabular-nums text-neutral-700 whitespace-nowrap">{money(s.cost * k)}</td>
                <td className="py-0.5 pl-2 text-right font-mono tabular-nums text-neutral-900 whitespace-nowrap">{money(s.value * k)}</td>
              </tr>
            ))}
            <tr className="border-t border-neutral-300 font-semibold">
              <td /><td className="py-0.5 pr-2 text-neutral-700">Total ({gstWord}) · {pct1(reg.totals.blended)} blended</td>
              <td className="py-0.5 text-right font-mono tabular-nums" data-testid={`${testId}-cost-total`}>{money(costTotal * k)}</td>
              <td className="py-0.5 pl-2 text-right font-mono tabular-nums" data-testid={`${testId}-total`}>{money(sell.total * k)}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <table className="w-full text-[12px]" data-testid={`${testId}-legend`}>
          <tbody>
            {[["cost", "Direct cost", costSlices, costColour, costTotal, `${testId}-cost-total`], ["sell", "Sell price", sell.slices, sellColour, sell.total, `${testId}-total`]].map(([pie, label, slices, colourOf, total, totalId]) => [
              <tr key={`${pie}-head`} className={`font-semibold ${pie === "sell" ? "border-t-4 border-transparent" : ""}`} data-testid={`${testId}-section`} data-section={pie}>
                <td />
                <td className="py-0.5 pr-2 text-neutral-800">{label} <span className="font-normal text-neutral-400">({gstWord})</span></td>
                <td className="py-0.5 text-right font-mono tabular-nums text-neutral-900" data-testid={totalId}>{money(total * k)}</td>
                <td className="py-0.5 pl-2 text-right font-mono tabular-nums text-neutral-500">100%</td>
              </tr>,
              ...slices.map((s) => (
                <tr key={`${pie}-${s.key}`} className={`border-t border-neutral-100 ${hot === `${pie}:${s.key}` ? "bg-neutral-100" : ""}`} onMouseEnter={() => setHot(`${pie}:${s.key}`)} onMouseLeave={() => setHot(null)} data-testid={`${testId}-row`} data-section={pie} data-key={s.key}>
                  <td className="py-0.5 pr-1.5 align-top">{swatch(colourOf(s))}</td>
                  <td className="py-0.5 pr-2 text-neutral-700 leading-snug">{s.label}{s.margin != null && <span className="text-neutral-400"> · {pct1(s.margin)}</span>}</td>
                  <td className="py-0.5 text-right font-mono tabular-nums text-neutral-900 whitespace-nowrap">{money(s.value * k)}</td>
                  <td className="py-0.5 pl-2 text-right font-mono tabular-nums text-neutral-500 whitespace-nowrap">{pct1(total > 0 ? s.value / total : 0)}</td>
                </tr>
              )),
            ])}
          </tbody>
        </table>
      )}
      <div className="mt-1 text-[11px] text-neutral-500 min-h-[1rem] print:hidden" data-testid={`${testId}-hover`}>
        {hotLine || (parts ? "The same parts on both pies: what each costs, and what it sells for. The rate beside a name is its blended margin." : "Left: what the direct cost is made of. Right: the sell price — that cost, the on-costs and the margin at the register's blended rate.")}
      </div>
    </div>
  );
}
