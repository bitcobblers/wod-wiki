---
domain: runtime
specFile: e2e/live-app/wall-clock-and-fastclock-protocols.e2e.ts
routes: [/playground/:noteId, /run/:runtimeId, /day/:date, /note/:noteId, /results/:sessionId, /notebook/:slug/:item]
personas: [Athlete]
viewports: [desktop]
priority: P0-gate
workflows: [process:live-session-execution, process:metric-shakeout-evaluation]
concepts: [idea:runtime-stack, idea:session, idea:session-clock-projection]
adrs: ['0003', '0006', '0009']
oracle: both
---

# RUN-01 — Wall Clock & FastClock Execution Protocols

Workout blocks run either on the standalone `/run/:runtimeId` Wall Clock or inline on `/day/:date`, supporting pause/resume, segment advancement, deterministic `fastClock` completion across countdowns and forced-rest sets, guarded Stop Session recording partial (`completed: false`) Sessions with reload-persistent inline result widgets, active-session survival across client-side route navigation, and defensive empty/reload guards.

### RUN-01.01 — Wall Clock pause/resume, Next Block segment advance, and guarded Stop Session partial persistence
> beat: Drive · views: [/run/:runtimeId] · concepts: [idea:session-clock-projection]

Given an Athlete starting workouts from `/playground/:noteId` into `/run/:runtimeId`:

1. Athlete launches a `Timer: 1:00` workout, pauses the countdown, verifies it stays frozen across real elapsed wall time, resumes it, and stops the Session via `Stop Session` -> confirm.
2. Athlete launches a two-movement round workout (`5 Burpees`, `10 Squats`) and clicks `Next Block`.
- expect [latency]: Step 1 freezes the countdown while paused, resumes ticking on Continue, opens 'Workout Complete' upon confirmed Stop, and persists a partial Session (`completed: false`).
- expect [functional]: Step 2 advances from 'Burpees' to 'Squats' cleanly with no console errors.

### RUN-01.02 — FastClock natural completion and multi-set forced-rest overrun complete into Workout Complete review
> beat: Prove · views: [/run/:runtimeId] · concepts: [idea:runtime-stack, idea:session-clock-projection]

Given the 20× `fastClock` installed on the browser context:

1. Athlete runs a `Timer: 0:06` + `5 Burpees` workout to natural expiration and advances into review.
2. Athlete runs a `(2 Sets)` workout with `10 Kettlebell Swings 24kg` and `*:30 Rest` via a real pointer click on `Play` across both rest intervals into review.
- expect [persistence]: Step 1 records a completed Session (`completed: true`) with persisted duration >= 5,000ms in single-digit wall seconds.
- expect [functional]: Step 2 completes both sets without trapping the Athlete on 'Timer can't be skipped', renders 2 'Kettlebell Swings' rows in 'Workout Complete' review, and renders `SessionSummaryCard` at `375x812` with zero horizontal overflow.

### RUN-01.03 — Notebook-launched session survives route changes, saves partial result across reload on early Stop, and renders defensive empty-block / unknown-runtime states
> beat: Sense · views: [/notebook/:slug/:item, /run/:runtimeId, /results/:sessionId] · concepts: [idea:session, idea:runtime-stack]

Given an Athlete running a workout from `/notebook/:slug/:item` onto `/run/:runtimeId` and opening edge runtime states:

1. Athlete starts a workout from `/notebook/:slug/:item` onto `/run/:runtimeId`, advances past Ready-to-Start, stops early via confirmed `Stop Session`, closes 'Workout Complete' review, opens `/results/:sessionId` and reloads the page; then starts another run from `/notebook/:slug/:item`, navigates Back to `/notebook/:slug/:item` and Forward to `/run/:runtimeId`.
2. Athlete clicks Run on an empty `time` fence on `/day/2099-12-30`, and opens an unregistered `/run/:runtimeId` URL directly.
- expect [persistence]: Step 1 records an incomplete (`completed: false`) Session pinned to the canonical Note id, renders its partial results at `/results/:sessionId` across a full page reload with zero horizontal overflow on `SessionSummaryCard` at `375x812`, and keeps the live `/run/:runtimeId` workout timer alive (`Stop Session` still mounted) across Back/Forward transitions.
- expect [ui]: Step 2 renders 'Nothing to run' for an empty block instead of hanging, renders 'Runtime not found. Please start the workout from the editor.' on cold `/run/:runtimeId` load, and keeps the browser console clean.

### RUN-01.04 — Fenced wod/time block parity, Ready-to-Start zero-clock gate, MET Minutes label, and single-session mid-run reload continuity
> beat: Prove · views: [/note/:noteId, /run/:runtimeId, /results/:sessionId] · concepts: [idea:runtime-stack, idea:session-clock-projection]

Given an Athlete authoring a workout Note with both `time` and `wod` fenced blocks:

1. Athlete opens `/note/:noteId` containing a `time` block and a `wod` block, launches the workout timer, and inspects the `Ready to Start` gate across real elapsed time before advancing.
2. Athlete advances into the workout, inspects the live mobile (`375x812`) aggregate bubbles, then triggers a full browser reload mid-run (`page.reload()`) on `/run/:runtimeId`, inspects the restored timer, and stops the Session.
- expect [functional]: Step 1 recognizes both `time` and `wod` fenced blocks in `#agent-view-state` (`workoutBlockIds` length 2) and holds the hero clock at `00:00` while gated on `Ready to Start`; after the mid-run reload the live paused timer is restored in place under the **same** Session id — exactly one session row exists for the Note (`status: in-progress`, `completed: false`) and stopping after the reload finalizes that same row (still exactly one).
- expect [ui]: Step 2 formats `calc.metMinutes` as `MET Minutes` (never `Calc.met Minutes`), acknowledges the restore with a non-blocking `Restored from reload` toast, does **not** surface `halted-run-notice` on the restored `/run/:runtimeId`, and renders the Session at `/results/:sessionId`.
- expect [console]: the browser console stays clean.
