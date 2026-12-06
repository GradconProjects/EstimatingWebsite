import { useState, useMemo, useEffect, useRef, Fragment } from "react";
import { ChevronDown, ChevronRight, Copy, Trash2, Paperclip, X, RotateCw, ZoomIn, ZoomOut, Maximize2, ArrowUp, ArrowDown, GripVertical, Mail } from "lucide-react";
import { FULL_CATALOG, LABOUR_TEMPLATES, QUOTE_SCOPES, CREW_TASKS_VER } from "../data/catalog.js";
import { userKey, markEntry, entryTone, ENTRY_KEY, isDone, donePatch, whenLabel } from "../lib/workTrail.js";
import { signedInUser } from "../lib/quoteVersions.js";
import { STAGE_COLOURS as stageColours, STAGE_OPTIONS as stageOptions } from "../lib/elementStages.js";
import { uid, money, money2, isProvisional, soilAutoPatch, upgradeCrewTasks, computeElementCost, computeElementUnitRates, computeElementSellRates, autoLabourQtys, labourQuantities, categoryAppliesTo, elementScope, categoryChargedUnder, scopeLabel, SCOPE_KEYS, typedQtyItem, confirmMetresPatch, lengthsToMetresPatch } from "../lib/costing.js";
import { prefilledCells, applySteelMode, steelModeFor } from "../lib/handover.js";
import { pdfToJpegPages } from "../lib/pdfToImages.js";
import { markupSrc, markupDataURL } from "../lib/markupStore.js";
import CategoryBlock from "./CategoryBlock.jsx";
import LabourMatrix from "./LabourMatrix.jsx";
import BlindingBand from "./BlindingBand.jsx";
import AdditionalItems from "./AdditionalItems.jsx";

/**
 * `onMoveUp` / `onMoveDown` (null at either end) and `onReorder(draggedId,
 * targetId)` let the estimator put the cards in any order at any time — the
 * arrows on the header, or drag a header onto another card. The order IS
 * the quote's item order (the summary rail, the print report and the
 * export all follow it), the same order QuoteSummary's own drag edits.
 */
export default function ElementCard({ item, rates, onChange, onRemove, onDuplicate, onLabourRateChange, onMaterialRateChange, onLibraryRateChange, onOpenLibrary, libraryNotes, onMoveUp, onMoveDown, onReorder, projectScope , handover, onPickFromDrive, rateChanges, onRfq, packages = [], onAssignPackage, packageColour , stage, onStage, sellBasis }) {
  // who is typing (lib/workTrail.js): every figure entered records the
  // signed-in account, so Grady's own entries read in his colour
  const me = userKey(signedInUser());
  const stamp = (it, key) => markEntry(it, key, me);
  const tone = (key) => entryTone(item, key, me);
  const [dragOver, setDragOver] = useState(false);
  // Every material category starts collapsed — only Labour/Equipment starts
  // expanded (it's still collapsible too, just defaults open).
  const [openCats, setOpenCats] = useState({});
  // Everything starts ROLLED UP: the labour matrix and the whole card, same
  // as every material category. Unconditionally — this used to honour a
  // `quotesCardsCollapsed` preference, but that toggle shipped defaulting
  // to OFF, so anyone who saved Settings back then carried an explicit
  // `false` forever and every element opened flat on every project no
  // matter what the default was later changed to. There is no opt-out now.
  const [labourOpen, setLabourOpen] = useState(false);
  const [cardOpen, setCardOpen] = useState(false);

  const cost = useMemo(() => computeElementCost(item, rates, projectScope), [item, rates, projectScope]);
  // Benchmark rates for the panel beside this row — $/lm and $/m² over the
  // geometry measured in Estimates, $/m³ over this element's own concrete.
  const unitRates = useMemo(() => computeElementUnitRates(item, rates, projectScope), [item, rates, projectScope]);
  // the row's SELL rates (lib/costing.js computeElementSellRates) — only when the editor hands the quote's margin basis
  const sellRates = useMemo(() => (sellBasis ? computeElementSellRates(item, rates, sellBasis, projectScope) : null), [item, rates, sellBasis, projectScope]);

  const patch = (fn) => onChange(fn(item));

  // Seamless labour: with auto on (the default), crew days are DERIVED live
  // inside computeElementCost from the quantities entered, at the rates
  // library's production rates — nothing is written into the tasks, so the
  // labour keeps tracking every quantity change. (The old approach wrote the
  // suggestion in once, which went stale the moment a quantity changed.)
  // A typed cell always wins; clearing it hands the cell back to the engine.
  // Elements created before the crew sheet carry the old per-type task rows
  // (formwork / setout / blinding etc.). If NOTHING was ever entered on
  // them, swap the rows for the crew sheet once — entered data is never
  // touched (those elements keep their rows; delete any by hand).
  // NEVER on an element already on the current crew sheet (tasksVer): its own rows are named "Blinding
  // concrete" and "Stripping (formwork)", which the old-name test below also matches — so until 17 Nov 2026
  // every untouched element had its crew rows rebuilt with NEW ids each time its card mounted, and merely
  // opening a project rewrote it (found when a duplicated project's rows changed ids on its first open).
  useEffect(() => {
    if (item.tasksVer >= CREW_TASKS_VER) return;
    const legacy = item.tasks.some((t) => /formwork|setout|blinding|lay poly|cart spoil|backfill|factory/i.test(t.name));
    const untouched = item.tasks.every((t) => Object.keys(t.qtys || {}).length === 0 && (t.qty === undefined || t.qty === "") && !t.notes);
    if (legacy && untouched) {
      patch((it) => ({ ...it, tasks: LABOUR_TEMPLATES.footing.map((name) => ({ id: uid(), name, qtys: {} })) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // One-time crew-engine migration (labourVer 2): elements saved before the
  // whole-crew engine carry cell values the OLD prefill wrote directly into
  // the tasks (e.g. 1 steel-crew day against 2.99 t). Filled cells always
  // beat the engine, so those stale figures would shadow the correct
  // whole-crew numbers forever — including after an Estimates publish
  // updates the element's quantities. With auto on, clear them once and let
  // the live engine drive; an element the estimator set to manual keeps its
  // figures untouched. New elements are born at ver 2, and any cell typed
  // AFTER this runs is a genuine override and survives normally.
  // Grady's crew-sheet names (CREW_TASKS_VER 3, 22 Oct 2026): an element saved
  // with the earlier names is renamed once, cells kept, missing rows added.
  useEffect(() => {
    if (item.tasksVer >= CREW_TASKS_VER) return;
    patch((it) => upgradeCrewTasks(it));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (item.labourVer === 2) return;
    patch((it) => {
      if (it.labourVer === 2) return it;
      const auto = it.labourAuto !== false;
      return {
        ...it,
        labourVer: 2,
        tasks: auto ? it.tasks.map((t) => ({ ...t, qtys: {}, qty: undefined })) : it.tasks,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const labourAuto = item.labourAuto !== false;
  const autoQtys = useMemo(
    () => (labourAuto ? autoLabourQtys(item, rates) : null),
    [labourAuto, item, rates]
  );
  // The quantities each crew-sheet row draws on, for the Qty column display.
  const labourQtyCtx = useMemo(() => labourQuantities(item, rates), [item, rates]);
  // Handover prefill (lib/handover.js): the cells the pass filled that still
  // hold its figure are tinted; the steel-fixing switch rewrites the Tie row.
  const prefilled = useMemo(() => prefilledCells(handover, item), [handover, item]);
  const steelMode = item.steelMode || "auto";
  const steelModeResolved = useMemo(() => steelModeFor(item, rates, labourQtyCtx), [item, rates, labourQtyCtx]);
  const setSteelMode = (mode) => patch((it) => applySteelMode(it, rates, mode));
  const toggleLabourAuto = () =>
    patch((it) => {
      if (it.labourAuto !== false) {
        // Turning auto OFF freezes the current derived numbers into the
        // matrix so they can be hand-edited from where they stand.
        const auto = autoLabourQtys(it, rates);
        return {
          ...it,
          labourAuto: false,
          tasks: it.tasks.map((t) => (auto[t.id] ? { ...t, qtys: { ...auto[t.id], ...t.qtys } } : t)),
        };
      }
      return { ...it, labourAuto: true };
    });
  // Wipes every typed Qty/crew cell (and any values baked in by the old
  // write-in prefill engine) and hands the whole sheet back to the live
  // crew-day engine — the fix for stale figures like a pour row still
  // carrying days derived from a long-changed concrete quantity.
  const resetLabourAuto = () =>
    patch((it) => ({
      ...it,
      labourAuto: true,
      tasks: it.tasks.map((t) => ({ ...t, qtys: {}, qty: undefined })),
    }));

  // typedQtyItem: a blank TRENCH MESH row that takes a figure is confirmed METRES (costing.js, 24 Nov 2026)
  const setQty = (qKey, v) => patch((it) => stamp(typedQtyItem(it, qKey, v), ENTRY_KEY.qty(qKey)));
  // a trench mesh row saved before metres entry: answer what its figure was — metres (it stands) or a count of
  // lengths (it becomes its metres, × 6, and prices as it did before)
  // spoil removal from the dig is optional — the tick on the Soil removal row (lib/costing.js soilAutoOn, 6 Dec 2026)
  const setSoilAuto = (on) => patch((it) => stamp(soilAutoPatch(it, on), "soil:auto"));
  const setStockBasis = (qKey, as) => patch((it) => stamp(as === "m" ? confirmMetresPatch(it, qKey) : lengthsToMetresPatch(it, qKey), ENTRY_KEY.qty(qKey)));
  // A rate that belongs to THIS element (a received subcontract quote, say):
  // stored on the item under the same key as its quantity, read back through
  // rowRate in lib/costing.js. Clearing removes the override, so the row
  // falls back to the shared rate. Never touches the shared rates object.
  const setRowRate = (qKey, v) =>
    patch((it) => {
      const next = { ...(it.rateOverrides || {}) };
      const n = Number(v);
      if (v === undefined || v === "" || !Number.isFinite(n)) delete next[qKey];
      else next[qKey] = { ...(next[qKey] || {}), unitCost: n };
      return { ...it, rateOverrides: Object.keys(next).length ? next : undefined };
    });
  // The amount cell of a "quote" row: the received quote lands as qty 1 ×
  // that figure ON THIS ELEMENT, in ONE patch (`patch` builds from the
  // rendered item, so two patches in a row would lose the first — the qty
  // and the override must be written together). Clearing empties both.
  const setQuoteAmount = (qKey, v) =>
    patch((it) => {
      const next = { ...(it.rateOverrides || {}) };
      const qtys = { ...it.qtys };
      const n = Number(v);
      if (v === undefined || v === "" || !Number.isFinite(n)) { delete next[qKey]; delete qtys[qKey]; }
      else {
        const q = Number(qtys[qKey]) > 0 ? Number(qtys[qKey]) : 1;
        qtys[qKey] = q;
        next[qKey] = { ...(next[qKey] || {}), unitCost: n / q };
      }
      return { ...it, qtys, rateOverrides: Object.keys(next).length ? next : undefined };
    });
  const setLabel = (v) => patch((it) => ({ ...it, label: v }));
  const addTask = () => patch((it) => ({ ...it, tasks: [...it.tasks, { id: uid(), name: "New task", qtys: {} }] }));
  const removeTask = (taskId) => patch((it) => ({ ...it, tasks: it.tasks.filter((t) => t.id !== taskId) }));
  const renameTask = (taskId, name) => patch((it) => ({ ...it, tasks: it.tasks.map((t) => (t.id === taskId ? { ...t, name } : t)) }));
  const setTaskQty = (taskId, resKey, v) =>
    patch((it) => stamp({ ...it, tasks: it.tasks.map((t) => (t.id === taskId ? { ...t, qtys: { ...t.qtys, [resKey]: v } } : t)) }, ENTRY_KEY.cell(taskId, resKey)));
  // Row Qty override and Notes on the crew sheet
  const setTaskMeta = (taskId, field, v) =>
    patch((it) => { const next = { ...it, tasks: it.tasks.map((t) => (t.id === taskId ? { ...t, [field]: v } : t)) }; return field === "qty" ? stamp(next, ENTRY_KEY.taskQty(taskId)) : next; });

  // cat = a FULL_CATALOG key when the row is added from inside a category
  // block (it then lives after that category's last product and costs into
  // that category); no cat = a free-standing Other Allowances row.
  const addAdditional = (cat) =>
    patch((it) => ({ ...it, additional: [...it.additional, { id: uid(), name: "", unit: "", qty: undefined, rate: undefined, ...(typeof cat === "string" && cat ? { cat } : {}) }] }));
  const removeAdditional = (id) => patch((it) => ({ ...it, additional: it.additional.filter((a) => a.id !== id) }));
  const changeAdditional = (id, field, v) =>
    patch((it) => stamp({ ...it, additional: it.additional.map((a) => (a.id === id ? { ...a, [field]: v } : a)) }, ENTRY_KEY.additional(id, field)));
  // Multi-field fill in one patch — used by the catalog picker, which sets
  // name+unit+rate together (three changeAdditional calls would each start
  // from the same stale `item` and drop each other's fields).
  const fillAdditional = (id, fields) =>
    patch((it) => ({ ...it, additional: it.additional.map((a) => (a.id === id ? { ...a, ...fields } : a)) }));

  const setDescription = (v) => patch((it) => ({ ...it, description: v }));
  // The description box is for SPECIALIST elements only — hidden by default
  // so ordinary line items stay compact. It appears when the estimator opens
  // it via the small "+ specification" toggle, and stays visible whenever the
  // item already carries text (so a saved description can't disappear).
  const [descOpen, setDescOpen] = useState(false);
  const showDesc = descOpen || !!(item.description && String(item.description).trim());

  // Markup drawings (pdf/png/jpg) stored as data URLs on the item itself so
  // they travel with the quote through localStorage/Supabase like everything
  // else. Capped per file — the whole quote has to fit in one storage blob.
  const MAX_MARKUP_BYTES = 3 * 1024 * 1024;
  const fileInputRef = useRef(null);
  // The element name wraps onto as many lines as it needs (a textarea sized
  // to its content) so a long name is never clipped in the blue band —
  // Grady, 7 Oct 2026: "i want the blue bands responsive so that i can
  // easily see the names of elements working on". Names stay single
  // paragraphs: Enter blurs instead of adding a line.
  const labelRef = useRef(null);
  useEffect(() => {
    const el = labelRef.current; if (!el) return;
    const fit = () => { el.style.height = "0px"; el.style.height = `${el.scrollHeight}px`; };
    fit();
    // The band's width moves with the window and the summary rail, so refit on resize too.
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fit) : null;
    if (ro) ro.observe(el);
    return () => { if (ro) ro.disconnect(); };
  }, [item.label]);
  const addMarkupFiles = (fileList) => {
    const files = Array.from(fileList || []);
    files.forEach((file) => {
      const ok = /\.(pdf|png|jpe?g)$/i.test(file.name) || /^(application\/pdf|image\/(png|jpeg))$/.test(file.type);
      if (!ok) {
        alert(`"${file.name}" isn't a PDF, PNG or JPG — not added.`);
        return;
      }
      if (file.size > MAX_MARKUP_BYTES) {
        alert(`"${file.name}" is ${(file.size / 1048576).toFixed(1)} MB — markups are capped at 3 MB each so the quote still saves. Export a smaller/flattened copy and try again.`);
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
        if (isPdf) {
          // PDFs convert to JPEG page images on the way in — every markup is
          // then a plain picture: rotates (and STAYS rotated — saved with the
          // quote), zooms in the lightbox, prints. The raw PDF is only kept
          // if the conversion itself fails.
          setConvertingPdf(true);
          try {
            const { pages, numPages } = await pdfToJpegPages(reader.result);
            const imgs = pages.map((p, i) => ({
              id: uid(),
              name: pages.length > 1 ? `${file.name} — page ${i + 1}` : file.name,
              type: "image",
              dataURL: p,
            }));
            patch((it) => ({ ...it, markups: [...(it.markups || []), ...imgs] }));
            if (numPages > pages.length) alert(`"${file.name}" has ${numPages} pages — the first ${pages.length} were added (markups are for the relevant sheets, not whole drawing sets).`);
          } catch (err) {
            patch((it) => ({
              ...it,
              markups: [...(it.markups || []), { id: uid(), name: file.name, type: "pdf", dataURL: reader.result }],
            }));
          } finally {
            setConvertingPdf(false);
          }
          return;
        }
        patch((it) => ({
          ...it,
          markups: [...(it.markups || []), { id: uid(), name: file.name, type: "image", dataURL: reader.result }],
        }));
      };
      reader.readAsDataURL(file);
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };
  const removeMarkup = (id) => patch((it) => ({ ...it, markups: (it.markups || []).filter((m) => m.id !== id) }));
  const [convertingPdf, setConvertingPdf] = useState(false);
  // A PDF markup attached before conversion existed can be upgraded in
  // place: its pages become image markups (zoom + persistent rotation).
  const convertPdfMarkup = async (id) => {
    const m = (item.markups || []).find((x) => x.id === id);
    if (!m || m.type !== "pdf") return;
    setConvertingPdf(true);
    try {
      const { pages } = await pdfToJpegPages(await markupDataURL(m));
      const imgs = pages.map((p, i) => ({
        id: uid(),
        name: pages.length > 1 ? `${m.name} — page ${i + 1}` : m.name,
        type: "image",
        dataURL: p,
      }));
      patch((it) => ({ ...it, markups: (it.markups || []).flatMap((x) => (x.id === id ? imgs : [x])) }));
    } catch (err) {
      alert(err && err.code === "PDF_ENGINE_UNAVAILABLE"
        ? "Couldn't load the PDF renderer — check the connection and try again. If it keeps failing, reload the portal to pick up the latest build."
        : `Couldn't render "${m.name}" to images — the PDF may be corrupt or password-protected.`);
    } finally {
      setConvertingPdf(false);
    }
  };
  // Rotation is stored ON the markup itself, so a plan uploaded sideways is
  // fixed once and stays fixed — every device, every reload, and the print
  // report all honour it.
  const rotateMarkup = (id) =>
    patch((it) => ({ ...it, markups: (it.markups || []).map((m) => (m.id === id ? { ...m, rotation: ((m.rotation || 0) + 90) % 360 } : m)) }));
  const markups = item.markups || [];
  // Rolled up like everything else on the card, and — like every other
  // section here (openCats, labourOpen, AdditionalItems) — the open/closed
  // state is LOCAL, not written into the item. It used to persist
  // `markupsCollapsed`, which meant an element sprang open on every future
  // load just because a drawing had once been uploaded to it; a project with
  // a markup on every element then ran for pages. Opening is a per-session
  // act now: the blue bar carries the count so nothing is hidden.
  const [markupsOpen, setMarkupsOpen] = useState(false);
  const [viewerId, setViewerId] = useState(null); // markup id open in the zoom lightbox
  const viewerMarkup = markups.find((m) => m.id === viewerId) || null;

  return (
    <div className="flex items-stretch gap-2" id={`element-${item.id}`} data-done={isDone(item) ? "1" : undefined}>
    <div
      className={`rounded-xl border shadow-sm overflow-hidden flex-1 min-w-0 flex flex-col ${isDone(item) ? "border-emerald-400" : "border-neutral-200"} ${
        cardOpen ? "bg-white" : "bg-blue-950"
      }`}
      style={packageColour ? { borderLeft: `6px solid ${packageColour}` } : undefined}
      data-package-colour={packageColour || undefined}
    >
      <div
        className={`bg-blue-950 text-white px-4 py-2.5 flex flex-1 items-center gap-3 ${dragOver ? "ring-2 ring-inset ring-orange-400" : ""}`}
        draggable={!!onReorder}
        onDragStart={(e) => { if (!onReorder) return; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", item.id); }}
        onDragOver={(e) => { if (onReorder) { e.preventDefault(); setDragOver(true); } }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => { setDragOver(false); if (!onReorder) return; e.preventDefault(); const draggedId = e.dataTransfer.getData("text/plain"); if (draggedId && draggedId !== item.id) onReorder(draggedId, item.id); }}
        title={onReorder ? "Drag this header onto another element to reorder" : undefined}
      >
        {onReorder && <GripVertical size={14} className="text-blue-400 flex-none cursor-grab active:cursor-grabbing" aria-hidden="true" />}
        <button onClick={() => setCardOpen(!cardOpen)} className="text-blue-300 hover:text-white transition-colors flex-none">
          {cardOpen ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
        </button>
        {/* The band, in two blocks (Boma, 6 Dec 2026: "rearrange these as they look too jumbled up"). LEFT: where the element
            sits and its name. RIGHT: two rows that line up from one card to the next — the SETTINGS (stage, package,
            scope: fixed-width selects) over the STATE and ACTIONS (provisional, done · the total · RFQ, move, copy,
            remove: fixed-width cells, right-aligned). On a narrow card the right block drops under the name. */}
        <div className="flex-1 min-w-0 flex flex-wrap items-stretch gap-x-5 gap-y-2" data-testid="element-band">
          <div className="flex-1 min-w-[14rem] basis-72 flex flex-col justify-center gap-0.5">
            <div className="min-w-0 text-[10px] uppercase tracking-widest text-blue-300 font-semibold flex items-center gap-1.5">
              <span className="truncate">{item.category} {item.category && item.section ? "›" : ""} {item.section}</span>
              {isProvisional(item) && (
                <span className="inline-flex items-center px-1.5 rounded bg-amber-400 text-blue-950 font-bold normal-case tracking-normal text-[10px]" title="Provisional sum" data-testid="provisional-tag">Provisional sum</span>
              )}
              {markups.length > 0 && (
                <span className="inline-flex items-center gap-0.5 text-orange-400 normal-case tracking-normal" title={`${markups.length} markup drawing(s) attached`}>
                  <Paperclip size={10} /> {markups.length}
                </span>
              )}
            </div>
            <textarea
              ref={labelRef}
              rows={1}
              value={item.label}
              onChange={(e) => setLabel(e.target.value.replace(/[\r\n]+/g, " "))}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }}
              title={item.label}
              aria-label="Element name"
              className="block w-full min-w-0 resize-none overflow-hidden bg-transparent border-0 p-0 text-white font-semibold text-[15px] leading-snug focus:outline-none focus:underline decoration-orange-400"
            />
          </div>
          <div className="flex-none ml-auto max-w-full flex flex-col justify-center gap-1.5" data-testid="element-controls">
            {/* settings: where it belongs and how it is charged */}
            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1" data-testid="element-settings">
              {stage && onStage && (
                <label className="flex-none flex items-center gap-1 text-[10px] uppercase tracking-widest text-blue-400" onClick={(e) => e.stopPropagation()} title={stage.source === "auto" ? `Stage: ${stage.title} — read from the element's name and type. Choose one to place it yourself; the Quote Summary and the Tender Quote follow.` : `Stage: ${stage.title} — placed by hand. "Auto" puts it back on the rule.`}>
                  <span className="inline-block w-2.5 h-2.5 rounded-full flex-none" style={{ background: stageColours[stage.key] || "#737373" }} />
                  <span>Stage</span>
                  <select
                    value={stage.source === "auto" ? "" : stage.key}
                    onChange={(e) => onStage(e.target.value)}
                    className={`bg-transparent border border-blue-800/70 hover:border-blue-600 rounded px-1 py-0 text-[10px] normal-case tracking-normal font-medium focus:outline-none focus:border-orange-400 w-[8.75rem] ${stage.source === "auto" ? "text-blue-300" : "text-white"}`}
                    aria-label="Element stage"
                    data-testid="element-stage"
                    data-stage={stage.key}
                    data-source={stage.source}
                  >
                    <option value="">{stage.source === "auto" ? `${stage.title} (auto)` : "Auto"}</option>
                    {stageOptions.map((s) => <option key={s.key} value={s.key}>{s.title}</option>)}
                  </select>
                </label>
              )}
              {packages.length > 0 && onAssignPackage && (
                <label className="flex-none flex items-center gap-1 text-[10px] uppercase tracking-widest text-blue-400" onClick={(e) => e.stopPropagation()} title="The package this element belongs to — the package sums add up to the project, and the Tender Quote can price them apart (lib/packages.js)">
                  {packageColour && <span className="inline-block w-2.5 h-2.5 rounded-full flex-none" style={{ background: packageColour }} />}
                  <span>Package</span>
                  <select
                    value={packages.some((p) => p.id === item.packageId) ? item.packageId : ""}
                    onChange={(e) => onAssignPackage(e.target.value)}
                    className={`bg-transparent border border-blue-800/70 hover:border-blue-600 rounded px-1 py-0 text-[10px] normal-case tracking-normal font-medium focus:outline-none focus:border-orange-400 w-[8.75rem] ${packages.some((p) => p.id === item.packageId) ? "text-blue-200" : "text-amber-300"}`}
                    aria-label="Element package"
                    data-testid="element-package"
                  >
                    <option value="">Unassigned</option>
                    {packages.map((p) => <option key={p.id} value={p.id}>{p.name || "Package"}</option>)}
                  </select>
                </label>
              )}
              <label className="flex-none flex items-center gap-1 text-[10px] uppercase tracking-widest text-blue-400" onClick={(e) => e.stopPropagation()} title={`Scope of this element: ${scopeLabel(cost.scope)}. "Project" follows the quote's own scope (${scopeLabel(elementScope({}, projectScope))}).`}>
                <span>Scope</span>
                <select
                  value={item.scope && item.scope !== "inherit" && SCOPE_KEYS.includes(item.scope) ? item.scope : "inherit"}
                  onChange={(e) => patch((it) => ({ ...it, scope: e.target.value === "inherit" ? undefined : e.target.value }))}
                  className={`bg-transparent border border-blue-800/70 hover:border-blue-600 rounded px-1 py-0 text-[10px] normal-case tracking-normal font-medium focus:outline-none focus:border-orange-400 w-[11rem] ${item.scope && item.scope !== "inherit" ? "text-orange-300" : "text-blue-300"}`}
                  aria-label="Element scope"
                >
                  <option value="inherit">Project ({scopeLabel(elementScope({}, projectScope))})</option>
                  {QUOTE_SCOPES.map((sc) => <option key={sc.key} value={sc.key}>{sc.short}</option>)}
                </select>
              </label>
            </div>
            {/* state · total · actions */}
            <div className="flex flex-wrap items-center justify-end gap-x-5 gap-y-1.5" data-testid="element-actions">
              <div className="flex-none flex items-center gap-3" data-testid="element-ticks">
              <label className={`flex-none flex items-center gap-1.5 text-[11px] uppercase tracking-widest cursor-pointer ${isProvisional(item) ? "text-amber-300" : "text-blue-300"}`} onClick={(e) => e.stopPropagation()} title="Provisional sum: priced and carried in the total, but listed as PROVISIONAL on the card, the summary, the print report, the exports and the tender's line item" data-testid="element-provisional">
                <input type="checkbox" checked={isProvisional(item)} onChange={(e) => patch((it) => ({ ...it, provisional: e.target.checked || undefined }))} className="accent-amber-400 w-4 h-4" aria-label="Provisional sum" />
                <span>Provisional</span>
              </label>
              {/* Done: on the name's row, to its right (Grady, 22 Oct 2026) — a fixed width, so "✓ Done" never shifts the row */}
              <label className={`flex-none w-[4.75rem] flex items-center gap-1.5 text-[11px] uppercase tracking-widest cursor-pointer ${isDone(item) ? "text-emerald-300" : "text-blue-300"}`} onClick={(e) => e.stopPropagation()} title={isDone(item) ? `Marked done by ${item.done.by || "someone"} ${whenLabel(item.done.at)} — untick to reopen` : "Tick when this element is finished — the project then shows where you left off"} data-testid="element-done">
                <input type="checkbox" checked={isDone(item)} onChange={(e) => patch((it) => ({ ...it, ...donePatch(e.target.checked, me) }))} className="accent-emerald-500 w-4 h-4" aria-label="Element done" />
                <span>{isDone(item) ? "✓ Done" : "Done"}</span>
              </label>
              </div>
              {/* the label stays "Total" on every card (a longer one would push the ticks out of line); a scope that is not
                  labour + materials is stated by the Scope select right above and on this figure's hover */}
              <div className="flex-none min-w-[10rem] flex items-baseline justify-end gap-2" data-testid="element-total" title={cost.scope !== "both" ? `Total — ${scopeLabel(cost.scope)}` : "Total — direct cost of this element"}>
                <span className="text-[10px] uppercase tracking-widest text-blue-300">Total</span>
                <span className="font-mono tabular-nums text-lg leading-none font-bold text-orange-400">{money2(cost.total)}</span>
              </div>
              <div className="flex-none flex items-center gap-2" data-testid="element-buttons">
                {onRfq && (
                  <button onClick={onRfq} title="Request quotations for this element — choose contractors from the Register, approve one draft each, send separately" className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white/15 hover:bg-white/30 text-white text-[11px] font-semibold tracking-wide transition-colors flex-none" data-testid="element-rfq">
                    <Mail size={14} /> RFQ
                  </button>
                )}
                {(onMoveUp !== undefined || onMoveDown !== undefined) && (
                  <div className="flex items-center flex-none" aria-label="Reorder">
                    <button onClick={onMoveUp || undefined} disabled={!onMoveUp} title="Move up" className="text-blue-300 hover:text-white disabled:opacity-25 disabled:hover:text-blue-300 transition-colors leading-none p-0.5">
                      <ArrowUp size={15} />
                    </button>
                    <button onClick={onMoveDown || undefined} disabled={!onMoveDown} title="Move down" className="text-blue-300 hover:text-white disabled:opacity-25 disabled:hover:text-blue-300 transition-colors leading-none p-0.5">
                      <ArrowDown size={15} />
                    </button>
                  </div>
                )}
                <button onClick={onDuplicate} title="Duplicate" className="text-blue-300 hover:text-white transition-colors flex-none p-0.5">
                  <Copy size={16} />
                </button>
                <button onClick={onRemove} title="Remove" className="text-blue-300 hover:text-red-400 transition-colors flex-none p-0.5">
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {rateChanges && rateChanges.length > 0 && (
        <div className="border border-amber-300 bg-amber-50 rounded-md px-2.5 py-1.5 text-[11px] text-amber-900" role="status" data-testid="element-rate-changes">
          <b>Rates Library changed {rateChanges.length} rate{rateChanges.length === 1 ? "" : "s"} this element is priced with</b> — decide at the top of the project (apply or keep, rate by rate):{" "}
          {rateChanges.map((c, i) => (
            <span key={c.key}>{i > 0 ? "; " : ""}{c.name} <span className="font-mono tabular-nums text-neutral-500 line-through">${Number(c.from).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span> → <span className="font-mono tabular-nums">${Number(c.to).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span> <span className={`font-mono tabular-nums ${c.delta > 0 ? "text-red-700" : "text-emerald-700"}`}>({c.delta >= 0 ? "+" : "−"}{money(Math.abs(c.delta))})</span></span>
          ))}
        </div>
      )}
      {cardOpen && (
        <div className="p-3 space-y-2 bg-neutral-50">
          <div className="text-xs text-neutral-500 flex flex-wrap gap-x-4 gap-y-1 px-1">
            <span>Concrete qty: <b className="font-mono text-neutral-700">{cost.concreteQty.toFixed(2)} m³</b></span>
            <span>Materials: <b className="font-mono text-neutral-700">{money2(cost.materialsTotal)}</b>{cost.excludedMaterials > 0 && <span className="text-orange-700" title="Supply bands not charged under this element's labour-only scope — quantities kept, they still drive the crew days"> · {money2(cost.excludedMaterials)} not charged ({scopeLabel(cost.scope)})</span>}</span>
            <span>Labour/Equipment: <b className="font-mono text-neutral-700">{money2(cost.labourTotal)}</b>{cost.excludedLabour > 0 && <span className="text-orange-700" title="Crew sheet not charged under this element's materials-only scope"> · {money2(cost.excludedLabour)} not charged ({scopeLabel(cost.scope)})</span>}</span>
            <span>Custom items: <b className="font-mono text-neutral-700">{money2(cost.additionalTotal)}</b></span>
            {cost.excludedBlinding > 0 && <span className="text-neutral-500" title="The entered blinding is not added on this element's crew sheet — its material, crew and delivery fees are left out" data-testid="blinding-excluded">Blinding not added: <b className="font-mono line-through">{money2(cost.excludedBlinding)}</b></span>}
          </div>

          {showDesc ? (
            <div className="rounded-lg border border-neutral-200 bg-white p-3">
              <div className="flex items-center justify-between mb-1">
                <div className="text-[10px] uppercase tracking-widest text-neutral-500 font-semibold">
                  Specialist element — description / specification
                </div>
                <button
                  onClick={() => { setDescription(""); setDescOpen(false); }}
                  className="text-[11px] text-neutral-400 hover:text-red-500"
                  title="Remove the description from this element"
                >
                  remove
                </button>
              </div>
              <textarea
                value={item.description || ""}
                onChange={(e) => setDescription(e.target.value)}
                rows={2}
                autoFocus={descOpen && !(item.description && String(item.description).trim())}
                placeholder="Spell out the specialist spec: e.g. type of insulation (Kooltherm K3 60mm R2.70 under slab), finish, concrete class notes, inclusions/exclusions…"
                className="w-full text-[13px] border border-neutral-200 rounded-md px-2 py-1.5 focus:outline-none focus:border-orange-400 resize-y"
              />
            </div>
          ) : (
            <button
              onClick={() => setDescOpen(true)}
              className="text-[11px] font-medium text-neutral-400 hover:text-orange-600 px-1 self-start text-left"
            >
              + Add specification / description (specialist elements)
            </button>
          )}

          <div className="rounded-lg border border-neutral-200 bg-white overflow-hidden">
            {/* The roll-up is the control people reach for most on an element
                that carries drawings, so it is a full blue bar rather than a
                10px grey caption — big enough to hit without aiming, and
                unmistakably the thing that opens and closes the section. */}
            <div className="flex items-center justify-between gap-3 px-4 py-3 bg-blue-950 text-white">
              <button
                onClick={() => setMarkupsOpen(!markupsOpen)}
                aria-expanded={markupsOpen}
                title={markupsOpen ? "Roll up the markup drawings" : "Roll down the markup drawings"}
                className="flex-1 min-w-0 text-left text-[15px] uppercase tracking-widest font-bold flex items-center gap-3 text-white hover:text-orange-300 transition-colors"
              >
                {markupsOpen ? <ChevronDown size={26} /> : <ChevronRight size={26} />}
                <Paperclip size={22} /> Markup drawings {markups.length > 0 && <span className="text-orange-300">({markups.length})</span>}
              </button>
              {onPickFromDrive && (
                <button
                  type="button"
                  onClick={async (e) => {
                    e.stopPropagation();
                    // the Drive picker copies the file into the app's store and hands the copy back;
                    // its bytes then go through the same path as a dropped file (PDF pages → images)
                    const copied = await onPickFromDrive(["pdf", "image"]);
                    if (!copied) return;
                    try {
                      const r = await fetch(copied.url); const blob = await r.blob();
                      addMarkupFiles([new File([blob], copied.name, { type: copied.mimeType || blob.type })]);
                    } catch (err) { alert(`Could not fetch "${copied.name}" from the app's store: ${err.message}`); }
                  }}
                  className="flex-none px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold"
                  title="Pick a drawing from the project's Google Drive folder"
                  data-testid="markup-from-drive"
                >
                  From Drive
                </button>
              )}
              <label className="flex-none cursor-pointer px-2.5 py-1 rounded-md bg-white/15 hover:bg-white/25 text-white text-[11px] font-semibold">
                Upload PDF / PNG / JPG
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                  multiple
                  className="hidden"
                  onChange={(e) => { addMarkupFiles(e.target.files); setMarkupsOpen(true); }}
                />
              </label>
            </div>
            {markupsOpen && (
              <div className="px-3 pb-3">
                {markups.length === 0 ? (
                  <div className="text-[12px] text-neutral-400 italic">
                    No markups attached — upload the marked-up drawing(s) this line item was measured from.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {markups.map((m) => (
                      <div key={m.id} className="border border-neutral-200 rounded-md overflow-hidden bg-neutral-50">
                        <div className="flex items-center justify-between gap-2 px-2 py-1 bg-neutral-100 text-[11px]">
                          <span className="truncate font-medium text-neutral-700" title={m.name}>{m.name}</span>
                          <div className="flex items-center gap-1.5 flex-none">
                            {m.type === "image" && (
                              <button
                                onClick={() => rotateMarkup(m.id)}
                                title="Rotate 90° — saved with the quote, stays rotated everywhere"
                                className="text-neutral-400 hover:text-blue-700 transition-colors"
                              >
                                <RotateCw size={14} />
                              </button>
                            )}
                            {m.type === "pdf" && (
                              <button
                                onClick={() => convertPdfMarkup(m.id)}
                                disabled={convertingPdf}
                                title="Convert this PDF's pages to images — readable, zoomable, rotatable (rotation saves with the quote)"
                                className="text-[10px] font-semibold text-orange-700 border border-orange-300 rounded px-1.5 py-0.5 hover:bg-orange-50 transition-colors"
                              >
                                {convertingPdf ? "Converting…" : "→ Images"}
                              </button>
                            )}
                            <button
                              onClick={() => setViewerId(m.id)}
                              title="Full screen — zoom with scroll or buttons, drag to pan"
                              className="text-neutral-400 hover:text-blue-700 transition-colors"
                            >
                              <ZoomIn size={14} />
                            </button>
                            <button
                              onClick={() => removeMarkup(m.id)}
                              title="Remove markup"
                              className="text-neutral-400 hover:text-red-500 transition-colors"
                            >
                              <X size={14} />
                            </button>
                          </div>
                        </div>
                        {/* the drawing itself, full size in the card — click it for the zoom viewer */}
                        {m.type === "pdf" ? (
                          <embed src={markupSrc(m)} type="application/pdf" className="w-full h-[32rem] bg-neutral-100" />
                        ) : (
                          <div
                            onClick={() => setViewerId(m.id)}
                            title="Click to zoom"
                            className="w-full flex items-center justify-center overflow-hidden cursor-zoom-in bg-white"
                          >
                            <img
                              src={markupSrc(m)}
                              alt={m.name}
                              className="max-w-full object-contain"
                              style={{
                                transform: `rotate(${m.rotation || 0}deg)`,
                                // bound BOTH axes when rotated sideways so the turned image
                                // can't spill out of the card
                                maxHeight: (m.rotation || 0) % 180 !== 0 ? "28rem" : "32rem",
                                maxWidth: (m.rotation || 0) % 180 !== 0 ? "28rem" : "100%",
                              }}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {FULL_CATALOG.filter((cat) => categoryAppliesTo(cat, item)).map((cat) => (
            <Fragment key={cat.key}>
            <CategoryBlock
              cat={cat}
              item={item}
              rates={rates}
              onQtyChange={setQty}
              onStockBasis={setStockBasis}
              onSoilAuto={setSoilAuto}
              entryTone={tone}
              onRateChange={onMaterialRateChange}
              onLibraryRateChange={onLibraryRateChange}
              onOpenLibrary={onOpenLibrary}
              libraryNote={libraryNotes && libraryNotes[cat.key]}
              onRowRateChange={setRowRate}
              onQuoteAmountChange={setQuoteAmount}
              catOpen={openCats[cat.key]}
              toggleCat={() => setOpenCats((o) => ({ ...o, [cat.key]: !o[cat.key] }))}
              catTotal={cost.categoryTotals[cat.key]}
              charged={categoryChargedUnder(cat, cost.scope)}
              excludedTotal={cost.excludedTotals[cat.key] || 0}
              scopeName={scopeLabel(cost.scope)}
              onAddCustom={addAdditional}
              onRemoveCustom={removeAdditional}
              onChangeCustom={changeAdditional}
            />
            {cat.key === "CONCRETE" && (
              /* BLINDING, its own band right under CONCRETE (Grady, 22 Oct 2026) */
              <BlindingBand
                item={item}
                rates={rates}
                open={!!openCats.BLINDING}
                toggle={() => setOpenCats((o) => ({ ...o, BLINDING: !o.BLINDING }))}
                entryTone={tone}
                onPart={(partKey, field, v) => patch((it) => stamp({ ...it, blinding: { ...(it.blinding || {}), [partKey]: { ...((it.blinding || {})[partKey] || {}), [field]: field === "on" ? (v ? undefined : false) : v } } }, `blinding:${partKey}:${field}`))}
                onRemovePart={(partKey) => patch((it) => { const b = { ...(it.blinding || {}) }; delete b[partKey]; return stamp({ ...it, blinding: b }, `blinding:${partKey}:removed`); })}
              />
            )}
            </Fragment>
          ))}

          <LabourMatrix
            labourAuto={labourAuto}
            autoQtys={autoQtys}
            onToggleAuto={toggleLabourAuto}
            onResetAuto={resetLabourAuto}
            labourQtyCtx={labourQtyCtx}
            onTaskMetaChange={setTaskMeta}
            onLabourRateChange={onLabourRateChange}
            prefilled={prefilled}
            steelMode={steelMode}
            steelModeResolved={steelModeResolved}
            onSteelMode={setSteelMode}
            onBlindingToggle={(on) => patch((it) => ({ ...it, blindingIncluded: on ? undefined : false }))}
            onFinishField={(field, v) => patch((it) => stamp({ ...it, finish: { ...(it.finish || {}), [field]: v } }, `finish:${field}`))}
            item={item}
            rates={rates}
            onTaskQtyChange={setTaskQty}
            entryTone={tone}
            onAddTask={addTask}
            onRemoveTask={removeTask}
            onRenameTask={renameTask}
            resourceTotals={cost.resourceTotals}
            resourceCosts={cost.resourceCosts}
            labourTotal={cost.labourTotal}
            excludedLabour={cost.excludedLabour}
            labourOpen={labourOpen}
            toggleLabour={() => setLabourOpen((o) => !o)}
          />

          <AdditionalItems
            item={item}
            rates={rates}
            onAdd={() => addAdditional()}
            onRemove={removeAdditional}
            onChange={changeAdditional}
            onFill={fillAdditional}
            entryTone={tone}
            total={cost.additionalTotal}
          />
        </div>
      )}

      {viewerMarkup && (
        <MarkupLightbox
          markup={viewerMarkup}
          onClose={() => setViewerId(null)}
          onRotate={() => rotateMarkup(viewerMarkup.id)}
        />
      )}
    </div>

    {/* Folded, the panel stretches to the row's exact height so the two line
        up; expanded, it must NOT grow with the opened card — it stays at its
        own natural height beside the row's header. */}
    {/* The row's rates (Boma for Grady, 6 Dec 2026): with `sellBasis` the panel leads with the element's SELL — its total,
        then the sell rate per measure entered in Project Geometry — and keeps the cost rate small underneath. Without
        it the panel is the cost benchmark it was. */}
    {sellRates ? (sellRates.sell > 0 ? (
      <div
        data-band="labour"
        data-testid="element-rates"
        className={`hidden md:flex w-64 flex-none rounded-xl border border-amber-900 bg-amber-900 shadow-sm flex-col justify-center gap-1 px-3 py-2 ${cardOpen ? "self-start" : "self-stretch"}`}
        title="Sell rates: this element's SELL price (its cost with the project's overheads and contingency, at its own margins — the figure in the Margin Register) divided by each measure beside it. The No., lm and m² are the measurements entered in the Project Geometry table (auto-filled from the Estimates takeoff, editable there); the m³ is this element's own poured concrete. The small line under each is the same rate at direct cost."
      >
        <div className="font-mono tabular-nums whitespace-nowrap leading-4 text-[11px] text-amber-200" data-testid="element-sell">
          <span className="font-sans uppercase tracking-wide text-[9px] text-amber-300">Sell </span>
          <span className="font-bold text-orange-300">{money2(sellRates.sell)}</span>
          <span className="text-[10px] text-amber-300"> ex GST · {Math.round(sellRates.margin * 1000) / 10}%</span>
        </div>
        {/* geometry on the left, the rates on the right — two columns, so a measurement is never read as part of a price */}
        {sellRates.rates.length > 0 && (
          <table className="w-full border-t border-amber-800/70 mt-0.5" data-testid="element-rate-table">
            <thead>
              <tr className="font-sans uppercase tracking-wide text-[9px] text-amber-300">
                <th className="text-left font-medium pt-1 pr-2">Geometry</th>
                <th className="text-right font-medium pt-1">Sell rate</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums whitespace-nowrap">
              {sellRates.rates.map((u) => (
                <tr key={u.unit} className="align-top border-t border-amber-800/40" data-testid="element-rate-row" data-unit={u.unit}>
                  <td className="py-0.5 pr-2 text-left" data-testid="element-geometry">
                    <span className="text-[13px] font-semibold text-amber-100">{u.qty.toLocaleString("en-AU")}</span>
                    <span className="text-[11px] text-amber-200"> {u.unit}</span>
                  </td>
                  <td className="py-0.5 text-right leading-4">
                    <div data-testid="element-sell-rate" data-unit={u.unit}>
                      <span className="text-[14px] font-bold text-orange-300">{money2(u.sellRate)}</span>
                      <span className="text-[11px] font-semibold text-amber-200"> /{u.unit}</span>
                    </div>
                    <div className="text-[10px] text-amber-300 opacity-80" data-testid="element-cost-rate">cost {money2(u.costRate)} /{u.unit}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {sellRates.rates.length === 0 && (
          <div className="text-[10px] leading-snug text-amber-300 whitespace-normal" data-testid="element-no-measure">No measure yet — enter its No., lm or m² in Project Geometry for a sell rate.</div>
        )}
      </div>
    ) : (
      /* nothing priced yet: the panel's place is kept, so every card is the same width and the bands line up */
      <div className={`hidden md:flex w-64 flex-none rounded-xl border border-dashed border-neutral-300 items-center justify-center px-3 py-2 text-[11px] text-neutral-400 ${cardOpen ? "self-start" : "self-stretch"}`} data-testid="element-rates-empty">Not priced yet</div>
    )) : unitRates.length > 0 && (
      <div
        data-band="labour"
        className={`hidden md:flex w-56 flex-none rounded-xl border border-amber-900 bg-amber-900 shadow-sm flex-col justify-center gap-1 px-3 py-2 ${cardOpen ? "self-start" : "self-stretch"}`}
        title="Benchmark unit rates: this element's WHOLE cost (concrete + reinforcement + formwork + labour/plant + custom items) divided by each measure beside it. Lengths and areas come from the Project Geometry table below (auto-filled from the Estimates takeoff, editable there); the m³ is this element's own poured concrete."
      >
        {unitRates.map((u) => (
          <div key={u.unit} className="font-mono tabular-nums whitespace-nowrap leading-5">
            <span className="text-[15px] font-bold text-orange-300">{money2(u.rate)}</span>
            <span className="text-[11px] font-semibold text-amber-200"> /{u.unit}</span>
            <span className="text-[10px] text-amber-300"> · {u.qty.toLocaleString("en-AU")} {u.unit}</span>
          </div>
        ))}
      </div>
    )}
    </div>
  );
}

/**
 * Full-screen markup viewer. Images: scroll-wheel or button zoom, drag to
 * pan, double-click to reset, rotate persists onto the markup itself (via
 * onRotate) so the drawing stays rotated everywhere, always. PDFs render in
 * the browser's own viewer, which brings its own zoom controls.
 */
function MarkupLightbox({ markup, onClose, onRotate }) {
  const [scale, setScale] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const dragRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const clamp = (s) => Math.min(8, Math.max(0.2, s));
  const zoomBy = (f) => setScale((s) => clamp(s * f));
  const reset = () => { setScale(1); setPos({ x: 0, y: 0 }); };

  const onWheel = (e) => {
    e.preventDefault();
    zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15);
  };
  const onMouseDown = (e) => {
    e.preventDefault();
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: pos.x, oy: pos.y };
  };
  const onMouseMove = (e) => {
    if (!dragRef.current) return;
    const d = dragRef.current;
    setPos({ x: d.ox + (e.clientX - d.sx), y: d.oy + (e.clientY - d.sy) });
  };
  const endDrag = () => { dragRef.current = null; };

  return (
    <div className="fixed inset-0 z-50 bg-black/85 flex flex-col print:hidden">
      <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-white flex-none">
        <span className="text-sm font-medium truncate">{markup.name}</span>
        <div className="flex items-center gap-1.5 flex-none">
          {markup.type === "image" && (
            <>
              <LbBtn onClick={() => zoomBy(1 / 1.3)} title="Zoom out"><ZoomOut size={16} /></LbBtn>
              <span className="text-xs font-mono tabular-nums w-12 text-center">{Math.round(scale * 100)}%</span>
              <LbBtn onClick={() => zoomBy(1.3)} title="Zoom in"><ZoomIn size={16} /></LbBtn>
              <LbBtn onClick={reset} title="Fit / reset"><Maximize2 size={16} /></LbBtn>
              <LbBtn onClick={onRotate} title="Rotate 90° — saved permanently"><RotateCw size={16} /></LbBtn>
            </>
          )}
          <LbBtn onClick={onClose} title="Close (Esc)"><X size={16} /></LbBtn>
        </div>
      </div>
      {markup.type === "pdf" ? (
        <embed src={markupSrc(markup)} type="application/pdf" className="flex-1 w-full bg-neutral-800" />
      ) : (
        <div
          className="flex-1 overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing select-none"
          onWheel={onWheel}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={endDrag}
          onMouseLeave={endDrag}
          onDoubleClick={reset}
        >
          <img
            src={markupSrc(markup)}
            alt={markup.name}
            draggable={false}
            className="max-w-[90%] max-h-[85vh] object-contain"
            style={{ transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale}) rotate(${markup.rotation || 0}deg)` }}
          />
        </div>
      )}
      <div className="text-center text-[11px] text-neutral-400 py-1.5 flex-none">
        {markup.type === "image" ? "Scroll to zoom · drag to pan · double-click to reset · rotation saves with the quote" : "Use the PDF viewer's own zoom controls"}
      </div>
    </div>
  );
}

function LbBtn({ onClick, title, children }) {
  return (
    <button
      onClick={onClick}
      title={title}
      className="p-1.5 rounded-md bg-white/10 hover:bg-white/25 text-white transition-colors"
    >
      {children}
    </button>
  );
}
