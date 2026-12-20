---
domain: feeds
specFile: e2e/live-app/metadata-full-lazy-sync-and-versioning.e2e.ts
routes: [/subscribe, /notebooks, /notes, /note/:noteId, /settings/storage, /settings/sync, /results/:sessionId]
personas: [Athlete]
viewports: [desktop, mobile-375]
priority: P1-core
workflows: [process:feed-subscription-and-lazy-sync]
concepts: [idea:feed, idea:note-revision, idea:note]
adrs: ['0002', '0011']
oracle: playwright
---

# FED-02 — Metadata-Full Lazy Sync, Offline Summary, and Version Continuity

Subscribing to a `SEED_SCHEMA = 10` `Feed` (`head.json`, sharded `indexes/<slug>/meta.json` + `p0.<sha8>.json`, and immutable `records/<uuid>@v1.json`) imports full metadata immediately (`retention: 'indexed'`) with zero eager chunk or body downloads, hides system `Notebook`s (`defaults`, `custom`, `guides`, `efforts`, `equipment`, `dashboards`) from `/notebooks`, supports immediate WQL `:note{effort:...}` queries before lazy body hydration, renders `OfflineIndexedSummaryCard` (`Retry Download` + `Queue Sync`) when opened offline, resets `cached` bodies via E4 `Clear Lazy Body Cache` while preserving pinned and user `Note`s, and preserves `v1` `Session` continuity (`Changed since run`) across upstream `v1 -> v2` delta updates.

### FED-02.01 — Schema v10 index-first subscribe hides system Notebooks, enables immediate WQL effort queries, and lazily hydrates records/<uuid>@v1.json on open
> beat: Drive · views: [/subscribe, /notebooks, /notes, /note/:noteId] · concepts: [idea:feed, idea:note]

Given an unregistered `SEED_SCHEMA = 10` peer `Feed` ('Kettlebell Lazy Feed') serving `head.json`, `manifest.json`, sharded `indexes/kettlebell-lazy/meta.json` + `p0.<sha8>.json`, and `records/<uuid>@v1.json` for a `Note` with `Effort` `kettlebell-swing`:

1. Athlete opens `/subscribe?source=<url>`, verifies the consent banner, and clicks Subscribe (`feed-intake-subscribe`).
2. Athlete opens `/notebooks` to inspect visible `Notebook`s and availability badges.
3. Athlete opens `/notes?q=:note{effort:kettlebell-swing}` to query the subscribed `Note` before opening it, then opens `/note/:noteId`.
- expect [persistence]: Step 1 fetches `head.json`, `indexes/kettlebell-lazy/meta.json`, and `p0.<sha8>.json` with zero `chunks/` or `records/` downloads, landing with `retention: 'indexed'` and empty `rawContent`.
- expect [ui]: Step 2 excludes hidden system `Notebook`s (`defaults`, `custom`, `guides`, `efforts`, `equipment`, `dashboards`) from `/notebooks` while the subscribed `Notebook` displays `WQL Ready · Lazy Body`.
- expect [functional]: Step 3 returns the lazy `Note` (`Lazy Body` pill) from `:note{effort:kettlebell-swing}` with zero `records/` fetches, then opening `/note/:noteId` fetches `records/<uuid>@v1.json`, caches `retention: 'cached'`, renders the workout in the editor, and leaves the browser console clean.

### FED-02.02 — Offline lazy-open renders OfflineIndexedSummaryCard, recovers on Retry Download, and E4 Clear Lazy Body Cache resets cached Notes while preserving pinned and user Notes
> beat: Sense · views: [/note/:noteId, /settings/storage] · concepts: [idea:feed, idea:note]

Given a subscribed `SEED_SCHEMA = 10` `Feed` with two `Note`s (`indexed` Note B, plus a `session-pinned` Note A and a user-authored `Note`):

1. Athlete intercepts `records/<uuidB>@v1.json` as offline and opens `/note/<uuidB>` at both `1280x900` desktop and `375x812` mobile, clicks `Queue Sync`, then restores connectivity and clicks `Retry Download`.
2. Athlete opens `/settings/storage`, inspects `Clear Lazy Body Cache`, tests Cancel, and confirms `Clear Lazy Body Cache`.
- expect [ui]: Step 1 renders `OfflineIndexedSummaryCard` (`offline-indexed-summary`) with `Note` title, `Tag`s, `Effort`s, `Retry Download`, and `Queue Sync`, transitions `Queue Sync` to `Queued for Sync` with zero horizontal overflow at `375x812`, and hydrates `records/<uuidB>@v1.json` (`retention: 'cached'`) on `Retry Download`.
- expect [persistence]: Step 2 reports clearing the `cached` `Note` back to `retention: 'indexed'` (`rawContent: ''`, `bodyVersion` cleared) while preserving both the `session-pinned` `Note` and the user-authored `Note` intact with a clean browser console.

### FED-02.03 — Upstream v1 -> v2 delta sync preserves the v1 Session pin and surfaces Changed since run with v1 snapshot inspection
> beat: Prove · views: [/settings/sync, /results/:sessionId, /note/:noteId] · concepts: [idea:note-revision, idea:session]

Given a `SEED_SCHEMA = 10` `Feed` at `v1` where Athlete opens `Note` A, completes its `0:03 AMRAP` `Session` (`retention: 'session-pinned'`), and upstream then publishes `v2` via `head.json`, `deltas/<slug>/v2.json`, and `records/<uuidA>@v2.json`:

1. Athlete opens `/settings/sync` and clicks Sync (`feed-sync-<feedId>`) to apply the `v1 -> v2` delta.
2. Athlete opens `/results/:sessionId` and `/note/<uuidA>`, inspects the `Changed since run` banner, and toggles `Inspect v1 snapshot`.
- expect [persistence]: Step 1 fetches `deltas/<slug>/v2.json`, preserves `retention: 'session-pinned'` on `Note` A, and archives the `v1` snapshot in `note_revisions`.
- expect [ui]: Step 2 renders `Changed since run` (`changed-since-run-pill`) on both `/results/:sessionId` and `/note/<uuidA>`, displays the archived `v1` markdown inside `changed-since-run-snapshot-panel` when toggled, hydrates `records/<uuidA>@v2.json` on `/note/<uuidA>`, and leaves the browser console clean.
