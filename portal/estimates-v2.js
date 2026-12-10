/* Gradcon Estimates 2.0 — the workspace's pure logic (phase 2).
 *
 * The Estimates 2.0 workspace is a THIRD layout over the same takeoff, the
 * same calculators and the same DOM as the classic and blueprint layouts. It
 * is opt-in (portal preference `estUiV2`, off unless switched on), it is never
 * saved into a takeoff, and it measures nothing: every quantity it shows is
 * read from the register lines the calculators already produce.
 *
 * This file is PURE and DOM-free, like estimates-schema.js / -orders.js /
 * -scope.js / -basis.js: inlined into estimates-app.html by
 * scripts/assemble-portal.mjs AND run in plain Node by scripts/verify.mjs.
 * The screen half is portal/estimates-v2-ui.js; the skin is
 * portal/estimates-v2.css. Removing those three files and their three tags
 * removes the workspace — nothing else depends on them.
 *
 * What lives here:
 *   - the panel layout a browser remembers (widths, heights, what is open) and
 *     its limits — `v2NormalizeLayout`;
 *   - the navigator's grouping (by element type, level, zone, pour, review
 *     status) with each group's own subtotals — `v2GroupElements`;
 *   - the review progress the command bar shows — `v2ReviewProgress`;
 *   - the command palette's list and its ranking — `v2Commands`, `v2Rank`;
 *   - the order of the live results tiles — `v2StatTiles`.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else Object.assign(root, api);
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  /** The portal preference that switches the workspace on. Off unless true. */
  const V2_PREF = "estUiV2";
  /** Per-browser panel layout. Never part of a takeoff, never synced. */
  const V2_LAYOUT_KEY = "gradcon-est-v2-layout";
  const V2_LIMITS = {
    navW: [220, 520], inspW: [280, 620], dockH: [140, 560],
    /** The calculator is never squeezed under this, whatever the panels ask for (its section rail and a row of fields need it). */
    canvasMin: 640,
    /** The results dock never takes more than this share of the window. */
    dockShare: 0.6,
  };
  const V2_GROUP_BYS = [
    { key: "type", label: "Element type" },
    { key: "level", label: "Level" },
    { key: "zone", label: "Zone" },
    { key: "pour", label: "Pour" },
    { key: "status", label: "Review status" },
    { key: "none", label: "No grouping" },
  ];
  const V2_DOCK_TABS = [
    { key: "lines", label: "Lines" },
    { key: "warnings", label: "Warnings" },
    { key: "totals", label: "Totals" },
    { key: "review", label: "Review" },
  ];
  const V2_LAYOUT_DEFAULTS = {
    navW: 300, inspW: 360, dockH: 240,
    navOpen: true, inspOpen: true, dockOpen: false,
    groupBy: "type", dockTab: "lines", collapsed: {},
  };
  const V2_STATUS_ORDER = ["stale", "imported", "draft", "reviewed"];
  const V2_STATUS_LABEL = { stale: "Changed since review", imported: "Imported — verify", draft: "Draft", reviewed: "Reviewed" };

  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const str = (v) => (v == null ? "" : String(v)).trim();
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  /** "L2" before "L10", "Pour 3" before "Pour 12" — the order an estimator reads. */
  function v2NaturalCompare(a, b) {
    return str(a).localeCompare(str(b), undefined, { numeric: true, sensitivity: "base" });
  }

  /**
   * The layout a browser remembered, made safe to apply: unknown keys dropped,
   * every size inside its limits, and the two side panels never wider together
   * than the window allows the canvas its minimum. A stored value that cannot
   * be read is the defaults — the workspace always opens.
   */
  function v2NormalizeLayout(raw, viewport) {
    const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const out = {};
    const size = (k) => {
      const lim = V2_LIMITS[k];
      const v = Number(src[k]);
      return clamp(Number.isFinite(v) && v > 0 ? Math.round(v) : V2_LAYOUT_DEFAULTS[k], lim[0], lim[1]);
    };
    out.navW = size("navW"); out.inspW = size("inspW"); out.dockH = size("dockH");
    ["navOpen", "inspOpen", "dockOpen"].forEach((k) => { out[k] = typeof src[k] === "boolean" ? src[k] : V2_LAYOUT_DEFAULTS[k]; });
    out.groupBy = V2_GROUP_BYS.some((g) => g.key === src.groupBy) ? src.groupBy : V2_LAYOUT_DEFAULTS.groupBy;
    out.dockTab = V2_DOCK_TABS.some((t) => t.key === src.dockTab) ? src.dockTab : V2_LAYOUT_DEFAULTS.dockTab;
    out.collapsed = {};
    if (src.collapsed && typeof src.collapsed === "object" && !Array.isArray(src.collapsed)) {
      Object.keys(src.collapsed).slice(0, 200).forEach((k) => { if (src.collapsed[k] === true) out.collapsed[k] = true; });
    }
    const w = viewport && Number(viewport.width), h = viewport && Number(viewport.height);
    if (Number.isFinite(w) && w > 0) {
      // Both panels open and too wide for this window: take the excess off each in proportion.
      const room = Math.max(0, w - V2_LIMITS.canvasMin - 60);
      const want = (out.navOpen ? out.navW : 0) + (out.inspOpen ? out.inspW : 0);
      if (want > room && want > 0) {
        const k = room / want;
        if (out.navOpen) out.navW = Math.max(V2_LIMITS.navW[0], Math.floor(out.navW * k));
        if (out.inspOpen) out.inspW = Math.max(V2_LIMITS.inspW[0], Math.floor(out.inspW * k));
      }
    }
    if (Number.isFinite(h) && h > 0) out.dockH = clamp(out.dockH, V2_LIMITS.dockH[0], Math.max(V2_LIMITS.dockH[0], Math.floor(h * V2_LIMITS.dockShare)));
    return out;
  }

  /** One drag step: the new size for a panel, inside its limits. */
  function v2Resize(layout, key, value, viewport) {
    const next = Object.assign({}, layout, { [key]: Math.round(num(value)) });
    return v2NormalizeLayout(next, viewport);
  }

  /**
   * The navigator's groups. `rows` are the elements as the page reads them:
   *   {id, label, type, typeGroup, level, zone, pour, status, conc, reoKg, form, warnings}
   * Every figure is the element's own (already computed); a group's subtotal
   * is their plain sum. The elements keep the takeoff's own order inside a
   * group, and nothing is dropped: an element with no tag sits under
   * "(no level)" and so on, last.
   */
  function v2GroupElements(rows, by) {
    const list = Array.isArray(rows) ? rows.filter((r) => r && r.id) : [];
    const mode = V2_GROUP_BYS.some((g) => g.key === by) ? by : "type";
    const make = (key, label) => ({ key, label, ids: [], count: 0, conc: 0, reoKg: 0, form: 0, warnings: 0, reviewed: 0 });
    const add = (g, r) => {
      g.ids.push(r.id); g.count++;
      g.conc += num(r.conc); g.reoKg += num(r.reoKg); g.form += num(r.form);
      g.warnings += num(r.warnings); if (r.status === "reviewed") g.reviewed++;
    };
    if (mode === "none") {
      const g = make("all", "All elements");
      list.forEach((r) => add(g, r));
      return list.length ? [g] : [];
    }
    const groups = new Map();
    const blank = mode === "type" ? "(other)" : "(no " + mode + ")";
    list.forEach((r) => {
      let label;
      if (mode === "type") label = str(r.typeGroup) || blank;
      else if (mode === "status") label = V2_STATUS_LABEL[r.status] || V2_STATUS_LABEL.draft;
      else label = str(r[mode]) || blank;
      const key = mode + ":" + label.toLowerCase();
      if (!groups.has(key)) groups.set(key, make(key, label));
      add(groups.get(key), r);
    });
    const out = Array.from(groups.values());
    if (mode === "status") {
      const rank = (g) => { const i = V2_STATUS_ORDER.findIndex((s) => V2_STATUS_LABEL[s] === g.label); return i < 0 ? 99 : i; };
      out.sort((a, b) => rank(a) - rank(b));
    } else if (mode !== "type") {
      // tags sort naturally; the untagged group closes the list
      out.sort((a, b) => (a.label === blank) - (b.label === blank) || v2NaturalCompare(a.label, b.label));
    }
    // by type: the order the takeoff first meets each group, which is the library's own
    return out;
  }

  /** What the command bar's review chip says. A stale review is not a review. */
  function v2ReviewProgress(rows) {
    const list = Array.isArray(rows) ? rows.filter((r) => r && r.id) : [];
    const count = (s) => list.filter((r) => r.status === s).length;
    const reviewed = count("reviewed"), total = list.length;
    return {
      total, reviewed, stale: count("stale"), imported: count("imported"),
      draft: total - reviewed - count("stale") - count("imported"),
      warnings: list.reduce((s, r) => s + num(r.warnings), 0),
      pct: total ? Math.round((reviewed / total) * 100) : 0,
      complete: total > 0 && reviewed === total,
    };
  }

  /**
   * Every command the palette offers, built from what the takeoff holds NOW.
   * ctx = {views:[{page,label}], elements:[{id,label,type}], addTypes:[{id,label}],
   *        canUndo, canRedo, layout, selectedId}
   * A command is {id, title, hint, group, keywords}. The screen runs a command
   * by its id; this list never does anything itself.
   */
  function v2Commands(ctx) {
    const c = ctx || {};
    const out = [];
    const push = (id, title, group, hint, keywords) => out.push({ id, title, group, hint: hint || "", keywords: keywords || "" });
    (c.views || []).forEach((v) => push("view:" + v.page, "Go to " + v.label, "Views", "", "open show page tab " + v.page));
    (c.elements || []).forEach((e) => push("el:" + e.id, e.label || e.id, "Elements", [e.id, e.type].filter(Boolean).join(" · "), "jump element " + e.id + " " + str(e.type)));
    (c.addTypes || []).forEach((t) => push("add:" + t.id, "Add " + t.label, "Add element", "", "new create " + t.id));
    push("save", "Save takeoff", "Takeoff", "", "store keep");
    if (c.canUndo) push("undo", "Undo", "Takeoff", "Ctrl Z", "back revert");
    if (c.canRedo) push("redo", "Redo", "Takeoff", "Ctrl Shift Z", "forward again");
    if (c.selectedId) {
      push("review:selected", "Mark the selected element reviewed", "Takeoff", c.selectedId, "tick done check");
      push("register:selected", "Show the selected element in the register", "Takeoff", c.selectedId, "lines quantities");
      push("duplicate:selected", "Duplicate the selected element", "Takeoff", c.selectedId, "copy clone");
    }
    push("scope", "Open the Scope finder", "Tools", "", "documents drawings emails checklist");
    push("basis", "Compile assumptions", "Tools", "", "exclusions measured push quotes");
    const lay = c.layout || {};
    push("panel:nav", (lay.navOpen === false ? "Show" : "Hide") + " the element navigator", "Panels", "Alt [", "left sidebar list");
    push("panel:insp", (lay.inspOpen === false ? "Show" : "Hide") + " the inspector", "Panels", "Alt ]", "right sidebar drawing totals");
    push("panel:dock", (lay.dockOpen ? "Close" : "Open") + " the results panel", "Panels", "Alt \\", "bottom lines warnings totals");
    V2_DOCK_TABS.forEach((t) => push("dock:" + t.key, "Results panel: " + t.label, "Panels", "", "bottom " + t.key));
    V2_GROUP_BYS.forEach((g) => push("group:" + g.key, "Group elements by " + g.label.toLowerCase(), "Navigator", "", "sort arrange " + g.key));
    push("focus", "Focus mode — the calculator alone", "Panels", "", "fullscreen full screen maximise hide panels");
    push("panels:reset", "Reset the panel sizes", "Panels", "", "default width height layout");
    push("layout:classic", "Switch to the classic layout", "Layout", "", "old stacked cards leave");
    push("layout:blueprint", "Switch to the blueprint layout", "Layout", "", "navigator inspector leave");
    return out;
  }

  /**
   * Rank commands against what was typed. Every typed word must be found (in
   * the title, the hint or the keywords); a match at the start of the title or
   * of a word scores above one buried inside. An empty query is the list as it
   * stands. Never more than `limit`.
   */
  function v2Rank(query, items, limit) {
    const list = Array.isArray(items) ? items : [];
    const max = limit > 0 ? limit : 12;
    const words = str(query).toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return list.slice(0, max);
    const scored = [];
    list.forEach((it, i) => {
      const title = str(it.title).toLowerCase();
      const hay = title + " \u0001 " + str(it.hint).toLowerCase() + " \u0001 " + str(it.keywords).toLowerCase() + " \u0001 " + str(it.group).toLowerCase();
      let score = 0;
      for (const w of words) {
        const at = title.indexOf(w);
        if (at === 0) score += 100;
        else if (at > 0 && /[\s\-\/(·:]/.test(title[at - 1])) score += 60;
        else if (at > 0) score += 30;
        else if (hay.indexOf(w) >= 0) score += 10;
        else return;
      }
      if (title === words.join(" ")) score += 200;
      scored.push({ it, score, i });
    });
    scored.sort((a, b) => b.score - a.score || a.i - b.i);
    return scored.slice(0, max).map((s) => s.it);
  }

  /**
   * The live results tiles, in a fixed order. `stats` are figures the PAGE
   * worked out with its own register functions — nothing is measured here; a
   * tile whose figure is nothing is left out, except the four every takeoff has.
   */
  function v2StatTiles(stats) {
    const s = stats || {};
    const tiles = [];
    const add = (key, label, value, unit, dp, always) => { if (always || num(value) > 0) tiles.push({ key, label, value: num(value), unit, dp }); };
    add("concrete", "Concrete", s.concrete, "m³", 2, true);
    add("steel", "Reinforcement", num(s.reoKg) / 1000, "t", 3, true);
    add("form", "Formwork", s.formM2, "m²", 2, true);
    add("formLm", "Edge formwork", s.formLm, "lm", 2);
    add("exc", "Excavation", s.exc, "m³", 2, true);
    add("spoil", "Spoil", s.spoil, "m³", 2);
    add("mesh", "Mesh", s.meshSheets, "sheets", 0);
    add("blind", "Blinding / base", s.blind, "m³", 2);
    add("vap", "Vapour barrier", s.vap, "m²", 2);
    return tiles;
  }

  return {
    V2_PREF, V2_LAYOUT_KEY, V2_LIMITS, V2_GROUP_BYS, V2_DOCK_TABS, V2_LAYOUT_DEFAULTS, V2_STATUS_LABEL,
    v2NaturalCompare, v2NormalizeLayout, v2Resize, v2GroupElements, v2ReviewProgress, v2Commands, v2Rank, v2StatTiles,
  };
});
