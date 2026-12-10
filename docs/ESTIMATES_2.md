# Estimates 2.0 — where it stands

The brief (10 Dec 2026) asks for the Estimates tool to become a drawing-driven takeoff workspace, built
on the existing calculators, in seven phases. This file is the running record: what is built and
tested, what is not, and the rules the work is held to. It is updated with each increment; nothing in
it is claimed that a test did not show.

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

## Phase 1 — stability and prefill (BUILT, tested, not merged)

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

## Phases 2–7 — NOT built

Nothing below exists yet. Each is a substantial piece of work and will be done as its own tested
increment on this branch.

| Phase | Scope | Main dependencies already in the app |
|---|---|---|
| 2 — workspace | The five-area Estimates 2.0 shell behind a layout switch (command bar, navigator, central views, inspector, results), resizable panels, command palette. | The blueprint layout (`renderBlueprintWorkspace`), navigator, inspector, undo, tags, register filters. |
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
