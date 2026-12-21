---
domain: runtime
specFile: e2e/live-app/timer-surfaces-and-keypad.e2e.ts
routes: [/playground/:id, /run/:runtimeId]
personas: [Athlete]
viewports: [desktop, mobile-375]
priority: P1
workflows: [process:live-workout-run]
concepts: [idea:session-clock-projection, idea:runtime-stack, idea:session]
adrs: ['0003', '0009']
oracle: both
---

# RUN-03 — Responsive Timer Surface Tiers & Clock Command Board Keypad

During an active workout Session on `/run/:runtimeId`, the timer surface re-tiers smoothly across `Detail` (`≥900px`), `General` (`≥500px` with Stack & Splits drawer), and `Minimal` (`<500px`) without reloading, while the Clock Command Board drives NumLock-independent keypad navigation, entry-digit overrides, pause-gated `NumpadEnter`, stop-confirmation partial preservation, and pre-run `?` wizard completion.

### RUN-03.01 — Live timer re-tiers Detail → General → Minimal across viewport resizes without reloading
> beat: Prove · views: [/run/:runtimeId] · concepts: [idea:session-clock-projection]

Given an Athlete starting a timed workout from `/playground/timer-tier-e2e` at `1280×800`:

1. Athlete verifies the `Detail` surface (`timer-surface-general` and `timer-surface-minimal` hidden), resizes to `768×900` (`General` + `timer-stack-drawer-toggle`), and resizes to `375×812` (`Minimal`).
- expect [ui]: the surface transitions live across all three tiers (`Detail` -> `General` with Stack & Splits drawer -> `Minimal`) without reloading.
- expect [ui]: `timer-play-pause` and `timer-next-block` stay reachable in every tier.
- expect [console]: the browser console stays clean.

### RUN-03.02 — Direction digits navigate focus, entry-digit overlay commits reps without advancing, and rounds rotate on NumpadEnter
> beat: Drive · views: [/run/:runtimeId] · concepts: [idea:session-clock-projection, idea:session]

Given an active multi-round workout on `/run/:runtimeId` at `1280×900` desktop:

1. Athlete navigates focus inside `[data-clock-panel]` with direction keys (`8`, `Numpad4`), opens numeric value entry via `NumpadMultiply` + digits + `NumpadEnter` without prematurely advancing segments, and advances rounds (`NumpadEnter`); laptop aliases `n`/`p` mirror Next/Play in both Nav and Keypad modes, and `?` toggles the compact shortcut help tip (`?`/`Escape` closes it) while it stays hidden by default during the run.
- expect [functional]: direction keys navigate focus without advancing segments.
- expect [functional]: `75` commits via `clock-entry-overlay` without prematurely completing the segment, and rounds advance cleanly on `NumpadEnter`.
- expect [functional]: `n` advances like `NumpadEnter` and `p` toggles playback like `/` in both key modes, and `?` opens/closes the `clock-legend` shortcut help tip without triggering stop.
- expect [console]: the browser console stays clean.

### RUN-03.03 — Paused Next is rejected, `/` toggles playback, and stop confirm preserves partial `EventRecord` and `Session`
> beat: Prove · views: [/run/:runtimeId] · concepts: [idea:session, idea:session-clock-projection]

Given an active multi-round workout on `/run/:runtimeId` at `1280×900` desktop:

1. Athlete records actual reps via keyboard (`+`), pauses via `/`, verifies `NumpadEnter` while paused does not advance segments, opens stop confirmation via `Escape` (cancel then confirm), closes `Workout Complete`, and inspects persisted user-origin rep `EventRecord`s and partial `Session`.
- expect [functional]: the paused run is preserved when `NumpadEnter` is pressed and `/` toggles playback.
- expect [persistence]: stop confirm preserves the partial `EventRecord` (`rep`, `origin: 'user'`) and the partial `Session`.
- expect [console]: the browser console stays clean.

### RUN-03.04 — Mobile 375×812 Minimal command board commits reps and the pre-run `?` wizard resolves before start
> beat: Sense · views: [/run/:runtimeId] · concepts: [idea:session-clock-projection]

Given active workouts on `/run/:runtimeId` across the `375×812` `Minimal` tier and a pre-run `?` movement:

1. Athlete repeats entry-digit commit (`NumpadMultiply` + digits + `NumpadEnter`) and stop confirmation on the `375×812` `Minimal` tier, and resolves a pre-run `? Push Ups` wizard before starting with `NumpadEnter`.
- expect [functional]: the Minimal command board commits entry digits and stop confirmation cleanly at 375×812.
- expect [functional]: the `? Push Ups` pre-run intake completes cleanly before start on `NumpadEnter`.
- expect [console]: the browser console stays clean.
