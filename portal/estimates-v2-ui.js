/* Gradcon Estimates 2.0 — the workspace on screen (phase 2).
 *
 * The screen half of portal/estimates-v2.js. It is a THIRD layout over the
 * blueprint layout's own machinery (one element mounted at a time, the
 * navigator, the inspector): the same DOM, the same calculators, the same
 * register. It adds a two-row command bar, a grouped navigator, resizable and
 * collapsible panels, a live results panel along the bottom, a command palette
 * and a quieter skin (portal/estimates-v2.css).
 *
 * Rules this file keeps:
 *   - OFF unless the portal preference `estUiV2` is true. With it off this
 *     script adds one header button and nothing else.
 *   - It MEASURES NOTHING. Every figure is read through the page's own
 *     functions (allLines, steelKg, formworkTotals, excavationSpoilTotals,
 *     blindingVapourTotals, summarizeReinforcement, summarizeByMaterial,
 *     bpTotalsOf, elementStatus) — the figures the register shows.
 *   - It SAVES NOTHING into a takeoff. Panel sizes and what is open live in
 *     this browser alone (localStorage `gradcon-est-v2-layout`); the only
 *     takeoff changes it can make are the ones the cards already make (a tag,
 *     a review mark, duplicate), through the same functions.
 *   - Switching it off puts the header back exactly as it was and returns to
 *     the layout the browser had before (classic or blueprint).
 *
 * The page calls in through `v2Hook(name, …)` — a no-op unless this workspace
 * is on, wrapped so a fault here can never stop a calculator.
 */
(function () {
  "use strict";
  if (typeof document === "undefined" || typeof v2NormalizeLayout !== "function") return;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => bpEsc(s);
  const MAC = /Mac|iPhone|iPad/.test((navigator && navigator.platform) || "");
  const V2 = { on: false, layout: null, hooks: {}, focus: false, els: {}, drawer: { nav: false, insp: false }, narrow: false };
  window.EST_V2 = V2;

  const ICON = {
    nav: '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor"/><rect x="2" y="3" width="4.2" height="10" rx="1.2" fill="currentColor"/></svg>',
    insp: '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor"/><rect x="9.8" y="3" width="4.2" height="10" rx="1.2" fill="currentColor"/></svg>',
    dock: '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor"/><rect x="2" y="9.2" width="12" height="3.8" rx="1.2" fill="currentColor"/></svg>',
    focus: '<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    search: '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M10.5 10.5L14 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  };

  /* ------------------------------ layout store ------------------------------ */
  const viewport = () => ({ width: window.innerWidth, height: window.innerHeight });
  function readLayout() {
    let raw = null;
    try { raw = JSON.parse(localStorage.getItem(V2_LAYOUT_KEY)); } catch (e) { raw = null; }
    return v2NormalizeLayout(raw, viewport());
  }
  function writeLayout() {
    try { localStorage.setItem(V2_LAYOUT_KEY, JSON.stringify(V2.layout)); } catch (e) { /* a full browser keeps the layout for this visit only */ }
  }
  function applyLayout() {
    if (!V2.on) return;
    const L = V2.layout, b = document.body;
    const navShown = V2.narrow ? false : L.navOpen, inspShown = V2.narrow ? false : L.inspOpen;
    b.style.setProperty("--v2-nav-w", (navShown ? L.navW : 0) + "px");
    b.style.setProperty("--v2-insp-w", (inspShown ? L.inspW : 0) + "px");
    b.style.setProperty("--v2-dock-h", (L.dockOpen ? L.dockH : 0) + "px");
    b.classList.toggle("v2-nav-off", !L.navOpen);
    b.classList.toggle("v2-insp-off", !L.inspOpen);
    b.classList.toggle("v2-dock-open", !!L.dockOpen);
    b.classList.toggle("v2-narrow", !!V2.narrow);
    b.classList.toggle("v2-drawer-nav", V2.narrow && V2.drawer.nav);
    b.classList.toggle("v2-drawer-insp", V2.narrow && V2.drawer.insp);
    const press = (el, on) => { if (el) el.setAttribute("aria-pressed", on ? "true" : "false"); };
    press(V2.els.togNav, V2.narrow ? V2.drawer.nav : L.navOpen);
    press(V2.els.togInsp, V2.narrow ? V2.drawer.insp : L.inspOpen);
    press(V2.els.togDock, L.dockOpen);
    press(V2.els.focusBtn, V2.focus);
    const hn = $("v2HNav"), hi = $("v2HInsp");
    if (hn) { hn.setAttribute("aria-valuenow", String(L.navW)); hn.dataset.open = L.navOpen ? "1" : "0"; }
    if (hi) { hi.setAttribute("aria-valuenow", String(L.inspW)); hi.dataset.open = L.inspOpen ? "1" : "0"; }
    const dt = $("v2DockToggle"); if (dt) { dt.textContent = L.dockOpen ? "▾" : "▴"; dt.title = L.dockOpen ? "Close the results panel (Alt \\)" : "Open the results panel (Alt \\)"; dt.setAttribute("aria-expanded", L.dockOpen ? "true" : "false"); }
    document.querySelectorAll("#v2Dock [data-dock-tab]").forEach((x) => x.classList.toggle("active", L.dockOpen && x.dataset.dockTab === L.dockTab));
    measureHead();
  }
  function setLayout(patch, keep) {
    V2.layout = v2NormalizeLayout(Object.assign({}, V2.layout, patch), viewport());
    applyLayout();
    if (keep !== false) writeLayout();
  }
  function measureHead() {
    const h = document.querySelector("header.app");
    if (h) document.body.style.setProperty("--app-head-h", Math.round(h.getBoundingClientRect().height) + "px");
    measureFab();
  }
  /** Inside the portal a floating button (Gradcon AI) sits over the bottom-right corner of this frame:
   *  the results strip keeps its tabs clear of it. Outside the portal there is nothing to clear. */
  function measureFab() {
    let pad = 0;
    try {
      const fr = window.frameElement, pd = fr && window.parent && window.parent !== window ? window.parent.document : null;
      const fab = pd && pd.getElementById("ai-chat-fab");
      if (fab && window.parent.getComputedStyle(fab).display !== "none") {
        const r = fab.getBoundingClientRect(), f = fr.getBoundingClientRect();
        if (r.width > 0 && r.bottom > f.bottom - 80 && r.left < f.right && r.right > f.left) pad = Math.max(0, Math.round(f.right - r.left + 10));
      }
    } catch (e) { pad = 0; }
    document.body.style.setProperty("--v2-dock-pad", pad + "px");
  }
  function togglePanel(which) {
    if (which === "dock") { setLayout({ dockOpen: !V2.layout.dockOpen }); renderDockBody(); return; }
    if (V2.narrow) { V2.drawer[which] = !V2.drawer[which]; if (V2.drawer[which]) V2.drawer[which === "nav" ? "insp" : "nav"] = false; applyLayout(); return; }
    if (which === "nav") setLayout({ navOpen: !V2.layout.navOpen });
    else if (which === "insp") setLayout({ inspOpen: !V2.layout.inspOpen });
  }
  function openDock(tab) {
    setLayout({ dockOpen: true, dockTab: tab || V2.layout.dockTab });
    renderDockBody();
  }
  function resetLayout() {
    V2.layout = v2NormalizeLayout(Object.assign({}, V2_LAYOUT_DEFAULTS, { groupBy: V2.layout.groupBy, collapsed: V2.layout.collapsed }), viewport());
    applyLayout(); writeLayout(); renderDockBody();
  }

  /* ------------------------------ what the takeoff holds ------------------------------ */
  function elementRows() {
    return INSTANCES.map((i) => {
      const def = LIB_INDEX[i.typeKey] || {}; const t = bpTotalsOf(i);
      return { id: i.id, label: i.label, type: def.label || "", typeGroup: def.groupName || "", level: tagOf(i, "level"), zone: tagOf(i, "zone"), pour: tagOf(i, "pour"),
        status: elementStatus(i).state, conc: t.conc, reoKg: t.reoKg, form: t.form, warnings: t.warnings.length };
    });
  }
  /** The project's figures, through the register's own functions (the tiles the register shows). */
  function projectStats() {
    const lines = allLines();
    const ft = formworkTotals(lines), es = excavationSpoilTotals(lines), bv = blindingVapourTotals(lines);
    const mesh = (summarizeReinforcement(lines) || {}).mesh || {};
    return {
      concrete: lines.filter((l) => l.materialGroup === "Concrete").reduce((s, l) => s + num(l.finalQty), 0),
      reoKg: steelKg(lines), formM2: ft.m2, formLm: ft.lm, exc: es.exc, spoil: es.spoil, blind: bv.blind, vap: bv.vap,
      meshSheets: Object.keys(mesh).reduce((s, k) => s + num(mesh[k].sheets), 0), lines: lines.length,
    };
  }
  function selected() { return INSTANCES.find((i) => i.id === BP_SELECTED_ID) || null; }
  function activePage() { const b = document.querySelector("header.app nav.tabs button.active"); return (b && b.dataset.page) || "setup"; }
  function clickTab(page) { const b = document.querySelector('header.app nav.tabs button[data-page="' + page + '"]'); if (b) b.click(); }
  function goElement(id, section) {
    if (!INSTANCES.some((i) => i.id === id)) return;
    clickTab("workspace");
    bpSelect(id, true);
    if (section) { const card = document.querySelector("#cardsHost .card"); if (card) bpGoSection(card, section); }
    closeDrawers();
  }
  function cardTabs() { const card = document.querySelector("#cardsHost .card"); return card ? Array.from(card.querySelectorAll(".card-tabs button")).map((b) => b.dataset.tab) : []; }

  /* ------------------------------ the command bar ------------------------------ */
  function el(tag, cls, html) { const n = document.createElement(tag); if (cls) n.className = cls; if (html != null) n.innerHTML = html; return n; }
  function buildBar() {
    const header = document.querySelector("header.app"); if (!header) return;
    const zone = header.querySelector(".save-zone"), tabs = header.querySelector("nav.tabs"), title = header.querySelector(".title");
    V2.barOrig = { zoneKids: Array.from(zone.children) };
    const row1 = el("div", "v2-bar1"), row2 = el("div", "v2-bar2");
    row1.dataset.testid = "v2-bar"; row2.dataset.testid = "v2-toolbar";
    const E = V2.els;

    E.job = el("span", "v2-job"); E.job.dataset.testid = "v2-job";
    E.cmd = el("button", "v2-cmd", ICON.search + '<span class="txt">Search elements or run a command…</span><kbd>' + (MAC ? "⌘K" : "Ctrl K") + "</kbd>");
    E.cmd.type = "button"; E.cmd.id = "v2Cmd"; E.cmd.dataset.testid = "v2-command"; E.cmd.title = "Find an element, go to a view or run a command";
    E.cmd.addEventListener("click", () => openPalette());
    E.review = el("button", "v2-review"); E.review.type = "button"; E.review.id = "v2Review"; E.review.dataset.testid = "v2-review";
    E.review.addEventListener("click", () => openDock("review"));
    E.publish = el("button", "btn small v2-publish", "Publish ▸"); E.publish.type = "button"; E.publish.id = "v2Publish"; E.publish.dataset.testid = "v2-publish";
    E.publish.title = "Go to Publish & Export — the review acknowledgement and the publish to Quotes";
    E.publish.addEventListener("click", () => clickTab("export"));

    row1.appendChild(title);
    const pick = zone.querySelector(".proj-picker"); if (pick) row1.appendChild(pick);
    row1.appendChild(E.job);
    row1.appendChild(E.cmd);
    const status = $("saveStatus"); if (status) row1.appendChild(status);
    row1.appendChild(E.review);
    const save = $("saveBtn"); if (save) row1.appendChild(save);
    row1.appendChild(E.publish);

    E.soon = el("span", "v2-soon", "Drawings <i>phase 3</i>"); E.soon.dataset.testid = "v2-soon";
    E.soon.title = "Drawing takeoff — uploading a drawing, calibrating its scale and measuring on it — is phase 3 of Estimates 2.0 and is not built yet.";
    tabs.appendChild(E.soon);
    row2.appendChild(tabs);
    row2.appendChild(el("span", "v2-sep"));
    ["undoBtn", "redoBtn"].forEach((id) => { const b = $(id); if (b) row2.appendChild(b); });
    row2.appendChild(el("span", "v2-sep"));
    ["scopeBtn", "basisBtn", "helpBtn"].forEach((id) => { const b = $(id); if (b) row2.appendChild(b); });
    row2.appendChild(el("span", "v2-grow"));
    const tog = (key, icon, label, keys) => {
      const b = el("button", "v2-icon", icon); b.type = "button"; b.dataset.testid = "v2-toggle-" + key; b.title = label + (keys ? " (" + keys + ")" : ""); b.setAttribute("aria-label", label);
      b.addEventListener("click", () => togglePanel(key)); return b;
    };
    E.togNav = tog("nav", ICON.nav, "Element navigator", "Alt [");
    E.togDock = tog("dock", ICON.dock, "Results panel", "Alt \\");
    E.togInsp = tog("insp", ICON.insp, "Inspector", "Alt ]");
    E.focusBtn = el("button", "v2-icon", ICON.focus); E.focusBtn.type = "button"; E.focusBtn.dataset.testid = "v2-focus"; E.focusBtn.title = "Focus mode — the calculator alone, full screen where the browser allows it (Esc to leave)"; E.focusBtn.setAttribute("aria-label", "Focus mode");
    E.focusBtn.addEventListener("click", () => setFocus(!V2.focus));
    E.layoutBtn = el("button", "btn small v2-layout", "Layout ▾"); E.layoutBtn.type = "button"; E.layoutBtn.dataset.testid = "v2-layout"; E.layoutBtn.title = "Switch between the classic layout, the blueprint layout and Estimates 2.0 — the takeoff is the same in all three";
    E.layoutBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleLayoutMenu(); });
    E.layoutMenu = el("div", "v2-menu"); E.layoutMenu.dataset.testid = "v2-layout-menu"; E.layoutMenu.hidden = true;
    const wrap = el("span", "v2-menu-wrap"); wrap.appendChild(E.layoutBtn); wrap.appendChild(E.layoutMenu);
    [E.togNav, E.togDock, E.togInsp, el("span", "v2-sep"), E.focusBtn, wrap].forEach((n) => row2.appendChild(n));

    header.appendChild(row1); header.appendChild(row2);
    E.row1 = row1; E.row2 = row2;
  }
  function restoreBar() {
    const header = document.querySelector("header.app"); if (!header || !V2.barOrig) return;
    const zone = header.querySelector(".save-zone"), E = V2.els;
    const tabs = (E.row2 && E.row2.querySelector("nav.tabs")) || header.querySelector("nav.tabs");
    const title = (E.row1 && E.row1.querySelector(".title")) || header.querySelector(".title");
    if (E.soon) E.soon.remove();
    if (title) header.insertBefore(title, header.firstChild);
    if (tabs) header.insertBefore(tabs, zone);
    V2.barOrig.zoneKids.forEach((k) => zone.appendChild(k));
    if (E.row1) E.row1.remove();
    if (E.row2) E.row2.remove();
    V2.els = {}; V2.barOrig = null;
  }
  function toggleLayoutMenu(force) {
    const m = V2.els.layoutMenu; if (!m) return;
    const open = force === undefined ? m.hidden : !!force;
    if (open) {
      m.innerHTML = [["classic", "Classic", "Every element card stacked"], ["blueprint", "Blueprint", "Navigator, one element, inspector"], ["v2", "Estimates 2.0", "This workspace (preview)"]]
        .map((o) => '<button type="button" data-layout="' + o[0] + '" data-testid="v2-layout-' + o[0] + '" class="' + (o[0] === "v2" ? "cur" : "") + '"><b>' + o[1] + "</b><span>" + o[2] + "</span></button>").join("") +
        '<div class="v2-menu-note">Only the layout changes. The takeoff, its quantities and its saved copies are the same in all three.</div>';
      m.querySelectorAll("[data-layout]").forEach((b) => b.addEventListener("click", () => { toggleLayoutMenu(false); V2.setLayout(b.dataset.layout); }));
    }
    m.hidden = !open;
  }

  /* ------------------------------ the results dock ------------------------------ */
  function buildDock() {
    if ($("v2Dock")) return;
    const d = el("section"); d.id = "v2Dock"; d.dataset.testid = "v2-dock"; d.setAttribute("aria-label", "Live results");
    d.innerHTML =
      '<div class="v2-grip" id="v2DockGrip" data-testid="v2-dock-grip" role="separator" aria-orientation="horizontal" tabindex="0" title="Drag to resize the results panel — double-click to reset"></div>' +
      '<div class="v2-dock-bar"><div class="v2-tiles" id="v2Tiles" data-testid="v2-tiles"></div>' +
      '<div class="v2-dock-tabs" role="tablist">' + V2_DOCK_TABS.map((t) => '<button type="button" role="tab" data-dock-tab="' + t.key + '" data-testid="v2-dock-tab-' + t.key + '">' + t.label + "</button>").join("") + "</div>" +
      '<button type="button" class="v2-icon" id="v2DockToggle" data-testid="v2-dock-toggle" aria-label="Results panel">▴</button></div>' +
      '<div class="v2-dock-body" id="v2DockBody" data-testid="v2-dock-body"></div>';
    document.body.appendChild(d);
    d.querySelectorAll("[data-dock-tab]").forEach((b) => b.addEventListener("click", () => {
      if (V2.layout.dockOpen && V2.layout.dockTab === b.dataset.dockTab) { setLayout({ dockOpen: false }); return; }
      openDock(b.dataset.dockTab);
    }));
    $("v2DockToggle").addEventListener("click", () => togglePanel("dock"));
    $("v2Tiles").addEventListener("click", (e) => { const t = e.target.closest("[data-open-tab]"); if (t) openDock(t.dataset.openTab); });
    dragHandle($("v2DockGrip"), "dockH", (e) => window.innerHeight - e.clientY - 44, () => { if (!V2.layout.dockOpen) setLayout({ dockOpen: true }, false); });
    $("v2DockBody").addEventListener("click", onDockClick);
  }
  function renderTiles() {
    const host = $("v2Tiles"); if (!host) return;
    const st = projectStats(), rows = elementRows(), prog = v2ReviewProgress(rows);
    const tiles = v2StatTiles(st).map((t) => '<div class="v2-tile" data-tile="' + t.key + '" title="' + esc(t.label) + '"><b>' + fmt(t.value, t.dp) + "</b><span>" + esc(t.unit) + "</span><i>" + esc(t.label) + "</i></div>").join("");
    host.innerHTML = tiles +
      '<div class="v2-tile count" data-tile="elements" title="Elements on this takeoff"><b>' + rows.length + "</b><span>el</span><i>Elements</i></div>" +
      '<div class="v2-tile count" data-tile="lines" data-open-tab="totals" title="Quantity lines in the register — open the totals by material"><b>' + st.lines + "</b><span>ln</span><i>Lines</i></div>" +
      '<div class="v2-tile count ' + (prog.warnings ? "warn" : "") + '" data-tile="warnings" data-open-tab="warnings" title="Unresolved warnings — open the list"><b>' + prog.warnings + "</b><span>⚠</span><i>Warnings</i></div>";
    host.dataset.concrete = String(Math.round(st.concrete * 1000) / 1000);
    host.dataset.reoKg = String(Math.round(st.reoKg * 10) / 10);
    const rv = V2.els.review;
    if (rv) {
      rv.innerHTML = '<span class="v2-review-txt">Reviewed <b>' + prog.reviewed + "/" + prog.total + '</b></span><span class="v2-review-bar"><i style="width:' + prog.pct + '%"></i></span>';
      rv.dataset.complete = prog.complete ? "1" : "0"; rv.dataset.reviewed = String(prog.reviewed); rv.dataset.total = String(prog.total);
      rv.title = prog.total ? prog.reviewed + " of " + prog.total + " elements reviewed" + (prog.stale ? " · " + prog.stale + " changed since review" : "") + (prog.imported ? " · " + prog.imported + " imported, to verify" : "") + " — open the review list" : "No elements yet";
    }
    const job = V2.els.job;
    if (job) { const bits = [PROJECT.jobNumber, PROJECT.revision].map((s) => String(s || "").trim()).filter(Boolean); job.textContent = bits.join(" · "); job.style.display = bits.length ? "" : "none"; }
  }
  function renderDockBody() {
    const host = $("v2DockBody"); if (!host || !V2.on) return;
    if (!V2.layout.dockOpen) { host.innerHTML = ""; return; }
    const keep = host.scrollTop, tab = V2.layout.dockTab;
    host.dataset.tab = tab;
    if (tab === "lines") host.innerHTML = dockLines();
    else if (tab === "warnings") host.innerHTML = dockWarnings();
    else if (tab === "totals") host.innerHTML = dockTotals();
    else host.innerHTML = dockReview();
    host.scrollTop = keep;
  }
  function dockLines() {
    const inst = selected();
    if (!inst) return '<p class="v2-empty">Select an element in the navigator to see its quantity lines here, live as you type.</p>';
    const lines = (inst.results || {}).lines || [];
    if (!lines.length) return '<p class="v2-empty"><b>' + esc(inst.label) + "</b> has no quantity lines yet — enter its geometry.</p>";
    const avail = cardTabs();
    return '<div class="v2-dock-head"><b>' + esc(inst.label) + '</b><span class="v2-mono">' + esc(inst.id) + "</span><span>" + lines.length + " line" + (lines.length === 1 ? "" : "s") + ' — click a line to open the section that owns it</span></div>' +
      '<table class="v2-table" data-testid="v2-lines"><thead><tr><th>Group</th><th>Material</th><th>Description</th><th class="r">Net</th><th class="r">Final</th><th>Unit</th><th class="r">kg</th><th>How it was worked out</th></tr></thead><tbody>' +
      lines.map((l, i) => '<tr data-line="' + i + '" data-go="' + esc(avail.length ? lineSection(l, avail) : "geom") + '"><td><span class="v2-grp-pill">' + esc(l.materialGroup || "") + "</span></td><td>" + esc(l.material || "") + "</td><td>" + esc(l.spec || "") +
        (l.manualOverride ? ' <span class="manual-badge">✎ manual</span>' : "") + '</td><td class="r v2-mono">' + fmt(l.qty, 2) + '</td><td class="r v2-mono"><b>' + fmt(l.finalQty, 2) + "</b></td><td>" + esc(l.unit || "") + '</td><td class="r v2-mono">' + (num(l.weightKg) ? fmt(l.weightKg, 1) : "") +
        '</td><td class="v2-formula">' + esc(l.formula || "") + (l.waste ? " · waste " + esc(l.waste) + "%" : "") + (l.lap ? " · lap " + esc(l.lap) + "%" : "") + "</td></tr>").join("") + "</tbody></table>";
  }
  function dockWarnings() {
    const rows = [];
    INSTANCES.forEach((inst) => { ((inst.results || {}).warnings || []).filter((w) => w.level !== "verify").forEach((w) => rows.push({ inst, w })); });
    if (!rows.length) return '<p class="v2-empty">No unresolved warnings on this takeoff.</p>';
    return '<div class="v2-dock-head"><b>' + rows.length + " unresolved warning" + (rows.length === 1 ? "" : "s") + '</b><span>completeness and estimating sanity checks — click one to open the section that owns it</span></div>' +
      '<table class="v2-table" data-testid="v2-warnings"><thead><tr><th>Element</th><th>Kind</th><th>Warning</th></tr></thead><tbody>' +
      rows.map((r) => '<tr data-el="' + esc(r.inst.id) + '" data-go="' + esc(r.w.section || "geom") + '"><td><span class="v2-mono">' + esc(r.inst.id) + "</span> " + esc(r.inst.label) + "</td><td>" + (r.w.level === "completeness" ? "○ Input" : "⚠ Sanity") + "</td><td>" + esc(r.w.text) + "</td></tr>").join("") + "</tbody></table>";
  }
  function dockTotals() {
    const groups = summarizeByMaterial(allLines());
    if (!groups.length) return '<p class="v2-empty">Nothing measured yet.</p>';
    return '<div class="v2-dock-head"><b>Totals by material</b><span>the whole takeoff, as the Quantity Register totals it — net as measured, final with waste and laps</span></div>' +
      '<table class="v2-table" data-testid="v2-totals"><thead><tr><th>Group</th><th>Material</th><th class="r">Net</th><th class="r">Final</th><th>Unit</th><th class="r">kg</th><th class="r">Elements</th></tr></thead><tbody>' +
      groups.map((g) => g.rows.map((r) => '<tr><td><span class="v2-grp-pill">' + esc(g.group) + "</span></td><td>" + esc(r.material) + (r.sheets ? ' <span class="v2-dim">' + r.sheets + " sheets</span>" : "") + '</td><td class="r v2-mono">' + fmt(r.qty, 2) + '</td><td class="r v2-mono"><b>' + fmt(r.finalQty, 2) +
        "</b></td><td>" + esc(r.unit) + '</td><td class="r v2-mono">' + (r.kg ? fmt(r.kg, 1) : "") + '</td><td class="r">' + r.elements.size + "</td></tr>").join("")).join("") + "</tbody></table>";
  }
  function dockReview() {
    const rows = elementRows(), prog = v2ReviewProgress(rows);
    if (!rows.length) return '<p class="v2-empty">No elements yet.</p>';
    const blockers = publishBlockers();
    const open = rows.filter((r) => r.status !== "reviewed");
    return '<div class="v2-dock-head"><b>' + prog.reviewed + " of " + prog.total + " elements reviewed</b><span>" + (prog.complete ? "every element is reviewed and unchanged since" : open.length + " still to review") +
      '</span><button type="button" class="btn small" data-act="publish">Go to Publish &amp; Export ▸</button></div>' +
      (blockers.length ? '<div class="v2-blockers" data-testid="v2-blockers"><b>Before a publish:</b><ul>' + blockers.map((b) => "<li>" + esc(b.text) + "</li>").join("") + "</ul></div>" : "") +
      '<table class="v2-table" data-testid="v2-review-list"><thead><tr><th>Element</th><th>Type</th><th>Status</th><th class="r">Warnings</th><th></th></tr></thead><tbody>' +
      rows.slice().sort((a, b) => (a.status === "reviewed") - (b.status === "reviewed")).map((r) => '<tr data-el="' + esc(r.id) + '"><td><span class="v2-mono">' + esc(r.id) + "</span> " + esc(r.label) + "</td><td>" + esc(r.type) +
        '</td><td><span class="v2-chip st-' + r.status + '">' + esc(V2_STATUS_LABEL[r.status] || r.status) + '</span></td><td class="r">' + (r.warnings || "") + '</td><td class="r">' +
        (r.status === "reviewed" ? "" : '<button type="button" class="btn small" data-act="review" data-id="' + esc(r.id) + '">✓ Mark reviewed</button>') + "</td></tr>").join("") + "</tbody></table>";
  }
  function onDockClick(e) {
    const act = e.target.closest("[data-act]");
    if (act) {
      e.stopPropagation();
      if (act.dataset.act === "publish") clickTab("export");
      else if (act.dataset.act === "review") reviewElement(act.dataset.id, true);
      return;
    }
    const tr = e.target.closest("tr[data-go], tr[data-el]"); if (!tr) return;
    const id = tr.dataset.el || BP_SELECTED_ID;
    if (id) goElement(id, tr.dataset.go || null);
  }

  /* ------------------------------ review / tags (the cards' own functions) ------------------------------ */
  function reviewElement(id, on) {
    const inst = INSTANCES.find((i) => i.id === id); if (!inst) return false;
    if (on) {
      if (assemblyUndecided(inst).length) { notifyStatus(inst.id + " has undecided assembly items — decide them on its Assembly tab first"); return false; }
      markReviewed(inst);
    } else clearReview(inst);
    UNDO_CTX = null;
    computeAllAndRefresh();
    renderWorkspace();
    return true;
  }

  /* ------------------------------ navigator: groups, status, subtotals ------------------------------ */
  function groupSub(g) { return fmt(g.conc, 1) + " m³ · " + fmt(g.reoKg, 0) + " kg"; }
  function decorateNav() {
    const nav = $("bpNav"); if (!nav) return;
    nav.dataset.testid = "v2-nav";
    const host = nav.querySelector(".bp-rows"); if (!host) return;
    const tools = nav.querySelector(".bp-nav-tools");
    if (tools && !nav.querySelector(".v2-nav-by")) {
      const by = el("div", "v2-nav-by",
        '<label>Group by <select id="v2GroupBy" data-testid="v2-group-by">' + V2_GROUP_BYS.map((g) => '<option value="' + g.key + '"' + (g.key === V2.layout.groupBy ? " selected" : "") + ">" + g.label + "</option>").join("") + "</select></label>" +
        '<button type="button" class="v2-link" data-fold="1" title="Fold every group">Fold all</button><button type="button" class="v2-link" data-fold="0" title="Unfold every group">Unfold</button>');
      tools.parentNode.insertBefore(by, tools.nextSibling);
      by.querySelector("#v2GroupBy").addEventListener("change", (e) => setGroupBy(e.target.value));
      by.querySelectorAll("[data-fold]").forEach((b) => b.addEventListener("click", () => {
        const fold = b.dataset.fold === "1", c = {};
        host.querySelectorAll(".v2-grp").forEach((g) => { if (fold) c[g.dataset.key] = true; g.setAttribute("aria-expanded", fold ? "false" : "true"); });
        host.querySelectorAll(".v2-grp-body").forEach((x) => { x.hidden = fold; });
        setLayout({ collapsed: c });
      }));
    }
    if (!INSTANCES.length && typeof awaitingCloudLoad !== "undefined" && awaitingCloudLoad) {
      host.innerHTML = '<div class="v2-skel" data-testid="v2-skeleton" aria-busy="true" aria-label="Loading the takeoff">' + "<i></i>".repeat(5) + "</div>";
      return;
    }
    const rowEls = Array.from(host.querySelectorAll(".bp-row"));
    if (!rowEls.length) return;
    const all = elementRows(), byId = {}; all.forEach((r) => { byId[r.id] = r; });
    const rowById = {};
    rowEls.forEach((r) => {
      rowById[r.dataset.id] = r;
      const d = byId[r.dataset.id]; if (!d) return;
      r.dataset.status = d.status;
      if (!r.querySelector(".v2-dot")) { const dot = el("span", "v2-dot"); const idEl = r.querySelector(".bp-id"); if (idEl) r.insertBefore(dot, idEl); }
      const dot = r.querySelector(".v2-dot"); if (dot) dot.title = V2_STATUS_LABEL[d.status] || d.status;
    });
    const shown = all.filter((r) => rowById[r.id]);
    const groups = v2GroupElements(shown, V2.layout.groupBy);
    if (V2.layout.groupBy === "none" || !groups.length) return;
    const frag = document.createDocumentFragment();
    groups.forEach((g) => {
      const holdsSelected = g.ids.indexOf(BP_SELECTED_ID) >= 0;
      const folded = !!V2.layout.collapsed[g.key] && !holdsSelected;
      const head = el("button", "v2-grp"); head.type = "button"; head.dataset.key = g.key; head.dataset.testid = "v2-group"; head.setAttribute("aria-expanded", folded ? "false" : "true");
      head.innerHTML = '<span class="v2-chev">▾</span><span class="v2-grp-name">' + esc(g.label) + '</span><span class="v2-grp-n">' + g.count + '</span><span class="v2-grp-sub">' + groupSub(g) + "</span>" +
        (g.warnings ? '<span class="v2-grp-warn" title="' + g.warnings + ' unresolved warnings">⚠ ' + g.warnings + "</span>" : "") +
        '<span class="v2-grp-rev" title="' + g.reviewed + " of " + g.count + ' reviewed">' + g.reviewed + "/" + g.count + " ✓</span>";
      const body = el("div", "v2-grp-body"); body.dataset.key = g.key; body.hidden = folded;
      g.ids.forEach((id) => body.appendChild(rowById[id]));
      head.addEventListener("click", () => {
        const now = !body.hidden; body.hidden = now; head.setAttribute("aria-expanded", now ? "false" : "true");
        const c = Object.assign({}, V2.layout.collapsed); if (now) c[g.key] = true; else delete c[g.key];
        setLayout({ collapsed: c });
      });
      frag.appendChild(head); frag.appendChild(body);
    });
    host.replaceChildren(frag);
  }
  function refreshNavFigures() {
    const nav = $("bpNav"); if (!nav) return;
    const all = elementRows(), byId = {}; all.forEach((r) => { byId[r.id] = r; });
    const shownIds = Array.from(nav.querySelectorAll(".bp-row")).map((r) => r.dataset.id);
    nav.querySelectorAll(".bp-row").forEach((r) => { const d = byId[r.dataset.id]; if (d) { r.dataset.status = d.status; const dot = r.querySelector(".v2-dot"); if (dot) dot.title = V2_STATUS_LABEL[d.status] || d.status; } });
    const groups = v2GroupElements(all.filter((r) => shownIds.indexOf(r.id) >= 0), V2.layout.groupBy);
    groups.forEach((g) => {
      const head = Array.from(nav.querySelectorAll(".v2-grp")).find((h) => h.dataset.key === g.key); if (!head) return;
      const sub = head.querySelector(".v2-grp-sub"); if (sub) sub.textContent = groupSub(g);
      const rev = head.querySelector(".v2-grp-rev"); if (rev) rev.textContent = g.reviewed + "/" + g.count + " ✓";
    });
  }
  function setGroupBy(key) { setLayout({ groupBy: key }); renderWorkspace(); }

  /* ------------------------------ inspector: status, quick actions, tags ------------------------------ */
  function decorateInspector(inst) {
    const insp = $("bpInspector"); if (!insp || !inst) return;
    insp.dataset.testid = "v2-inspector";
    if (insp.querySelector(".v2-insp-bar")) return;
    const st = elementStatus(inst);
    const tagVals = (k) => Array.from(new Set(INSTANCES.map((i) => tagOf(i, k)).filter(Boolean))).sort(v2NaturalCompare);
    const bar = el("div", "v2-insp-bar");
    bar.dataset.testid = "v2-insp-bar";
    bar.innerHTML = '<span class="v2-chip st-' + st.state + '" data-testid="v2-insp-status" title="' + esc(st.title || "") + '">' + esc(st.label) + "</span>" +
      (st.state === "reviewed" ? '<button type="button" class="btn small" data-v2-act="unreview" data-testid="v2-insp-unreview">Clear review</button>' : '<button type="button" class="btn small v2-go" data-v2-act="review" data-testid="v2-insp-review">✓ Mark reviewed</button>') +
      '<button type="button" class="btn small" data-v2-act="register" title="Open the Quantity Register showing only this element">☰ Lines</button>' +
      '<button type="button" class="btn small" data-v2-act="duplicate" title="Duplicate this element">⧉</button>';
    const tags = el("div", "v2-insp-tags");
    tags.dataset.testid = "v2-insp-tags";
    tags.innerHTML = ["level", "zone", "pour"].map((k) => '<label>' + k.charAt(0).toUpperCase() + k.slice(1) + '<input type="text" data-v2-tag="' + k + '" data-testid="v2-tag-' + k + '" value="' + esc(tagOf(inst, k)) + '" list="v2-dl-' + k + '" placeholder="—"><datalist id="v2-dl-' + k + '">' +
      tagVals(k).map((v) => '<option value="' + esc(v) + '">').join("") + "</datalist></label>").join("");
    const head = insp.querySelector(".bp-insp-type") || insp.querySelector(".bp-insp-head");
    const after = head ? head.nextSibling : insp.firstChild;
    insp.insertBefore(tags, after); insp.insertBefore(bar, tags);
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-v2-act]"); if (!b) return;
      const a = b.dataset.v2Act;
      if (a === "review") reviewElement(inst.id, true);
      else if (a === "unreview") reviewElement(inst.id, false);
      else if (a === "register") showElementsInRegister([inst.id]);
      else if (a === "duplicate") duplicateInstance(inst.id);
    });
    tags.addEventListener("change", (e) => {
      const k = e.target.dataset && e.target.dataset.v2Tag; if (!k) return;
      setTag(inst, k, e.target.value); UNDO_CTX = null; computeAllAndRefresh(); renderWorkspace();
    });
  }

  /* ------------------------------ resizable panels ------------------------------ */
  function dragHandle(node, key, valueOf, onStart) {
    if (!node) return;
    let dragging = false;
    node.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      dragging = true; document.body.classList.add("v2-dragging");
      try { node.setPointerCapture(e.pointerId); } catch (x) { /* older engines */ }
      if (onStart) onStart();
      e.preventDefault();
    });
    node.addEventListener("pointermove", (e) => { if (!dragging) return; V2.layout = v2Resize(V2.layout, key, valueOf(e), viewport()); applyLayout(); });
    const end = () => { if (!dragging) return; dragging = false; document.body.classList.remove("v2-dragging"); writeLayout(); renderDockBody(); };
    node.addEventListener("pointerup", end); node.addEventListener("pointercancel", end);
    node.addEventListener("dblclick", (e) => { if (e.target.closest("button")) return; setLayout({ [key]: V2_LAYOUT_DEFAULTS[key] }); });
    node.addEventListener("keydown", (e) => {
      const step = e.shiftKey ? 48 : 16; let d = 0;
      if (key === "dockH") { if (e.key === "ArrowUp") d = step; else if (e.key === "ArrowDown") d = -step; }
      else if (key === "navW") { if (e.key === "ArrowRight") d = step; else if (e.key === "ArrowLeft") d = -step; }
      else { if (e.key === "ArrowLeft") d = step; else if (e.key === "ArrowRight") d = -step; }
      if (!d) return; e.preventDefault(); setLayout({ [key]: V2.layout[key] + d });
    });
  }
  function buildHandles() {
    const page = $("page-workspace"); if (!page) return;
    if (!$("v2HNav")) {
      const h = el("div", "v2-handle", '<button type="button" class="v2-fold" data-testid="v2-fold-nav" title="Hide or show the element navigator (Alt [)" aria-label="Hide or show the element navigator"></button>');
      h.id = "v2HNav"; h.dataset.testid = "v2-handle-nav"; h.setAttribute("role", "separator"); h.setAttribute("aria-orientation", "vertical"); h.tabIndex = 0;
      h.title = "Drag to resize the navigator — double-click to reset";
      page.appendChild(h);
      h.querySelector("button").addEventListener("click", () => togglePanel("nav"));
      dragHandle(h, "navW", (e) => { const nav = $("bpNav"); const left = nav ? nav.getBoundingClientRect().left : 0; return e.clientX - left; }, () => { if (!V2.layout.navOpen) setLayout({ navOpen: true }, false); });
    }
    if (!$("v2HInsp")) {
      const h = el("div", "v2-handle", '<button type="button" class="v2-fold" data-testid="v2-fold-insp" title="Hide or show the inspector (Alt ])" aria-label="Hide or show the inspector"></button>');
      h.id = "v2HInsp"; h.dataset.testid = "v2-handle-insp"; h.setAttribute("role", "separator"); h.setAttribute("aria-orientation", "vertical"); h.tabIndex = 0;
      h.title = "Drag to resize the inspector — double-click to reset";
      page.appendChild(h);
      h.querySelector("button").addEventListener("click", () => togglePanel("insp"));
      dragHandle(h, "inspW", (e) => { const page2 = $("page-workspace"); const right = page2.getBoundingClientRect().right; return right - e.clientX; }, () => { if (!V2.layout.inspOpen) setLayout({ inspOpen: true }, false); });
    }
    if (!$("v2Scrim")) { const s = el("div"); s.id = "v2Scrim"; s.dataset.testid = "v2-scrim"; s.addEventListener("click", closeDrawers); document.body.appendChild(s); }
  }
  function closeDrawers() { if (V2.drawer.nav || V2.drawer.insp) { V2.drawer.nav = false; V2.drawer.insp = false; applyLayout(); } }

  /* ------------------------------ focus mode ------------------------------ */
  function setFocus(on) {
    V2.focus = !!on;
    document.body.classList.toggle("v2-focus", V2.focus);
    const root = document.documentElement;
    try {
      if (V2.focus && document.fullscreenEnabled && !document.fullscreenElement && root.requestFullscreen) { const p = root.requestFullscreen(); if (p && p.catch) p.catch(() => {}); }
      else if (!V2.focus && document.fullscreenElement && document.exitFullscreen) { const p = document.exitFullscreen(); if (p && p.catch) p.catch(() => {}); }
    } catch (e) { /* focus mode still hides the panels where full screen is not allowed */ }
    if (V2.on) { applyLayout(); if (V2.focus) notifyStatus("Focus mode — Esc to leave"); }
  }

  /* ------------------------------ command palette ------------------------------ */
  function paletteCtx() {
    const views = Array.from(document.querySelectorAll("header.app nav.tabs button[data-page]")).map((b) => ({ page: b.dataset.page, label: b.textContent.trim() }));
    const elements = INSTANCES.map((i) => ({ id: i.id, label: i.label, type: (LIB_INDEX[i.typeKey] || {}).label || "" }));
    const addTypes = Object.keys(SELECTED_TYPES).filter((k) => SELECTED_TYPES[k] && LIB_INDEX[k]).map((id) => ({ id, label: LIB_INDEX[id].label }));
    const u = $("undoBtn"), r = $("redoBtn");
    return { views, elements, addTypes, canUndo: !!(u && !u.disabled), canRedo: !!(r && !r.disabled), layout: V2.layout, selectedId: BP_SELECTED_ID && INSTANCES.some((i) => i.id === BP_SELECTED_ID) ? BP_SELECTED_ID : null };
  }
  function openPalette() {
    if (!V2.on) return;
    closePalette();
    const wrap = el("div", "v2-pal"); wrap.id = "v2Palette"; wrap.dataset.testid = "v2-palette"; wrap.setAttribute("role", "dialog"); wrap.setAttribute("aria-modal", "true"); wrap.setAttribute("aria-label", "Search and commands");
    wrap.innerHTML = '<div class="v2-pal-box"><div class="v2-pal-in">' + ICON.search + '<input type="text" id="v2PalInput" data-testid="v2-palette-input" placeholder="Search elements, views and commands…" autocomplete="off" spellcheck="false" aria-controls="v2PalList"></div>' +
      '<div class="v2-pal-list" id="v2PalList" data-testid="v2-palette-list" role="listbox"></div><div class="v2-pal-foot"><span>↑ ↓ to move</span><span>Enter to run</span><span>Esc to close</span></div></div>';
    document.body.appendChild(wrap);
    const P = { all: v2Commands(paletteCtx()), shown: [], at: 0, prev: document.activeElement };
    V2.palette = P;
    const input = wrap.querySelector("#v2PalInput"), list = wrap.querySelector("#v2PalList");
    const paint = () => {
      P.shown = v2Rank(input.value, P.all, 14); if (P.at >= P.shown.length) P.at = Math.max(0, P.shown.length - 1);
      list.innerHTML = P.shown.length ? P.shown.map((c, i) => '<div class="v2-pal-row' + (i === P.at ? " on" : "") + '" role="option" aria-selected="' + (i === P.at ? "true" : "false") + '" data-i="' + i + '" data-cmd="' + esc(c.id) + '"><span class="t">' + esc(c.title) + "</span>" +
        (c.hint ? '<span class="h">' + esc(c.hint) + "</span>" : "") + '<span class="g">' + esc(c.group) + "</span></div>").join("") : '<div class="v2-pal-none">Nothing matches “' + esc(input.value) + "”.</div>";
      const on = list.querySelector(".v2-pal-row.on"); if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest" });
    };
    input.addEventListener("input", () => { P.at = 0; paint(); });
    input.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") { e.preventDefault(); P.at = Math.min(P.shown.length - 1, P.at + 1); paint(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); P.at = Math.max(0, P.at - 1); paint(); }
      else if (e.key === "Enter") { e.preventDefault(); const c = P.shown[P.at]; if (c) { closePalette(); runCommand(c.id); } }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePalette(); }
    });
    list.addEventListener("mousemove", (e) => { const r = e.target.closest(".v2-pal-row"); if (!r) return; const i = +r.dataset.i; if (i !== P.at) { P.at = i; list.querySelectorAll(".v2-pal-row").forEach((x, j) => x.classList.toggle("on", j === i)); } });
    list.addEventListener("click", (e) => { const r = e.target.closest(".v2-pal-row"); if (!r) return; const id = r.dataset.cmd; closePalette(); runCommand(id); });
    wrap.addEventListener("mousedown", (e) => { if (e.target === wrap) closePalette(); });
    paint(); input.focus();
  }
  function closePalette() {
    const w = $("v2Palette"); if (w) w.remove();
    const P = V2.palette; V2.palette = null;
    if (P && P.prev && P.prev.focus && document.contains(P.prev)) { try { P.prev.focus(); } catch (e) { /* nothing to return the focus to */ } }
  }
  function runCommand(id) {
    const at = id.indexOf(":"), k = at < 0 ? id : id.slice(0, at), arg = at < 0 ? "" : id.slice(at + 1);
    const press = (bid) => { const b = $(bid); if (b && !b.disabled) b.click(); };
    if (k === "view") clickTab(arg);
    else if (k === "el") goElement(arg);
    else if (k === "add") { if (LIB_INDEX[arg]) addInstance(arg); }
    else if (k === "save") press("saveBtn");
    else if (k === "undo") press("undoBtn");
    else if (k === "redo") press("redoBtn");
    else if (k === "review") { if (BP_SELECTED_ID) reviewElement(BP_SELECTED_ID, true); }
    else if (k === "register") { if (BP_SELECTED_ID) showElementsInRegister([BP_SELECTED_ID]); }
    else if (k === "duplicate") { if (BP_SELECTED_ID) { clickTab("workspace"); duplicateInstance(BP_SELECTED_ID); } }
    else if (k === "scope") press("scopeBtn");
    else if (k === "basis") press("basisBtn");
    else if (k === "panel") togglePanel(arg);
    else if (k === "dock") openDock(arg);
    else if (k === "group") { clickTab("workspace"); setGroupBy(arg); }
    else if (k === "focus") setFocus(!V2.focus);
    else if (k === "panels") resetLayout();
    else if (k === "layout") V2.setLayout(arg);
  }

  /* ------------------------------ keys ------------------------------ */
  function onKey(e) {
    if (!V2.on) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && !e.shiftKey && (e.key === "k" || e.key === "K")) { e.preventDefault(); e.stopPropagation(); if (V2.palette) closePalette(); else openPalette(); return; }
    if (e.key === "Escape") {
      if (V2.palette) { e.preventDefault(); e.stopPropagation(); closePalette(); return; }
      if (V2.els.layoutMenu && !V2.els.layoutMenu.hidden) { toggleLayoutMenu(false); return; }
      if (V2.drawer.nav || V2.drawer.insp) { closeDrawers(); return; }
      const full = $("drawingFull"); if (full && full.classList.contains("open")) return;
      if (document.body.classList.contains("help-open")) return;
      if (V2.focus) { setFocus(false); return; }
      return;
    }
    if (e.altKey && !mod) {
      if (e.key === "[") { e.preventDefault(); togglePanel("nav"); }
      else if (e.key === "]") { e.preventDefault(); togglePanel("insp"); }
      else if (e.key === "\\") { e.preventDefault(); togglePanel("dock"); }
    }
  }

  /* ------------------------------ refresh ------------------------------ */
  let raf = 0;
  function scheduleRefresh() {
    if (!V2.on || raf) return;
    const run = () => { raf = 0; if (!V2.on) return; try { renderTiles(); refreshNavFigures(); renderDockBody(); } catch (e) { try { console.warn("[estimates 2.0] refresh failed", e); } catch (x) { /* no console */ } } };
    raf = (window.requestAnimationFrame || ((f) => setTimeout(f, 16)))(run);
  }
  V2.hooks = {
    workspace(cur) {
      // on a narrow screen the navigator is a drawer over the calculator: picking another element puts it away
      const id = cur ? cur.id : null; if (id && V2.lastSel && id !== V2.lastSel) closeDrawers(); V2.lastSel = id;
      decorateNav(); scheduleRefresh();
    },
    inspector(inst) { decorateInspector(inst); },
    results() { scheduleRefresh(); },
    computed() { scheduleRefresh(); },
    page(p) { document.body.dataset.v2Page = p || activePage(); closeDrawers(); scheduleRefresh(); },
  };

  /* ------------------------------ on / off ------------------------------ */
  let mq = null;
  function onMq() { V2.narrow = !!(mq && mq.matches); if (V2.on) { if (!V2.narrow) { V2.drawer.nav = false; V2.drawer.insp = false; } V2.layout = v2NormalizeLayout(V2.layout, viewport()); applyLayout(); } }
  function onResize() { if (!V2.on) return; V2.layout = v2NormalizeLayout(V2.layout, viewport()); applyLayout(); }
  function onDocClick(e) { if (V2.els.layoutMenu && !V2.els.layoutMenu.hidden && !e.target.closest(".v2-menu-wrap")) toggleLayoutMenu(false); }
  function onFullscreen() { if (V2.on && V2.focus && !document.fullscreenElement && document.fullscreenEnabled) setFocus(false); }

  function enable() {
    if (V2.on) return;
    V2.on = true;
    V2.layout = readLayout();
    document.body.dataset.ui = "v2";
    document.body.dataset.v2Page = activePage();
    buildBar(); buildDock(); buildHandles();
    if (window.matchMedia) { mq = window.matchMedia("(max-width:1100px)"); V2.narrow = mq.matches; if (mq.addEventListener) mq.addEventListener("change", onMq); else if (mq.addListener) mq.addListener(onMq); }
    window.addEventListener("resize", onResize);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("click", onDocClick);
    document.addEventListener("fullscreenchange", onFullscreen);
    applyShellMode("blueprint");          // the one-card workspace; the hooks above dress it
    applyLayout(); renderTiles(); renderDockBody();
    // Estimates runs in a frame of the portal: until something inside it has the focus, a key
    // pressed goes to the portal and Ctrl K would do nothing. Take the focus when nobody holds it.
    try { if (document.hasFocus && !document.hasFocus()) window.focus(); } catch (e) { /* a browser that refuses is no worse off */ }
  }
  function disable() {
    if (!V2.on) return;
    closePalette();
    if (V2.focus) setFocus(false);
    V2.on = false;
    window.removeEventListener("resize", onResize);
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("click", onDocClick);
    document.removeEventListener("fullscreenchange", onFullscreen);
    if (mq) { if (mq.removeEventListener) mq.removeEventListener("change", onMq); else if (mq.removeListener) mq.removeListener(onMq); mq = null; }
    restoreBar();
    ["v2Dock", "v2HNav", "v2HInsp", "v2Scrim"].forEach((id) => { const n = $(id); if (n) n.remove(); });
    const b = document.body;
    delete b.dataset.ui; delete b.dataset.v2Page;
    ["v2-nav-off", "v2-insp-off", "v2-dock-open", "v2-narrow", "v2-drawer-nav", "v2-drawer-insp", "v2-dragging", "v2-focus"].forEach((c) => b.classList.remove(c));
    ["--v2-nav-w", "--v2-insp-w", "--v2-dock-h", "--v2-dock-pad"].forEach((v) => b.style.removeProperty(v));
    ["bpNav", "bpInspector"].forEach((id) => { const n = $(id); if (n) delete n.dataset.testid; });
    V2.drawer = { nav: false, insp: false }; V2.narrow = false; V2.focus = false;
  }
  /** The ONE layout switch: "classic" | "blueprint" | "v2". Writes the two portal preferences; changes nothing in the takeoff. */
  V2.setLayout = function (mode) {
    if (mode === "v2") { setPortalPref(V2_PREF, true); enable(); return; }
    setPortalPref(V2_PREF, false);
    disable();
    applyShellMode(mode === "blueprint" ? "blueprint" : "classic", { persist: true });
    measureHeadSoon();
  };
  function measureHeadSoon() { setTimeout(() => { const h = document.querySelector("header.app"); if (h) document.body.style.setProperty("--app-head-h", Math.round(h.getBoundingClientRect().height) + "px"); }, 0); }
  V2.enable = enable; V2.disable = disable; V2.openPalette = openPalette; V2.closePalette = closePalette; V2.run = runCommand;
  V2.state = () => ({ on: V2.on, layout: V2.layout ? JSON.parse(JSON.stringify(V2.layout)) : null, focus: V2.focus, narrow: V2.narrow, palette: !!V2.palette });
  V2.stats = () => projectStats();

  /* The one thing this script adds while the workspace is OFF: a way in. */
  function addEnterButton() {
    const zone = document.querySelector("header.app .save-zone"); if (!zone || $("v2Enter")) return;
    const b = el("button", "btn small", "✦ Estimates 2.0"); b.type = "button"; b.id = "v2Enter"; b.dataset.testid = "v2-enter";
    b.title = "Try the Estimates 2.0 workspace (preview) — a command bar, a grouped navigator, resizable panels and live results. Only the layout changes; switch back any time from its Layout menu.";
    b.addEventListener("click", () => V2.setLayout("v2"));
    zone.appendChild(b);
  }
  addEnterButton();
  if (portalPref(V2_PREF) === true) enable();
})();
