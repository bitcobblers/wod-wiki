# Chromecast Casting — Production Readiness Roadmap

This document captures the remaining engineering, visual, UX, and hardware-verification work required to bring the WOD Wiki Chromecast / Android TV casting platform to production quality, based on live hardware dogfooding against `https://wod.wiki` (App ID `38F01E0E`, PR `#1185` / `v0.67.2296`) on Chromecast with Google TV (`sabrina_prod_stable`, `com.google.android.apps.mediashell` `3.72.446070`).

---

## 1. Verified Baseline & P0 Fixes Landed

Live hardware validation confirmed that the core Cast V2 transport (`CastNamespaceRpcTransport`), receiver boot (`~3.0s`), `cast-hello`/`cast-ready` handshake (`~150ms`), `ClockSync` (`~50ms` RTT), null-stripped payload normalization (`#1180`), and 55 KB multi-chunk reassembly all operate cleanly on real Android TV hardware.

The P0 branch (`fix/cast-tv-browsing-and-back`) resolves the blocking navigation and back-button defects:

- **Unified Remote & USB Keypad Selection:** `Enter` (Android TV `KEYCODE_DPAD_CENTER`) and `NumpadEnter` now consistently activate the currently focused spatial-navigation element across Library Level 1 & 2, Preview Level 3, Ready-to-Start, Live Timer, Stop Confirmation (`Keep going` / `Discard` / `Stop`), Review, and Idle controls — even when `localStorage['wodwiki.clock.keyMode'] === 'keypad'`.
- **Hardware `Back` / `Escape` Routing:** Ready-to-Start (`phase: 'ready'`) and Review (`phase: 'review'`) now dispatch `clock-command: { kind: 'dismiss' }` instead of `stop-request` (which the sender authority rejected). Zero-block previews where `libraryVisible` is active now route `Back` to `list-notebooks`.
- **Coach Rep Counting (`+`) Auto-Advance:** Incrementing individual reps (`reps-adjust` `+1`) on a running movement in `useLiveClockAuthority` now automatically calls `next()` once every target rep count in the current step is reached.
- **Preview Back-Button Context:** `LibraryCastBridge` now preserves `activeNotebook` while navigating to a note inside a notebook so Level 3 Preview displays `← <Notebook Title>` instead of reverting to `← Library`.

---

## 2. Remaining Production-Readiness Workstreams

### P1.1 — Chromium 92 `color-mix()` Opaque Background Regression (Visual Blocker)

**Symptom observed on hardware:**
On Chromecast with Google TV (Chromium 92 `cast_shell`), every Tailwind v4 semi-transparent utility (`bg-primary/15`, `bg-primary/10`, `bg-metric-time/15`) falls back to its 100%-opaque CSS custom property because Chromium 92 does not support `color-mix()`. When paired with matching foreground text (`text-primary`, `text-metric-time`), interactive controls and badges render as **solid unreadable blue rectangles**:

- Level 1 right-hand preview origin pill (`bg-primary/15 text-primary`)
- Level 2 active `Runnable only` filter button & active Jump Rail key (`bg-primary/15 text-primary`)
- Level 2 & Level 3 duration chips (`bg-metric-time/15 text-metric-time`)
- `WodBlockCard` header strip (`bg-metric-time/15`)
- Review `Total Time` summary row (`bg-primary/10`)

**Required work:**
1. Extend `apps/playground/src/build/legacyReceiverCss.ts` (and verify via `bun run check:receiver-css`, referencing [chromecast-receiver-css-legacy.md](cast-research/chromecast-receiver-css-legacy.md)) so `color-mix(in oklab, var(--color-*) <N>%, transparent)` declarations are lowered to Chromium 92-compatible `rgba(...)` fallbacks derived from the dark-theme token palette (or ensure receiver-only surfaces use solid semantic surface tokens + crisp borders instead of `bg-<token>/<alpha> text-<token>` pairs).
2. Add a build-time assertion in `scripts/check-receiver-css-compat.cjs` that flags any receiver CSS rule whose fallback `background-color` is a raw opaque `var(--color-primary)` / `var(--color-metric-*)` when gated behind `@supports (color: color-mix(...))`.
3. Re-capture TV screenshots on Chromium 92 hardware for Level 1, Level 2, Level 3, Active, and Review to verify WCAG AA contrast across all chips, headers, and summary rows.

---

### P1.2 — Unified USB Keypad & TV Remote Ergonomics

**Goal:** A USB numeric keypad plugged into the TV dongle (or laptop) and a standard Google TV remote should feel like one cohesive controller:
- `8` / `2` / `4` / `6` (and Arrow keys) move spatial focus across any UI surface.
- `Enter` / `NumpadEnter` / `DPAD_CENTER` activates the focused UI element (which defaults to `NEXT` on a live timer, `Start Workout` on Ready, `Dismiss` on Review, and the focused card/button in Library & Preview).
- When focus enters a numeric input surface (`ClockValueEntry` / rep input), all keypad digits `0`–`9` (including `8`/`2`/`4`/`6`) type numbers directly, `Backspace` edits, and `Enter` / `NumpadEnter` commits.
- `+` / `-` counts individual reps and auto-advances when the target rep count is met.

**Remaining gaps to close:**
1. **Retire or simplify the `Nav` vs `Keypad` toggle on the TV receiver:**
   - Having a persisted `localStorage['wodwiki.clock.keyMode'] = 'keypad'` on TV caused live `ClockCommandBoard` to mount an on-screen 12-button digit grid at the bottom of the 1080p TV screen, which **clipped row 2 (`7 8 9 ...`) below the viewport** during active workouts.
   - Replace the always-expanded bottom digit grid on TV with an on-demand numeric entry overlay (triggered via `*` / `Values` or selecting a movement rep pill via D-pad + Enter) so the live timer never overflows 1080p or 720p TV viewports.
2. **Suppress keypad status noise on Ready-to-Start:**
   - Hide `"No rep movements active for keypad entry."` when `snapshot.phase === 'ready'` (or when no rep-based movements exist in the current block).
3. **Audio & visual confirmation for `+` rep counting and auto-advance:**
   - Display a clear live counter (`14 / 21 Thrusters`) on the TV timer surface as the coach taps `+`, with a subtle audio tick per rep and transition chime when auto-advance triggers.
   - Support `+` auto-advance cleanly for grouped multi-movement steps (highlight which movement is currently receiving `+`, and allow `4`/`6` or movement selection to switch target movement when multiple rep movements are active simultaneously).
4. **Input-focus digit routing on non-overlay inputs:**
   - Audit all focusable numeric inputs across receiver & browser clock surfaces so focusing an input and pressing `Enter` opens/engages numeric digit entry seamlessly with a USB keypad.

---

### P1.3 — Cast V2 Transport Resilience & Chunk Pacing

**Observed on hardware:**
- Individual custom-namespace frames up to `60,075 B` passed cleanly over Cast V2, and a 2-chunk `55,218 B` payload reassembled cleanly when chunks were spaced by `100ms`.
- Sending a `41 KB` + `26 KB` chunk pair immediately followed (0 ms gap) by `rpc-workbench-update` and `rpc-clock-snapshot` dropped/stalled the trailing updates in the Cast V2 burst window.

**Required work:**
1. Lower `DEFAULT_CAST_CHUNK_BYTES` in `apps/playground/src/services/cast/rpc/CastNamespaceRpcTransport.ts` from `48_000` to `32_000` for wider safety margin against JSON string escaping overhead and Cast V2 framing limits.
2. Add lightweight send pacing (or sequential `Promise` chaining on `senderSession.sendMessage(...)`) when flushing multi-chunk messages so chunks and immediate follow-up state updates do not saturate Cast V2's burst queue.
3. Add explicit sender-side diagnostics telemetry (rolling ring buffer of last 20 RPC message types, chunk counts, send failures, and RTTs) surfaced in the `CastButtonRpc` diagnostics modal's "Copy diagnostics" report.
4. Register the `gym tv` serial (`08251HFDD0DUNP`) in the Google Cast SDK Developer Console (`cast.google.com/publish`) so `@cast_shell_devtools_remote` is enabled for live CDP console/network inspection during future hardware dogfood runs.

---

### P2.1 — Sender Web App & Diagnostics UX Polish

**Observed during live `https://wod.wiki` dogfooding:**
1. **Toast overlaps Cast diagnostics dialog:** When `Cast to TV` fails (e.g., `session_error`), `CastButtonRpc` opens both the diagnostics modal and an error toast whose z-index/position occludes the modal's `Close` button and half of `Copy diagnostics`. Suppress the duplicate toast when opening the diagnostics dialog (or lift dialog z-index above the toast viewport).
2. **Remote feed note Entity Peek error:** Clicking a remote/uninstalled feed note (e.g., `Clubbell Mill` in `Unconventional`) opens `?peek=note:remote:...` showing `"This note was not found in local storage."` even though `"Open full page →"` loads the note cleanly. Resolve remote seed/feed preview content inside the peek drawer before showing the not-found state.
3. **Full-note breadcrumb parent notebook:** Full note routes (`/notebook/:slug/:item`, `/page/:slug`) currently display `Library > <note>` with `Library` linking to `/notes` rather than preserving the parent notebook segment (`Notebooks > <Notebook> > <note>`).

---

### P2.2 — TV Layout Edge Cases & `/proto/cast-library` Simulator Parity

1. **Long unbroken titles on TV:** Add `break-words` / `min-w-0` on the Level 1 & Level 2 right-hand inspector heading so long unbroken strings cannot overflow the card boundary.
2. **Narrow-viewport layout on `/proto/cast-library`:** Fix Level 1 `Included Notes` vertical clipping and Level 2 quick-jump alphabet wrapping at ~840px width.
3. **Simulator timer fidelity on `/proto/cast-library`:**
   - Replace literal backticks (`` `Active` ``) rendered in the prototype stage copy.
   - Wire `Ready`, `Live`, `Stop Confirm`, `Review`, and `Dismiss` states plus Remote `Play/Pause` into `/proto/cast-library` so browser-only dogfooding catches receiver state-machine regressions before deploying to TV hardware.
   - Eliminate the ~1s click-settle lag when clicking `← <Notebook>` immediately after transitioning to Level 3.

---

## 3. Pre-Release Hardware Acceptance Checklist

Before cutting a production Cast release, verify the following on a real Chromecast / Google TV device (USB `adb` + `screencap` + `pychromecast` or Chrome sender):

- [ ] **Cold launch:** `38F01E0E` loads `receiver-rpc.html` in `< 5s` with no `CastInitTimeout` and emits `cast-ready`.
- [ ] **Library Level 1 → Level 2 → Level 3:** Navigate with both TV D-pad and USB keypad (`8`/`2`/`4`/`6` + `Enter`/`NumpadEnter`); verify `open-notebook`, `set-query` (Sort, Runnable only, Tags, Jump Rail, Pagination), and `open-note`.
- [ ] **Back navigation (all levels):**
  - [ ] On-screen `← <Notebook>` (Level 3) and `← Library` (Level 2) activate via `DPAD_CENTER` and `NumpadEnter`.
  - [ ] Hardware `KEYCODE_BACK` returns Level 3 → Level 2 → Level 1, Ready-to-Start → Level 3, and Review → Level 3.
  - [ ] Hardware `KEYCODE_BACK` during Live Timer opens `Stop workout?` (`Keep going` focused by default), and pressing `Enter` activates `Keep going` (`stop-cancel`), NOT `stop-confirm`.
- [ ] **Coach rep counting (`+`):** Repeated `+` increments actual reps on TV and automatically transitions to the next movement upon hitting the target count.
- [ ] **Visual audit on Chromium 92:** Capture `screencap` of Idle, Level 1, Level 2, Level 3, Ready, Active, Stop Confirm, and Review; confirm zero opaque-blue unreadable pills and zero bottom-edge viewport clipping at 1080p.
- [ ] **Mobile sleep & reconnect:** Background sender for >40s → verify `"Phone asleep — timer still running"` badge appears without stopping clock → resume sender → verify badge clears and state resyncs cleanly.
