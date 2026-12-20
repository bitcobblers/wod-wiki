---
domain: journal
specFile: e2e/live-app/daily-note-authoring-and-persistence.e2e.ts
routes: [/journal, /day/:date, /plan, /note/:noteId, /page/:slug]
personas: [Athlete]
viewports: [desktop]
priority: P0-gate
workflows: [process:daily-note-authoring]
concepts: [idea:note, idea:page-placement, idea:storage-adapter]
adrs: ['0006', '0010']
oracle: both
---

# JRN-02 — Daily note authoring and persistence

The journal day page (`/day/:date`) is the athlete's primary writing surface.
An unseeded date must render a clean empty state without auto-seeding a template,
a seeded date must load its Note, lines typed into the editor or flushed via
`Ctrl+S` / WYSIWYG controls must reach IndexedDB across SPA navigation, hard
reloads, and inline workout launches, and cloning a placed Note must preserve
lineage without inheriting the source Note's named-page slug. All isolated dates
are far-future (`2099-07-01..06`) so they never collide with real entries.

### JRN-02.01 — An unseeded date renders an empty state while a seeded date loads its Note into the day editor
> beat: Prove · views: [/day/:date] · concepts: [idea:note, idea:storage-adapter]

Given an athlete with an unseeded date 2099-07-04 and a Note seeded for 2099-07-01:
1. Athlete opens unseeded '/day/2099-07-04', then opens seeded '/day/2099-07-01' and reads the day editor.
- expect [persistence]: unseeded '/day/2099-07-04' mounts no auto-seeded editor and emits zero `NOTE_NOT_FOUND` or console errors.
- expect [ui]: '/day/2099-07-01' renders the seeded line 'Bike 40min zone 2' and reflects the journal date in the page heading.
- expect [console]: the browser console stays clean.

### JRN-02.02 — A line typed before autosave survives navigation
> beat: Drive · views: [/day/:date, /journal] · concepts: [idea:note, idea:storage-adapter]

Given an athlete whose journal holds a Note seeded for 2099-07-02:
1. Athlete opens '/day/2099-07-02' and types the line 'Cooldown: mobility flow + stretch'.
2. Athlete immediately clicks the back control to '/journal' before the save debounce settles.
3. Athlete reopens '/day/2099-07-02'.
- expect [persistence]: the persisted IndexedDB content for the day contains 'Cooldown: mobility flow + stretch' — navigation never drops the final write.
- expect [ui]: the reopened day editor shows the typed line.
- expect [console]: the browser console stays clean.

### JRN-02.03 — Authored content survives a full page reload
> beat: Prove · views: [/day/:date] · concepts: [idea:note, idea:storage-adapter]

Given an athlete whose journal holds a Note seeded for 2099-07-03:
1. Athlete opens '/day/2099-07-03' and logs the line 'Score: 6 rounds + 4'.
2. Athlete hard-reloads '/day/2099-07-03' (full page navigation).
- expect [persistence]: the persisted IndexedDB content for the day contains 'Score: 6 rounds + 4'.
- expect [ui]: the reloaded day editor shows the authored line.
- expect [console]: the browser console stays clean.

### JRN-02.04 — Same-line typing without newline survives immediate hard navigation and /plan window resolves dated entries
> beat: Sense · views: [/day/:date, /plan] · concepts: [idea:note]

Given an athlete whose journal holds a Note seeded for today's date:
1. Athlete opens today's journal day editor, appends ' — Mobility finisher' on the same line without pressing Enter, and immediately navigates to '/plan' via full page load (`page.goto('/plan')`).
2. Athlete inspects the rewritten `/journal?mode=plan` window and reopens today's day editor.
- expect [functional]: '/plan' resolves today's dated entry inside the default 2-week planning window without a contradictory `0 of 0` status strip.
- expect [persistence]: the reopened day editor retains ' — Mobility finisher' persisted via unload staging.
- expect [console]: the browser console stays clean.

### JRN-02.05 — Explicit Ctrl+S flush, live WYSIWYG task/table edits, and inline workout launch persist cleanly
> beat: Drive · views: [/day/:date] · concepts: [idea:note, idea:storage-adapter]

Given an athlete whose journal holds a Note seeded for 2099-07-05 with a task checkbox, a GFM table, and a `time` workout block:
1. Athlete opens '/day/2099-07-05', toggles the WYSIWYG task checkbox, edits a GFM table cell inline ('Squat' -> 'Front Squat'), appends single-line text without pressing Enter, and presses `ControlOrMeta+s`.
2. Athlete clicks the workout block's inline Play/Run control on '/day/2099-07-05'.
- expect [persistence]: Step 1 persists `- [x] Warmup mobility`, `Front Squat`, and the single-line `Ctrl+S` draft into IndexedDB without blurring the editor.
- expect [functional]: Step 2 launches the inline workout Session (`Stop` control visible) with zero `NOTE_NOT_FOUND` or console errors.

### JRN-02.06 — Cloning a placed Note clears the inherited named-page slug, preserves lineage backlink, and lists both Notes on the shared Journal day
> beat: Prove · views: [/note/:noteId, /page/:slug, /day/:date] · concepts: [idea:page-placement]

Given an athlete whose journal holds a Note seeded for 2099-07-06:
1. Athlete opens `/note/journal%2F2099-07-06`, places it on named page `e2e-orig-<stamp>`, then opens `Clone`, verifies the named-page slug field starts empty, assigns `e2e-clone-<stamp>`, and submits the clone.
2. Athlete inspects the cloned `/note/:noteId` header and opens `/day/2099-07-06` across a hard reload.
- expect [ui]: Step 1 redirects to a fresh UUID `/note/:noteId` displaying `/page/e2e-clone-<stamp>` and `Cloned from`, never inheriting `/page/e2e-orig-<stamp>`.
- expect [persistence]: Step 2 lists `2 notes` on `/day/2099-07-06` across reload with a clean browser console.

### JRN-02.07 — Dismissing Add property on Escape writes no placeholder property and user-authored Note rename persists across reloads and body edits
> beat: Prove · views: [/note/:noteId] · concepts: [idea:note]

Given an athlete with a user-authored workout Note at `/note/:noteId`:
1. Athlete clicks `Add property` in the frontmatter properties widget and immediately presses `Escape`.
2. Athlete clicks the Note header `Rename note` control (`note-header-rename-btn`), enters `'Renamed E2E Benchmark'`, submits the rename dialog, reloads the page, and then appends `'Finisher: 20 Air Squats'` and presses `ControlOrMeta+s`.
- expect [persistence]: Step 1 dismisses the unpersisted draft property row without writing `property:` into the Markdown document or IndexedDB.
- expect [persistence]: Step 2 updates the Note heading to `'Renamed E2E Benchmark'`, retains it across a full page reload, and preserves it after subsequent body edits with a clean browser console.
