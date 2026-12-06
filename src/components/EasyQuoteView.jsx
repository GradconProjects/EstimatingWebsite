import { useEffect, useMemo, useState } from "react";
import { Calculator, ChevronDown, ChevronRight, RefreshCw, Loader2, Save, Printer, FilePlus2 } from "lucide-react";
import { money, getDefaultMargin, getGstRate, uid } from "../lib/costing.js";
import { EASY_GROUPS, EASY_TICKS, EASY_GRADE_RULES, easyQuote, recipeRows, budgetTitle, budgetRecord, saveBudgetPatch, dropBudgetPatch, easyProjectQuote, EASY_FP_DEFAULTS, fpFieldsFor, fpAgainstHistory } from "../lib/easyQuote.js";
import { loadEasyData } from "../lib/easyQuoteData.js";
import { PctInput } from "./atoms.jsx";
import { Pie, PIE_COLOURS } from "./MarginPie.jsx";

/**
 * Cost per m² — the easy quote (Boma for Grady, 6 Dec 2026). One screen: the slab's kind, its area and what it has
 * (edge beams, internal beams, edge thickening), and the answer TWICE, side by side — the figure worked out at the
 * typed area, and a fixed rate card at standard sizes. Everything it shows is a reading of lib/easyQuote.js (pure);
 * this file draws and prices nothing itself. Quiet by request ("visually appealling with no too much noise and all
 * that would have caused noise should be rolled up in buttons"): the workings sit behind four fold-away buttons.
 */
const GRADE_STYLE = { High: "bg-emerald-600 text-white", Medium: "bg-amber-400 text-neutral-900", Low: "bg-rose-600 text-white" };
const GRADE_DOT = { High: "#059669", Medium: "#f59e0b", Low: "#e11d48" };
const COST_COLOUR = { materials: PIE_COLOURS[0], labour: PIE_COLOURS[1] };
const SELL_COLOUR = { cost: PIE_COLOURS[6], margin: PIE_COLOURS[5] };
const pct1 = (f) => `${Math.round((Number(f) || 0) * 1000) / 10}%`;

function GradeChip({ grade, testId }) {
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wide ${GRADE_STYLE[grade] || "bg-neutral-300 text-neutral-800"}`} data-testid={testId} data-grade={grade}>{grade} confidence</span>;
}

/**
 * The three confidence levels side by side, the one this figure earned lit (Boma, 6 Dec 2026: "show the different
 * confidence levels") — so a grade is read against the other two, and what each takes is on the screen.
 */
const LEVEL_TONE = { High: "border-emerald-500 bg-emerald-50", Medium: "border-amber-500 bg-amber-50", Low: "border-rose-500 bg-rose-50" };
const LEVEL_DOT = { High: "bg-emerald-500", Medium: "bg-amber-500", Low: "bg-rose-500" };
function GradeLevels({ grade }) {
  const R = EASY_GRADE_RULES, pc = (f) => Math.round(f * 100);
  const levels = [
    { key: "High", says: `${R.high.slabs}+ similar past slabs, ${R.high.priced}+ priced at this size, within ${pc(R.high.within)}% of them` },
    { key: "Medium", says: `${R.medium.slabs}+ similar past slabs, ${R.medium.priced}+ priced at this size, within ${pc(R.medium.within)}%` },
    { key: "Low", says: "few slabs like it, or the figure and past prices disagree" },
  ];
  return (
    <div className="mt-3 grid grid-cols-3 gap-2" data-testid="easy-levels" role="list" aria-label="Confidence levels">
      {levels.map((l) => {
        const on = l.key === grade;
        return (
          <div key={l.key} role="listitem" data-testid="easy-level" data-level={l.key} data-on={on ? "true" : "false"}
            className={`rounded-lg border px-2.5 py-1.5 ${on ? `${LEVEL_TONE[l.key]} border-2` : "border-neutral-200 bg-white opacity-60"}`}>
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-neutral-800">
              <span className={`inline-block w-2 h-2 rounded-full ${LEVEL_DOT[l.key]}`} />{l.key}{on ? <span className="ml-auto text-[10px] font-semibold normal-case tracking-normal text-neutral-600">this figure</span> : null}
            </div>
            <div className="mt-0.5 text-[11px] leading-snug text-neutral-600">{l.says}</div>
          </div>
        );
      })}
    </div>
  );
}

function MiniPie({ title, slices, colours, total, k, testId, pie }) {
  const [hot, setHot] = useState(null);
  return (
    <div className="flex items-center gap-3" data-testid={testId}>
      <div className="w-[92px] flex-none"><Pie slices={slices} colourOf={(s) => colours[s.key] || "#9ca3af"} size={92} hot={hot} setHot={setHot} pie={pie} testId="easy-pie" label={title} /></div>
      <div className="min-w-0 flex-1">
        <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-500">{title}</div>
        <div className="font-mono tabular-nums text-[15px] font-bold text-neutral-900 leading-tight">{money(total * k)}</div>
        <div className="mt-1 space-y-0.5">
          {slices.map((s) => (
            <div key={s.key} className="flex items-center gap-1.5 text-[11px] text-neutral-600" data-testid="easy-pie-row" data-pie={pie} data-key={s.key}>
              <span className="inline-block w-2 h-2 rounded-sm flex-none" style={{ background: colours[s.key] }} />
              <span className="truncate">{s.label}</span>
              <span className="ml-auto font-mono tabular-nums text-neutral-900">{money(s.value * k)}</span>
              <span className="font-mono tabular-nums text-neutral-400 w-10 text-right">{pct1(total > 0 ? s.value / total : 0)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dayWords = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }); };

/**
 * The printed budget (shown only under @media print): what a client is handed — the SELL figures, what is allowed for
 * and what is not. Never the direct cost, the margin or the grade's reason (which quotes past direct costs).
 */
function EasyPrint({ name, at, k, gst, me }) {
  if (!at || !at.ok) return null;
  const gstRate = getGstRate();
  return (
    <div className="hidden print:block text-neutral-900 text-[12px] leading-relaxed p-2" data-testid="easy-print">
      <div className="flex items-end justify-between border-b-2 border-neutral-900 pb-2 mb-4">
        <div>
          <div className="text-[10px] uppercase tracking-widest text-neutral-500">Gradcon Concrete Constructions</div>
          <div className="text-2xl font-bold">Budget estimate</div>
        </div>
        <div className="text-right text-[11px] text-neutral-600">{dayWords(new Date().toISOString())}</div>
      </div>
      {name ? <div className="text-lg font-semibold mb-1" data-testid="easy-print-name">{name}</div> : null}
      <div className="mb-4" data-testid="easy-print-slab">{budgetTitle(at)}</div>
      <table className="w-full mb-4">
        <tbody>
          <tr className="border-t border-neutral-300"><td className="py-1.5">Budget rate</td><td className="py-1.5 text-right font-mono tabular-nums font-bold text-base" data-testid="easy-print-rate">{money(at.sellPerM2)} /m² ex GST</td></tr>
          <tr className="border-t border-neutral-300"><td className="py-1.5">Budget total (ex GST)</td><td className="py-1.5 text-right font-mono tabular-nums font-bold" data-testid="easy-print-total">{money(at.sell)}</td></tr>
          <tr className="border-t border-neutral-300"><td className="py-1.5">GST</td><td className="py-1.5 text-right font-mono tabular-nums">{money(at.sell * gstRate)}</td></tr>
          <tr className="border-t border-neutral-300"><td className="py-1.5 font-semibold">Budget total (inc GST)</td><td className="py-1.5 text-right font-mono tabular-nums font-bold">{money(at.sell * (1 + gstRate))}</td></tr>
          <tr className="border-t border-b border-neutral-300"><td className="py-1.5">Likely range</td><td className="py-1.5 text-right font-mono tabular-nums">{money(at.lowSellPerM2)} – {money(at.highSellPerM2)} /m² ex GST</td></tr>
        </tbody>
      </table>
      <div className="font-semibold mb-1">Allowed for, per m² of slab</div>
      <table className="w-full mb-4"><tbody>{recipeRows(at.recipe).map((r) => <tr key={r.label} className="border-t border-neutral-200"><td className="py-0.5">{r.label}</td><td className="py-0.5 text-right font-mono tabular-nums">{r.value}</td></tr>)}<tr className="border-t border-neutral-200"><td className="py-0.5">Labour and plant to place and finish</td><td className="py-0.5 text-right">included</td></tr></tbody></table>
      <div className="font-semibold mb-1">Not included</div>
      <ul className="list-disc pl-5 mb-4">
        <li>Base course / crushed rock under the slab, and insulation.</li>
        <li>Footings, piers, walls and columns.</li>
        <li>Special finishes (exposed aggregate, polished, coloured) and sealers.</li>
        <li>Difficult access, rock, dewatering, traffic management and permits.</li>
      </ul>
      <p className="text-neutral-700">This is a budget figure worked up from similar past slabs and current rates. It is not a tender price: a firm quotation follows a takeoff from the drawings.</p>
      {me ? <p className="mt-3 text-[11px] text-neutral-500">Prepared by {me} · Gradcon Concrete Constructions</p> : null}
    </div>
  );
}

export default function EasyQuoteView({ projects = [], rates, budgets = [], setBudgets, onCreateQuote, defaultStatus, me = null }) {
  const [name, setName] = useState("");
  const [currentId, setCurrentId] = useState(null); // the saved budget on screen, if it was opened or saved
  const [note, setNote] = useState(null);           // one line under the buttons: what just happened
  const [confirmQuote, setConfirmQuote] = useState(false);
  const [confirmDrop, setConfirmDrop] = useState(null);
  const [busy, setBusy] = useState(false);
  const [group, setGroup] = useState("ground");
  const [areaText, setAreaText] = useState("20");
  const [ticks, setTicks] = useState({});
  const [margin, setMargin] = useState(undefined); // undefined = the Settings default
  const [gst, setGst] = useState(false);
  const [open, setOpen] = useState(null); // which fold-away panel is open
  const [fpO, setFpO] = useState({});     // first-principles assumptions typed over the defaults ({} = all defaults)
  const [data, setData] = useState({ status: "loading", facts: [], priced: [], problems: [] });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let alive = true;
    setData((d) => ({ ...d, status: "loading" }));
    loadEasyData(projects, rates).then((res) => { if (alive) setData({ status: "ready", ...res }); }).catch(() => { if (alive) setData({ status: "error", facts: [], priced: [], problems: ["The past slabs could not be read."] }); });
    return () => { alive = false; };
    // the rates and the list are read as they stand when the tab opens (Refresh reads again)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, projects.length]);

  const m = margin === undefined ? getDefaultMargin() : margin;
  const area = Number(areaText) > 0 ? Number(areaText) : 0;
  const result = useMemo(() => (data.status === "ready" ? easyQuote({ group, area, ticks }, { facts: data.facts, priced: data.priced, rates, marginPct: m, fp: fpO }) : null), [data, group, area, ticks, rates, m, fpO]);
  const k = gst ? 1 + getGstRate() : 1;
  const gstWord = gst ? "inc GST" : "ex GST";
  const at = result && result.at;
  const card = (result && result.card) || [];
  // the second figure — from first principles, no past job read (lib/easyQuote.js easyFirstPrinciples)
  const fp = result && result.fp;
  const fpCard = (result && result.fpCard) || [];
  const fpDiff = fpAgainstHistory(fp, at);
  const fpFields = fpFieldsFor({ group, ticks });
  const fpTyped = Object.keys(fpO).filter((key) => fpO[key] !== "" && fpO[key] !== undefined && fpO[key] !== null).length;
  const setFp = (key, v) => setFpO((o) => { const next = { ...o }; if (v === "" || v === null || v === undefined || Number(v) === EASY_FP_DEFAULTS[key]) delete next[key]; else next[key] = v; return next; });
  const diffWords = (d) => (d === null ? "" : Math.abs(d) < 0.005 ? "level with past jobs" : `${Math.round(Math.abs(d) * 100)}% ${d > 0 ? "above" : "below"} past jobs`);
  const cardMax = Math.max(1, ...card.filter((c) => c.ok).map((c) => c.sellPerM2));
  const nearest = card.filter((c) => c.ok).slice().sort((a, b) => Math.abs(Math.log(a.size / Math.max(area, 0.01))) - Math.abs(Math.log(b.size / Math.max(area, 0.01))))[0];
  // ---- save, print, turn into a full quote ----
  const saved = Array.isArray(budgets) ? budgets : [];
  const current = saved.find((b) => b && b.id === currentId) || null;
  const save = (asNew) => {
    if (!at || !at.ok || !setBudgets) return null;
    if (!name.trim()) { setNote({ kind: "warn", text: "Give it a name first — the project or address it is for." }); return null; }
    const id = !asNew && currentId ? currentId : uid();
    const rec = budgetRecord({ name, group, area, ticks }, at, { fp, fpOverrides: fpO, id, by: me, now: new Date().toISOString(), marginPct: margin === undefined ? null : margin, quoteProjectId: !asNew && current ? current.quoteProjectId || null : null });
    setBudgets((list) => saveBudgetPatch(list, rec));
    setCurrentId(id);
    setNote({ kind: "ok", text: !asNew && currentId ? `Saved — "${rec.name}" updated.` : `Saved as "${rec.name}".` });
    return rec;
  };
  const openBudget = (b) => {
    setName(b.name || ""); setGroup(b.group === "suspended" ? "suspended" : "ground"); setAreaText(String(b.area || "")); setTicks(b.ticks || {}); setFpO(b.fpOverrides || {});
    setMargin(b.marginPct === null || b.marginPct === undefined ? undefined : b.marginPct); setCurrentId(b.id); setConfirmQuote(false);
    setNote({ kind: "ok", text: `Opened "${b.name}" — worked out again at today's rates${b.figures ? `; it was saved at ${money(b.figures.sellPerM2)} /m² on ${dayWords(b.savedAt)}` : ""}.` });
    setOpen(null);
  };
  const dropBudget = (id) => { if (setBudgets) setBudgets((list) => dropBudgetPatch(list, id)); if (currentId === id) setCurrentId(null); setConfirmDrop(null); };
  const print = () => { setNote(null); setTimeout(() => window.print(), 50); };
  const makeQuote = async () => {
    if (!at || !at.ok || !onCreateQuote || busy) return;
    setBusy(true);
    const rec = name.trim() ? save(false) : null; // a named budget is saved with the quote it became
    const quote = easyProjectQuote(at, { name, status: defaultStatus, by: me, today: localDay(), now: new Date().toISOString(), budgetId: rec ? rec.id : null });
    const res = await onCreateQuote(quote);
    setBusy(false); setConfirmQuote(false);
    if (!res || !res.ok) { setNote({ kind: "warn", text: (res && res.error) || "The quote could not be made." }); return; }
    if (rec && setBudgets) setBudgets((list) => saveBudgetPatch(list, { ...rec, quoteProjectId: res.id }));
  };

  const pill = (on) => `px-3 py-1.5 text-sm font-semibold transition-colors ${on ? "bg-blue-950 text-white" : "bg-white text-neutral-700 hover:bg-neutral-50"}`;
  const small = (on) => `px-2 py-0.5 ${on ? "bg-neutral-800 text-white" : "bg-white text-neutral-600 hover:bg-neutral-50"}`;
  const fold = (key, label) => (
    <button type="button" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key} data-testid={`easy-fold-${key}`}
      className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border text-[12px] font-semibold transition-colors ${open === key ? "bg-blue-950 text-white border-blue-950" : "bg-white text-neutral-700 border-neutral-300 hover:bg-neutral-50"}`}>
      {open === key ? <ChevronDown size={14} /> : <ChevronRight size={14} />} {label}
    </button>
  );

  const act = "inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-bold transition-colors disabled:opacity-50";
  return (
    <>
    <EasyPrint name={name.trim()} at={at} k={k} gst={gst} me={me} />
    <div className="print:hidden max-w-[1500px] mx-auto px-4 py-5 space-y-4" data-testid="easy-quote">
      {/* title */}
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-neutral-900"><Calculator size={22} className="text-orange-600" /> Quick Quote</h1>
          <p className="text-[13px] text-neutral-500">Cost per m² for a slab — from Gradcon's own past slabs and today's rates. <b className="text-neutral-700">A budget figure, not a tender price.</b></p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex rounded border border-neutral-300 overflow-hidden text-[12px]">
            <button type="button" onClick={() => setGst(false)} className={small(!gst)} aria-pressed={!gst} data-testid="easy-gst-ex">ex GST</button>
            <button type="button" onClick={() => setGst(true)} className={small(gst)} aria-pressed={gst} data-testid="easy-gst-inc">+ GST</button>
          </span>
          <button type="button" onClick={() => setReload((x) => x + 1)} className="inline-flex items-center gap-1 px-2 py-1 rounded border border-neutral-300 bg-white text-[12px] text-neutral-600 hover:bg-neutral-50" title="Read the past takeoffs and quotes again" data-testid="easy-refresh"><RefreshCw size={12} /> Refresh</button>
        </div>
      </div>

      {/* the three questions */}
      <div className="rounded-xl border border-neutral-200 bg-white shadow-sm px-4 py-3 flex flex-wrap items-end gap-x-6 gap-y-3" data-testid="easy-inputs">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500 mb-1">Slab</div>
          <span className="inline-flex rounded-lg border border-neutral-300 overflow-hidden">
            {EASY_GROUPS.map((g) => <button key={g.key} type="button" onClick={() => setGroup(g.key)} className={pill(group === g.key)} aria-pressed={group === g.key} title={g.hint} data-testid={`easy-group-${g.key}`}>{g.label}</button>)}
          </span>
        </div>
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500 mb-1">Slab area <span className="normal-case tracking-normal font-normal text-neutral-400">(m², not m³)</span></div>
          <div className="flex items-baseline gap-1.5">
            <input type="number" min="0" step="any" value={areaText} onChange={(e) => setAreaText(e.target.value)} aria-label="Slab area in square metres" data-testid="easy-area"
              className="w-28 rounded-lg border border-neutral-300 px-3 py-1.5 text-right font-mono tabular-nums text-lg font-bold text-neutral-900 focus:outline-none focus:border-orange-500" />
            <span className="text-sm text-neutral-500">m²</span>
          </div>
        </div>
        {group === "ground" && (
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500 mb-1">What does it have?</div>
            <div className="flex flex-wrap gap-2">
              {EASY_TICKS.map((t) => (
                <label key={t.key} className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-sm font-medium cursor-pointer select-none transition-colors ${ticks[t.key] ? "bg-orange-50 border-orange-400 text-neutral-900" : "bg-white border-neutral-300 text-neutral-600 hover:bg-neutral-50"}`} data-testid={`easy-tick-${t.key}`} data-on={ticks[t.key] ? "1" : "0"}>
                  <input type="checkbox" checked={!!ticks[t.key]} onChange={(e) => setTicks({ ...ticks, [t.key]: e.target.checked })} className="accent-orange-600 w-4 h-4" /> {t.label}
                </label>
              ))}
            </div>
          </div>
        )}
        <div className="ml-auto">
          <div className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500 mb-1">Margin</div>
          <div className="flex items-center gap-1" data-testid="easy-margin">
            <PctInput value={margin} onChange={(v) => setMargin(v)} placeholder={String(Math.round(getDefaultMargin() * 1000) / 10)} className="!w-16" title="Margin on the sell price — blank is the Settings default" />
            <span className="text-sm text-neutral-500">%</span>
          </div>
        </div>
      </div>

      {data.status === "loading" && <div className="rounded-xl border border-neutral-200 bg-white px-4 py-8 text-center text-neutral-500 text-sm flex items-center justify-center gap-2" data-testid="easy-loading"><Loader2 size={16} className="animate-spin" /> Reading Gradcon's past slabs…</div>}
      {data.status !== "loading" && data.problems && data.problems.length > 0 && <div className="rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[12px] px-3 py-2" data-testid="easy-problems">{data.problems.join(" ")}</div>}

      {at && !at.ok && <div className="rounded-xl border border-neutral-200 bg-white px-4 py-8 text-center text-neutral-600" data-testid="easy-empty">{at.why}</div>}
      {at && !at.ok && fp && fp.ok && (
        <div className="rounded-xl border border-neutral-200 bg-white px-4 py-4" data-testid="easy-fp-alone">
          <div className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500">From first principles · sell ({gstWord})</div>
          <div className="mt-1 font-mono tabular-nums text-4xl font-bold text-neutral-900 leading-none">{money(fp.sellPerM2 * k)}<span className="text-lg text-neutral-500 font-semibold"> /m²</span></div>
          <div className="mt-1.5 text-[13px] text-neutral-600">total <b className="font-mono tabular-nums text-neutral-900">{money(fp.sell * k)}</b> · {fp.build.assumptions.thicknessMm} mm slab, {(Math.round(fp.concM3 * 10) / 10).toLocaleString("en-AU")} m³ of N32 concrete · the only figure there is until a similar slab has been taken off</div>
        </div>
      )}

      {at && at.ok && (
        <>
          {/* the answer, twice: at the typed area, and the fixed rate card */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-neutral-200 bg-white shadow-sm overflow-hidden" data-testid="easy-at-area">
              <div data-band="summary" className="bg-neutral-900 text-white px-4 py-2.5 flex items-center justify-between gap-2">
                <span className="text-sm font-bold uppercase tracking-wide">At your area — {area.toLocaleString("en-AU")} m²</span>
                <GradeChip grade={at.grade} testId="easy-grade" />
              </div>
              <div className="px-4 py-4">
                {/* two figures, side by side: what past jobs say, and the same slab built up from first principles */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="easy-two">
                  <div className="rounded-lg border-2 border-neutral-900 px-3 py-2.5" data-testid="easy-history">
                    <div className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500">From past jobs · sell ({gstWord})</div>
                    <div className="mt-1 font-mono tabular-nums text-4xl font-bold text-orange-600 leading-none" data-testid="easy-rate">{money(at.sellPerM2 * k)}<span className="text-lg text-neutral-500 font-semibold"> /m²</span></div>
                    <div className="mt-1.5 text-[13px] text-neutral-600">total <b className="font-mono tabular-nums text-neutral-900" data-testid="easy-total">{money(at.sell * k)}</b></div>
                    <div className="mt-1 text-[12px] text-neutral-500" data-testid="easy-range">likely between <b className="text-neutral-700">{money(at.lowSellPerM2 * k)}</b> and <b className="text-neutral-700">{money(at.highSellPerM2 * k)}</b> /m²</div>
                    <div className="mt-0.5 text-[12px] text-neutral-500" data-testid="easy-concrete" title="The area is m² of slab. This is the concrete that area allows for, beams and thickenings included — not a figure you type.">allows for <b className="text-neutral-700">{(Math.round(at.recipe.per.concM3 * at.area * 10) / 10).toLocaleString("en-AU")} m³</b> of N{at.recipe.grade} concrete · {Math.round(at.recipe.per.concM3 * 1000)} mm average over {at.area.toLocaleString("en-AU")} m²</div>
                    <div className="mt-0.5 text-[12px] text-neutral-500" data-testid="easy-cost">direct cost {money(at.cost * k)} · {money(at.costPerM2 * k)} /m²</div>
                  </div>
                  <div className="rounded-lg border border-neutral-300 px-3 py-2.5" data-testid="easy-fp" title="Built up from the slab's area and a stated set of assumptions, priced at today's rates with the app's own crew plan — no past job is read. Open First principles below for the workings.">
                    <div className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500">From first principles · sell ({gstWord})</div>
                    {fp && fp.ok ? (
                      <>
                        <div className="mt-1 font-mono tabular-nums text-4xl font-bold text-neutral-900 leading-none" data-testid="easy-fp-rate">{money(fp.sellPerM2 * k)}<span className="text-lg text-neutral-500 font-semibold"> /m²</span></div>
                        <div className="mt-1.5 text-[13px] text-neutral-600">total <b className="font-mono tabular-nums text-neutral-900" data-testid="easy-fp-total">{money(fp.sell * k)}</b></div>
                        <div className="mt-1 text-[12px] font-semibold text-neutral-700" data-testid="easy-fp-diff" data-diff={fpDiff === null ? "" : Math.round(fpDiff * 1000) / 1000}>{diffWords(fpDiff)}</div>
                        <div className="mt-0.5 text-[12px] text-neutral-500" data-testid="easy-fp-concrete">builds up <b className="text-neutral-700">{(Math.round(fp.concM3 * 10) / 10).toLocaleString("en-AU")} m³</b> of N32 concrete · {fp.build.assumptions.thicknessMm} mm slab{fpTyped ? ` · ${fpTyped} assumption${fpTyped === 1 ? "" : "s"} changed` : ""}</div>
                        <div className="mt-0.5 text-[12px] text-neutral-500" data-testid="easy-fp-cost">direct cost {money(fp.cost * k)} · {money(fp.costPerM2 * k)} /m²</div>
                      </>
                    ) : <div className="mt-2 text-[12px] text-neutral-500">{(fp && fp.why) || "Not worked out."}</div>}
                  </div>
                </div>
                <div className="mt-3 text-[12px] text-neutral-600 leading-snug" data-testid="easy-reason">{at.reason}</div>
                <GradeLevels grade={at.grade} />
                <div className="mt-4 pt-3 border-t border-neutral-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <MiniPie title="Direct cost" pie="cost" testId="easy-pie-cost" total={at.cost} k={k} colours={COST_COLOUR}
                    slices={[{ key: "materials", label: "Materials & supplies", value: at.materials }, { key: "labour", label: "Labour & plant", value: at.labour }].filter((s) => s.value > 0.005)} />
                  <MiniPie title="Sell price" pie="sell" testId="easy-pie-sell" total={at.sell} k={k} colours={SELL_COLOUR}
                    slices={[{ key: "cost", label: "Direct cost", value: at.cost }, { key: "margin", label: `Margin · ${pct1(at.margin)}`, value: at.sell - at.cost }].filter((s) => s.value > 0.005)} />
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-neutral-200 bg-white shadow-sm overflow-hidden" data-testid="easy-card">
              <div data-band="summary" className="bg-neutral-900 text-white px-4 py-2.5 flex items-center justify-between gap-2">
                <span className="text-sm font-bold uppercase tracking-wide">Rate card — standard sizes</span>
                <span className="text-[11px] text-neutral-300">sell, {gstWord}</span>
              </div>
              <div className="px-4 py-3">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[10px] uppercase tracking-widest text-neutral-500">
                      <th className="text-left font-semibold pb-1">Size</th><th className="text-left font-semibold pb-1 pl-3">Past jobs, per m²</th><th className="text-right font-semibold pb-1 pl-3">First principles</th><th className="text-right font-semibold pb-1 pl-3">Total</th><th className="text-right font-semibold pb-1 pl-3">Confidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {card.map((c) => (
                      <tr key={c.size} className={`border-t border-neutral-100 ${nearest && nearest.size === c.size ? "bg-orange-50" : ""}`} data-testid="easy-card-row" data-size={c.size} data-nearest={nearest && nearest.size === c.size ? "1" : "0"}>
                        <td className="py-2 font-mono tabular-nums font-semibold text-neutral-900 whitespace-nowrap">{c.size} m²</td>
                        <td className="py-2 pl-3">
                          {c.ok ? (
                            <div className="flex items-center gap-2">
                              <span className="font-mono tabular-nums text-lg font-bold text-orange-600 w-24 flex-none" data-testid="easy-card-rate">{money(c.sellPerM2 * k)}</span>
                              <span className="flex-1 h-2 rounded-full bg-neutral-100 overflow-hidden" aria-hidden="true"><span className="block h-full rounded-full" style={{ width: `${Math.max(4, (c.sellPerM2 / cardMax) * 100)}%`, background: PIE_COLOURS[0] }} /></span>
                            </div>
                          ) : <span className="text-neutral-400 text-[12px]">no past slab to base it on</span>}
                        </td>
                        <td className="py-2 pl-3 text-right font-mono tabular-nums text-neutral-700 whitespace-nowrap" data-testid="easy-card-fp">{(() => { const f = fpCard.find((x) => x.size === c.size); return f && f.ok ? money(f.sellPerM2 * k) : "—"; })()}</td>
                        <td className="py-2 pl-3 text-right font-mono tabular-nums text-neutral-900 whitespace-nowrap" data-testid="easy-card-total">{c.ok ? money(c.sell * k) : "—"}</td>
                        <td className="py-2 pl-3 text-right whitespace-nowrap">{c.ok ? <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-neutral-700" data-testid="easy-card-grade" data-grade={c.grade} title={c.reason}><span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: GRADE_DOT[c.grade] }} />{c.grade}</span> : null}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-[12px] text-neutral-500 leading-snug" data-testid="easy-card-note">
                  The same slab at four fixed sizes. A fixed rate is only right near its own size — a small slab still needs its truck, pump and crew, so it costs more per m².
                  {nearest ? <> Your {area.toLocaleString("en-AU")} m² is nearest the <b className="text-neutral-700">{nearest.size} m²</b> row.</> : null}
                </p>
              </div>
            </div>
          </div>

          {/* keep it: save, print, or turn it into a full quote */}
          <div className="rounded-xl border border-neutral-200 bg-white shadow-sm px-4 py-3" data-testid="easy-actions">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <label className="flex-1 min-w-[16rem] flex items-center gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500 flex-none">For</span>
                <input type="text" value={name} onChange={(e) => { setName(e.target.value); setNote(null); }} placeholder="Project or address — to save it, print it or make the quote" aria-label="What the budget is for" data-testid="easy-name"
                  className="flex-1 min-w-0 rounded-lg border border-neutral-300 px-3 py-2 text-sm text-neutral-900 focus:outline-none focus:border-orange-500" />
              </label>
              <button type="button" onClick={() => save(false)} className={`${act} bg-blue-950 text-white hover:bg-blue-900`} data-testid="easy-save" title={current ? "Save over the budget that is open" : "Keep this budget in the saved list"}><Save size={15} /> {current ? "Save changes" : "Save budget"}</button>
              {current && <button type="button" onClick={() => save(true)} className="text-[12px] text-neutral-500 underline hover:text-neutral-800" data-testid="easy-save-new">save as new</button>}
              <button type="button" onClick={print} className={`${act} bg-white text-neutral-800 border border-neutral-300 hover:bg-neutral-50`} data-testid="easy-print-button" title="A one-page budget for the client: the sell figures, what is allowed for and what is not — never the cost or the margin"><Printer size={15} /> Print budget</button>
              {!confirmQuote
                ? <button type="button" onClick={() => { setConfirmQuote(true); setNote(null); }} disabled={!onCreateQuote} className={`${act} bg-orange-600 text-white hover:bg-orange-700`} data-testid="easy-make-quote" title="Makes a project in Quotes with this slab as a real element, priced exactly as here, for you to refine"><FilePlus2 size={15} /> Turn into a full quote</button>
                : <span className="inline-flex items-center gap-2" data-testid="easy-make-quote-confirm-row">
                    <button type="button" onClick={makeQuote} disabled={busy} className={`${act} bg-orange-600 text-white hover:bg-orange-700`} data-testid="easy-make-quote-confirm">{busy ? <Loader2 size={15} className="animate-spin" /> : <FilePlus2 size={15} />} Make the quote{name.trim() ? ` for ${name.trim()}` : ""}</button>
                    <button type="button" onClick={() => setConfirmQuote(false)} className="text-[12px] text-neutral-500 underline hover:text-neutral-800">cancel</button>
                  </span>}
            </div>
            {note && <div className={`mt-2 text-[12px] ${note.kind === "warn" ? "text-rose-700" : "text-emerald-700"}`} data-testid="easy-note" data-kind={note.kind}>{note.text}</div>}
            {confirmQuote && <div className="mt-2 text-[12px] text-neutral-500" data-testid="easy-make-quote-says">A new project opens in Quotes with this slab as one element at {money(at.sell)} sell ({money(at.cost)} direct). Its quantities are the typical past slab — replace them from the drawings.</div>}
          </div>

          {/* everything else is folded away */}
          <div className="flex flex-wrap gap-2" data-testid="easy-folds">
            {fold("saved", `Saved budgets (${saved.length})`)}
            {fold("recipe", "What's in a m²")}
            {fold("slabs", `Similar past slabs (${at.matches.length})`)}
            {fold("grade", "How the confidence is graded")}
            {fold("fp", "First principles")}
            {fold("excluded", "Not included")}
          </div>
          {open === "saved" && (
            <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 text-[13px] overflow-x-auto" data-testid="easy-panel-saved">
              {saved.length === 0 ? <p className="text-neutral-500">Nothing saved yet. Name a budget and press Save budget.</p> : (
                <table className="w-full">
                  <thead><tr className="text-[10px] uppercase tracking-widest text-neutral-500"><th className="text-left font-semibold pb-1">For</th><th className="text-left font-semibold pb-1">Slab</th><th className="text-right font-semibold pb-1">Rate per m²</th><th className="text-right font-semibold pb-1">Total</th><th className="text-left font-semibold pb-1 pl-4">Confidence</th><th className="text-left font-semibold pb-1 pl-4">Saved</th><th /></tr></thead>
                  <tbody>
                    {saved.map((b) => (
                      <tr key={b.id} className={`border-t border-neutral-100 ${b.id === currentId ? "bg-orange-50" : ""}`} data-testid="easy-saved-row" data-id={b.id}>
                        <td className="py-1.5 font-semibold text-neutral-900">{b.name || "—"}{b.quoteProjectId ? <span className="ml-2 text-[10px] font-bold uppercase tracking-wide text-emerald-700" data-testid="easy-saved-quoted">quote made</span> : null}</td>
                        <td className="py-1.5 text-neutral-600">{budgetTitle(b)}</td>
                        <td className="py-1.5 text-right font-mono tabular-nums">{b.figures ? money(b.figures.sellPerM2) : "—"}</td>
                        <td className="py-1.5 text-right font-mono tabular-nums">{b.figures ? money(b.figures.sell) : "—"}</td>
                        <td className="py-1.5 pl-4 text-neutral-700">{b.figures ? b.figures.grade : ""}</td>
                        <td className="py-1.5 pl-4 text-neutral-500 whitespace-nowrap">{dayWords(b.savedAt)}{b.savedBy ? ` · ${b.savedBy}` : ""}</td>
                        <td className="py-1.5 pl-4 text-right whitespace-nowrap">
                          <button type="button" onClick={() => openBudget(b)} className="px-2 py-0.5 rounded border border-neutral-300 text-[12px] font-semibold hover:bg-neutral-50" data-testid="easy-saved-open">Open</button>
                          {confirmDrop === b.id
                            ? <button type="button" onClick={() => dropBudget(b.id)} className="ml-2 px-2 py-0.5 rounded bg-rose-600 text-white text-[12px] font-semibold" data-testid="easy-saved-delete-confirm">Delete it</button>
                            : <button type="button" onClick={() => setConfirmDrop(b.id)} className="ml-2 text-[12px] text-neutral-400 hover:text-rose-600" data-testid="easy-saved-delete">delete</button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
          {open === "recipe" && (
            <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 text-[13px]" data-testid="easy-panel-recipe">
              <p className="text-neutral-500 mb-2">The typical slab among the {at.matches.length} similar past slabs, per m² of slab. These quantities × your area are priced at today's rates through the same costing as a full quote.</p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-1">
                {recipeRows(at.recipe).map((r) => (
                  <div key={r.label} className="flex items-baseline justify-between gap-2 border-b border-neutral-100 py-1" title={r.note || undefined}>
                    <span className="text-neutral-700">{r.label}</span><span className="font-mono tabular-nums font-semibold text-neutral-900">{r.value}</span>
                  </div>
                ))}
              </div>
              <p className="mt-2 text-neutral-600">Labour &amp; plant: <b>{money(at.labour * k)}</b> — {at.labourFrom ? `as ${at.labourFrom.n} past slabs with a similar amount of concrete were priced, at today's crew rates.` : "from the automatic crew plan (too few priced slabs to read it from)."}</p>
            </div>
          )}
          {open === "slabs" && (
            <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 text-[13px] overflow-x-auto" data-testid="easy-panel-slabs">
              <table className="w-full">
                <thead><tr className="text-[10px] uppercase tracking-widest text-neutral-500"><th className="text-left font-semibold pb-1">Takeoff</th><th className="text-left font-semibold pb-1">Slab</th><th className="text-right font-semibold pb-1">Area</th><th className="text-right font-semibold pb-1">Concrete per m²</th><th className="text-left font-semibold pb-1 pl-4">Has</th></tr></thead>
                <tbody>
                  {at.matches.slice().sort((a, b) => a.area - b.area).map((f, i) => (
                    <tr key={i} className="border-t border-neutral-100" data-testid="easy-slab-row">
                      <td className="py-1 text-neutral-700">{f.takeoff || "—"}</td><td className="py-1 text-neutral-600">{f.label}</td>
                      <td className="py-1 text-right font-mono tabular-nums">{Math.round(f.area * 10) / 10} m²</td>
                      <td className="py-1 text-right font-mono tabular-nums">{Math.round(f.per.concM3 * 1000)} mm</td>
                      <td className="py-1 pl-4 text-neutral-600">{EASY_TICKS.filter((t) => f.ticks[t.key]).map((t) => t.label).join(", ") || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {open === "grade" && (
            <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 text-[13px] text-neutral-700 space-y-1.5" data-testid="easy-panel-grade">
              <p><b>High</b> — {EASY_GRADE_RULES.high.slabs} or more similar past slabs, {EASY_GRADE_RULES.high.priced} or more priced slabs of this size, and the figure within {Math.round(EASY_GRADE_RULES.high.within * 100)}% of what those were priced at.</p>
              <p><b>Medium</b> — {EASY_GRADE_RULES.medium.slabs} or more similar slabs, {EASY_GRADE_RULES.medium.priced} or more priced, and within {Math.round(EASY_GRADE_RULES.medium.within * 100)}%.</p>
              <p><b>Low</b> — anything less: few slabs like it, or the figure and the past prices disagree.</p>
              <p className="text-neutral-500">{at.history && at.history.n ? `Past priced slabs of this size: ${at.history.n}, from ${money(at.history.low)} to ${money(at.history.high)} per m² direct (typically ${money(at.history.median)}). Past prices mix slabs with and without beams — the quotes do not record which.` : "No priced slab of this size yet."}</p>
            </div>
          )}
          {open === "fp" && fp && fp.ok && (
            <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 text-[13px] text-neutral-700" data-testid="easy-panel-fp">
              <p className="text-neutral-600">The same slab built up from its area and the assumptions below, priced at today's rates — <b>no past job is read</b>. Labour and plant are the app's own crew plan, which books whole crew and machine days, so a small slab comes out dearer this way than past jobs show.</p>
              <div className="mt-3 grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-4">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500 mb-1">Assumptions — change any of them</div>
                  <table className="w-full"><tbody>
                    {fpFields.map((f) => (
                      <tr key={f.key} className="border-t border-neutral-100" data-testid="easy-fp-field" data-key={f.key} data-changed={fpO[f.key] !== undefined ? "1" : "0"}>
                        <td className="py-1 pr-2">{f.label}<span className="block text-[11px] text-neutral-400">{f.from}</span></td>
                        <td className="py-1 text-right whitespace-nowrap">
                          <input type="number" min="0" step="any" value={fpO[f.key] !== undefined ? fpO[f.key] : ""} placeholder={String(EASY_FP_DEFAULTS[f.key])} onChange={(e) => setFp(f.key, e.target.value)} aria-label={f.label} data-testid={`easy-fp-input-${f.key}`}
                            className={`w-20 rounded border px-2 py-0.5 text-right font-mono tabular-nums ${fpO[f.key] !== undefined ? "border-orange-500 text-neutral-900 font-bold" : "border-neutral-300 text-neutral-700"}`} />
                          <span className="ml-1 text-[11px] text-neutral-500 inline-block w-7 text-left">{f.unit}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody></table>
                  {fpTyped > 0 && <button type="button" onClick={() => setFpO({})} className="mt-2 text-[12px] text-neutral-500 underline hover:text-neutral-800" data-testid="easy-fp-defaults">back to the defaults</button>}
                </div>
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-widest text-neutral-500 mb-1">Workings</div>
                  <table className="w-full"><tbody>
                    {fp.build.lines.map((l) => (
                      <tr key={l.key} className="border-t border-neutral-100 align-top" data-testid="easy-fp-line" data-key={l.key}><td className="py-1 pr-2">{l.label}<span className="block text-[11px] text-neutral-400">{l.how}</span></td><td className="py-1 text-right font-mono tabular-nums whitespace-nowrap">{l.value}</td></tr>
                    ))}
                    <tr className="border-t border-neutral-100 align-top" data-testid="easy-fp-crew"><td className="py-1 pr-2">Labour & plant<span className="block text-[11px] text-neutral-400">the crew plan: {fp.crew.length ? fp.crew.map((c) => `${c.qty} ${c.unit} ${c.name.toLowerCase()}`).join(", ") : "nothing booked"}</span></td><td className="py-1 text-right font-mono tabular-nums whitespace-nowrap">{money(fp.labour * k)}</td></tr>
                    <tr className="border-t border-neutral-100"><td className="py-1 pr-2">Materials & supplies</td><td className="py-1 text-right font-mono tabular-nums">{money(fp.materials * k)}</td></tr>
                    <tr className="border-t border-neutral-300 font-semibold"><td className="py-1 pr-2">Direct cost</td><td className="py-1 text-right font-mono tabular-nums">{money(fp.cost * k)}</td></tr>
                    <tr className="border-t border-neutral-100 font-semibold"><td className="py-1 pr-2">Sell at {pct1(fp.margin)} margin</td><td className="py-1 text-right font-mono tabular-nums">{money(fp.sell * k)}</td></tr>
                  </tbody></table>
                </div>
              </div>
            </div>
          )}
          {open === "excluded" && (
            <div className="rounded-xl border border-neutral-200 bg-white px-4 py-3 text-[13px] text-neutral-700" data-testid="easy-panel-excluded">
              <ul className="list-disc pl-5 space-y-0.5">
                <li>Base course / crushed rock under the slab, and insulation.</li>
                <li>Footings, piers, walls and columns — this is the slab only.</li>
                <li>Special finishes (exposed aggregate, polished, coloured) and sealers.</li>
                <li>Anything the site adds: difficult access, rock, dewatering, traffic management.</li>
                <li>Overheads and contingency — the sell is the direct cost at the margin above.</li>
              </ul>
            </div>
          )}
          <p className="text-[11px] text-neutral-400" data-testid="easy-basis">Based on {data.facts.length} past slabs from {data.takeoffs} takeoffs and {data.priced.length} priced slabs from {data.quotes} quotes, at today's rates.</p>
        </>
      )}
    </div>
    </>
  );
}
