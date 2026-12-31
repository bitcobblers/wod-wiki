---
domain: runtime
specFile: e2e/live-app/readonly-intake-and-provenance-run.e2e.ts
routes: [/subscribe, /notebooks, /notebook/:slug, /notebook/:slug/:item, /note/:noteId, /journal, /day/:date, /run/:runtimeId, /sessions, /results/:sessionId, /settings/sync]
personas: [Athlete]
viewports: [desktop]
priority: P0-gate
workflows: [process:live-workout-run]
concepts: [idea:session, idea:provenance, idea:runtime-stack, idea:portable-markdown]
adrs: ['0002', '0005', '0009', '0011']
oracle: both
---

# RUN-02 — Read-only Intake & Single Archival Provenance Run

Running a workout delivered by an index-first read-only Feed must never mutate the upstream markdown or spawn a duplicate Journal Note clone per run. Instead, `ensurePinnedExternalWorkout` + `prepareJournalSessionRun` pins ONE immutable local archival copy (`retention: 'session-pinned'`) under canonical `upstreamId`, records the completed `Session` directly against `upstreamId` on today's Journal calendar `Page` (`session.pageId` + `notebook_links`) and `/results/:sessionId`, renders logged workouts on `/note/:upstreamId`, and preserves both the pinned local workout copy and its completed `Session` even after unsubscribing the Feed (`upstreamStatus: 'unsubscribed'`).

### RUN-02.01 — Athlete runs a read-only Feed Note, pinning one archival copy under upstreamId that survives Feed unsubscribe
> beat: Prove · views: [/subscribe, /notebook/:slug, /day/:date, /note/:noteId, /results/:sessionId] · concepts: [idea:provenance, idea:session]

Given a peer Feed delivering one read-only workout Seed Note ('Hero WOD', a 0:03 AMRAP in 'notebook/peer-run-source') and the 25× fast clock installed:

1. Athlete opens '/subscribe?source=<peer-feed-url>' and accepts the intake banner with default index-first Subscribe.
- expect [persistence]: the Feed registers under its manifest name ('E2E Readonly Run Feed') without eagerly downloading chunk rows (`upstreamId` lands in `notes` as an `indexed` stub with empty `rawContent` `''`).
2. Athlete opens '/notebook/peer-run-source', sees the 'Hero WOD' index preview, opens its row overflow actions, and triggers Start workout (`library-action-run`).
- expect [persistence]: the run pins ONE immutable archival copy under `upstreamId` (`retention: 'session-pinned'`, zero duplicate Journal Note clone) and opens '/day/:date' with the session timer mounted.
3. Athlete advances through the Ready-to-Start gate and lets the 0:03 AMRAP complete under the fast clock.
- expect [functional]: 'Workout Complete' review opens and closes cleanly.
- expect [persistence]: the completed `Session` (`session.noteId === upstreamId`) links to today's Journal calendar `Page` and `notebook/journal:session:<sessionId>`, and `/sessions` + `/results/:sessionId` surface the execution.
4. Athlete opens `/note/:upstreamId` and inspects the header badge, `Logged Workouts (1)`, and `NotePromotionSheet`.
- expect [ui]: the header displays the Feed ownership badge (never `"Private"`) and `Logged Workouts (1)` links to `/results/:sessionId`.
- expect [persistence]: the `NotePromotionSheet` Origin row links to `/note/:upstreamId` and `rawContent` remains byte-identical to `WOD_MD`.
5. Athlete opens '/settings/sync', clicks Unsubscribe on 'E2E Readonly Run Feed', confirms the `EditorDialog`, and revisits `/note/:upstreamId`.
- expect [persistence]: the pinned local copy (`retention: 'session-pinned'`, `upstreamStatus: 'unsubscribed'`) and completed `Session` remain intact, `/note/:upstreamId` shows the local feed copy icon (`data-source-state="feed-local"`, `data-visibility="Upstream Removed · Local Copy"`, `data-ownership="feed-archived"`), `Logged Workouts (1)` still links to `/results/:sessionId`, and `NotePromotionSheet` marks origin `(archived)`.
- expect [console]: the browser console stays clean.

### RUN-02.02 — Athlete starts virtual cloud workouts from WorkoutEditorPage and remote NoteByIdPage without creating ghost playground notes
> beat: Drive · views: [/notebook/:slug/:item, /note/:noteId, /run/:runtimeId, /results/:sessionId] · concepts: [idea:session, idea:runtime-stack]

Given an index-first subscribed Feed delivering two virtual cloud workout Seed Notes ('Cloud Cindy' with a `wod` block and 'Cloud Annie' with a `time` block) and the 25× fast clock installed:

1. Athlete opens '/notebook/cloud-wod-source?feed=cloud-wod-feed', clicks 'Cloud Cindy' to open `/notebook/cloud-wod-source/cloud-cindy?feed=cloud-wod-feed`, and clicks `Start / Log Workout` in L3 Actions.
- expect [persistence]: `WorkoutEditorPage` loads on demand without creating any `type: 'playground'` ghost Note or staging dirty localStorage saves, pins 'Cloud Cindy' (`retention: 'session-pinned'`) on start, opens `/run/:runtimeId` with the timer running, and completes through 'Workout Complete' to `/results/:sessionId`.
2. Athlete opens `/note/remote:cloud-wod-feed:<cloud-annie-uuid>` (`NoteByIdPage`) and immediately clicks `Start / Log Workout` in L3 Actions.
- expect [functional]: `Start / Log Workout` is immediately available in L3 Actions without wiping parsed blocks on initial load, navigates to `/run/:runtimeId` with the timer running.
- expect [persistence]: 'Cloud Annie' is pinned (`retention: 'session-pinned'`) and zero `type: 'playground'` ghost Notes remain in IndexedDB.
- expect [console]: the browser console stays clean.

### RUN-02.03 — Athlete starts locally authored wod and time Notes via L3 Outline and /journal stream Run
> beat: Sense · views: [/note/:noteId, /journal, /run/:runtimeId, /results/:sessionId] · concepts: [idea:session, idea:runtime-stack]

Given two locally authored Journal Notes ('Local Garage WOD' cloned from `guides:starter-template` containing a `wod` block, and 'Local Tempo Time' containing a `time` block) and the 25× fast clock installed:

1. Athlete opens '/note/:localWodId', verifies the ownership badge remains user-owned (`data-ownership="user"`), opens the L3 Outline drawer (`Page options`), and clicks `Start workout`.
- expect [functional]: the `wod` block registers in L3 Outline and starts directly on `/run/:runtimeId`, completes cleanly under the 25× fast clock, and navigates to `/results/:sessionId` with zero `type: 'playground'` ghost Notes.
2. Athlete opens '/journal' and triggers the row `Run` action (`action-run`) on 'Local Tempo Time'.
- expect [persistence]: 'Local Tempo Time' launches `/run/:runtimeId` with the timer mounted directly against its canonical Note UUID and zero `type: 'playground'` ghost Notes.
- expect [console]: the browser console stays clean.
