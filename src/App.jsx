import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { Settings2, ArrowLeft, Printer, ListPlus, FileSpreadsheet, LayoutDashboard, Radar, FolderOpen, History, HardDriveDownload, AlertTriangle, MapPin, Loader2, Mail , Percent, Calculator } from "lucide-react";
import { PackagesBar, PackageBand } from "./components/PackagesBar.jsx";
import { itemsByPackage, hasPackages, packageList, newPackage, addPackagePatch, renamePackagePatch, removePackagePatch, movePackagePatch, assignElementPatch, packageMarginPatch, computePackageTotals, packageColour, packageColourPatch, packageName, packageAssumptions, packageAssumptionsPatch, itemsInPackages } from "./lib/packages.js";
import { saveVersion, downloadQuoteFile, parseQuoteFile } from "./lib/quoteVersions.js";
import { quoteStorageKey } from "./lib/projects.js";
import VersionsModal from "./components/VersionsModal.jsx";
import { ELEMENT_TYPES, QUOTE_STATUSES, QUOTE_STATUS_STYLES, QUOTE_SCOPES, normalizeStatus } from "./data/catalog.js";
import { defaultRates, newElementItem, computeGrandTotal, uid, money, rateKey, isManualQuoteKey, SCOPE_KEYS, scopeLabel, elementMarginPatch, rowMarginPatch, projectMarginPatch, newCustomLine, customLinePatch, customRowCostPatch, CUSTOM_ITEM_TYPE_ID } from "./lib/costing.js";
import { pendingRateUpdates, readLibraryState, readLastSynced, writeLastSynced, RATES_LIBRARY_KEY } from "./lib/ratesLibrarySync.js";
import { effectiveRates, statusChangePatch, needsFreeze, freezeRates, frozenRateDrift, hasFrozenRates, isRatesLocked } from "./lib/rateFreeze.js";
import { writeLibraryPrice } from "./lib/libraryWrite.js";
import { RATE_CHANGES_KEY, typedRatePatch, recordRateChanges, promptRateChanges, autoKeepChanges, autoKeepPatch, ratesKeepingOlderWork, firstWorkAck, elementRateChanges, decideRateChangesPatch, releaseKeptRatesPatch } from "./lib/rateChanges.js";
import RateChangesPrompt, { KeptRatesBanner } from "./components/RateChangesPrompt.jsx";
import CloudStorageView from "./components/CloudStorageView.jsx";
import { AddressOptions } from "./components/AddressNaming.jsx";
import { needsAddressReview, requestProjectNames, autoApplies, applyNamePatch, keepNamePatch } from "./lib/projectNaming.js";
import { preferredProvider } from "./lib/tenderWording.js";
import { marginContext, requestMarginAdvice, pastMarginsFrom } from "./lib/marginAdvice.js";
import EasyQuoteView from "./components/EasyQuoteView.jsx";
import { EASY_BUDGETS_KEY } from "./lib/easyQuote.js";
import { smsSummary, emailSummary, portalLink, notifyStatus, mailSendStatus, requestSms, requestEmail, notifyRecord, notifyPatch, GRADY_EMAIL } from "./lib/notifyGrady.js";
import MarginRegister from "./components/MarginRegister.jsx";
import { resolveTheme, applyTheme } from "./lib/quoteTheme.js";
import { progress as workProgress, whenLabel as workWhen, userKey as workUser } from "./lib/workTrail.js";
import { NOTICE_IDS, noticeSig, isNoticeCleared, clearNotice, restoreNotices, clearedCount } from "./lib/notices.js";
import { ClearNoticeButton } from "./components/atoms.jsx";
import { signedInUser as portalUser } from "./lib/quoteVersions.js";
import DriveFilesDrawer from "./components/DriveFilesDrawer.jsx";
import TenderChecklist, { TenderChecklistButton } from "./components/TenderChecklist.jsx";
import RfqModal from "./components/RfqModal.jsx";
import { rfqPatch } from "./lib/rfq.js";
import { recordRegisterContacts } from "./lib/registerStore.js";
import { checklistPatch, checklistProgress } from "./lib/tenderChecklist.js";
import { mateEvent, countUnpricedQuoteRows } from "./lib/mate.js";
import { expiringRates } from "./lib/rateValidity.js";
import { isDone as isElementDone } from "./lib/workTrail.js";
import { driveFiles, allProjectFiles } from "./lib/driveFiles.js";
import { DEADLINE_SOURCE_LABEL, mailFiles } from "./lib/tenderInbox.js";
import RateValidityBanner from "./components/RateValidityBanner.jsx";
import { buildQuoteExcelHtml, quoteExcelFilename, buildQuoteCsv } from "./lib/exportQuote.js";
import { useStoredState } from "./lib/storage.js";
import { duplicateQuote } from "./lib/projectDuplicate.js";
import { PROJECTS_INDEX_KEY, newProjectEntry, migrateLegacyQuote, deleteQuote, writeQuote, writeQuoteChecked, readQuote, readQuoteSummariesDetailed, publishQuoteToCostPlanner, mirrorQuoteSummary } from "./lib/projects.js";
import { ESTIMATE_EXPORT_KEY, buildImportFromEstimate } from "./lib/estimateImport.js";
import { reconcileEstimateImport, publishIsSafe, isLockedQuote, readPendingPublishes, setPendingPublish, clearPendingPublish } from "./lib/estimateReconcile.js";
import EstimatePublishReview, { EstimateUpdateBand, EstimateAppliedNote } from "./components/EstimatePublishReview.jsx";
import AutoSortModal from "./components/AutoSortModal.jsx";
import { ESTIMATE_BASIS_KEY, BASIS_PROJECT_WIDE, validBasisPayload, matchBasisProject, applyBasisToQuote, basisDestinations, basisNeedsDestination, basisLastDestination } from "./lib/estimateBasis.js";
import BasisPushNotice from "./components/BasisPushNotice.jsx";
import { SaveBadge } from "./components/atoms.jsx";
import AddElementBar from "./components/AddElementBar.jsx";
import ElementCard from "./components/ElementCard.jsx";
import QuoteSummary from "./components/QuoteSummary.jsx";
import RatesModal from "./components/RatesModal.jsx";
import Dashboard from "./components/Dashboard.jsx";
import PlannerView from "./components/PlannerView.jsx";
import ProjectFolderView from "./components/ProjectFolderView.jsx";
import PrintQuoteReport from "./components/PrintQuoteReport.jsx";
import ExternalQuoteReport from "./components/ExternalQuoteReport.jsx";
import TenderQuoteReport from "./components/TenderQuoteReport.jsx";
import { StageBand, GroupByToggle } from "./components/StageBand.jsx";
import { elementStage, itemsByStage, computeStageTotals, stagePatch, tenderStageSync, readGroupBy, writeGroupBy, STAGE_OPTIONS } from "./lib/elementStages.js";
import ExportExcelModal from "./components/ExportExcelModal.jsx";
import ImportFlagsBanner from "./components/ImportFlagsBanner.jsx";
import HandoverBanner from "./components/HandoverBanner.jsx";
import StockMetresNotice from "./components/StockMetresNotice.jsx";
import { confirmMetresPatch, lengthsToMetresPatch } from "./lib/costing.js";
import { applyHandover, liveHandover, liveHandoverApplies, undoHandover, HANDOVER_LIVE_ON } from "./lib/handover.js";
import { needsOffload, offloadMarkups, applyOffload, markupStoreEnabled } from "./lib/markupStore.js";
import ManageElementTypesModal from "./components/ManageElementTypesModal.jsx";
import ProjectGeometryPanel from "./components/ProjectGeometryPanel.jsx";
import DownloadProjectModal from "./components/DownloadProjectModal.jsx";

const OFFICE_COMMS_KEY = "gradcon-office-communications";
const INITIAL_VIEW_KEY = "gradcon-quotes-initial-view";

export const CUSTOM_ELEMENT_TYPES_KEY = "gradcon-custom-element-types";
// Per-browser only (never synced) — which project's editor a plain page refresh
// should land back on, deliberately not shared across devices/users (someone
// else refreshing shouldn't get yanked into whatever project THIS browser had
// open).
const ACTIVE_PROJECT_KEY = "gradcon-active-project";

// New-project overheads/contingency seed from the portal Settings modal's
// stored preferences (entered there as whole %, stored under
// "gradcon-preferences"), falling back to the historical 8%/5%. Only NEW
// projects read this — existing quotes keep whatever they were saved with.
const prefPct = (key, fallback) => {
  try {
    const p = JSON.parse(localStorage.getItem("gradcon-preferences")) || {};
    return Number.isFinite(p[key]) ? p[key] / 100 : fallback;
  } catch {
    return fallback;
  }
};

/* Portal Settings → how versions are kept (see lib/quoteVersions.js). Read
 * at mount: the shell reloads this iframe after Settings are saved. */
const prefAutosaveMinutes = () => {
  try {
    const p = JSON.parse(localStorage.getItem("gradcon-preferences")) || {};
    return Number.isFinite(p.quotesAutosaveMinutes) && p.quotesAutosaveMinutes >= 0 ? p.quotesAutosaveMinutes : 10;
  } catch {
    return 10;
  }
};
const prefDownloadOnSave = () => {
  try {
    const p = JSON.parse(localStorage.getItem("gradcon-preferences")) || {};
    return p.quotesDownloadOnSave === true;
  } catch {
    return false;
  }
};

const prefStatus = () => {
  try {
    const p = JSON.parse(localStorage.getItem("gradcon-preferences")) || {};
    return QUOTE_STATUSES.includes(p.quotesDefaultStatus) ? p.quotesDefaultStatus : QUOTE_STATUSES[0];
  } catch {
    return QUOTE_STATUSES[0];
  }
};

const blankQuote = () => ({
  projectName: "",
  clientName: "", // the project's owner/client — shown on the Dashboard so owners are easy to spot
  projectDate: new Date().toISOString().slice(0, 10),
  gfa: undefined,
  overheadPct: prefPct("overheadPct", 0.08),
  contingencyPct: prefPct("contingencyPct", 0.05),
  status: prefStatus(),
  items: [],
});

// Read once per mount (both activeId and view below need the same answer) —
// portal-shell.html's Planner/Project Folder welcome-screen tiles set this
// key then force-reload the Quotes iframe, same "write to localStorage,
// force a fresh mount" bridge the Estimates "Publish to Quote" flow already
// uses. Clearing it here means a later plain reload of Quotes (no flag set)
// falls through to the normal remembered-project/Dashboard behaviour.
// Colour scheme (index.css `html[data-theme]`): the portal preference
// `quotesTheme` — "portal" (the portal dashboard's own charcoal & lime, the
// default since 23 Oct 2026), "library" (the Rates Library's navy & blue),
// "classic" (blueprint navy & orange) or "graphite". Read on
// mount and on every preference save (the shell writes localStorage; the
// `storage` event reaches this blob: frame), so a change in Settings shows
// without a reload.
export function readQuotesTheme() {
  try { return resolveTheme(JSON.parse(localStorage.getItem("gradcon-preferences")) || {}); }
  catch { return resolveTheme({}); }
}
export function applyQuotesTheme(theme = readQuotesTheme()) {
  applyTheme(document.documentElement, theme);
  return theme.preset;
}

function takeInitialView() {
  try {
    const initial = window.localStorage.getItem(INITIAL_VIEW_KEY);
    if (initial === "planner" || initial === "folder" || initial === "drive" || initial === "easy") {
      window.localStorage.removeItem(INITIAL_VIEW_KEY);
      return initial === "drive" ? "folder" : initial; // the portal's Google Drive button lands on Cloud Storage
    }
  } catch { /* best-effort */ }
  return null;
}

export default function App() {
  // Both cache-first (see storage.js): the index and the rates paint from the
  // last-known copy immediately and reconcile against the database behind.
  // "syncing" means exactly that — a value is showing but not yet confirmed
  // — and the one-off migrations below wait for "saved" (see `settled`).
  const [projects, setProjects, projectsStatus, saveProjectsNow] = useStoredState(PROJECTS_INDEX_KEY, [], { cacheFirst: true });
  const initialRates = useMemo(() => defaultRates(), []);
  const [rates, setRates, ratesStatus] = useStoredState("gradcon-rates", initialRates, { cacheFirst: true });
  // the saved Cost per m² budgets — one shared, id-keyed list (lib/easyQuote.js)
  const [easyBudgets, setEasyBudgets] = useStoredState(EASY_BUDGETS_KEY, []);
  const settled = (status) => status !== "loading" && status !== "syncing";
  const [initialView] = useState(takeInitialView);
  useEffect(() => {
    applyQuotesTheme();
    const onStorage = (e) => { if (!e || !e.key || e.key === "gradcon-preferences") applyQuotesTheme(); };
    window.addEventListener("storage", onStorage);
    window.addEventListener("gradcon:prefs-changed", onStorage);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("gradcon:prefs-changed", onStorage); };
  }, []);
  const [activeId, setActiveId] = useState(() => {
    // A pending Planner/Project Folder jump always wins over whatever project
    // this browser last had open — otherwise ProjectEditor would take over
    // and the tab bar (where Planner/Project Folder live) would never render.
    if (initialView) return null;
    try {
      // Portal Settings "reopen the last project" toggle — explicitly off
      // means every load lands on the Dashboard instead.
      const p = JSON.parse(localStorage.getItem("gradcon-preferences")) || {};
      if (p.quotesRememberProject === false) return null;
      return window.localStorage.getItem(ACTIVE_PROJECT_KEY) || null;
    } catch { return null; }
  });
  useEffect(() => {
    try {
      if (activeId) window.localStorage.setItem(ACTIVE_PROJECT_KEY, activeId);
      else window.localStorage.removeItem(ACTIVE_PROJECT_KEY);
    } catch { /* best-effort */ }
  }, [activeId]);
  /* Catalog price corrections, applied once to a stored rates blob.
   *
   * The Rates Library (portal/rates-library.html) is Gradcon's real price
   * list and RULES: where the two disagreed, the catalog was wrong. Each
   * entry is [key, the old seeded figure, the Rates Library figure]. A stored
   * value still equal to the old seed was never touched by anyone, so it is
   * corrected; ANY other figure is a deliberate edit and is left alone.
   *
   * This runs because a browser persists the WHOLE seeded rates object the
   * first time it saves — without it, a corrected catalog price never reaches
   * an install that has been used (see the drift banner in RatesModal, which
   * catches the same problem for edits this table doesn't cover).
   *
   * NOTE: an earlier version of this effect ran the two formwork rows the
   * WRONG WAY (150 → 60 and 50 → 8), which is what made conventional formwork
   * price at well under half its real rate on the element cards while the
   * Rates Library showed $150. The direction is the whole point of the table.
   */
  useEffect(() => {
    if (!settled(ratesStatus)) return;
    const fixes = [
      [rateKey("FORMWORK", "Conventional", "m2"), 60, 150],
      [rateKey("FORMWORK", "Edgeform", "m"), 8, 50],
      [rateKey("CONCRETE", "15 mpa", "m3"), 196.5, 197],
      [rateKey("CONCRETE", "20 mpa", "m3"), 207.5, 199],
      [rateKey("CONCRETE", "25 mpa", "m3"), 212.5, 204],
      [rateKey("CONCRETE", "32 mpa", "m3"), 221.5, 213],
      [rateKey("CONCRETE", "40 mpa", "m3"), 233.5, 225],
      [rateKey("CONCRETE", "50 mpa", "m3"), 252.5, 264.2],
      [rateKey("CONCRETE", "25 mpa Agilia", "m3"), 310.5, 318],
      [rateKey("CONCRETE", "32 mpa Agilia", "m3"), 322.5, 317],
      [rateKey("CONCRETE", "40 mpa Agilia", "m3"), 334.5, 339],
      [rateKey("CONCRETE", "40 mpa Agilia (walls)", "m3"), 342.5, 339],
      [rateKey("REINFORCING ACCESSORIES", "CP 25/40 Bar chairs", "bag"), 16.2, 17.4],
      [rateKey("REINFORCING ACCESSORIES", "CP 50/65 Bar chairs", "bag"), 17.4, 18],
      [rateKey("REINFORCING ACCESSORIES", "CP 75/90 Bar chairs", "bag"), 21, 22.2],
      [rateKey("REINFORCING ACCESSORIES", "CP 85/100 Bar chairs", "bag"), 24, 25.2],
      [rateKey("REINFORCING ACCESSORIES", "BCPT 30 Bar chairs", "bag"), 19.2, 20.4],
      [rateKey("REINFORCING ACCESSORIES", "BCPT 100 Bar chairs", "bag"), 45.6, 48],
      [rateKey("REINFORCING ACCESSORIES", "Base 152", "bag"), 36.6, 38.4],
      [rateKey("REINFORCING ACCESSORIES", "BP1.6 Tie wire", "roll"), 5.15, 4.8],
      [rateKey("REINFORCING ACCESSORIES", "Duct Tape", "roll"), 4.5, 4.2],
      // Shotcrete per m² of wall face: Grady's $300–350 pre margin (29 Nov 2026), top of the range — a figure typed by hand is left alone
      [rateKey("RATE ITEMS", "Shotcrete", "m2"), 300, 350],
    ];
    const stale = fixes.filter(([key, oldSeed]) => rates[key] && rates[key].unitCost === oldSeed);
    // Subcontract "quote" rows carry NO shared figure any more (29 Sep 2026:
    // a quote typed on one project used to land here and show on every
    // project with that row). Whatever such a key still holds is wiped so no
    // stale amount survives anywhere but on the element it belongs to.
    const leftovers = Object.keys(rates).filter((key) => isManualQuoteKey(key) && rates[key] && rates[key].unitCost != null && Number(rates[key].unitCost) !== 0);
    if (stale.length || leftovers.length) {
      const next = { ...rates };
      stale.forEach(([key, , now]) => { next[key] = { ...next[key], unitCost: now }; });
      leftovers.forEach((key) => { next[key] = { ...next[key], unitCost: 0 }; });
      setRates(next);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ratesStatus]);

  /* Follow the Rates Library. It is Gradcon's authoritative price list, and
   * Cost Planner and Estimates already read it live — Quotes kept its own
   * copy, so editing a library price changed nothing on an element card.
   *
   * A rate still at its catalog default, or still at whatever this sync last
   * wrote, belongs to the library and takes its price. Anything an estimator
   * typed in the Rates modal is left alone (the modal's drift banner shows it
   * and offers a restore). Runs on load and on the storage event the library
   * fires when it saves, the same signal Cost Planner listens for. */
  // Every figure the library moves is logged (lib/rateChanges.js) so an
  // existing project can be asked whether to take it — the log is a shared
  // row, so the decision waits on whichever device the project is opened.
  const [rateChanges, setRateChanges, rateChangesStatus] = useStoredState(RATE_CHANGES_KEY, []);
  useEffect(() => {
    if (!settled(ratesStatus) || !settled(rateChangesStatus)) return;
    const apply = () => {
      const updates = pendingRateUpdates(rates, readLibraryState(), readLastSynced());
      if (!updates.length) return;                 // nothing to do — never loops
      const now = new Date().toISOString();
      const logged = recordRateChanges(rateChanges, updates, now);
      if (logged !== rateChanges) setRateChanges(logged);
      const next = { ...rates };
      const synced = { ...readLastSynced() };
      // A key the row lacks starts from its catalog seed (unitWeight,
      // sheetArea, minQty…) so the library's price never strips those.
      const seeds = defaultRates();
      updates.forEach(({ key, price, validUntil }) => {
        const base = next[key] || seeds[key] || {};
        if (validUntil !== undefined) { next[key] = { ...base, validUntil: validUntil || undefined }; return; }
        next[key] = { ...base, unitCost: price };
        synced[key] = price;
      });
      writeLastSynced(synced);
      setRates(next);
    };
    apply();
    const onStorage = (e) => { if (!e || e.key === RATES_LIBRARY_KEY) apply(); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ratesStatus, rateChangesStatus, rates]);
  const [ratesOpen, setRatesOpen] = useState(false);
  const [elementTypesOpen, setElementTypesOpen] = useState(false);
  // Which top-level tab shows when no project is open — Dashboard, Planner
  // or Project Folder. Opening a project (activeId set) always takes over
  // regardless of this, same as before the tabs existed.
  const [view, setView] = useState(() => initialView || "dashboard");
  const [officeComms, setOfficeComms] = useStoredState(OFFICE_COMMS_KEY, []);

  // Self-service catalog extension (see ManageElementTypesModal) — types
  // added here merge with the built-in ELEMENT_TYPES everywhere the Add-
  // Element dropdown, Quote Summary fold and print report need the full
  // list, without ever touching data/catalog.js itself.
  const [customTypes, setCustomTypes] = useStoredState(CUSTOM_ELEMENT_TYPES_KEY, []);
  const allElementTypes = useMemo(() => [...ELEMENT_TYPES, ...customTypes], [customTypes]);
  const allCategoryOrder = useMemo(() => [...new Set(allElementTypes.map((t) => t.category))], [allElementTypes]);
  const allSectionOrder = useMemo(() => [...new Set(allElementTypes.map((t) => t.section))], [allElementTypes]);

  // One-time migration for installs that had a single quote under the old
  // fixed "gradcon-quote" key before multi-project support existed.
  useEffect(() => {
    if (!settled(projectsStatus)) return;
    if (projects.length === 0) {
      migrateLegacyQuote().then((migrated) => {
        if (migrated.length) setProjects(migrated);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectsStatus]);

  // Picks up a takeoff published from the Estimates tool (see
  // lib/estimateImport.js). Both apps share this browser's localStorage
  // when hosted together, so the Estimates tool just leaves its export
  // under ESTIMATE_EXPORT_KEY — this turns that into a project. A re-publish
  // of the SAME Estimates project (tracked by estimateSessionId, carried in
  // the export payload) updates that project's items/flags in place instead
  // of creating a duplicate every time — that's what makes "keep editing in
  // Estimates, see it land here without re-entering anything" work. Runs on
  // mount AND live via the "storage" event, which fires here (a different
  // browsing context to the Estimates iframe that wrote it) the moment
  // Estimates auto-publishes — no reload needed.
  useEffect(() => {
    if (!settled(projectsStatus)) return;

    const importFromEstimateExport = async (estimateExport) => {
      const { quote: freshQuote } = buildImportFromEstimate(estimateExport, { elementTypes: allElementTypes });
      const estimateSessionId = estimateExport?.project?.estimateSessionId || null;
      freshQuote.importMeta = { ...freshQuote.importMeta, estimateSessionId };

      // Matching needs only each project's name and importMeta, so it reads
      // the drawing-free summaries (one small request) rather than every
      // full row — a single select of all rows is ~30 MB and times out. The
      // FULL row of the matched project is then read on its own, because the
      // merge below writes that project back whole.
      const { map: quotesByKey, failed } = await readQuoteSummariesDetailed(projects.map((p) => p.storageKey));
      // Match the already-imported project for this takeoff: primarily by
      // estimateSessionId; failing that (a takeoff saved before session ids
      // existed, or a .json re-imported into Estimates under a fresh id) by
      // the project name of a previous import. Either way the publish MERGES
      // into that project — quantities/flags refresh, while Quotes-side
      // settings (rates, GFA, margins, markups) are kept — instead of piling
      // up "Project X (from Estimates)" duplicates.
      // Several projects can carry the same takeoff (a copy made as a new revision of a submitted quote): the
      // publish goes to the newest one that is still OPEN work, and to a finished one only when there is no other.
      const sameTakeoff = estimateSessionId ? projects.filter((p) => quotesByKey[p.storageKey]?.importMeta?.estimateSessionId === estimateSessionId) : [];
      const openOnes = sameTakeoff.filter((p) => !isLockedQuote(quotesByKey[p.storageKey]));
      const existing =
        openOnes[openOnes.length - 1] || sameTakeoff[0] ||
        projects.find((p) => {
          const q = quotesByKey[p.storageKey];
          return q?.importMeta?.importedAt && q?.projectName === freshQuote.projectName;
        });
      if (existing) {
        // A re-publish RECONCILES with the project (lib/estimateReconcile.js): Estimates moves only what it
        // measured, and everything typed in Quotes stays. Until 10 Dec 2026 the bridge-made cards were REPLACED
        // by freshly built ones here, so crew days, quote amounts, margins, packages and drawings on them were
        // lost with every publish — and the write was made from this level behind an editor that might be
        // holding the project. Now the publish is kept as PENDING for that project and:
        //   - when the project is the one open in the editor, the editor applies it through its own setQuote;
        //   - otherwise it is applied here only when it is safe to (open work, no conflict, nothing removed)
        //     with a checked write; anything else waits for a person, in the project.
        const kept = setPendingPublish(existing.id, estimateExport);
        if (kept !== true) console.warn("Estimates import: this browser's storage is full — the publish is held for this window only", existing.storageKey);
        if (existing.id === activeIdRef.current) { setEstimateTick((n) => n + 1); return; }
        const prev = await readQuote(existing.storageKey);
        if (!prev) {
          // The full row could not be read right now: the publish stays pending and is applied when the project is opened.
          console.warn("Estimates import: could not read the matched project's full row; the publish waits for the project to be opened", existing.storageKey);
          setEstimateTick((n) => n + 1);
          return;
        }
        const out = reconcileEstimateImport(prev, freshQuote, { elementTypes: allElementTypes });
        if (out.report.nothing) { clearPendingPublish(existing.id); setEstimateTick((n) => n + 1); return; }
        if (publishIsSafe(out.report).auto && existing.id !== activeIdRef.current) {
          const landed = await writeQuoteChecked(existing.storageKey, out.quote);
          if (landed) clearPendingPublish(existing.id);
        }
        setEstimateTick((n) => n + 1);
        return;
      }
      if (failed.length > 0) {
        // Some projects could not be read, so "no match" is not a confirmed
        // answer — creating a new project here could duplicate one of them.
        console.warn("Estimates import: some projects could not be read from the cloud; not creating a new project", failed);
        return;
      }
      const entry = newProjectEntry();
      // The row first, the list entry only when it landed (as for a duplicate): a write the cloud refused must
      // never leave an "Untitled project" entry with nothing behind it.
      const landed = await writeQuoteChecked(entry.storageKey, freshQuote);
      if (!landed) { console.warn("Estimates import: the new project could not be saved; nothing was added"); return; }
      setProjects((ps) => [...ps, entry]);
      setActiveId(entry.id);
    };

    const consumeExport = () => {
      let raw;
      try {
        raw = window.localStorage.getItem(ESTIMATE_EXPORT_KEY);
      } catch {
        return;
      }
      if (!raw) return;
      (async () => {
        try {
          await importFromEstimateExport(JSON.parse(raw));
        } finally {
          try { window.localStorage.removeItem(ESTIMATE_EXPORT_KEY); } catch { /* best-effort */ }
        }
      })();
    };

    consumeExport();
    const onStorage = (e) => { if (e.key === ESTIMATE_EXPORT_KEY && e.newValue) consumeExport(); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectsStatus, projects]);

  // Estimates' "Compile assumptions" push (lib/estimateBasis.js, 21 Nov 2026):
  // what was measured, the assumptions and the exclusions, compiled from the
  // takeoff. THIS level only finds the project — the takeoff's own published
  // project, else the one project of that name; anything else is asked
  // (BasisPushNotice), never guessed — and opens it. The WRITE is the open
  // editor's own (ProjectEditor.applyBasis, through its setQuote): the first
  // build patched the row from here while the editor, restored on the same
  // load, already held the project — its next save put its older copy back
  // and the pushed lines were gone the same minute. The hand-off stays in
  // localStorage until it is applied or discarded.
  const [basisPush, setBasisPush] = useState(null);
  // A publish from Estimates waiting on a project (lib/estimateReconcile.js): the tick tells the open editor and
  // the Dashboard to read the pending list again.
  const [estimateTick, setEstimateTick] = useState(0);
  const activeIdRef = useRef(activeId); activeIdRef.current = activeId;
  const basisBusy = useRef(false);
  const basisHeld = useRef(null); // the hand-off already being asked about / applied (its `at`), so a re-run of the effect does not restart it
  const receiveBasis = async (payload, forcedId) => {
    if (basisBusy.current) return;
    basisBusy.current = true;
    try {
      const { map } = await readQuoteSummariesDetailed(projects.map((p) => p.storageKey));
      const list = projects.map((p) => {
        const q = map[p.storageKey] || {};
        return { id: p.id, storageKey: p.storageKey, name: q.projectName || "", nameSource: q.nameSource || "", estimateSessionId: (q.importMeta && q.importMeta.estimateSessionId) || null };
      });
      const found = forcedId ? { match: list.find((p) => p.id === forcedId) || null, candidates: [] } : matchBasisProject(payload, list);
      if (!found.match) {
        setBasisPush({ stage: "choose", payload, options: list.filter((p) => p.name).map((p) => ({ id: p.id, name: p.name })), candidates: found.candidates || [] });
        return;
      }
      setBasisPush({ stage: "apply", payload, projectId: found.match.id, projectName: found.match.name });
      setActiveId(found.match.id);
    } catch (e) {
      setBasisPush({ stage: "error", payload, forcedId, message: "The projects could not be read just now." });
    } finally {
      basisBusy.current = false;
    }
  };
  const dropBasisHandoff = () => { try { window.localStorage.removeItem(ESTIMATE_BASIS_KEY); } catch { /* best-effort */ } };
  const discardBasis = () => { dropBasisHandoff(); setBasisPush(null); };
  const basisApplied = (info) => { dropBasisHandoff(); setBasisPush({ stage: "done", ...info }); };
  useEffect(() => {
    if (!settled(projectsStatus)) return;
    const consumeBasis = () => {
      let raw = null;
      try { raw = window.localStorage.getItem(ESTIMATE_BASIS_KEY); } catch { return; }
      if (!raw) return;
      let payload = null;
      try { payload = JSON.parse(raw); } catch { payload = null; }
      if (!validBasisPayload(payload)) { dropBasisHandoff(); return; }
      const stamp = String(payload.at || raw.length);
      if (basisHeld.current === stamp) return;
      basisHeld.current = stamp;
      receiveBasis(payload);
    };
    consumeBasis();
    const onStorage = (e) => { if (e.key === ESTIMATE_BASIS_KEY && e.newValue) consumeBasis(); };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectsStatus, projects]);
  const basisNotice = (
    <BasisPushNotice
      push={basisPush}
      onChoose={(id) => basisPush && receiveBasis(basisPush.payload, id)}
      onRetry={() => basisPush && receiveBasis(basisPush.payload, basisPush.forcedId)}
      onDiscard={discardBasis}
      onDismiss={() => setBasisPush(null)}
    />
  );

  // A new project is a DRAFT until it has a name or an element: it lives
  // only in this state, not in the persisted index, so an "Untitled project"
  // that was opened and abandoned never appears on anyone's dashboard. The
  // editor promotes it (onPromote) the moment it earns a place; leaving it
  // unpromoted discards it, data row included.
  const [draft, setDraft] = useState(null);
  const activeProject = projects.find((p) => p.id === activeId) || (draft && draft.id === activeId ? draft : null);
  const activeIsDraft = !!activeProject && !projects.some((p) => p.id === activeProject.id);

  const createProject = () => {
    const entry = newProjectEntry();
    setDraft(entry);
    setActiveId(entry.id);
  };
  const promoteDraft = () => {
    if (!draft) return;
    const d = draft;
    setProjects((ps) => (ps.some((p) => p.id === d.id) ? ps : [...ps, d]));
    setDraft(null);
  };
  const leaveProject = () => {
    if (draft && activeId === draft.id) {
      deleteQuote(draft.storageKey);      // may not exist — harmless
      setDraft(null);
    }
    setActiveId(null);
  };
  // Dashboard found index entries with no data row (see its comment).
  const pruneProjects = (ids) => setProjects((ps) => ps.filter((p) => !ids.includes(p.id)));
  // "Put back on the list" (Dashboard, lib/listGuard.js): a stored project whose list entry was dropped.
  const restoreProject = (entry) => {
    if (!entry || !entry.id || !entry.storageKey) return;
    setProjects((ps) => (ps.some((p) => p.id === entry.id) ? ps : [...ps, entry]));
  };

  // "Open .json": a file written by Save-to-computer or a Versions download
  // becomes a project. Its row is written BEFORE it joins the index, so the
  // index can never point at a row that isn't there. A file whose project
  // already exists here opens as a separate copy rather than overwriting —
  // restoring INTO an existing project is what its Versions list is for.
  const importQuoteFile = async (text, fileName) => {
    let parsed;
    try {
      parsed = parseQuoteFile(text);
    } catch (e) {
      alert(`Couldn't open ${fileName || "that file"}: ${e.message}`);
      return;
    }
    const exists = parsed.projectId && projects.some((p) => p.id === parsed.projectId);
    const entry = parsed.projectId && !exists
      ? { id: parsed.projectId, storageKey: quoteStorageKey(parsed.projectId), createdAt: new Date().toISOString() }
      : newProjectEntry();
    const quote = exists
      ? { ...parsed.quote, projectName: `${parsed.quote.projectName || "Untitled project"} (from file)` }
      : parsed.quote;
    // The row first; the list entry only when it landed (a refused write must not leave an entry with no row).
    const landed = await writeQuote(entry.storageKey, quote);
    if (!landed) { alert(`${fileName || "That file"} could not be saved to the cloud, so no project was added. Try again in a moment.`); return; }
    setProjects((ps) => [...ps, entry]);
    setActiveId(entry.id);
  };

  // "Duplicate" on a Dashboard row (Boma, 17 Nov 2026): the FULL row is read — never the summary copy,
  // which has no drawings — `duplicateQuote` (lib/projectDuplicate.js) decides what a copy keeps, and the
  // copy's row is written and CONFIRMED before it joins the index, so the index never points at a row that
  // is not there. A source that cannot be read, or a write that does not land, copies nothing and says so.
  const duplicateProject = async (id, existingNames = []) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return { ok: false, error: "That project is no longer in the list." };
    const source = await readQuote(target.storageKey);
    if (!source) return { ok: false, error: "The project could not be read just now, so nothing was copied. Try again in a moment." };
    const now = new Date();
    const made = duplicateQuote(source, { existingNames, today: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`, defaultStatus: prefStatus(), by: workUser(portalUser()) || null, sourceId: id, at: now.toISOString() });
    if (!made) return { ok: false, error: "There was nothing to copy." };
    const entry = newProjectEntry();
    const landed = await writeQuoteChecked(entry.storageKey, made.quote);
    if (!landed) return { ok: false, error: "The copy could not be saved, so no project was added. Try again in a moment." };
    setProjects((ps) => [...ps, entry]);
    return { ok: true, id: entry.id, name: made.name, repriced: made.repriced, prefillOff: made.prefillOff, from: made.quote.copiedFrom.name };
  };

  // "Apply to a copy (new revision)" on an Estimates update: the reconciled quote is saved as a NEW project
  // (duplicateQuote's rules: open status, today's rates, records of the original not carried) and the original
  // is left exactly as it stands. Row first, list entry only when it landed.
  const createRevision = async (sourceId, reconciled) => {
    if (!reconciled) return { ok: false, error: "There was nothing to copy." };
    const { map } = await readQuoteSummariesDetailed(projects.map((p) => p.storageKey));
    const existingNames = Object.values(map || {}).map((q) => q && q.projectName).filter(Boolean);
    const now = new Date();
    const made = duplicateQuote(reconciled, { existingNames, today: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`, defaultStatus: prefStatus(), by: workUser(portalUser()) || null, sourceId, at: now.toISOString() });
    if (!made) return { ok: false, error: "There was nothing to copy." };
    const entry = newProjectEntry();
    const landed = await writeQuoteChecked(entry.storageKey, made.quote);
    if (!landed) return { ok: false, error: "The copy could not be saved, so no project was added. Try again in a moment." };
    setProjects((ps) => [...ps, entry]);
    setActiveId(entry.id);
    return { ok: true, id: entry.id, name: made.name };
  };

  // A Cost per m² budget turned into a full quote (lib/easyQuote.js easyProjectQuote): the row is written FIRST and
  // the list entry added only when it landed, as for a duplicate; then the project is opened.
  const createFromEasy = async (quote) => {
    if (!quote) return { ok: false, error: "There is no budget to turn into a quote." };
    const entry = newProjectEntry();
    const landed = await writeQuoteChecked(entry.storageKey, quote);
    if (!landed) return { ok: false, error: "The quote could not be saved, so no project was added. Try again in a moment." };
    setProjects((ps) => [...ps, entry]);
    setActiveId(entry.id);
    return { ok: true, id: entry.id };
  };

  // Dashboard.jsx gates this behind its own two-click confirm UI (not a
  // native confirm() dialog — those can be silently blocked in a
  // sandboxed/embedded iframe, see its comment) before ever calling this.
  const deleteProject = (id) => {
    const target = projects.find((p) => p.id === id);
    if (!target) return;
    deleteQuote(target.storageKey);
    setProjects((ps) => ps.filter((p) => p.id !== id));
    if (activeId === id) setActiveId(null);
  };

  if (projectsStatus === "loading") {
    return <div className="min-h-screen bg-neutral-100" />;
  }

  if (!activeProject) {
    return (
      <div className="min-h-screen bg-neutral-100 text-neutral-900 font-sans">
        <div className="print:hidden sticky top-0 z-30 bg-blue-950 text-white shadow-md">
          <div className="max-w-[1900px] mx-auto px-4 py-2.5 flex items-center justify-between">
            <div className="text-[10px] uppercase tracking-widest text-blue-300 font-semibold">
              Gradcon Concrete Constructions
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setElementTypesOpen(true)}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-sm font-medium transition-colors"
              >
                <ListPlus size={16} /> Element Types
              </button>
              <button
                onClick={() => setRatesOpen(true)}
                disabled={ratesStatus === "loading"}
                title={ratesStatus === "loading" ? "Loading the rates…" : undefined}
                className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-sm font-medium transition-colors"
              >
                <Settings2 size={16} /> Rates
              </button>
            </div>
          </div>
          <div className="max-w-[1900px] mx-auto px-4 py-2 flex items-center gap-2 border-t border-blue-900/60">
            {[
              { key: "dashboard", label: "Dashboard", Icon: LayoutDashboard },
              // the easy quote (lib/easyQuote.js) — its own tab, ringed so it is seen (Boma, 6 Dec 2026: "a seperate tab and conspicious")
              { key: "easy", label: "Quick Quote", Icon: Calculator, loud: true },
              { key: "planner", label: "Project Management", Icon: Radar },
              { key: "folder", label: "Gradcon Cloud Storage", Icon: FolderOpen },
            ].map(({ key, label, Icon, loud }) => (
              <button
                key={key}
                onClick={() => setView(key)}
                data-testid={`quotes-tab-${key}`}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-colors ${
                  view === key
                    ? "bg-orange-600 text-white"
                    : loud ? "bg-blue-900 text-white ring-2 ring-orange-400 hover:bg-blue-800" : "bg-blue-900 text-blue-100 hover:bg-blue-800 hover:text-white"
                }`}
              >
                <Icon size={16} /> {label}
              </button>
            ))}
          </div>
        </div>
        {view === "dashboard" && (
          <Dashboard projects={projects} rates={rates} rateChanges={rateChanges} onOpen={setActiveId} onCreate={createProject} onDelete={deleteProject} onDuplicate={duplicateProject} onImportFile={importQuoteFile} onPrune={pruneProjects} onRestore={restoreProject} />
        )}
        {view === "easy" && <EasyQuoteView projects={projects} rates={rates} budgets={easyBudgets} setBudgets={setEasyBudgets} onCreateQuote={createFromEasy} defaultStatus={prefStatus()} me={workUser(portalUser())} />}
        {view === "planner" && <PlannerView projects={projects} onOpen={setActiveId} />}
        {view === "folder" && (
          <CloudStorageView>
            <ProjectFolderView projects={projects} officeComms={officeComms} setOfficeComms={setOfficeComms} onOpen={setActiveId} onOpenDrive={(id) => { try { window.localStorage.setItem("gradcon-open-drive", id); } catch { /* storage blocked */ } setActiveId(id); }} />
          </CloudStorageView>
        )}
        {ratesOpen && <RatesModal rates={rates} setRates={setRates} onClose={() => setRatesOpen(false)} />}
        {elementTypesOpen && (
          <ManageElementTypesModal customTypes={customTypes} setCustomTypes={setCustomTypes} onClose={() => setElementTypesOpen(false)} />
        )}
        {basisNotice}
      </div>
    );
  }

  return (
    <>
    {basisNotice}
    <ProjectEditor
      rateChanges={rateChanges}
      key={activeProject.id}
      project={activeProject}
      allProjects={projects}
      rates={rates}
      setRates={setRates}
      ratesStatus={ratesStatus}
      saveProjectsNow={saveProjectsNow}
      onBack={leaveProject}
      isDraft={activeIsDraft}
      onPromote={promoteDraft}
      elementTypes={allElementTypes}
      categoryOrder={allCategoryOrder}
      sectionOrder={allSectionOrder}
      customTypes={customTypes}
      setCustomTypes={setCustomTypes}
      basisPush={basisPush && basisPush.stage === "apply" && basisPush.projectId === activeProject.id ? basisPush : null}
      onBasisApplied={basisApplied}
      onBasisDiscard={discardBasis}
      estimateTick={estimateTick}
      onEstimateCopy={createRevision}
    />
    </>
  );
}

// The shell's stale-build check (portal-shell.html) sets this on ITS window
// when a newer build is live; the Quotes frame shares the origin, so it can
// read it. A tab on an older build never runs the rule-based crew prefill.
function staleBuild() {
  try { return !!(window.parent && window.parent.gradconStaleBuild); } catch { return false; }
}

function ProjectEditor({ project, allProjects, rates: liveRates, setRates: setLiveRates, ratesStatus, rateChanges, saveProjectsNow, onBack, isDraft, onPromote, elementTypes, categoryOrder, sectionOrder, customTypes, setCustomTypes, basisPush, onBasisApplied, onBasisDiscard, estimateTick, onEstimateCopy }) {
  const [quote, setQuoteStored, quoteStatus, saveQuoteNow, quoteLoaded] = useStoredState(project.storageKey, blankQuote());
  // Every write made IN THIS TAB goes through setQuote and is counted; a copy
  // that arrives from another device (the hook's own remote apply) is not.
  // The live handover prefill reads the count, so it re-plans after a local
  // edit only — an idle tab never rewrites a project in reaction to someone
  // else's save (12 Nov 2026: two builds re-planning at each other wiped the
  // figures being typed).
  const localEdits = useRef(0);
  const setQuote = useCallback((updater) => { localEdits.current += 1; setQuoteStored(updater); }, [setQuoteStored]);

  /* ---- Pinned rates on a finished project (see lib/rateFreeze.js) ----
   * A project in a locked status costs off ITS OWN copy of the rates, taken
   * the moment it was marked finished; the live (library-driven) rates never
   * touch it. Every rate read below — the cards, the summary, the reports,
   * the export, the Rates modal — goes through `rates`, and every rate WRITE
   * from inside a locked project lands on the pinned copy, so a fee typed
   * on a finished quote's card cannot leak into the live rates either. */
  // `locked` is the STATUS pin only: an open project that kept some previous
  // figures (a library pin, lib/rateChanges.js) still writes its rate edits
  // to the live rates like any open project; `rates` lays its kept figures
  // over the live ones through effectiveRates.
  const locked = isRatesLocked(quote.status) && hasFrozenRates(quote);
  // Older work keeps its figures (lib/rateChanges.js, 20 Nov 2026): a rate a supplier document moved in the
  // Rates Library never re-prices a project that existed before the day it was applied — read here at once,
  // and recorded on the project as kept figures by the effect below.
  const rates = useMemo(() => ratesKeepingOlderWork(quote, effectiveRates(quote, liveRates), rateChanges, project.createdAt), [quote, liveRates, rateChanges, project.createdAt]);
  const setRates = (updater) => {
    if (!locked) { setLiveRates(updater); return; }
    setQuote((q) => {
      const cur = effectiveRates(q, liveRates);
      const next = typeof updater === "function" ? updater(cur) : updater;
      return { ...q, ratesFrozen: { ...(q.ratesFrozen || freezeRates(liveRates, q.status)), rates: next } };
    });
  };
  // A project finished before pins existed gets its pin the first time it is
  // opened — once its row AND the live rates have both settled, so the copy
  // is the reconciled figure set, never the cache-first placeholder.
  // A status name the app has since renamed ("Measuring" → "Taking Off",
  // 27 Oct 2026) is rewritten on the quote once it has loaded, so every
  // status test (open work, live prefill, rates pin) reads the current name.
  useEffect(() => {
    if (quoteStatus === "loading") return;
    if (quote.status && normalizeStatus(quote.status) !== quote.status) setQuoteStored((q) => (normalizeStatus(q.status) !== q.status ? { ...q, status: normalizeStatus(q.status) } : q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteStatus, quote.status]);
  useEffect(() => {
    if (quoteStatus === "loading" || ratesStatus === "loading" || ratesStatus === "syncing") return;
    if (needsFreeze(quote)) setQuoteStored((q) => (needsFreeze(q) ? { ...q, ratesFrozen: freezeRates(effectiveRates(q, liveRates), q.status) } : q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteStatus, ratesStatus, quote.status]);
  // The kept figures are written once per document move (autoKeepPatch settles each key, so this cannot loop);
  // never from a tab on an older build, and never before the row and the rates have loaded.
  useEffect(() => {
    if (quoteStatus === "loading" || ratesStatus === "loading" || ratesStatus === "syncing" || staleBuild()) return;
    if (!autoKeepChanges(quote, rateChanges, project.createdAt).length) return;
    setQuoteStored((q) => ({ ...q, ...autoKeepPatch(q, liveRates, rateChanges, project.createdAt) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteStatus, ratesStatus, rateChanges, quote.ratesAutoKept, quote.ratesAck, quote.status, quote.items.length, project.createdAt]);
  // The LIVE handover prefill (lib/handover.js; Grady, 13 Oct 2026: "i want
  // the prefill to happen realtime and automatically as the values are
  // entered"): on every change to the elements — a quantity typed, an element
  // added — the crew sheets are re-planned from the handover bands and the
  // cells that are blank or still hold the pass's own figure follow; a cell
  // retyped is the estimator's, one cleared stays clear. liveHandover returns
  // the same quote when nothing moves, so this cannot loop. The editor only,
  // never from a Dashboard summary (those copies must not write items); only
  // on a working status (liveHandoverApplies), never on a quote that went out.
  // ONE writer at a time (12 Nov 2026): the pass runs once when the project
  // opens and then only after an edit made in THIS tab (localEdits) — never
  // in reaction to a copy that arrived from another device — and never in a
  // tab the shell has found to be on an older build (staleBuild).
  const handoverRanFor = useRef(-1);
  useEffect(() => {
    if (quoteStatus === "loading" || ratesStatus === "loading" || ratesStatus === "syncing") return;
    const stale = staleBuild();
    if (!liveHandoverApplies(quote, { stale })) return;
    if (handoverRanFor.current === localEdits.current) return; // nothing typed here since the last pass
    handoverRanFor.current = localEdits.current;
    setQuoteStored((q) => (liveHandoverApplies(q, { stale }) ? liveHandover(q, effectiveRates(q, liveRates)) : q));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quoteStatus, ratesStatus, quote.status, quote.items, quote.handoverMode, quote.handoverLive, quote.completedAt, liveRates]);
  // Markup drawings go to the bucket, never into the row (lib/markupStore.js):
  // the moment the row has settled — and again whenever a drawing with its
  // bytes inline appears (just dropped onto a card) — every such markup is
  // uploaded and the item patched to carry only its path. Until the upload
  // lands the data URL stays, so nothing is lost if it fails; a markup that
  // failed waits a minute before the next try instead of hammering the bucket.
  const offloadingRef = useRef(false);
  const offloadFailedRef = useRef(new Map());   // markup id → time of the last failure
  useEffect(() => {
    if (!markupStoreEnabled || quoteStatus === "loading" || offloadingRef.current || !needsOffload(quote)) return;
    const now = Date.now();
    const skip = new Set([...offloadFailedRef.current.entries()].filter(([, t]) => now - t < 60000).map(([id]) => id));
    offloadingRef.current = true;
    (async () => {
      try {
        const { uploaded, failed } = await offloadMarkups(quote, project.id, undefined, { skip });
        failed.forEach((f) => offloadFailedRef.current.set(f.markupId, Date.now()));
        uploaded.forEach((u) => offloadFailedRef.current.delete(u.markupId));
        if (uploaded.length) setQuote((q) => applyOffload(q, uploaded));
      } catch {
        // the next quote change tries again
      } finally {
        offloadingRef.current = false;
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote, quoteStatus]);
  const frozenDrift = useMemo(() => (locked ? frozenRateDrift(quote, liveRates) : []), [locked, quote, liveRates]);
  // clearable notices (lib/notices.js): recorded on the quote, so a cleared band stays cleared on every device until what it says changes
  const clearedNotices = quote.clearedNotices || {};
  const clearNoticeOn = (id, sig) => setQuote((q) => ({ ...q, clearedNotices: clearNotice(q.clearedNotices, id, sig) }));
  const pinnedSig = quote.ratesFrozen ? noticeSig(quote.ratesFrozen.at, quote.ratesFrozen.status, frozenDrift.length) : "";
  const [repriceArmed, setRepriceArmed] = useState(false);
  // Google Drive project files (lib/driveFiles.js): the Files drawer, and the
  // same drawer as a picker for an element card's markups — `pickDriveFile`
  // resolves with the copied file once "Use" is pressed, null when closed.
  const [drive, setDrive] = useState(null);   // {mode, accept, resolve}
  const [rfq, setRfq] = useState(null);       // {itemIds: [..] | null} — the RFQ composer, open on those elements
  const [checklistOpen, setChecklistOpen] = useState(false); // the tender workflow checklist — rolled up on every open (lib/tenderChecklist.js)
  // Rates Library changes this project still has to decide (lib/rateChanges.js), and
  // which element each one touches — the cards name theirs (Grady, 22 Oct 2026).
  const pendingChanges = useMemo(() => promptRateChanges(quote, rateChanges, project.createdAt), [quote, rateChanges, project.createdAt]);
  const changesByElement = useMemo(() => elementRateChanges(quote, liveRates, pendingChanges), [quote, liveRates, pendingChanges]);
  const pickDriveFile = (accept) => new Promise((resolve) => setDrive({ mode: "pick", accept, resolve }));
  useEffect(() => {
    // the Project Folder's "Drive files" button opens the project on its drawer
    try { if (window.localStorage.getItem("gradcon-open-drive") === project.id) { window.localStorage.removeItem("gradcon-open-drive"); setDrive({ mode: "attach" }); } } catch { /* storage blocked */ }
  }, [project.id]);
  const patchQuoteFieldsLocal = (patch) => { if (patch && Object.keys(patch).length) setQuote((q) => ({ ...q, ...patch })); };

  // Editing a labour rate on any element's crew sheet writes the SAME rates
  // store the Rates modal shows — one library, one figure, everywhere.
  const setLabourRate = (res, v) => {
    const key = rateKey("LABOUR", res.name, res.unit);
    setRates({ ...rates, [key]: { ...(rates[key] || {}), unitCost: v === undefined || v === "" ? res.rate : Number(v) } });
  };
  // Same one-library principle for material rates edited in place on a
  // category row (the Holcim service fees): the edit lands on the
  // exact key the Rates modal shows; clearing restores the catalog default.
  const setMaterialRate = (key, v, fallback) => {
    setRates({ ...rates, [key]: { ...(rates[key] || {}), unitCost: v === undefined || v === "" ? fallback : Number(v) } });
  };
  // A band the RATES LIBRARY governs (catalog `librarySection` — the finished
  // pavements band; Boma, 21 Nov 2026: "make it editable here and the update
  // should cross reference to the rates library"): the figure typed on the
  // card is written to the LIBRARY (lib/libraryWrite.js), whose ordinary sync
  // then moves the live rate and logs the change for the other projects. This
  // project is not asked about its own figure (typedRatePatch). A project
  // whose rates are pinned by its status keeps the figure on its own copy:
  // a finished quote never moves the library.
  const [libraryNotes, setLibraryNotes] = useState({});
  const setLibraryRate = async (cat, p, v) => {
    const n = Number(v);
    if (!cat || !p || !Number.isFinite(n) || n < 0) return;
    const key = rateKey(cat.key, p.name, p.unit);
    const amount = "$" + n.toFixed(2);
    const say = (ok, text) => setLibraryNotes((m) => Object.assign({}, m, { [cat.key]: { ok, text } }));
    if (locked) { setMaterialRate(key, n, p.unitCost ?? 0); say(true, amount + " kept on this project only: its rates are pinned, so the Rates Library is unchanged."); return; }
    setQuote((q) => Object.assign({}, q, typedRatePatch(q, key, n)));
    say(true, "Saving to the Rates Library…");
    const r = await writeLibraryPrice(cat.librarySection, p.name, n);
    if (r.ok) say(true, r.cloud ? "✓ " + amount + " saved to the Rates Library." : "✓ " + amount + " saved to this browser's Rates Library" + (r.reason ? " (" + r.reason + ")" : "") + ".");
    else { setMaterialRate(key, n, p.unitCost ?? 0); say(false, amount + " is on the Quotes rates only: " + (r.reason || "the Rates Library could not be written") + "."); }
  };
  const openLibrarySection = (cat) => {
    try { window.localStorage.setItem("gradcon-rates-library-open", (cat && cat.libraryAnchor) || ""); } catch { /* the library still opens */ }
    try { window.parent.postMessage({ type: "gradcon:open-app", target: "rateslibrary" }, "*"); } catch { /* outside the portal */ }
  };

  // Mirrors the project's name/GFA into Cost Planner automatically, the same way
  // Estimates already auto-publishes as you edit (see estimateImport.js's sibling
  // bridge) — so a project started here shows up in Cost Planner's list without
  // re-typing it. Debounced so rapid typing in the project name field doesn't spam
  // a Supabase write on every keystroke; silent/best-effort, same as autosave. Must
  // depend on quote.items too, not just projectName/gfa — otherwise filling in line
  // quantities after naming the project never re-triggers this, and Cost Planner only
  // ever sees whatever quantities existed at the moment the name/GFA was last touched
  // (usually none, since naming a project normally happens before quantities are
  // entered) — a real bug this had until quantities visibly never showed up there.
  useEffect(() => {
    if (!quote.projectName) return;
    const t = setTimeout(() => { publishQuoteToCostPlanner(project.id, quote); }, 1200);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, quote.projectName, quote.gfa, quote.items]);

  // Keeps the dashboard's instant-paint summary of this project current with
  // every edit (name, client, status, deadline, quantities), so the next visit
  // never flashes a stale row. Only once the real row has loaded — the blank
  // placeholder quote held during the load must never be mirrored.
  useEffect(() => {
    if (quoteStatus === "loading") return;
    const t = setTimeout(() => { mirrorQuoteSummary(project.storageKey, quote); }, 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.storageKey, quote, quoteStatus]);

  // A draft earns its place in the index the moment it has a name or an
  // element (see App's draft state). Never while its row is still loading.
  useEffect(() => {
    if (!isDraft || quoteStatus === "loading") return;
    if ((quote.projectName || "").trim() || (quote.items || []).length > 0) onPromote();
  }, [isDraft, quoteStatus, quote.projectName, quote.items, onPromote]);

  /* ---- Versions: unlimited saves, autosaved on an interval, optional local copy ---- */
  const [autosaveMinutes] = useState(prefAutosaveMinutes);
  const [downloadOnSave] = useState(prefDownloadOnSave);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [saveNote, setSaveNote] = useState(null);           // { text, tone: "ok" | "error" }
  const quoteRef = useRef(quote);
  quoteRef.current = quote;
  const changedSinceVersionRef = useRef(false);            // anything to autosave?
  const seenLoadedQuoteRef = useRef(false);
  const pendingVersionRef = useRef(null);                  // {projectId, quote} — the last state not yet in a version
  useEffect(() => {
    if (quoteStatus === "loading") return;
    // The first settled value is the row arriving, not an edit — opening a
    // project must not by itself produce an autosave version.
    if (!seenLoadedQuoteRef.current) { seenLoadedQuoteRef.current = true; return; }
    changedSinceVersionRef.current = true;
    pendingVersionRef.current = { projectId: project.id, quote };
  }, [quote, quoteStatus]); // eslint-disable-line react-hooks/exhaustive-deps
  // The address convention on the project name (lib/projectNaming.js): when
  // the field is left, a name not yet in the convention is sent to the AI
  // provider — a confident single answer is applied at once (with Undo in
  // the note), anything less opens the options under the field. The same
  // typed name is never asked about twice (nameReviewedFor).
  const [addressReview, setAddressReview] = useState(null); // {typed, result} | {typed, loading} | null
  const reviewProjectName = async (force = false) => {
    const typed = String(quoteRef.current.projectName || "").trim();
    if (!typed) return;
    if (!force && !needsAddressReview(quoteRef.current)) return;
    setAddressReview({ typed, loading: true });
    try {
      const r = await requestProjectNames([{ id: "this", name: typed, client: quoteRef.current.clientName }], { provider: preferredProvider() });
      const res = r.results.this;
      if (!res) { setQuote((q) => ({ ...q, ...keepNamePatch({ projectName: typed }) })); setAddressReview(null); return; }
      if (autoApplies(res) && !force) {
        const patch = applyNamePatch(quoteRef.current, res.options[0], typed);
        setQuote((q) => ({ ...q, ...patch }));
        setAddressReview(null);
        note(`Named by the address convention: ${patch.projectName} (was "${typed}") — the pin beside the name offers other options or the name as typed`);
      } else {
        setAddressReview({ typed, result: res });
      }
    } catch (e) {
      setAddressReview(null);
      note(`Could not check the address convention: ${e.message}`, "warn");
    }
  };
  const note = (text, tone = "ok") => {
    setSaveNote({ text, tone });
    setTimeout(() => setSaveNote((cur) => (cur && cur.text === text ? null : cur)), tone === "ok" ? 4000 : 12000);
  };
  const keepVersion = async (source) => {
    const v = await saveVersion(project.id, quoteRef.current, source);
    changedSinceVersionRef.current = false;
    pendingVersionRef.current = null;
    return v;
  };
  // Save = the live row now + the index + Cost Planner (as before), PLUS a
  // version kept for good, PLUS a copy on this computer when Settings say so.
  const handleSave = async () => {
    saveQuoteNow();
    saveProjectsNow();
    publishQuoteToCostPlanner(project.id, quote);
    if (isDraft) onPromote();
    try {
      await keepVersion("manual");
      note(`Saved — version kept ${new Date().toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit" })}`);
      mateEvent("saved", { project: quoteRef.current.projectName || "" });
    } catch (e) {
      note(e?.code === "VERSIONS_UNAVAILABLE" ? e.message : `Saved, but the version could not be kept: ${e?.message || e}`, "error");
    }
    if (downloadOnSave) {
      try { await downloadQuoteFile(project.id, quoteRef.current, "manual"); } catch (e) { note(`Couldn't save the copy to this computer: ${e?.message || e}`, "error"); }
    }
  };
  const handleSaveToComputer = async () => {
    saveQuoteNow();
    if (isDraft) onPromote();
    try {
      const how = await downloadQuoteFile(project.id, quoteRef.current, "manual");
      if (how === "cancelled") note("Save to computer cancelled");
      else note(how === "picker" ? "Saved to the folder you chose" : "Saved to this computer (check your Downloads folder)");
    } catch (e) {
      note(`Couldn't save to this computer: ${e?.message || e}`, "error");
    }
  };
  // Autosave: a version every N minutes while something has changed. The
  // timer depends on the project and on whether its row has LOADED — never on
  // the save status itself (5 Nov 2026, 14-16 Marine Pde: every edit flipped
  // the status "saving" → "saved", which re-ran this effect and restarted the
  // countdown, so a project worked on steadily never reached its ten minutes
  // and no autosave version was kept between 29 Oct and the day an element
  // was deleted by mistake).
  const quoteLoadedForVersions = quoteStatus !== "loading";
  // Grady's mate (src/lib/mate.js → the portal shell): one event when the project has loaded, one when
  // an element is ticked done, one when the tender checklist completes. Reads only; nothing is written.
  const mateOpenedRef = useRef(null);
  useEffect(() => {
    if (!quoteLoadedForVersions || mateOpenedRef.current === project.id) return;
    mateOpenedRef.current = project.id;
    const pr = workProgress(quote.items || []);
    mateEvent("open", { project: quote.projectName || "", status: quote.status || "", done: pr.done, total: pr.total, next: pr.next ? pr.next.label : "", unpriced: countUnpricedQuoteRows(quote.items), expiring: expiringRates(liveRates || {}).length });
  }, [quoteLoadedForVersions, project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const doneCount = (quote.items || []).filter(isElementDone).length;
  const mateDoneRef = useRef(null);
  useEffect(() => {
    if (!quoteLoadedForVersions) return;
    const prev = mateDoneRef.current; mateDoneRef.current = doneCount;
    if (prev === null || doneCount <= prev) return;
    const pr = workProgress(quote.items || []);
    const last = (quote.items || []).filter(isElementDone).sort((a, b) => String((b.done || {}).at || "").localeCompare(String((a.done || {}).at || "")))[0];
    mateEvent("done", { label: last ? last.label : "", done: pr.done, total: pr.total, next: pr.next ? pr.next.label : "" });
  }, [doneCount, quoteLoadedForVersions]); // eslint-disable-line react-hooks/exhaustive-deps
  const checklistComplete = checklistProgress(quote).complete;
  const mateChecklistRef = useRef(null);
  useEffect(() => {
    if (!quoteLoadedForVersions) return;
    const prev = mateChecklistRef.current; mateChecklistRef.current = checklistComplete;
    if (prev === false && checklistComplete) mateEvent("checklist", { project: quote.projectName || "", complete: true, total: checklistProgress(quote).total });
  }, [checklistComplete, quoteLoadedForVersions]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!(autosaveMinutes > 0) || !quoteLoadedForVersions) return;
    const id = setInterval(async () => {
      if (!changedSinceVersionRef.current) return;
      try {
        await keepVersion("autosave");
        note(`Autosaved a version ${new Date().toLocaleTimeString("en-AU", { hour: "2-digit", minute: "2-digit" })}`);
      } catch { /* the next tick tries again; a manual Save reports failures */ }
    }, autosaveMinutes * 60 * 1000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autosaveMinutes, project.id, quoteLoadedForVersions]);
  // Leaving the project (back to the Dashboard, another project, the tab
  // closing) with changes no version holds yet keeps one — best-effort, from
  // the state those changes were made on, never from the next project's row.
  useEffect(() => {
    const flush = () => {
      const p = pendingVersionRef.current;
      if (!p || !changedSinceVersionRef.current) return;
      pendingVersionRef.current = null; changedSinceVersionRef.current = false;
      saveVersion(p.projectId, p.quote, "autosave").catch(() => { /* the live row is the moving copy */ });
    };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [project.id]);
  // Restore keeps what is on screen NOW as its own version first, so a
  // restore can be undone from the same list.
  const restoreVersion = async (restoredQuote) => {
    try { await keepVersion("before-restore"); } catch { /* still restore — the live row is the moving copy */ }
    setQuote({ ...restoredQuote });
    note("Version restored — what you had before is kept as a version too");
  };

  const [ratesOpen, setRatesOpen] = useState(false);
  const [elementTypesOpen, setElementTypesOpen] = useState(false);
  const [printPreviewOpen, setPrintPreviewOpen] = useState(false);
  const [externalQuoteOpen, setExternalQuoteOpen] = useState(false);
  const [tenderQuoteOpen, setTenderQuoteOpen] = useState(false);
  // Only one of the two printable reports' `hidden print:block` copies should
  // ever be in the DOM at once — otherwise Ctrl+P/window.print() would print
  // both concatenated together. Whichever button was last clicked wins.
  const [printTarget, setPrintTarget] = useState("internal"); // "internal" | "external"
  const [exportCsv, setExportCsv] = useState(null); // { filename, html, plainText } | null

  const items = quote.items || [];
  const setItems = (updater) =>
    setQuote((q) => {
      const items = typeof updater === "function" ? updater(q.items) : updater;
      // the first element of an empty project acknowledges every library move before it (there was no work to keep)
      return { ...q, items, ...firstWorkAck(q, items) };
    });

  // Packages within the project (lib/packages.js, 4 Nov 2026): a new element
  // joins the package chosen on the Add bar (the first one until chosen).
  const [addInto, setAddInto] = useState("");
  const packages = packageList(quote);
  const packageTotals = useMemo(() => (hasPackages(quote) ? computePackageTotals(quote, items, rates, quote.scope) : []), [quote, items, rates]);
  const addPackage = (name) => { const pkg = newPackage(name); setQuote((q) => { const p = addPackagePatch(q, name, pkg); return { ...q, packages: p.packages, items: p.items }; }); setAddInto(pkg.id); openPkg(pkg.id); };
  const renamePackage = (id, name) => setQuote((q) => ({ ...q, ...renamePackagePatch(q, id, name) }));
  const removePackage = (id) => setQuote((q) => ({ ...q, ...removePackagePatch(q, id) }));
  const movePackage = (id, dir) => setQuote((q) => ({ ...q, ...movePackagePatch(q, id, dir) }));
  const assignPackage = (itemId, pkgId) => { setQuote((q) => ({ ...q, ...assignElementPatch(q, itemId, pkgId) })); openPkg(pkgId); };
  const setPackageMargin = (id, v) => setQuote((q) => ({ ...q, ...packageMarginPatch(q, id, v) }));
  const setPackageColour = (id, hex) => setQuote((q) => ({ ...q, ...packageColourPatch(q, id, hex) }));
  const setPackageAssumptions = (id, list) => setQuote((q) => ({ ...q, ...packageAssumptionsPatch(q, id, list) }));
  // Every package opens FOLDED (Grady, 4 Nov 2026: "should always default to folded when the project is opened so we
  // have a clean rows of current packages … when drop down clicked, expose the project geometry, line items and margin
  // register"): `openPkgs` holds the packages unfolded THIS session (never saved); a package just added, or one an
  // element was just added or moved into, opens so the work is in view. The rail's include ticks are session-only too.
  const [openPkgs, setOpenPkgs] = useState(() => new Set());
  const isPkgOpen = (pkg) => !pkg || openPkgs.has(pkg.id);
  const openPkg = (id) => { if (id) setOpenPkgs((cur) => (cur.has(id) ? cur : new Set([...cur, id]))); };
  const toggleFold = (id) => setOpenPkgs((cur) => { const n = new Set(cur); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const [pkgRegOpen, setPkgRegOpen] = useState({});
  const [summaryExcluded, setSummaryExcluded] = useState(() => new Set());
  const toggleSummaryPackage = (id) => setSummaryExcluded((cur) => { const n = new Set(cur); n.has(id) ? n.delete(id) : n.add(id); return n; });
  // the whole-project geometry of a packaged project folds under the packages (session-only, folded on every open) and
  // reads the TICKED packages' elements only — the packages act individually and come together by the summary ticks
  const [projGeoOpen, setProjGeoOpen] = useState(false);
  const tickedItems = useMemo(() => itemsInPackages(quote, items, summaryExcluded), [quote, items, summaryExcluded]);
  // ---- A publish from Estimates waiting on THIS project (lib/estimateReconcile.js) ----
  // It is applied HERE, through this editor's own state, once the row has loaded — never patched into the row
  // behind an open editor. Safe (open work, no conflict, nothing removed) → applied at once, a version kept
  // first; anything else → the band, and the review. A tab on an older build never applies one.
  const [estPending, setEstPending] = useState(null);
  const [estReview, setEstReview] = useState(false);
  const [estNote, setEstNote] = useState(null);
  const estDoneRef = useRef(null);
  useEffect(() => { setEstPending(isDraft ? null : (readPendingPublishes()[project.id] || null)); }, [project.id, estimateTick, isDraft]);
  const estFresh = useMemo(() => {
    if (!estPending) return null;
    try {
      const fresh = buildImportFromEstimate(estPending.payload, { elementTypes }).quote;
      fresh.importMeta = { ...fresh.importMeta, estimateSessionId: estPending.payload?.project?.estimateSessionId || null };
      return fresh;
    } catch { return null; }
  }, [estPending, elementTypes]);
  const estReady = !!estFresh && quoteLoaded && quoteStatus !== "loading";
  const estPlan = useMemo(() => (estReady ? reconcileEstimateImport(quote, estFresh, { rates, elementTypes }).report : null), [estReady, quote, estFresh, rates, elementTypes]);
  const estimateNote = (r) => {
    const parts = [r.updated.length ? `${r.updated.length} element${r.updated.length === 1 ? "" : "s"} updated` : "", r.added.length ? `${r.added.length} added` : "", r.removed.filter((x) => x.removed).length ? `${r.removed.filter((x) => x.removed).length} removed` : ""].filter(Boolean);
    const kept = [r.conflicts.length ? `${r.conflicts.length} figure${r.conflicts.length === 1 ? "" : "s"} typed in Quotes kept` : "", r.removed.filter((x) => !x.removed).length ? `${r.removed.filter((x) => !x.removed).length} card${r.removed.filter((x) => !x.removed).length === 1 ? "" : "s"} no longer in the takeoff kept` : ""].filter(Boolean);
    return `Estimates update applied: ${parts.join(", ") || "no element changed"}${kept.length ? ` — ${kept.join(", ")}` : ""}. Everything typed on this quote in Quotes was left as it was.`;
  };
  const applyEstimate = (opts = {}) => {
    if (!estPending || !estFresh || staleBuild()) return;
    estDoneRef.current = estPending.at;
    const fresh = estFresh; const choices = { takeEstimate: opts.takeEstimate, removeIds: opts.removeIds, skipIds: opts.skipIds, elementTypes };
    const report = reconcileEstimateImport(quote, fresh, { ...choices, rates }).report;
    keepVersion("before-estimates").catch(() => { /* the live row is the moving copy */ });
    setQuote((q) => reconcileEstimateImport(q, fresh, choices).quote);
    clearPendingPublish(project.id); setEstPending(null); setEstReview(false);
    setEstNote(estimateNote(report));
  };
  const discardEstimate = () => { if (estPending) estDoneRef.current = estPending.at; clearPendingPublish(project.id); setEstPending(null); setEstReview(false); };
  const copyEstimate = async (opts = {}) => {
    if (!estPending || !estFresh || !onEstimateCopy) return;
    const out = reconcileEstimateImport(quote, estFresh, { takeEstimate: opts.takeEstimate, removeIds: opts.removeIds, skipIds: opts.skipIds, elementTypes });
    const made = await onEstimateCopy(project.id, out.quote);
    if (made && made.ok) { clearPendingPublish(project.id); setEstPending(null); setEstReview(false); }
    else setEstNote((made && made.error) || "The copy could not be made. Nothing was changed.");
  };
  useEffect(() => {
    if (!estPlan || !estPending || estDoneRef.current === estPending.at) return;
    if (estPlan.nothing) { discardEstimate(); return; }
    if (publishIsSafe(estPlan).auto) applyEstimate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estPlan, estPending]);
  // Auto-sort (lib/elementOrder.js): only ever from its button, after the preview; a version is kept first.
  const [autoSortOpen, setAutoSortOpen] = useState(false);
  const applyAutoSort = (ids) => {
    keepVersion("before-autosort").catch(() => { /* the live row is the moving copy */ });
    setItems((list) => { const by = new Map(list.map((it) => [it.id, it])); const out = ids.map((id) => by.get(id)).filter(Boolean); list.forEach((it) => { if (!ids.includes(it.id)) out.push(it); }); return out; });
    setAutoSortOpen(false);
  };

  // Estimates' compiled assumptions (lib/estimateBasis.js) are written HERE, through this editor's own state, once the
  // project's row has loaded — never patched into the row behind it. On a project with packages the estimator is
  // ALWAYS asked where they go (a package's own Assumptions, or the project-wide list); a plain project has the one
  // list. A push only adds and updates — nothing already there is removed. The destination is unfolded and its
  // Assumptions list scrolled into view, so the lines are where the eye lands.
  const basisDoneRef = useRef(null);
  const [basisOpen, setBasisOpen] = useState({ where: null, n: 0 });
  const basisReady = !!basisPush && quoteLoaded && quoteStatus !== "loading";
  const basisAsk = basisReady && basisNeedsDestination(quote) && basisDoneRef.current !== basisPush.payload.at;
  const applyBasis = (packageId) => {
    if (!basisReady || basisDoneRef.current === basisPush.payload.at) return;
    const out = applyBasisToQuote(quote, basisPush.payload, packageId);
    if (!out) return;
    basisDoneRef.current = basisPush.payload.at;
    const payload = basisPush.payload;
    setQuote((q) => { const o = applyBasisToQuote(q, payload, packageId); return o ? { ...q, ...o.patch } : q; });
    if (packageId) openPkg(packageId); else setProjGeoOpen(true);
    setBasisOpen((b) => ({ where: packageId || "project", n: b.n + 1 }));
    setTimeout(() => setBasisOpen((b) => ({ ...b, where: null })), 2500); // a one-shot: folding and reopening the panel later does not scroll again
    onBasisApplied && onBasisApplied({ projectId: project.id, projectName: quote.projectName || "", result: out.result, total: out.result.total, where: out.where, packaged: basisNeedsDestination(quote) });
  };
  useEffect(() => {
    if (basisReady && !basisNeedsDestination(quote)) applyBasis(BASIS_PROJECT_WIDE);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basisReady, basisPush]);
  const basisOpenToken = (where) => (basisOpen.where === where ? basisOpen.n : 0);
  // Stages on the elements (lib/elementStages.js, 29 Nov 2026 — Grady reads a job as Retention / Basement / Ground
  // Floor …): the view (by stage or by type) is per account on this browser; the placement is the element's own
  // `stage`, set on its card or as it is added, and the Tender Quote's stored rows move with it.
  const stageAccount = workUser(portalUser());
  const [groupBy, setGroupByState] = useState(() => readGroupBy(stageAccount, typeof localStorage !== "undefined" ? localStorage : null));
  const setGroupBy = (v) => { setGroupByState(v); writeGroupBy(stageAccount, v, typeof localStorage !== "undefined" ? localStorage : null); };
  const [addStage, setAddStage] = useState("");
  const setElementStage = (id, key) => setQuote((q) => ({ ...q, ...stagePatch(q, id, key) }));
  const stageGroupsOf = (group) => (groupBy === "stage" ? itemsByStage(quote, group, items) : [{ key: null, items: group }]);
  const addElement = (typeId) => {
    const type = elementTypes.find((t) => t.id === typeId);
    if (!type) return;
    const into = packages.some((p) => p.id === addInto) ? addInto : (packages[0] ? packages[0].id : "");
    const base = addStage ? { ...newElementItem(type), stage: addStage } : newElementItem(type);
    setItems((its) => [...its, into ? { ...base, packageId: into } : base]);
    openPkg(into);
  };
  const updateItem = (id, next) => setItems((its) => its.map((it) => (it.id === id ? next : it)));
  // Variable margins (1 Nov 2026, lib/costing.js): the project margin on the
  // ladder, an element's own rate, a subcontract quote row's own rate — all
  // on the quote, fractions, blank = inherit. The AI suggestion reads this
  // quote's figures and the margins recorded on the other projects.
  const [marginsOpen, setMarginsOpen] = useState(false);
  const setProjectMargin = (v) => setQuote((q) => projectMarginPatch(q, v));
  const setElementMargin = (id, v) => setItems((its) => its.map((it) => (it.id === id ? elementMarginPatch(it, v) : it)));
  const setRowMargin = (id, key, v) => setItems((its) => its.map((it) => (it.id === id ? rowMarginPatch(it, key, v) : it)));
  // Custom lines in the Margin Register (Boma, 23 Nov 2026): a lump sum added there is a real element (type custom_item),
  // so every total carries it; its name and cost are typed in the register, and so is the cost of a custom row under a
  // card's SUB CONTRACTORS band.
  const addCustomLine = (pkgId) => {
    const type = elementTypes.find((t) => t.id === CUSTOM_ITEM_TYPE_ID);
    if (!type) return;
    const into = pkgId && packages.some((p) => p.id === pkgId) ? pkgId : packages.some((p) => p.id === addInto) ? addInto : (packages[0] ? packages[0].id : "");
    setItems((its) => [...its, into ? { ...newCustomLine(type), packageId: into } : newCustomLine(type)]);
  };
  const setCustomLine = (id, change) => setItems((its) => its.map((it) => (it.id === id ? customLinePatch(it, change) : it)));
  const setCustomRowCost = (id, rowId, cost) => setItems((its) => its.map((it) => (it.id === id ? customRowCostPatch(it, rowId, cost) : it)));
  const requestAdvice = async () => {
    let past = [];
    try {
      const keys = (allProjects || []).map((p) => p.storageKey).filter((k) => k && k !== project.storageKey);
      if (keys.length) { const { map } = await readQuoteSummariesDetailed(keys); past = pastMarginsFrom(map, quote.projectName); }
    } catch { past = []; }
    const ctx = marginContext(quote, items, rates, { pastProjects: past });
    return requestMarginAdvice(ctx, { provider: preferredProvider() });
  };
  // Removing an element keeps a "before-remove" version FIRST (5 Nov 2026: an
  // element deleted by mistake had no copy of its own — the Estimates app's
  // removal net, brought to Quotes): the version is built from the quote as
  // it stands at this moment, so the removed element is in it.
  const removeItem = (id) => {
    keepVersion("before-remove").catch(() => { /* the live row is the moving copy */ });
    setItems((its) => its.filter((it) => it.id !== id));
  };
  const reorderItems = (draggedId, targetId) =>
    setItems((its) => {
      if (draggedId === targetId) return its;
      const from = its.findIndex((it) => it.id === draggedId);
      const to = its.findIndex((it) => it.id === targetId);
      if (from === -1 || to === -1) return its;
      const next = [...its];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  // One step up or down the list — the card header's arrows. Same list
  // reorderItems (drag) edits; both land in quote.items, so every reader of
  // the order (summary rail, print, export) follows.
  const moveItem = (id, dir) =>
    setItems((its) => {
      const from = its.findIndex((it) => it.id === id);
      const to = from + dir;
      if (from === -1 || to < 0 || to >= its.length) return its;
      const next = [...its];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      return next;
    });
  const duplicateItem = (id) =>
    setItems((its) => {
      const src = its.find((it) => it.id === id);
      if (!src) return its;
      const idx = its.findIndex((it) => it.id === id);
      const clone = {
        ...src,
        id: uid(),
        label: src.label + " (copy)",
        tasks: src.tasks.map((t) => ({ ...t, id: uid() })),
        additional: src.additional.map((a) => ({ ...a, id: uid() })),
      };
      const next = [...its];
      next.splice(idx + 1, 0, clone);
      return next;
    });

  const grandTotal = useMemo(() => computeGrandTotal(items, rates, quote.scope), [items, rates, quote.scope]);

  const exportExcel = () => {
    const filename = quoteExcelFilename(quote);
    const html = buildQuoteExcelHtml(quote, items, rates, categoryOrder, sectionOrder);
    const plainText = buildQuoteCsv(quote, items, rates, categoryOrder, sectionOrder);
    // Same "always show a working fallback" pattern as Print/PDF above: a
    // script-triggered blob download can be silently blocked in a
    // sandboxed iframe, with no reliable way to detect that it failed.
    try {
      const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8;" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    } catch (e) { /* fall through to the preview modal below regardless */ }
    setExportCsv({ filename, html, plainText });
  };

  const overallStatus =
    quoteStatus === "error" || ratesStatus === "error" ? "error"
    : quoteStatus === "saving" || ratesStatus === "saving" ? "saving"
    : quoteStatus === "unavailable" || ratesStatus === "unavailable" ? "unavailable"
    : quoteStatus === "loading" || ratesStatus === "loading" || ratesStatus === "syncing" ? "loading"
    : "saved";

  // Nothing editable until this project's own row has arrived. The hook
  // cannot save an edit made before it has loaded, and the arriving row
  // then replaces whatever was typed — so for the length of one round trip
  // a keystroke here was silently lost. Worse for an EXISTING project: the
  // screen showed a blank quote for that moment, and an edit made against
  // it would have been saved as the whole quote. A brief blank (same as the
  // dashboard's own gate) is the only safe state to show.
  if (quoteStatus === "loading" || (quoteStatus === "error" && !quoteLoaded)) {
    // Not loaded yet, or the row could not be read: never show an editable
    // blank quote — an edit to it would be saved as the whole project.
    return (
      <div className="min-h-screen bg-neutral-100">
        {quoteStatus === "error" && (
          <div className="max-w-xl mx-auto mt-16 rounded-lg border border-red-300 bg-red-50 text-red-800 text-sm px-4 py-3" data-testid="quote-load-failed">
            <b>This project could not be loaded from the cloud.</b> The app keeps retrying on its own and writes nothing until it has loaded, so the saved copy is untouched. Check the connection, or go back to the dashboard and open it again.
            <div className="mt-2"><button onClick={onBack} className="text-xs font-semibold px-3 py-1.5 rounded bg-white border border-red-300 hover:bg-red-100">Back to dashboard</button></div>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-neutral-100 print:bg-white text-neutral-900 font-sans">
      <div className="print:hidden sticky top-0 z-30 bg-blue-950 text-white shadow-md">
        {/* Full width (Grady, 23 Oct 2026: "app too limited to the middle/centre. expand and make responsive"): the
            editor spans the WHOLE window (the 1900 px cap went on 6 Dec 2026 — Boma: "expand and fill the width more") and the
            header's button group wraps under the name when it must. */}
        <div className="w-full px-4 py-2.5 flex items-center gap-4 flex-wrap" data-testid="editor-header-row">
          <button
            onClick={onBack}
            className="flex items-center gap-1 px-2 py-2 rounded-lg hover:bg-blue-900 text-blue-200 hover:text-white text-sm flex-none transition-colors"
            title="Back to dashboard"
          >
            <ArrowLeft size={16} />
          </button>
          <div className="flex-[1_1_32rem] min-w-[18rem]">
            <div className="text-[10px] uppercase tracking-widest text-blue-300 font-semibold">Gradcon Concrete Constructions</div>
            {/* The client/owner is NOT edited here — it lives beside the
                project name on the Projects Dashboard (Dashboard.jsx), which
                is where projects are scanned by owner. */}
            <div className="flex items-center gap-1 w-full">
              <input
                value={quote.projectName}
                onChange={(e) => setQuote((q) => ({ ...q, projectName: e.target.value }))}
                onBlur={() => reviewProjectName(false)}
                onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                placeholder="Project name — click to edit"
                className="bg-transparent border-0 text-white font-semibold text-base flex-1 min-w-0 focus:outline-none focus:underline decoration-orange-400 placeholder:text-blue-400"
                data-testid="project-name"
              />
              <button type="button" onClick={() => reviewProjectName(true)} className="flex-none p-1 rounded text-blue-300 hover:text-white hover:bg-blue-900" title={quote.nameSource && quote.nameSource !== quote.projectName ? `Named by the address convention (typed: "${quote.nameSource}") — click for other options` : "Name this project by the address convention (number, street, suburb, postcode)"} aria-label="Address convention" data-testid="project-name-address">
                {addressReview && addressReview.loading ? <Loader2 size={14} className="animate-spin" /> : <MapPin size={14} />}
              </button>
            </div>
            {addressReview && addressReview.result && (
              <AddressOptions
                typed={addressReview.typed}
                result={addressReview.result}
                onChoose={(opt) => { const patch = applyNamePatch(quoteRef.current, opt, addressReview.typed); setQuote((q) => ({ ...q, ...patch })); setAddressReview(null); }}
                onKeep={() => { setQuote((q) => ({ ...q, ...keepNamePatch(q) })); setAddressReview(null); }}
                source={quote.nameSource}
                onRevert={() => { setQuote((q) => ({ ...q, projectName: q.nameSource, nameReviewedFor: q.nameSource })); setAddressReview(null); }}
                onClose={() => setAddressReview(null)}
              />
            )}
            {/* Quote SCOPE — set once for the project here, under the name so
                the header row keeps its width; any element can differ on its
                own card (Grady, 2 Oct 2026: "at project setup, one should be
                able to select materials only or labour only"). */}
            <label className="flex items-center gap-1.5 mt-0.5 text-[11px] text-blue-200" title="What this quote prices: labour and materials, labour only (materials supplied by others) or materials only (supply only). Any element card can differ from the project.">
              <span className="uppercase tracking-widest text-[10px] text-blue-300">Scope</span>
              <select
                value={SCOPE_KEYS.includes(quote.scope) ? quote.scope : "both"}
                onChange={(e) => setQuote((q) => ({ ...q, scope: e.target.value }))}
                className={`bg-blue-900 border border-blue-800 rounded px-1.5 py-0.5 text-[11px] font-semibold ${quote.scope && quote.scope !== "both" ? "text-orange-300" : "text-white"}`}
                aria-label="Quote scope"
              >
                {QUOTE_SCOPES.map((sc) => <option key={sc.key} value={sc.key} title={sc.label}>{sc.label}</option>)}
              </select>
            </label>
          </div>
          <div className="text-right flex-none">
            <div className="text-[10px] uppercase tracking-widest text-blue-300">Live Quote Total (ex GST){quote.scope && quote.scope !== "both" ? ` · ${scopeLabel(quote.scope)}` : ""}</div>
            <div className="font-mono tabular-nums text-2xl font-bold text-orange-400">{money(grandTotal)}</div>
          </div>
          <button
            onClick={() => {
              setPrintTarget("internal");
              // window.print() can be silently blocked (no-op, no throw) when
              // this app is embedded in a sandboxed iframe — try it, but
              // always also open the on-screen preview so there's a working
              // fallback regardless of whether the native dialog opened.
              try { window.print(); } catch (e) { /* fall through to preview */ }
              setPrintPreviewOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-sm font-medium transition-colors flex-none"
            title="Gradcon's own cost/material/labour breakdown, for internal use"
          >
            <Printer size={16} /> Internal Quote
          </button>
          <TenderChecklistButton quote={quote} open={checklistOpen} onToggle={() => setChecklistOpen((o) => !o)} />
          <button
            onClick={() => setRfq({ itemIds: null })}
            disabled={!(quote.items || []).length}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-sm font-medium transition-colors flex-none disabled:opacity-40"
            title="Request quotations: pick the elements and the package, choose contractors from the Register, approve one draft per contractor, send each separately"
            data-testid="rfq-button"
          >
            <Mail size={16} /> RFQ{Array.isArray(quote.rfqs) && quote.rfqs.length > 0 && <span className="text-orange-300">({quote.rfqs.length})</span>}
          </button>
          <button
            onClick={() => setDownloadOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-sm font-medium transition-colors flex-none"
            title="Download the whole project as one zip: a reference manual, the quote, the Estimates takeoff, the emails, the drawings and the attached files"
            data-testid="download-project-button"
          >
            <HardDriveDownload size={16} /> Download project
          </button>
          <button
            onClick={() => setDrive({ mode: "attach" })}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-sm font-medium transition-colors flex-none"
            title="This project's files in the office's Google Drive folder — browse, search, preview, attach"
            data-testid="drive-files-button"
          >
            <FolderOpen size={16} /> Files{allProjectFiles(quote).length > 0 && <span className="text-orange-300">({allProjectFiles(quote).length})</span>}
          </button>
          <button
            onClick={() => { setMarginsOpen((o) => !o); setTimeout(() => { const el = document.getElementById("margin-register"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 50); }}
            disabled={!(quote.items || []).length}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-sm font-medium transition-colors flex-none disabled:opacity-40"
            title="The margin register: every priced line with its rate, the subcontract quotes at their own, the overall rate"
            data-testid="margins-button"
          >
            <Percent size={16} /> Margins
          </button>
          <button
            onClick={() => {
              setPrintTarget("external");
              setExternalQuoteOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-sm font-medium transition-colors flex-none"
            title="The client-facing quotation letter — editable scope, inclusions/exclusions, terms and signature"
          >
            <Printer size={16} /> External Quote
          </button>
          <button
            onClick={() => {
              setPrintTarget("tender");
              setTenderQuoteOpen(true);
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-sm font-medium transition-colors flex-none"
            title="The full tender quotation document — Gradcon's real quotation layout, every line item and section editable, seeded from this quote and its estimating quantities, with a print preview. Never includes markup drawings."
          >
            <Printer size={16} /> Tender Quote
          </button>
          <button
            onClick={exportExcel}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-sm font-medium transition-colors flex-none"
            title="Export as a formatted spreadsheet (opens in Excel)"
          >
            <FileSpreadsheet size={16} /> Export Excel
          </button>
          <button
            onClick={() => setElementTypesOpen(true)}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-sm font-medium transition-colors flex-none"
          >
            <ListPlus size={16} /> Element Types
          </button>
          <button
            onClick={() => setRatesOpen(true)}
            disabled={ratesStatus === "loading"}
            title={ratesStatus === "loading" ? "Loading the rates…" : undefined}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 disabled:opacity-50 text-sm font-medium transition-colors flex-none"
          >
            <Settings2 size={16} /> Rates
          </button>
        </div>
      </div>

      <div className="print:hidden w-full px-4 py-4 flex items-center justify-between">
        <div className="flex items-center gap-3 text-xs text-neutral-500">
          <span>Date:</span>
          <input
            type="date"
            value={quote.projectDate}
            onChange={(e) => setQuote((q) => ({ ...q, projectDate: e.target.value }))}
            className="border border-neutral-200 rounded px-2 py-1 text-xs"
          />
          <span>Status:</span>
          <select
            value={normalizeStatus(quote.status) || QUOTE_STATUSES[0]}
            onChange={(e) => { const status = e.target.value; setQuote((q) => ({ ...q, ...statusChangePatch(q, status, liveRates) })); mateEvent("status", { project: quote.projectName || "", status }); }}
            title="Completed Estimating and every status after it pin this project's rates: the Rates Library stops changing its figures until it is re-priced or moved back to an open status"
            className={`border border-neutral-200 rounded px-2 py-1 text-xs font-semibold ${QUOTE_STATUS_STYLES[normalizeStatus(quote.status) || QUOTE_STATUSES[0]].text} ${QUOTE_STATUS_STYLES[normalizeStatus(quote.status) || QUOTE_STATUSES[0]].bg}`}
          >
            {QUOTE_STATUSES.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-3">
          {saveNote && (
            <span className={`text-xs font-medium ${saveNote.tone === "error" ? "text-red-600" : "text-emerald-700"}`}>{saveNote.text}</span>
          )}
          <SaveBadge status={overallStatus} />
          <button
            type="button"
            onClick={() => setVersionsOpen(true)}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"
            title="Every saved version of this quote — restore or download any of them"
          >
            <History size={14} /> Versions
          </button>
          <button
            type="button"
            onClick={handleSaveToComputer}
            className="flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"
            title="Save this quote as a file on this computer (opens a Save-as dialog where the browser allows it, otherwise goes to Downloads)"
          >
            <HardDriveDownload size={14} /> Save to computer
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="text-xs font-semibold px-3 py-1.5 rounded bg-orange-600 text-white hover:bg-orange-700"
            title="Save now: the live quote, its place on the Dashboard, Cost Planner's BOQ — and keep a version of it for good"
          >
            Save
          </button>
        </div>
      </div>
      {overallStatus === "error" && (
        <div className="print:hidden w-full px-4 pb-3">
          <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 text-red-800 text-sm px-4 py-3">
            <AlertTriangle size={18} className="flex-none mt-0.5" />
            <div>
              <b>Your changes are not reaching the cloud.</b> They are safe in this tab and the app keeps retrying on its own — but do not close this tab
              until the badge says <b>Saved</b>. To be sure, click <b>Save to computer</b> now and keep the file.
            </div>
          </div>
        </div>
      )}
      {versionsOpen && (
        <VersionsModal
          projectId={project.id}
          projectName={quote.projectName}
          autosaveMinutes={autosaveMinutes}
          onRestore={restoreVersion}
          onClose={() => setVersionsOpen(false)}
        />
      )}

      {/* the editor fills the window (Boma, 6 Dec 2026: "expand and fill the width more") — no centred cap; the summary rail widens with it */}
      <div className="print:hidden w-full px-4 pb-16 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] 2xl:grid-cols-[minmax(0,1fr)_460px] min-[2200px]:grid-cols-[minmax(0,1fr)_560px] gap-4 items-start" data-testid="editor-grid">
        <div className="space-y-3">
          <RateValidityBanner rates={liveRates} cleared={clearedNotices} onClear={clearNoticeOn} />
          {quote.source && quote.source.kind === "mail" && !isNoticeCleared(clearedNotices, NOTICE_IDS.inbox, quote.source.messageId) && (() => {
            // Created by the daily inbox scan (api/tender-inbox.js; Grady, 28 Oct 2026): say
            // who asked, when, how the deadline was set and where the email's files are.
            const src = quote.source; const n = mailFiles(quote).length;
            const when = src.receivedAt ? new Date(src.receivedAt).toLocaleString("en-AU", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "";
            return (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[12px] text-sky-950 flex items-start gap-2" data-testid="inbox-source">
                <div className="flex-1 min-w-0">
                  <span className="font-semibold">Created from the inbox</span>
                  {src.internal && <span className="ml-1 rounded bg-sky-200 px-1.5 py-0.5 text-[11px] font-semibold" data-testid="inbox-source-internal">{src.requestKind === "takeoff" ? "takeoff request" : "request"} from within Gradcon</span>}
                  {" — "}<span>{src.from}{src.via ? ` (forwarded by ${src.via})` : ""}{when ? `, ${when}` : ""}</span>
                  {src.subject && <span className="text-sky-800">{" · "}“{src.subject}”</span>}
                  <div className="text-[11.5px] text-sky-900 mt-0.5">
                    Deadline {quote.planner && quote.planner.deadline ? new Date(`${quote.planner.deadline}T00:00:00`).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" }) : "—"}
                    {" — "}{DEADLINE_SOURCE_LABEL[src.deadlineSource] || src.deadlineSource}{src.deadlineText ? ` (“${src.deadlineText}”)` : ""}.
                    {" "}{n > 0 ? `${n} attachment${n === 1 ? "" : "s"} copied from the email — under Files.` : "The email carried no drawings or documents."}
                    {" "}Check the name, client and deadline before pricing.
                    {src.messageId && <>{" "}<a className="underline" href={`https://mail.google.com/mail/u/0/#all/${encodeURIComponent(src.messageId)}`} target="_blank" rel="noopener">Open the email</a></>}
                  </div>
                </div>
                <ClearNoticeButton onClick={() => clearNoticeOn(NOTICE_IDS.inbox, src.messageId)} />
              </div>
            );
          })()}
          <TenderChecklist
            quote={quote}
            open={checklistOpen}
            me={workUser(portalUser())}
            onClose={() => setChecklistOpen(false)}
            onChange={(id, change) => setQuote((q) => ({ ...q, ...checklistPatch(q, id, change, workUser(portalUser())) }))}
            notify={{
              // step 08 "Notify Grady": the text from the quote's own figures, the server's SMS set-up, one approved send recorded on the quote
              draft: () => smsSummary(quote, items, rates),
              emailDraft: () => emailSummary(quote, items, rates, { portalUrl: portalLink(typeof location !== "undefined" ? location.origin : ""), by: workUser(portalUser()) }),
              status: () => notifyStatus(),
              mailStatus: () => mailSendStatus(),
              sendEmail: async ({ subject, text }) => {
                const r = await requestEmail({ subject, text });
                const by = workUser(portalUser());
                const rec = notifyRecord({ kind: "email", step: "notify", to: r.to || GRADY_EMAIL, text: `${subject}\n\n${text}`, by, provider: "gmail", messageId: r.id, segments: null });
                setQuote((q) => ({ ...q, ...notifyPatch(q, rec), ...checklistPatch(q, "notify", { done: true }, by) }));
                return rec;
              },
              send: async (text) => {
                const r = await requestSms(text);
                const by = workUser(portalUser());
                const rec = { ...notifyRecord({ kind: "sms", step: "notify", to: r.to, text, by, provider: r.provider, messageId: r.id, segments: r.segments }), copies: Array.isArray(r.copies) ? r.copies : [] }; // the copy numbers (masked) and whether each went
                setQuote((q) => ({ ...q, ...notifyPatch(q, rec), ...checklistPatch(q, "notify", { done: true }, by) }));
                return rec;
              },
            }}
          />
          {items.length > 0 && !isNoticeCleared(clearedNotices, NOTICE_IDS.trail, "trail") && (() => {
            // where you left off (lib/workTrail.js): done / total, the next element to work on, the last one touched
            const pr = workProgress(items); const me = workUser(portalUser());
            const jump = (id) => { // under the sticky header, with a short flash so the card is found at a glance
              const el = document.getElementById(`element-${id}`); if (!el) return;
              mateEvent("jump", { label: ((items.find((it) => it.id === id) || {}).label) || "" });
              window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - 120, behavior: "auto" });
              el.classList.add("ring-4", "ring-emerald-400", "rounded-xl"); el.setAttribute("data-jumped", "1");
              setTimeout(() => { el.classList.remove("ring-4", "ring-emerald-400", "rounded-xl"); el.removeAttribute("data-jumped"); }, 1600);
            };
            return (
              <div className="border border-emerald-200 bg-emerald-50 rounded-lg px-3 py-2 text-[12px] text-emerald-950 flex flex-wrap items-center gap-x-4 gap-y-1" role="status" data-testid="work-trail">
                <span><b>{pr.done} of {pr.total}</b> element{pr.total === 1 ? "" : "s"} ticked done</span>
                {pr.next ? <span>Next up: <button type="button" className="underline font-semibold" onClick={() => jump(pr.next.id)} data-testid="work-trail-next">{pr.next.label || "Untitled element"}</button></span> : <span className="font-semibold">Every element is done.</span>}
                {pr.last && <span className="text-emerald-800">Last worked on: <button type="button" className="underline" onClick={() => jump(pr.last.item.id)} data-testid="work-trail-last">{pr.last.item.label || "Untitled element"}</button> {workWhen(pr.last.at)}{pr.last.by && pr.last.by !== me ? ` by ${pr.last.by}` : ""}</span>}
                <span className="ml-auto flex items-center gap-2 text-[11px]" data-testid="work-trail-legend">
                  <span><span className="inline-block w-2.5 h-2.5 rounded-sm align-middle mr-1" style={{ background: "var(--t-entry-me, #047857)" }} />{me ? `typed by ${me}` : "typed by you"}</span>
                  <span><span className="inline-block w-2.5 h-2.5 rounded-sm align-middle mr-1" style={{ background: "var(--t-entry-other, #7c3aed)" }} />typed by others</span>
                </span>
                <ClearNoticeButton onClick={() => clearNoticeOn(NOTICE_IDS.trail, "trail")} />
              </div>
            );
          })()}
          <RateChangesPrompt
            changes={pendingChanges}
            quote={quote}
            liveRates={liveRates}
            cleared={clearedNotices}
            onClear={clearNoticeOn}
            onDecide={(changes, apply) => {
              setQuote((q) => ({ ...q, ...decideRateChangesPatch(q, liveRates, changes, apply) }));
              const kept = changes.length - apply.length;
              note(kept === 0 ? "This project now prices at the new Rates Library figures" : apply.length === 0 ? "Previous rates kept for this project — release them from the blue banner whenever you want today's figures" : `${apply.length} new rate${apply.length === 1 ? "" : "s"} applied, ${kept} kept at the previous figure${kept === 1 ? "" : "s"}`);
            }}
          />
          {/* trench mesh rows saved before metres entry (24 Nov 2026): now read as metres — listed, answered, clearable */}
          <StockMetresNotice
            items={items}
            rates={rates}
            cleared={clearedNotices}
            onClear={clearNoticeOn}
            onJump={(id) => { const el = document.getElementById(`element-${id}`); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); }}
            onAnswer={(rows, as) => {
              const byItem = new Map();
              rows.forEach((r) => byItem.set(r.itemId, [...(byItem.get(r.itemId) || []), r.key]));
              setItems((its) => its.map((it) => (byItem.has(it.id) ? byItem.get(it.id).reduce((acc, k) => (as === "m" ? confirmMetresPatch(acc, k) : lengthsToMetresPatch(acc, k)), it) : it)));
              note(as === "m" ? "Trench mesh confirmed as metres" : "That row is now its metres (lengths × 6) — priced as it was before");
            }}
          />
          {!locked && (
            <KeptRatesBanner quote={quote} liveRates={liveRates} cleared={clearedNotices} onClear={clearNoticeOn} onRelease={(keys) => { setQuote((q) => ({ ...q, ...releaseKeptRatesPatch(q, keys) })); note(keys ? "That rate now follows the Rates Library" : "Every rate now follows the Rates Library"); }} />
          )}
          {locked && !isNoticeCleared(clearedNotices, NOTICE_IDS.ratesPinned, pinnedSig) && (
            <div className="border border-blue-200 bg-blue-50 rounded-lg px-3 py-2 text-[12px] text-blue-950 flex items-start justify-between gap-3" role="status" data-testid="rates-pinned-banner">
              <div className="flex-1">
                <b>Rates pinned</b> on {new Date(quote.ratesFrozen.at).toLocaleDateString("en-AU", { day: "numeric", month: "short", year: "numeric" })} when this project was marked <b>{quote.ratesFrozen.status}</b>.
                {" "}Changes in the Rates Library do not touch this quote; a rate edited here changes this quote only.
                {frozenDrift.length > 0 && (
                  <span className="ml-1 text-amber-900">{frozenDrift.length} pinned rate{frozenDrift.length === 1 ? "" : "s"} now differ{frozenDrift.length === 1 ? "s" : ""} from the current library.</span>
                )}
              </div>
              {frozenDrift.length > 0 && (
                <button
                  type="button"
                  onClick={async () => {
                    if (!repriceArmed) { setRepriceArmed(true); setTimeout(() => setRepriceArmed(false), 4000); return; }
                    setRepriceArmed(false);
                    try { await keepVersion("before-reprice"); } catch { /* the live row is the moving copy; still re-price */ }
                    setQuote((q) => ({ ...q, ratesFrozen: freezeRates(liveRates, q.status) }));
                    note("Re-priced with the current rates — what you had before is kept as a version");
                  }}
                  className={`flex-none px-2.5 py-1.5 rounded-lg text-[11px] font-semibold ${repriceArmed ? "bg-red-600 hover:bg-red-700 text-white" : "bg-blue-900 hover:bg-blue-800 text-white"}`}
                  title="Replace the pinned copy with today's rates (the previous figures are kept as a version first)"
                >
                  {repriceArmed ? "Confirm — re-price this quote" : "Re-price with current rates"}
                </button>
              )}
              <ClearNoticeButton onClick={() => clearNoticeOn(NOTICE_IDS.ratesPinned, pinnedSig)} />
            </div>
          )}
          <ImportFlagsBanner
            flags={quote.importFlags}
            title={quote.easyBudget ? "Made from a Quick Quote budget — check these before you price it" : undefined}
            onDismiss={() => setQuote((q) => ({ ...q, importFlags: undefined }))}
          />
          <EstimateAppliedNote note={estNote} onClose={() => setEstNote(null)} />
          {estPending && estPlan && !estPlan.nothing && !publishIsSafe(estPlan).auto && (
            <EstimateUpdateBand pending={estPending} report={estPlan} onReview={() => setEstReview(true)} onDiscard={discardEstimate} />
          )}
          <HandoverBanner
            quote={quote}
            items={items}
            elementTypes={elementTypes}
            onPrefill={() => { setQuote((q) => (liveHandoverApplies({ ...q, ...HANDOVER_LIVE_ON }, { stale: staleBuild() }) ? liveHandover({ ...q, ...HANDOVER_LIVE_ON }, effectiveRates(q, liveRates)) : applyHandover(q, effectiveRates(q, liveRates)))); note("Crew sheets prefilled from the handover bands — live from here on; every figure stays editable"); }}
            onUndo={() => { setQuote((q) => undoHandover(q)); note("Handover prefill undone and switched off — cells you changed were kept"); }}
            onRenameItem={(id, label) => setItems((its) => its.map((it) => (it.id === id ? { ...it, label } : it)))}
            onSetOnCosts={(overheadPct, contingencyPct) => setQuote((q) => ({ ...q, overheadPct, contingencyPct }))}
            cleared={clearedNotices}
            onClear={clearNoticeOn}
          />
          {clearedCount(clearedNotices) > 0 && (
            <div className="text-[11px] text-neutral-500 px-1 flex items-center gap-2" data-testid="notices-cleared">
              <span>{clearedCount(clearedNotices)} notice{clearedCount(clearedNotices) === 1 ? "" : "s"} cleared on this project (a cleared notice returns on its own when what it says changes).</span>
              <button type="button" className="underline hover:text-neutral-800" onClick={() => setQuote((q) => ({ ...q, clearedNotices: restoreNotices(q.clearedNotices) }))} data-testid="notices-show-again">Show again</button>
            </div>
          )}
          <AddElementBar onAdd={addElement} elementTypes={elementTypes} categoryOrder={categoryOrder} packages={packages} targetPackage={packages.some((p) => p.id === addInto) ? addInto : (packages[0] ? packages[0].id : "")} onTargetPackage={setAddInto} stages={STAGE_OPTIONS} targetStage={addStage} onTargetStage={setAddStage} />
          <PackagesBar packages={packages} totals={packageTotals} onAdd={addPackage} quote={quote} />
          {items.length > 0 && <GroupByToggle value={groupBy} onChange={setGroupBy} />}
          {items.length > 1 && (
            <button type="button" onClick={() => setAutoSortOpen(true)} data-testid="auto-sort-button" title="Put the elements in the catalogue's construction order — you see the proposed order first" className="print:hidden mb-3 ml-2 inline-flex items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-2.5 py-1 text-xs font-medium text-neutral-700 hover:bg-neutral-50">
              Auto-sort elements…
            </button>
          )}
          {autoSortOpen && <AutoSortModal items={items} quote={quote} elementTypes={elementTypes} onApply={applyAutoSort} onClose={() => setAutoSortOpen(false)} />}
          {estReview && estFresh && <EstimatePublishReview quote={quote} fresh={estFresh} rates={rates} elementTypes={elementTypes} onApply={applyEstimate} onApplyToCopy={copyEstimate} onClose={() => setEstReview(false)} />}
          {packages.length === 0 && (
            <ProjectGeometryPanel
              items={items}
              rates={rates}
              estimateGeometry={quote.estimateGeometry}
              scope={quote.scope}
              onChangeItem={updateItem}
              assumptions={quote.assumptions}
              onChangeAssumptions={(assumptions) => setQuote((q) => ({ ...q, assumptions }))}
              openToken={basisOpenToken("project")}
            />
          )}
          {itemsByPackage(quote, items).map(({ pkg, items: group }, gi, groups) => (
            <div key={pkg ? pkg.id : "__unassigned"} className="space-y-4" data-testid="package-group" data-package={pkg ? pkg.id : ""}>
              {packages.length > 0 && (
                <PackageBand
                  pkg={pkg} quote={quote} index={gi} count={packages.length}
                  totals={packageTotals.find((t) => t.id === (pkg ? pkg.id : null))}
                  onRename={(name) => pkg && renamePackage(pkg.id, name)}
                  onRemove={() => pkg && removePackage(pkg.id)}
                  onMove={(dir) => pkg && movePackage(pkg.id, dir)}
                  onMargin={(v) => pkg && setPackageMargin(pkg.id, v)}
                  onColour={(hex) => pkg && setPackageColour(pkg.id, hex)}
                  collapsed={!isPkgOpen(pkg)}
                  onToggle={pkg ? () => toggleFold(pkg.id) : null}
                />
              )}
              {/* the package's OWN geometry (its counts, runs and areas; the assumptions stay on the project) */}
              {packages.length > 0 && pkg && isPkgOpen(pkg) && group.length > 0 && (
                <ProjectGeometryPanel
                  items={group} rates={rates} estimateGeometry={quote.estimateGeometry} scope={quote.scope} onChangeItem={updateItem}
                  title={`Package geometry — ${packageName(pkg)}`} subtitle="This package's counts, lengths and areas — its own $/no., $/lm, $/m² and $/m³"
                  accent={packageColour(quote, pkg)} totalLabel="Package total" testId="package-geometry"
                  assumptions={packageAssumptions(pkg)} onChangeAssumptions={(a) => setPackageAssumptions(pkg.id, a)}
                  openToken={basisOpenToken(pkg.id)}
                  assumptionsTitle={`Assumptions — ${packageName(pkg)}`} assumptionsNote="What this package's figures assume. They print under the package on the quote report and reach the Tender Notes prefixed with the package's name; the project-wide assumptions stay on the Project Geometry panel above."
                />
              )}
              {isPkgOpen(pkg) && stageGroupsOf(group).map((sg) => { const stTotals = sg.key ? computeStageTotals(quote, sg.items, rates, quote.scope, items)[0] : null; return (
              <div key={sg.key || "__all"} className="space-y-4" data-testid={sg.key ? "stage-group" : undefined} data-stage={sg.key || undefined}>
              {sg.key && <StageBand stage={sg} totals={stTotals} />}
              {sg.items.map((item) => { const idx = items.indexOf(item); return (
            <ElementCard
              key={item.id}
              item={item}
              rates={rates}
              onChange={(next) => updateItem(item.id, next)}
              onRemove={() => removeItem(item.id)}
              onDuplicate={() => duplicateItem(item.id)}
              onRfq={() => setRfq({ itemIds: [item.id] })}
              onPickFromDrive={pickDriveFile}
              rateChanges={changesByElement[item.id]}
              onMoveUp={idx > 0 ? () => moveItem(item.id, -1) : null}
              onMoveDown={idx < items.length - 1 ? () => moveItem(item.id, 1) : null}
              onReorder={reorderItems}
              onLabourRateChange={setLabourRate}
              onMaterialRateChange={setMaterialRate}
              onLibraryRateChange={setLibraryRate}
              onOpenLibrary={openLibrarySection}
              libraryNotes={libraryNotes}
              projectScope={quote.scope}
              handover={quote.handover}
              packages={packages}
              onAssignPackage={(pid) => assignPackage(item.id, pid)}
              packageColour={pkg ? packageColour(quote, pkg) : undefined}
              stage={elementStage(item, items, quote)}
              onStage={(key) => setElementStage(item.id, key)}
              sellBasis={quote}
            />
              ); })}
              </div>
              ); })}
              {/* the package's OWN margin register — its lines, its rate; the project's register below stays whole */}
              {packages.length > 0 && pkg && isPkgOpen(pkg) && group.length > 0 && (
                <MarginRegister
                  items={group} rates={rates} quote={quote} scope={quote.scope} pkg={pkg}
                  setProjectMargin={setProjectMargin} setElementMargin={setElementMargin} setRowMargin={setRowMargin} setPackageMargin={setPackageMargin}
                  onAddCustomLine={addCustomLine} onCustomLine={setCustomLine} onRemoveCustomLine={removeItem} onCustomRowCost={setCustomRowCost}
                  open={!!pkgRegOpen[pkg.id]} onToggle={() => setPkgRegOpen((o) => ({ ...o, [pkg.id]: !o[pkg.id] }))}
                />
              )}
              {packages.length > 0 && pkg && isPkgOpen(pkg) && group.length === 0 && <div className="text-[12px] text-neutral-400 px-2">No elements in this package yet — add one above with this package chosen, or move one here from its card.</div>}
            </div>
          ))}
          {packages.length > 0 && (
            <div className="rounded-xl border border-neutral-200 bg-white shadow-sm overflow-hidden" data-testid="project-geometry-combined" data-collapsed={projGeoOpen ? "0" : "1"}>
              <button type="button" onClick={() => setProjGeoOpen((o) => !o)} className="w-full flex items-center justify-between gap-3 px-4 py-2.5 text-left bg-neutral-900 text-white" data-band="geometry" aria-expanded={projGeoOpen} data-testid="project-geometry-fold">
                <span className="text-xs font-semibold uppercase tracking-wide">Project geometry — whole project · {packages.length - [...summaryExcluded].filter((id) => packages.some((p) => p.id === id)).length} of {packages.length} packages</span>
                <span className="text-[11px] text-neutral-300">{tickedItems.length} element{tickedItems.length === 1 ? "" : "s"} across the ticked packages · the project-wide assumptions {projGeoOpen ? "▴" : "▾"}</span>
              </button>
              {projGeoOpen && (
                <ProjectGeometryPanel
                  items={tickedItems}
                  rates={rates}
                  estimateGeometry={quote.estimateGeometry}
                  scope={quote.scope}
                  onChangeItem={updateItem}
                  assumptions={quote.assumptions}
                  onChangeAssumptions={(assumptions) => setQuote((q) => ({ ...q, assumptions }))}
                  openToken={basisOpenToken("project")}
                  title="Project geometry — whole project"
                  subtitle="The ticked packages combined — untick a package on the Quote Summary and its elements leave this panel; every package keeps its own geometry under its band"
                  totalLabel="Project total"
                />
              )}
            </div>
          )}
          {items.length > 0 && (
            <MarginRegister
              items={items} rates={rates} quote={quote} scope={quote.scope}
              setProjectMargin={setProjectMargin} setElementMargin={setElementMargin} setRowMargin={setRowMargin}
              onAddCustomLine={addCustomLine} onCustomLine={setCustomLine} onRemoveCustomLine={removeItem} onCustomRowCost={setCustomRowCost}
              open={marginsOpen} onToggle={() => setMarginsOpen((o) => !o)}
              excludedPackages={summaryExcluded}
            />
          )}
          {items.length === 0 && (
            <div className="text-center py-16 text-neutral-400 border-2 border-dashed border-neutral-200 rounded-xl">
              Pick an element above to add it — every applicable material, reo, formwork and labour line for that
              element type rolls down here, exactly like the estimating workbook.
            </div>
          )}
        </div>

        <div className="lg:sticky lg:top-20">
          <QuoteSummary
            items={items}
            onReorder={reorderItems}
            rates={rates}
            categoryOrder={categoryOrder}
            sectionOrder={sectionOrder}
            scope={quote.scope}
            gfa={quote.gfa}
            setGfa={(v) => setQuote((q) => ({ ...q, gfa: v }))}
            overheadPct={quote.overheadPct}
            setOverheadPct={(v) => setQuote((q) => ({ ...q, overheadPct: v }))}
            contingencyPct={quote.contingencyPct}
            setContingencyPct={(v) => setQuote((q) => ({ ...q, contingencyPct: v }))}
            quote={quote}
            setProjectMargin={setProjectMargin}
            setElementMargin={setElementMargin}
            setRowMargin={setRowMargin}
            setPackageMargin={setPackageMargin}
            excludedPackages={summaryExcluded}
            onToggleSummaryPackage={toggleSummaryPackage}
            requestAdvice={requestAdvice}
            groupBy={groupBy}
          />
        </div>
      </div>

      <PrintQuoteReport
        quote={quote}
        items={items}
        rates={rates}
        categoryOrder={categoryOrder}
        sectionOrder={sectionOrder}
        visible={printPreviewOpen}
        onClose={() => setPrintPreviewOpen(false)}
        isPrintTarget={printTarget === "internal"}
      />

      <ExternalQuoteReport
        quote={quote}
        items={items}
        rates={rates}
        visible={externalQuoteOpen}
        onClose={() => setExternalQuoteOpen(false)}
        onChange={(externalQuote) => setQuote((q) => ({ ...q, externalQuote }))}
        onChangeAssumptions={(assumptions) => setQuote((q) => ({ ...q, assumptions }))}
        isPrintTarget={printTarget === "external"}
      />

      <TenderQuoteReport
        quote={quote}
        items={items}
        rates={rates}
        visible={tenderQuoteOpen}
        onClose={() => setTenderQuoteOpen(false)}
        onChange={(tenderQuote) => setQuote((q) => { const its = tenderStageSync(q.tenderQuote, tenderQuote, q.items || []); return its !== (q.items || []) && its.length ? { ...q, tenderQuote, items: its } : { ...q, tenderQuote }; })}
        onChangeAssumptions={(assumptions) => setQuote((q) => ({ ...q, assumptions }))}
        isPrintTarget={printTarget === "tender"}
      />

      {exportCsv && (
        <ExportExcelModal
          filename={exportCsv.filename}
          html={exportCsv.html}
          plainText={exportCsv.plainText}
          onClose={() => setExportCsv(null)}
        />
      )}

      {basisAsk && (
        <BasisPushNotice
          push={{ stage: "where", payload: basisPush.payload, projectName: quote.projectName || basisPush.projectName, destinations: basisDestinations(quote), suggested: basisLastDestination(quote, basisPush.payload) }}
          onWhere={applyBasis}
          onDiscard={onBasisDiscard}
        />
      )}
      {ratesOpen && <RatesModal rates={rates} setRates={setRates} lockedFor={locked && hasFrozenRates(quote) ? quote.ratesFrozen : null} onClose={() => setRatesOpen(false)} />}

      {downloadOpen && <DownloadProjectModal quote={quote} items={items} rates={rates} project={project} elementTypes={elementTypes} onClose={() => setDownloadOpen(false)} />}
      {rfq && (
        <RfqModal
          quote={quote}
          items={quote.items || []}
          rates={rates}
          projectScope={quote.scope}
          elementTypes={elementTypes}
          initialItemIds={rfq.itemIds}
          projectId={project.id}
          user={portalUser() || ""}
          onClose={() => setRfq(null)}
          onSent={(records, sent) => {
            const by = workUser(portalUser());
            setQuote((q) => { let next = q; for (const record of records) next = { ...next, ...rfqPatch(next, record) }; const note = [(q.checklist && q.checklist.rfq && q.checklist.rfq.note) || "", ...records.map((r) => `${r.package}: ${r.recipients.map((d) => d.orgName).join(", ")}`)].filter(Boolean).join(" · "); return { ...next, ...checklistPatch(next, "rfq", { done: true, note }, by) }; });
            recordRegisterContacts(sent.map((d) => ({ orgId: d.orgId, subject: d.subject, threadId: d.threadId, messageId: d.messageId })), by).catch(() => {});
            mateEvent("rfq", { count: sent.length, packages: records.map((r) => r.package).join(", ") });
          }}
        />
      )}
      {drive && (
        <DriveFilesDrawer
          quote={quote}
          patchQuote={patchQuoteFieldsLocal}
          mode={drive.mode}
          accept={drive.accept || null}
          copyTarget="markup"
          projectId={project.id}
          onPick={(file, copied) => { if (drive.resolve) drive.resolve(copied); setDrive(null); }}
          onClose={() => { if (drive.resolve) drive.resolve(null); setDrive(null); }}
        />
      )}
      {elementTypesOpen && (
        <ManageElementTypesModal customTypes={customTypes} setCustomTypes={setCustomTypes} onClose={() => setElementTypesOpen(false)} />
      )}
    </div>
  );
}
