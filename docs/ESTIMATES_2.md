# Estimates 2.0 — where it stands

The brief (10 Dec 2026) asks for the Estimates tool to become a drawing-driven takeoff workspace, built
on the existing calculators, in seven phases. This file is the running record: what is built and
tested, what is not, and the rules the work is held to. It is updated with each increment; nothing in
it is claimed that a test did not show.

**State on 11 Dec 2026: phases 1 and 2 are LIVE (merged to `main` at Boma's instruction that day). The new
workspace is off until someone switches it on; the re-publish rules of phase 1 apply to every project.
Phases 3–7 are not built.**

## The rules this work is held to

- **Branch `feature/estimates-v2`.** Nothing here is merged into `main` or deployed until Boma says so.
  (A push of the branch makes a Vercel *preview*; a preview still talks to the live database — it is
  not a place to test saving, deleting or publishing against real projects.)
- **Mock data only.** Every browser test runs on a local build with an empty or mocked store. No live
  project is opened for writing, no migration is run on the live database.
- **Backwards-compatible.** A quote or takeoff saved before a change reads and prices as it did.
  Where an older record lacks something a new rule needs, the rule degrades to the careful answer
  (keep, list, ask) — never to a guess.
- **Regression first.** `npm run verify` (both suites) was green at the start (baseline: commit
  `c7dfcfb`, no failures) and is green at every commit on this branch.
- **A backup exists** from before any of this: database schema `backup_20261210` (see CLAUDE.md,
  "Sign-in", rule 7) and the file handed to Boma the same day.

## Phase 1 — stability and prefill (BUILT, tested, live since 11 Dec 2026)

| Item (brief section) | What changed | Proof |
|---|---|---|
| Prefill order (12) | A new import lands in the catalogue's construction order — package, stage, `CATEGORY_ORDER`, `SECTION_ORDER`, the type's place in `ELEMENT_TYPES`, then natural numbering (PF2 before PF10). `src/lib/elementOrder.js`; no second order list anywhere. | verify "Order: …"; `test-republish.mjs` step 1 |
| Auto-sort (12) | **Auto-sort elements…** in the editor: the proposed order is shown first, Apply moves the cards and nothing else; a `before-autosort` version is kept. An existing quote is never re-ordered on its own. | verify; probe step 4 (every card byte-identical after the sort) |
| Re-publish reconciles (13) | A second publish no longer REPLACES the Estimates-made cards. Cards are matched by a stable identity; only what Estimates wrote last time is moved; crew days, quote amounts, margins, package, stage, provisional, scope, drawings, custom rows, Done and a renamed card are untouched; a figure retyped in Quotes is kept and listed as a conflict; a card whose element left the takeoff stays until removed. `src/lib/estimateReconcile.js`. | verify "Re-publish: …" (three checks); probe steps 2–3 |
| Source identity (13) | Each imported card records the takeoff elements it was built from and each one's contribution (`item.source.elements[]`), and what Estimates wrote (`estQtys`, `estMeasure`, `estLabel`). | verify; probe step 1 |
| Publishing preview (13) | A publish that cannot be applied safely waits on the project: a band says why, the review lists new / updated / removed / conflicts with quantities before → after and the direct cost before → after, with a tick per change. Apply to this quote, **apply to a copy (new revision)**, or not now. | probe step 3 |
| Protected quotes (13) | A quote that is Completed Estimating, Quoting, Submitted, Tendered, Successful, Unsuccessful or Deadline Missed is never changed on its own; applying to it needs an explicit tick, and the copy route leaves it exactly as it went out. Later publishes go to the open revision. | verify; probe steps 5–6 |
| No write behind the editor (13, 18) | A publish for the project the editor holds is applied by the editor through its own state (the pattern the assumptions push uses). Elsewhere it is applied only when safe, with a checked write. | verify wiring check |
| `writeQuote` (18) | It IS the checked write now: the dashboard's copy moves only when the row landed, and no list entry is added for a row that did not. | verify wiring check |
| Save badge (18) | "Checking the cloud…" while a remembered copy is on screen; a status the badge does not know is never shown as "Saved". | verify wiring check |
| `localCopySynced` (18) | A browser copy whose own save time cannot be read is never counted as held by the cloud (so it is never a candidate for removal when room is freed). | verify (pinned) |

**Known limits of phase 1, said plainly**

- Cards are matched per element TYPE, because the bridge combines same-type takeoff elements into one
  card. Splitting a combined card back into one card per takeoff element is not built.
- A quote imported before this change has no record of what Estimates wrote. On its first re-publish
  Estimates' figures are taken where the publish carries them, and any other quantity on the card is
  kept and listed for a look. From then on it is tracked exactly.
- "Concurrent editing does not silently overwrite another user's changes" (brief 18, 20) is only
  partly met: takeoffs, the project list and the library write conditionally; a QUOTE row is still
  last-save-wins between two browsers. That needs a revision check on the row and is not done.
- IndexedDB, a durable pending-save queue and offline recovery (brief 18) are not built.

## Phase 2 — the Estimates 2.0 workspace (BUILT, tested, live since 11 Dec 2026 — off by default)

A THIRD layout for Estimates, beside the classic and blueprint layouts, which both stay exactly as they
were. It is **off unless switched on** (Settings → "Estimates 2.0 workspace (preview)", or the
**✦ Estimates 2.0** button in the Estimates header) and its **Layout** menu switches back at any time.
It is the same takeoff, the same calculators and the same register: the workspace measures nothing and
saves nothing into a takeoff. Only the layout — and, per browser, the panel sizes — changes.

| Item (brief section) | What it is | Proof |
|---|---|---|
| Application shell (4, 5) | A two-row command bar in Gradcon charcoal and lime: project switcher, job number and revision, a search-and-command box, save status, review progress, Save, Publish; then the six views (the same tabs), Undo / Redo, Scope finder, Assumptions, Help, panel toggles, focus mode and the Layout menu. | browser test: the bar, the six views, the colours |
| Navigator (4) | The element list grouped by element type, level, zone, pour or review status, each group with its count, its own concrete and steel subtotal, warnings and reviewed count; groups fold; a status dot per element; the search and multi-select of the blueprint layout unchanged. | verify (grouping adds up, natural order) · browser test |
| Inspector (4) | Status chip, Mark reviewed / Clear review, the element's level / zone / pour tags typed in place, "Lines" (the register filtered to this element), Duplicate — above the drawing, totals, warnings and calculation trace it already had. Every action goes through the cards' own functions. | browser test |
| Live results (4) | A strip along the bottom: concrete, reinforcement, formwork (m² and lm apart), excavation, spoil, mesh sheets, blinding, vapour barrier, elements, lines, warnings — the register's own figures, moving as you type. It opens into four tabs: the selected element's lines (click one to open the section that owns it), every unresolved warning (click to jump), totals by material, and the review list with what a publish still needs. | browser test: tiles equal the register functions before and after an edit |
| Resizable panels (4) | Drag the dividers; double-click resets; each panel hides (buttons, Alt [ · Alt ] · Alt \\); the calculator always keeps at least 640 px. Sizes are remembered in this browser only (`gradcon-est-v2-layout`). | verify (limits) · browser test (drag, hide, reload) |
| Command palette (5) | Ctrl K (⌘K): go to a view, jump to an element by name or id, add an element, save, undo, group the navigator, open a panel, switch layout. | verify (ranking) · browser test |
| Focus mode (4) | The calculator alone; full screen where the browser allows it (the portal frame now does). Esc leaves. | browser test |
| Screens (5) | Ultrawide: the calculator takes the room. 1366 laptop: the panels give way. Tablet (≤ 1100 px): the side panels become drawers. | browser test at 2560, 1366 and 1024 px |
| Motion (5) | Short transitions only (120–250 ms); none at all when the device asks for reduced motion. | browser test |
| Honest placeholders | "Drawings — phase 3" is shown in the view bar, greyed, and says it is not built. | verify · browser test |

**How it is put together (and why it is easy to take out)**

- Three new files hold all of it: `portal/estimates-v2.js` (pure logic, run in Node by `npm run verify`),
  `portal/estimates-v2-ui.js` (the screen half) and `portal/estimates-v2.css` (the skin — every rule
  scoped under `body[data-ui="v2"]`).
- The existing Estimates page gained three tags and ONE guarded call, `v2Hook(…)`, at six places. With
  the workspace off the call does nothing; with it on, a fault inside the workspace is caught and
  logged and can never stop a calculator, a save or a render (the browser test throws one on purpose).
- The portal gained the Settings switch and permission for the app frame to go full screen.
- A takeoff's saved shape is untouched (`estimateStateSnapshot` is pinned by verify).

**Tested**: `npm run verify` green (4 new checks); `test-est-v2.mjs` — 71 checks on a made-up takeoff with a
mocked store (no live data); and five existing browser tests re-run on the same build with nothing
changed (typing and sync 13, register 15, assumptions 35, full browser storage 16, re-publish 32).

**Known limits of phase 2, said plainly**

- It dresses the blueprint layout's one-element-at-a-time workspace. The other five views (Project,
  Elements, Register, Publish & Export, Orders) are the same pages in the new skin, not redesigned.
- No drawing view, no split view of drawing and calculator, no 3D beyond the pad footing — those are
  phases 3 and 5.
- No dark theme.
- "Grady's mate" and the Gradcon AI button float over the portal; the results strip keeps clear of the
  AI button, but the mate can still sit over the bottom-left corner until he is dragged or closed.
- Not tried on a real tablet or with a touch screen — only at tablet width in a desktop browser.
- Keyboard: Ctrl K works once Estimates has the keyboard (the workspace takes it on opening; a click
  in the portal's own bar hands it back to the portal).

## How to go back (any time, in order of how far)

1. **Just the look** — in Estimates: **Layout ▾ → Classic** (or Blueprint). Or Settings → untick
   "Estimates 2.0 workspace (preview)". Nothing else is needed; no data is involved.
2. **Take phase 2 out of the live site** — it is one commit (`3d50015`). `git revert` it on `main` and
   push; phase 1 stays. The checkpoint **`backup/2026-12-10-estimates-v2-phase1`** (`8bbf611`) is phase 1
   alone, as tested.
3. **Take both phases out** — the live site as it was before them is commit `c7dfcfb` (sign-in stage 1,
   dormant). Revert the commits after it on `main`, or roll the site back to that
   deployment from the Vercel dashboard's Deployments list, which needs no code change.
4. **The live site before any of this week's work** — branch **`backup/2026-12-10-pre-signin`**
   (commit `df81a26`).
5. **The data** — nothing in phases 1–2 changes stored data, so there is nothing to restore. If it were
   ever needed: the snapshot of 10 Dec 2026 is in the database under `backup_20261210` and in the file
   handed to Boma that day. It is never restored automatically.

## Phases 3–7 — NOT built

Nothing below exists yet. Each is a substantial piece of work and will be done as its own tested
increment on this branch.

| Phase | Scope | Main dependencies already in the app |
|---|---|---|
| 3 — drawing takeoff | PDF viewer (pdf.js is already a dependency), drawing files in the file store (never in the takeoff row), per-page and per-viewport calibration, length / polyline / area / rectangle / circle / count / cut-out tools, snapping, edit handles. | `markupStore.js` (files in the bucket), the sketch pad's stroke → polygon reader, `shapeArea` / `shapeBounds`. |
| 4 — structural integration | A measurement feeds a calculator field through one mapping layer (slab area and perimeter, footing and beam runs, counts for pads / piles / columns, wall lengths and faces), re-entrant corner candidates from a traced polygon, register rows that jump to their measurement. | Every calculator's manual-area / run / count inputs; `reentrantSection`; `openingsTotals`; the register's `openLineSource`. |
| 5 — 3D | The pad-footing viewer extended across the library; isolate, explode, clip. | `buildElementScene`, `portal/estimates-3d`. |
| 6 — revisions and AI | Revision overlay and compare, measurements flagged on superseded sheets, AI suggestions as evidence-linked drafts. | AI Engine jobs, the takeoff / spec readers, the Scope finder. |
| 7 — final verification | Full regression, browser tests, performance, data integrity, security review. | — |

## What has to be decided before phase 3

- **Where drawings are stored once sign-in is tightened.** Today the file store is public. Stage 2 of
  sign-in locks it; drawing takeoff should be built against the locked store, not the open one.
- **A test database.** The brief asks for one. None exists; tests here use a mocked store. A separate
  Supabase project for previews is a cost and a setup step that is the office's to approve.
- **Size.** The portal is one large page by design (each app is carried inside it). A PDF takeoff
  module must load on demand, like the 3D viewer, not be inlined.
