---
domain: feeds
specFile: e2e/live-app/portable-codecs-and-backup-restore.e2e.ts
routes: [/load, /settings/storage, /note/:noteId, /results/:sessionId]
personas: [Athlete]
viewports: [desktop, mobile-375]
priority: P1
workflows: [process:feed-publication]
concepts: [idea:feed, idea:note, idea:session]
adrs: ['0005']
oracle: playwright
---

# FED-04 — Portable Codecs & Backup Restore

The `/load` Portable Bundle Import surface restores canonical `.zip` archives (paired `.md` Notes + `.jsonl` Session and EventRecord telemetry) and standalone `.jsonl` bundles into IndexedDB without auto-executing workouts, while rejecting malformed or corrupt `.zip` uploads with an inline alert and zero uncaught page errors.

### FED-04.01 — Valid `.zip` round-trip export/upload and standalone `.jsonl` upload on `/load` restore Notes and Sessions into IndexedDB and UI
> beat: Drive · views: [/load, /settings/storage, /note/:noteId, /results/:sessionId] · concepts: [idea:note, idea:session]

Given a seeded Note 'FED04 Vault Kettlebell Benchmark' with completed Session `sess-fed04-vault-1` (`kettlebell-swing` EventRecord) and a standalone `.jsonl` telemetry bundle for Note 'FED04 Standalone Jsonl Relay' with Session `sess-fed04-jsonl-2` (`burpee` EventRecord):

1. Athlete exports Notes (`.md` + `.jsonl` `.zip`) from `/settings/storage`, deletes the local Note and its Session history from IndexedDB, opens `/load`, and uploads the portable `.zip` archive via `bundle-file-input`.
2. Athlete opens `/note/:noteId` and `/results/sess-fed04-vault-1`, reloads the browser, then returns to `/load` to upload the standalone `.jsonl` bundle and inspects `/note/:noteId` and `/results/sess-fed04-jsonl-2`.
- expect [persistence]: Step 1 imports the `.zip` archive on `/load`, redirects to `/`, and restores both 'FED04 Vault Kettlebell Benchmark' and `sess-fed04-vault-1` in IndexedDB.
- expect [persistence]: Step 2 renders the restored Note editor and `kettlebell-swing` EventRecord table on `/results/sess-fed04-vault-1` across reload, restores 'FED04 Standalone Jsonl Relay' and `sess-fed04-jsonl-2` (`burpee`) from the `.jsonl` upload, and keeps the browser console clean.

### FED-04.02 — Corrupt `.zip` upload on `/load` surfaces a descriptive inline error alert with zero uncaught page errors across desktop and mobile 375×812
> beat: Sense · views: [/load] · concepts: [idea:feed]

Given an Athlete on `/load` with a malformed non-zip payload `corrupt-archive.zip`:

1. Athlete opens `/load` at 1280×900, uploads `corrupt-archive.zip` via `bundle-file-input`, and inspects the intake surface.
2. Athlete resizes `/load` to 375×812 mobile, uploads `corrupt-archive.zip` again, and checks layout bounds and browser console health.
- expect [ui]: Step 1 keeps `load-zip-intake` mounted on `/load` without redirecting and displays a descriptive alert inside `bundle-import-error`.
- expect [ui]: Step 2 displays `bundle-import-error` cleanly at 375×812 with zero horizontal overflow and zero uncaught page or console errors.

### FED-04.03 — Credential-free safe export includes unsent outbox edits and unreachable backup probe leaves settings untouched
> beat: Prove · views: [/settings/storage] · concepts: [idea:feed]

Given an Athlete on `/settings/storage` with a seeded unsent `sync_outbox` attachment entry:

1. Athlete imports a valid pairing file (`restore-pairing-input`), probes an unreachable target (`restore-check-button`), and triggers `restore-export-button`.
- expect [functional]: Step 1 surfaces `restore-status-unreachable` without saving sync settings and downloads a `wod-wiki-safe-export` JSON containing the pending outbox group and binary attachment without exposing auth tokens.
- expect [console]: the browser console stays clean.
