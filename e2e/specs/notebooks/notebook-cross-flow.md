---
domain: notebooks
specFile: e2e/live-app/notebook-cross-flow.e2e.ts
routes: [/playground/:id, /run/:runtimeId, /settings/appearance, /notebook/:slug/:itemDate/:item, /day/:date]
personas: [Athlete]
viewports: [desktop, mobile-375, dark]
priority: P2
workflows: [process:notebook-curation]
concepts: [idea:notebook, idea:runtime-stack, idea:session]
adrs: ['0003', '0006', '0009']
oracle: both
---

# NBK-04 — Cross-Route Notebook, Playground Widgets, Theme & Dated Item Flow

Widget-rich Playground notes (`/playground/:id`), theme switching (`/settings/appearance`), and dated Notebook members (`/notebook/:slug/:date/:item`) integrate across routes and viewports: Playground widgets render and launch workouts into `/run/:runtimeId`, dark/light mode updates `<html>` theme classes cleanly, `375×812` mobile viewports meet touch-target bounds without horizontal overflow, and dated Notebook workouts launch into `/run/:runtimeId` under single-archival Session provenance.

### NBK-04.01 — Playground widgets render, launch `/run/:runtimeId`, switch dark/light mode, and preserve 375×812 mobile bounds
> beat: Drive · views: [/playground/:id, /run/:runtimeId, /settings/appearance] · concepts: [idea:notebook, idea:runtime-stack]

Given a widget-rich Playground note `nbk04-cross-flow`:

1. Athlete opens `/playground/nbk04-cross-flow` at `1440×900`, inspects `widget-preview-surface`, `Code example` annotations, `Ready to try it?`, and `Play`, then launches a workout into `/run/:runtimeId`.
2. Athlete visits `/settings/appearance` to toggle dark and light mode, returns to `/playground/nbk04-cross-flow`, and inspects `375×812` mobile touch targets and scroll width.
- expect [functional]: Step 1 renders all widgets cleanly and starts the workout on `/run/:runtimeId` (`timer-play-pause` Pause visible after `timer-next-block`).
- expect [ui]: Step 2 toggles `.dark` and `.light` classes cleanly on `<html>`.
- expect [ui]: `/playground/nbk04-cross-flow` renders at `375×812` with `Run this example` height `>= 32px` and zero horizontal overflow.
- expect [console]: the browser console stays clean.

### NBK-04.02 — Dated Notebook member `/notebook/:slug/:date/:item` renders and runs on `/run/:runtimeId` against its canonical Note
> beat: Prove · views: [/notebook/:slug/:itemDate/:item, /run/:runtimeId] · concepts: [idea:session, idea:runtime-stack]

Given a seeded dated Notebook item (`notebook:nbk04-dated/2099-02-01/session-1`):

1. Athlete opens `/notebook/nbk04-dated/2099-02-01/session-1`, clicks `Play` on the `5 Burpees` workout block, advances past Ready-to-Start, stops the workout via `Stop Session` -> confirm, and closes the `Workout Complete` dialog.
- expect [functional]: Step 1 renders `#dated-session-one` and `5 Burpees`, launches `/run/:runtimeId` with `5 Burpees` active, and returns to `/notebook/nbk04-dated/2099-02-01/session-1` upon dismissal.
- expect [persistence]: the completed Session is pinned to the canonical dated Note id with zero duplicate journal clones.
- expect [console]: the browser console stays clean.
