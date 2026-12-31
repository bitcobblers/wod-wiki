# QA Remediation Plan — Open Defect Ledger WW-340…WW-399

**Verified against `main` @ `58a4cc60b` (2026-12-31).** Source ledger: `.factories/qa/tooling/runs/latest/issues.json`
(279 tracked · 27 open · 252 resolved). Live dashboard: <https://pages.golos.casa/serge/wod-wiki-qa/?tab=issues>.

Every open issue was re-verified against HEAD code (not just the QA notes) by four parallel read-only
audits — runtime, casting, properties, analytics/journal/notebooks/feeds. Root causes below cite files at HEAD.

---

## 1. Headline findings

1. **Only 11 of 27 open issues are real app bugs needing code.** 8 are QA-harness artifacts (the app behaves as
   designed; the dogfood charter, probe heuristics, or DevTools `fill` produce the signal), 2 could not be
   reproduced at HEAD, 6 are product/design decisions, not defects.
2. **The single "high" issue (WW-396) is a tool artifact.** The WQL-explorer "first character rotates to the end"
   is produced by chrome-devtools-mcp's `browser_fill` → Puppeteer `Locator.fill`, which rewrites the DOM behind
   CodeMirror's back for contenteditables. Every user-reachable typing path produces the correct text. A genuine
   but low-severity echo race in `useExplorerQueryState` was found underneath it (see Wave 2).
3. **The only data-corrupting cluster is runtime session identity (WW-348/349/370/371).** Duplicate partial
   sessions with identical `startTime` double-count in WQL analytics; Raw Events / Splits misreport offsets.
   PR #1273 claimed WW-348/349 fixed but its `event.defaultPrevented` guard is unreachable on `/run/*`
   (listener registration order) and it never touched the unload-finalize path or the UUID re-keying.
4. **Three "fixes" in recent PRs did not hold**: #1273 → WW-348, WW-349, WW-361; #1272/#1273 → WW-398's
   unconditional feed card. Each needs a different approach than the original PR took.
5. **`https://wod.wiki/journal`, `/dashboards`, `/efforts` return HTTP 404 in production** (GitHub issue #1119,
   open since Nov 12). JS browsers recover via the `404.html` → sessionStorage → `/` bounce, but crawlers,
   unfurlers and link checkers see 404. `scripts/generate-static-shells.ts` enumerates only guide pages and the
   *retired* `/collections/<slug>` route — not the live `VIEW_REGISTRY` routes.
6. **QA re-files "re-reproduced" findings under new IDs** (WW-399 = WW-361, WW-394 = WW-377) instead of updating
   the existing entry, inflating the open count and splitting history.

---

## 2. Classification of all open issues

Class key — **A** real bug, needs code · **B** not reproducible at HEAD, needs QA re-verify · **C** QA-side
false positive (fix lives in `wod-wiki-qa` or docs, not app code) · **D** design/product decision.

| ID | Sev | Class | Domain | Effort | Root cause (file#symbol at HEAD) | Wave |
|---|---|---|---|---|---|---|
| WW-348 | med → **high** | A (+D) | runtime | M | `RuntimeTimerPanel.tsx#handleUnload` finalizes a partial on every `beforeunload`; `WallClockPage.tsx#prepareRun` re-keys the resumed run to a fresh UUID because `IndexedDBNotePersistence.ts#startSession` refuses existing ids | 1A |
| WW-349 | med → **high** | A | runtime | M (shared) | Same as WW-348; supersede-delete only in `handleComplete.then` (races teardown); `launchWorkoutRun.ts#launchResumedCheckpointRun` mints id Z; `activeRunStore` clears are no-ops on id mismatch → stale banner | 1A |
| WW-370 | med | A | runtime | S + M | `WaitingToStartBlock.ts` `emitSegmentOnMount: true` emits a metrics-less "Start" segment, then the pop emits a second one; offsets anchored at runtime creation (`QueryService.ts#sessionCompletedAt`, `ResultsSpreadsheetGrid.ts#buildSpreadsheetRows`), not Start; Raw Events Time prefers wall-clock span over `Elapsed` | 1B |
| WW-371 | low | A | runtime | S | Same anchoring as WW-370(2): `sessionStart` seeded from `run.timestamp` = Ready-gate mount segment | 1B |
| WW-397 | med | A | runtime/editor | S | Unterminated ` ```time ` fence → `sectionParser.ts` types it `code` with no diagnostic; `whiteboard-linter.ts` has a WW-137 branch for demoted lines but none for unclosed dialect fences | 1B |
| WW-380 | med | **C** | runtime/editor | S (QA) | Stored `rawContent` is intact. Probe read `.cm-content` DOM text, which `markdown-syntax-hiding.ts` strips of `#{1,6} ` on every line but the caret line | 0 |
| WW-361 | med | **C** | casting | S (QA) | Receiver is stateless by design; charter captures "library" *after* pushing preview RPC; pychromecast bridge never sends the sender replies (`select-block` → `rpc-workbench-update active`). Shared PNG is actually the Preview panel | 0 |
| WW-399 | med | **C** | casting | — | Exact duplicate of WW-361 | 0 (merge) |
| WW-375 | low | A | casting | S | `CastLibraryPrototypePage.tsx` `useState('synthetic')`, never persisted; presets force synthetic | 2 |
| WW-384 | low | A | casting | S | `ChromecastRemoteControl.tsx` `actionBtnClass` → `h-10` (40px) / compact `h-9` (36px); D-pad passes | 2 |
| WW-391 | low | D | casting | S (docs) | `/proto/cast-library` simulator has no clock state to persist by design; the real sender already adopts the CAF session on reload (`CastButtonRpc.tsx`) and shows `GlobalHaltedRunBar` | 3 |
| WW-377 | low | D | properties | S rename / M dialog | `EffortDetailPage.tsx` `handleClone` → `patchPropertyCloneSource` hardcodes `<slug>-custom`; a prompt-capable `duplicateAsNew(slug,label)` exists with **zero callers**. Behaviour is spec-codified (PRP-01.03) | 3 |
| WW-394 | low | D | properties | — | Exact duplicate of WW-377 | 0 (merge) |
| WW-378 | low | A | properties | S | `entryMapper.ts#toEntry` effort-note branch derives `discipline` only from `sourcePath` `markdown/efforts/<disc>/…`; user clones have `sourcePath: 'effort/<slug>-custom'` → `undefined` → `entryGrouping.ts` falls back to "General" | 2 |
| WW-388 | med | **B** | properties | S (defensive) | Not reproducible at HEAD (subagent tried 10 click delays × 4 viewports, zero errors). All CM dispatches are in effects/microtasks. Suspect: probe dispatching into `__codemirrorView` during `measure()`, or the stale `:5173` dev server | 2 (guard only) |
| WW-393 | med | **C** (+D) | properties | S (QA) / S (parity) | `NoteContextNav` renders nothing inline (`return null`) — publishes to L3 "Connections" via `setL3Connections`; EffortDetailPage computes "Used in" correctly. EquipmentDetailPage's inline section (added in `6bcc5ae3d`) is the outlier | 0 (+3 parity) |
| WW-340 | low (13 runs) | **C** | analytics | S (docs) | Route retired by policy (ADR-0010 ticket-09; `routes.test.tsx` pins *no redirect matrix*). Charter already says `/dashboards`; agent sourced it from `PROTOTYPE_NOTES.md:104,111,121,159` | 0 + 2 (docs) |
| WW-374 | med | A | analytics | S | `InlineClauseEditor.tsx#renderOption`: `selected` class branch beats `active`, `↵` only when `!selected && active` → ArrowUp wraps to the selected last row *invisibly*; `highlight=-1` on open | 2 |
| WW-389 | low | **C** | analytics | S (QA) | `wod-probe.js` loading heuristic `/^(loading\b|…)/i` matches the static sentence "Loading sample data adds 56 sample notes…" (`SampleDataPrompt.tsx:149`) | 0 |
| WW-395 | low | **C** | analytics | S (QA) | Same as WW-396 | 0 |
| WW-396 | **high** → low | **C** + A(low) | analytics | S (QA) + S–M (app) | Rotation = Puppeteer `Locator.fill` DOM rewrite. Underneath: `useExplorerQueryState.ts` URL→draft effect treats the router's echo of our own last write as an external restore when the draft is mid-edit | 0 + 2 (echo) |
| WW-385 | low | D | journal | S | `CreateJournalNoteDialog` has no `defaultPageSlug` prop; `/page/:slug` not in JRN-03 spec. Feature | 3 |
| WW-386 | med | A | journal | S | `NamedPagePage.tsx:106` renders the literal `<h1>/page/{slug}</h1>` | 2 |
| WW-387 | low | D | notebooks | M–L | `NotebookLink` has no `parentId`/`position`; only `PagePlacement` carries order. Feature | 3 (backlog) |
| WW-392 | low | C/D | journal | S | `NavbarBreadcrumb.tsx:44-45` hides the L1 label on mobile only when a sub-crumb exists — intentional (root route would otherwise have no mobile title) | 3 |
| WW-398 | low | A | feeds | S | `feedCatalog.ts` pushes the `local` "My Published Feed" card unconditionally; `publisher.ts#collectPublicStorageState` throws when 0 public notebooks | 2 |
| WW-390 | med | **B** | feeds | S once reproduced | Immutable-revision throw sites exist in all adapters but no restore path to them was exercised; QA had no seed bundle | 0 (env) |

Outside the ledger (GitHub):

| # | State | Class | Note | Wave |
|---|---|---|---|---|
| #1119 | OPEN, **live in prod** | A | `scripts/generate-static-shells.ts` enumerates guide pages + retired `/collections/*`; add finite `VIEW_REGISTRY` routes (`/journal`, `/dashboards`, `/efforts`, `/notebooks`, `/feeds`, `/settings/*`, `/tags`, …) | 2 |
| #1068 | OPEN (Oct) | ? | IndexedDB-denied unhandled rejection — no handler grep hit in `main.tsx`/`storage.ts`; needs a 30-min repro | 0 (verify) |
| #1067 | OPEN (Oct) | ? | E2E production Cast round-trip — overlaps WW-361 charter work in `castRig.ts` | 0 (verify) |
| #1239–#1248 | OPEN ×10 | done | QA-pipeline review; all addressed by PRs #1249/#1256 + `wod-wiki/qa#80,82` on Dec 21, never closed | 4 (close) |

**Totals:** A = 11 (+1 secondary, +1 GitHub) · B = 2 · C = 8 · D = 6.

---

## 3. Waves

Waves 0, 1 and 2 touch **disjoint files** and can run concurrently as separate PR trains. Wave 3 is gated on
product decisions. Wave 4 is closure. Each wave lists its PR strategy, file ownership (for collision-free
parallel worktrees), and the gate it must pass before merge (per `AGENTS.md` pre-push MR gate).

### Wave 0 — Stop the noise (QA side, `wod-wiki-qa` repo) — **start immediately, ~1 day**

Closes or silences 8 of 27 open issues with **zero app blast radius** and stops every nightly run from re-filing
them. One PR per item in `/home/serge/Projects/wod-wiki-qa`.

| Issue | Change |
|---|---|
| WW-361 / WW-399 | `cast_tv_tools.py` + `dogfood.py` + `assets/domains.md`: screencap `library` immediately after `rpc-library-state` (before preview RPC); after each `tv_keyevent`, reply like a real sender (`select-block` → `rpc-workbench-update {mode:'active'}`, `library-browse back` → `{mode:'idle'}` + fresh `rpc-library-state`); assert on `uiautomator dump` text, not PNG byte-equality. Document the expected sequence in `docs/cast-tv-testing.md`. |
| WW-380 | `assets/wod-probe.js`: read the CM6 doc (`view.state.doc.toString()` via `ui_editor_inspect`) or IDB `notes.rawContent`, never `.cm-content` textContent; note that decorations hide `## `. |
| WW-389 | `assets/wod-probe.js`: `ready_while_loading_visible` must require an indicator (`[aria-busy="true"]`, `role="progressbar"`, `.animate-spin`, or text ≤ 48 chars ending in `…`). |
| WW-395 / WW-396 | `devtools_client.py` / charter: on CodeMirror surfaces replace `browser_fill` with `browser_click` → `Ctrl+A` → `browser_type_text` (CDP key events), or navigate via `?q=`. |
| WW-393 | Charter ANL/PRP probe: open the L3 surface (`openL3Surface`) and assert `[data-testid="l3-connections"]` contains "Used in" — same contract as PRP-02.03. |
| WW-340 | `assets/domains.md`: add a "retired → expect 404" list (`/analytics/explorer`, `/dashboard`, `/feed`, `/collections/*`, …) so the agent stops probing. |
| WW-391 | Charter CST-04: test mid-playback reload on the real `/run/*` route (`GlobalHaltedRunBar`), not `/proto/cast-library`. |
| WW-390 | Provide the WW-390 seed bundle + store snapshot to the QA environment so the restore path is actually exercised. |
| ledger | Synthesizer: when a finding's `known_issue` matches an open ID, **update** that entry instead of minting `WW-n+1`; merge WW-399→361, WW-394→377. |
| verify | Triage #1068 and #1067: reproduce or close with a note. |

**Exit:** next `main` dogfood run reports 0 new findings for WW-340, 361, 380, 389, 395, 396; ledger `openCount` ≤ 19.

### Wave 1 — Runtime session integrity — **start immediately, 2–3 days, two parallel tracks**

The only cluster that writes bad data. Re-triage WW-348/349 from medium to **high**: duplicate partial sessions
double-count volume in every WQL `sum:` dashboard.

**Track 1A — One logical run keeps one session id (WW-348, WW-349)** · owns `WallClockPage.tsx`,
`launchWorkoutRun.ts`, `RuntimeTimerPanel.tsx`, `IndexedDBNotePersistence.ts#startSession`, `resultRecorder.ts#flushPendingUnloadResults`,
`activeRunStore.ts`.

- Checkpoint on `beforeunload`; finalize partial on **`pagehide` only**, so cancelling the leave prompt no
  longer aborts the run (removes the unreachable `defaultPrevented` branch).
- On checkpoint hydration, reuse `cp.sessionId` as the effective result id: seed `preparedJournalSessions` from
  the existing row, flip it to `status:'in-progress'`, and `clearHaltedRun(cp.sessionId)` so no partial row or
  "saved on reload" banner exists while the run is live. Every later exit upserts the same row.
- `launchResumedCheckpointRun` stops minting a third id; clears become effective.
- Add the missing acknowledgement as a one-line non-blocking "Restored from reload · 0:14" toast (the (D) half
  of WW-348 — in-place paused hydration is the intended #1273 design).
- **Tests (Tier 2a):** extend `WallClockPage.guard.test.tsx` and replace the mocked
  `ww-308-348-349-354-357-358.regression.test.tsx` WW-348 case with one that seeds a persisted partial + checkpoint +
  marker, dispatches `beforeunload`/`pagehide`, and asserts (a) no abort when `defaultPrevented`, (b) exactly one
  session id after hydration, (c) marker cleared. Existing `RuntimeTimerPanel.haltedRun.test.tsx` cases
  (WW-012/120/142/184) assert staging on `beforeunload` — retarget them to `pagehide`.

**Track 1B — Honest Raw Events / Splits + fence diagnostic (WW-370, WW-371, WW-397)** · owns
`packages/lang/src/runtime/blocks/WaitingToStartBlock.ts`, `packages/ui/src/widgets/OutputStatementsTable.tsx`,
`ResultsSpreadsheetGrid.tsx`, `packages/wql/src/QueryService.ts#sessionCompletedAt`, `packages/ui/src/extensions/whiteboard-linter.ts`.

- `WaitingToStartBlock.ts` → `emitSegmentOnMount: false`. Every consumer (`persistCheckpointNow`,
  `hasFiredRunStartedRef`, `entryMapper`, `VisualStateComponents`) already skips `waiting-to-start`. This alone
  leaves one Start row and anchors `rows[0]` at the Start click.
- Raw Events / Splits: use the `Elapsed` metric (fallback span) for Time; compute Offset from the session-root
  span start; wall-clock Total as a secondary value only.
- Linter: for a `code` section whose opening line is a clean dialect fence (` ```time|wod|whiteboard|log `) emit
  "Workout fence is not closed — add a closing ``` line" with a quick-fix; render that hint where Run/Playground
  are gated on `workoutBlockIds`.
- **Tests (Tier 1a/2b):** `ww-051-split-spans.test.ts` + `WaitingToStartBlock.test.ts` (exactly one
  `waiting-to-start` segment); `buildSpreadsheetRows` unit test with `run.timestamp` before first split → offset 0;
  `extensions.test.ts` unterminated-fence case; Storybook `play()` for Raw Events with a paused fixture.

**Exit:** QA retest of RUN-03/RUN-04 charters on `main` shows exactly one session row per run, one Start row,
Offset ≤ Duration, and a linter warning on an unclosed fence.

### Wave 2 — Small verified app fixes — **start immediately, parallel with 0 and 1, ~2 days**

All S, all in disjoint files, one PR per row (or grouped by area). Each ships with the listed test.

| Issue | Change | Files | Test |
|---|---|---|---|
| WW-386 | Replace literal H1 with humanized title (`titleCase(slug)`), route as eyebrow; set `crumbTitle` | `NamedPagePage.tsx`, nav crumb | Tier 2a host test: no `/page/` in H1 |
| WW-378 | In `entrySearch.ts` overlay registry `baseAttributes.discipline/met/intensityTier` onto the note-derived entry (one site, no YAML re-parse) | `entrySearch.ts`, `entryMapper.ts` | `entryMapper.test.ts` + `entryGrouping.test.ts` for `effort/x-custom` |
| WW-374 | `InlineClauseEditor.tsx#renderOption`: render active affordance even when `selected`; seed `highlight` to the selected row on open (APG combobox); update `composer.test.tsx:65-71` | `packages/ui/src/composer/*` | Tier 1a: ArrowUp from `last 8w` is visible |
| WW-398 | Hide/empty-state the `local` card when `outbound.publicNotebooks === 0`; disable export with the same predicate | `feedCatalog.ts`, `DataSection.tsx`, `PublishFeedDialog.tsx` | extend `ww-343-345-352-354.regression.test.tsx` |
| WW-384 | `actionBtnClass` → `min-h-11` (both variants); compact Up/Down → `min-h-11` | `ChromecastRemoteControl.tsx` | `toHaveClass('min-h-11')`; add `/proto/cast-library` to `MOBILE_SURFACE_GATES` |
| WW-375 | Read `?data=live` via `useSearchParams` + `localStorage['wodwiki.proto.castLibrary.dataMode']`; presets change only the path | `CastLibraryPrototypePage.tsx`, `docs/cast-tv-testing.md` (+ one paragraph for WW-391) | Tier 2a: `/proto/cast-library?data=live` shows "Live local library" |
| WW-396 (echo) | `useExplorerQueryState.ts`: track `lastWrittenQRef`; short-circuit the URL→draft effect when `q === lastWrittenQRef.current` | `useExplorerQueryState.ts` | Tier 2a: type `"sum:totalVolume{} by {w…"` at 0 ms delay, draft unchanged |
| WW-388 (guard) | `safeDispatch(view, tr)` helper that defers when `view.updateState !== 0`; wrap the four effect-driven dispatches (`NoteEditor.tsx` ~1707/1816/1851/1883) | `NoteEditor.tsx` | Tier 3: `scoped-property-override-sheets.e2e.ts` with `assertCleanConsole()` |
| WW-340 (docs) | Rewrite `PROTOTYPE_NOTES.md:104,111,121,159` to `/dashboards` + "retired, 404s by design"; fix `Link.stories.tsx:75` href | `PROTOTYPE_NOTES.md`, `Link.stories.tsx` | none (pinned by `routes.test.tsx`) |
| #1119 | `generate-static-shells.ts`: enumerate finite `VIEW_REGISTRY` routes (`ROUTE_PATTERNS` minus param routes); drop retired `/collections/*` | `scripts/generate-static-shells.ts` | unit test on the route list; curl `wod.wiki/journal` → 200 after next `prod` tag |

**Exit:** all rows merged; `bun run test` green; next `main` dogfood marks WW-386, 378, 374, 398, 384, 375 resolved.

### Wave 3 — Product decisions — **decided 2026-12-31 (Serge)**

| Issue | Decision | Status |
|---|---|---|
| WW-377 / WW-394 | **(b) Naming dialog** — `EditorDialog` prefilled from `patchPropertyCloneSource`, calling the existing zero-caller `duplicateAsNew(slug, label)`; also fixes the latent re-clone collision (`referenceNotes.ts#commitReferenceNote`). Update PRP-01.03 spec + E2E; expose the dialog via `useWebMCP` + `uiToolSpecs.ts` (`check:agent-parity`). ~M. | **Wave 3a** (follow-on PR) |
| WW-393 parity | **(a) L3-only everywhere.** QA probe fixed in Wave 0; **remove** EquipmentDetailPage's inline `equipment-inline-backlinks` section (added in `6bcc5ae3d`) so Effort and Equipment both surface "Used in" through the L3 Connections panel (the PRP-02.03 contract). Retire `TEST_IDS.EQUIPMENT_INLINE_BACKLINKS`. | **Wave 3b** |
| WW-387 | **(a) Backlog + ADR** choosing the primitive (parent-notebook vs. program-as-page), **plus (c)** a guide recipe documenting "program = Page with ordered placements" using primitives that exist today. Close the ledger item as feature/backlog. | **Wave 3c** (ADR + docs only) |
| WW-385 | **(c) Empty state becomes the CTA** — `/page/:slug` empty state offers "Place your first note on this page" with a picker for existing notes **and** "New note" (via a new `defaultPageSlug` prop on `CreateJournalNoteDialog`). Add a JRN-03 beat for `/page/:slug`. ~M. | **Wave 3d** |
| WW-392 | **(c) Hide only where a title exists.** Audit each root route (`/journal`, `/notebooks`, `/efforts`, `/dashboards`, `/feeds`, `/tags`, `/plan`, `/sessions`) for a mobile-visible header title; hide the L1 crumb label (`hidden sm:inline` + `aria-label`) only on routes that have one. | **Wave 3e** |
| WW-391 | **(a)+(b)** charter → real `/run/*`; persist `dataMode`/`browserPath` on the simulator. | ✅ done — Wave 0 (charter) + Wave 2B (`?data=live` + path) |
| WW-348 UX half | **(a)** non-blocking "Restored from reload · paused at MM:SS" toast; no modal. | ✅ done — Wave 1A |
| WW-398 | **(a)** keep the `local` card as the on-ramp, empty-state it at 0 public notebooks, disable export with the same predicate. | ✅ done — Wave 2A (follow-up: `LibraryRow`'s `LIBRARY_PUBLISH_LOCAL_FEED` row CTA is still ungated on `/feeds`) |
| WW-374 | **(a)+(b)** visible active affordance on selected rows **and** APG highlight seeding on open. | ✅ done — Wave 2B |
| Promotion gate | **Stay advisory** — only `has_open_critical` blocks `prod`; "high" does not. | decided |
| Ledger re-triage | WW-348/349 → **high**; WW-396 → **low/closed**; WW-340 → closed (QA); WW-399 → merge into 361, WW-394 → into 377. | Wave 4 (one-time ledger edit) |

### Wave 4 — Verify and close — **after Waves 0–2 land on `main`**

1. Run a full `main` dogfood; confirm `new_issues_count = 0` for every Wave 0/1/2 ID and `resolved_issues_count` covers them.
2. Graduate regression coverage: move WW-348/349/370/371 from exploratory repro to permanent Tier 1a/2a tests (done in-wave); prune any `e2e/regression/ww-*.e2e.ts` that are now green (#1247's recommendation).
3. Close GitHub QA Review issues **#1239–#1248** with a comment linking PRs #1249, #1256, `wod-wiki/qa#80/#82`, `wod-wiki/deploy#1`.
4. Close #1067/#1068 or convert to ledger IDs if still live.
5. Update `docs/cast-tv-testing.md`, `docs/deployment.md` (static shells), and this document's status column.

---

## 4. Housekeeping

- **Kill the stale Vite dev server** on `:5173` (PID 1638479, >1 day old) — `AGENTS.md` "Stale dev servers hold the ports"; it serves an outdated public-dir snapshot and is a suspected contributor to WW-388's console error.
- **QA synthesizer** never populated `rootCause[]` on `issue_upserts` — ✅ fixed in Wave 0 (`RootCauseEntry` accepts `file#symbol`; prompt requires it).
- **`generate-static-shells.ts`** generated shells for the retired `/collections/<slug>` route — ✅ fixed in Wave 2B (#1119): now enumerates the 25 finite `ROUTE_PATTERNS` routes with a drift-guard test.
- **`wod-wiki-qa` main checkout WIP** — ✅ reconciled 2026-12-31: `stash → ff-merge qa/wave-0-noise-reduction → stash pop`; 5 conflicts resolved (kept WIP's richer `domains.md` binding points + correct outer-scope `tv_tools`/`tv_cleanup` wiring and `SessionBudgetTracker`; kept Wave 0's receiver-contract note, corrected Phase-1 ordering, `casting_prompt_note()`; **dropped WIP's `tv_note`** which encoded the old library-after-preview RPC order that caused WW-361, and Wave 0's inner `build_tv_tools` wiring which lacked `nonlocal tv_cleanup` so its cleanup never ran). WIP left uncommitted as before; stash kept as backup.
- **Factory repos moved to GitHub (private, under `SergeiGolos`)** — `wod-wiki-qa` (main + wave branch + tag), `wod-wiki-ontology` (main + `feat/five-level-graph-schema`); local `origin` now GitHub, Gitea kept as `gitea` remote. `wod-wiki-deploy` is created but **empty** — its Gitea source (`wod-wiki/deploy`) needs auth to mirror: `git clone --mirror https://git.golos.casa/wod-wiki/deploy.git && cd deploy.git && git push --mirror git@github.com:SergeiGolos/wod-wiki-deploy.git`. Still on golos.casa (hosting, not git): container images `git.golos.casa/serge/wod-wiki-qa:latest`, Gitea Actions workflows in both repos, `GITEA_BASE_URL` in `.factories/qa/factory.yaml`, pages/dashboard at `pages.golos.casa`.
- **`wod-wiki-qa/AGENTS.md`** points at `bun run --cwd ../wod-wiki-ontology ontology:scan` for drift checks; that script does not exist in the ontology repo (graph-schema layout) — update the pointer.
- **Ledger one-time merge** WW-399→WW-361, WW-394→WW-377 in `.factories/qa/tooling/runs/latest/issues.json` (Wave 0's synthesizer fix prevents recurrence but does not rewrite history).

---

## 5. Execution status

| Wave | Branch / where | Status |
|---|---|---|
| 0 — QA side | `wod-wiki-qa` **local `main` @ `3bcf3cf`** (Wave 0 ff-merged, pytest 81 passed with the WIP layered on top) — now `https://github.com/SergeiGolos/wod-wiki-qa` (private; branch `qa/wave-0-noise-reduction` + tag `v0.1.0` also pushed) | ✅ **active for the next dogfood run** — the factory's `wod-qa-agent` venv is an editable install of this checkout. 9 WIP files remain uncommitted on top (backup in `git stash` entry 0 + branch `scratch/wip-snapshot`). |
| 1A — session identity | `qa/wave-1a-session-identity` (2 commits) | ✅ merged into `qa/remediation-waves-1-2` |
| 1B — events + fence lint | `qa/wave-1b-events-fence-lint` (3 commits) | ✅ merged |
| 2A — playground fixes | `qa/wave-2a-playground-fixes` (5 commits) | ✅ merged |
| 2B — ui + build fixes | `qa/wave-2b-ui-build-fixes` (5 commits) | ✅ merged |
| integration | `qa/remediation-waves-1-2` — 22 commits over `main` (18 fix/test/docs + 4 merges), 53 files; full MR gate green | **PR #1277** — https://github.com/bitcobblers/wod-wiki/pull/1277 |
| 3a–3e — decided follow-ons | new branches after the PR lands | ⏳ next |
| 4 — verify & close | after `main` dogfood | ⏳ |

```
Day 0  ─ Wave 0 PRs (wod-wiki-qa) ─┐
       ─ Wave 1A (session id) ─────┼─ all disjoint; three PR trains in parallel worktrees
       ─ Wave 2 rows (S each) ─────┘
Day 1  ─ Wave 1B (events + lint) ── starts once 1A's WallClockPage changes are drafted (shares no files)
       ─ @Serge: Wave 3 decisions (30 min)                                             ← DONE
Day 2  ─ Wave 3 "do it" rows (WW-377b, WW-385) ─ after WW-386 lands
Day 3  ─ main dogfood → Wave 4 closure; tag prod; verify wod.wiki/journal → 200
```

Open-count trajectory: **27 → 19** (Wave 0 merges/closes 8) **→ 8** (Waves 1–2 resolve 11 incl. #1119 side-fixes)
**→ 2 open decisions** (WW-387 backlog, plus any Wave 3 "keep" rows closed as designed).
