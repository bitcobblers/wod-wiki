# 3. Timer surface tiers

Date: 2026-10-20 (updated 2026-12-30)
Status: Accepted
Decides: which timer surface and interaction policy render on each host
Design source: `Kimi_Agent_WOD Timer UI Prototypes/app/index.html` (three-tier ladder)

## Context

The playground supports three timer tiers over one shared engine projection:
Minimal (`<500px`), General (`500px-899px` and Chromecast receiver), and Detail
(`>=900px` split audit + clock). Earlier iterations kept a parallel derivation in
`StackIntegratedTimer` and coupled touch gestures, receiver icons, and stack
inspection directly to pixel width.

## Decision

1. **Tier = container size**, taken from `PanelSizeMode` — no extra breakpoints:

   | `PanelSizeMode` | Container width | Tier | Surface |
   |---|---|---|---|
   | `compact` | < 500px | Minimal | `MinimalTimerSurface` |
   | `wide` | >= 500px | General | `GeneralTimerSurface` (full hero at any height) |
   | `full` | >= 900px | Detail | `TimerDisplay` (`StackIntegratedTimer` + `TimerStackView`) |

   `TimerSurface` (`apps/playground/src/components/organisms/workout/TimerSurface.tsx`)
   is the single browser picker.

2. **Interaction role is decoupled from pixel width (`timerViewPolicy.ts`)**:
   - Interactive browser General (`500-899px`) renders `GeneralTimerSurface` with
     `density="tablet"` (rem-based tablet tokens, not TV `cqw` units): 14px session
     metadata, 12px format label floor, 96px hero digits, and three equal bottom
     transport buttons (`Stop` / `Pause` / `Next`) with a floating next-group card
     anchored above Next. It retains touch swipe gestures (sideways `812x375`
     phones), omits passive TV status icons, and exposes an on-demand `min-h-11`
     slide-over `VisualStatePanel` drawer. The TV receiver passes `density="tv"`.
   - Compact phones actively casting (`pocket-remote`) also expose the stack drawer.
   - The Chromecast receiver (`receiver-rpc.tsx`) renders stateless `RpcSessionFrame`
     messages via `ReceiverTimerPanel` (`GeneralTimerSurface density="tv"`). The
     session elapsed clock chip is hidden by default (`showSessionClock={false}`);
     the workout title and live Summary Metrics (`MetricTrackerCard size="tv"`)
     remain readable at 10-foot sizes. The sender-stale pill sits top-left away from
     the right-corner control stack.

3. **Strict permanent rail only on Detail (`full`)**: `VisualStatePanel` mounts as a
   permanent 1/3 split rail only at `>=900px`; below `900px` it stays tucked inside
   the explicit slide-over drawer.

3b. **Fixed Next button + floating next-group card (`NextDockButton`) across targets**:
   Every target pairs a stationary bottom `Next` button with a next-group card
   directly above it, linked by a primary connector stem/chevron cue and
   `aria-describedby`. The card expands upward (`max-h` bounded) without moving
   buttons. Placement by target:
   - Phone Minimal and tablet General: three equal buttons in one bottom row
     (`Stop` / `Pause` / `Next`, `h-14`) with the card floating above the right-hand
     Next button.
   - Large tablet (`full` container) and desktop Detail: clock pane on the left
     with `Stop` / `Pause` floated to its right side, and session rail on the right
     (`VisualStatePanel`, `showLookahead={false}`) with `RuntimeNextDock` docked at
     its bottom — Next and Stop/Pause share the exact same bottom baseline
     (`h-12`, `pb-4`) adjacent across the divider. Both `RuntimeTimerPanel` and
     `track-panel.tsx` share this Detail composition.
   - Chromecast TV: right-hand bottom control group — `Stop` and `Start`/`Pause`
     adjacent to the left of `Next`, with the floating next-group card and `Menu`
     button stacked above `Next` at the bottom-right corner. In live running,
     `Next` is the default D-pad focus; D-pad `Up` moves to `Menu`, and D-pad
     `Left` moves to `Pause`/`Start` and then `Stop` (all on the right side). `Next` also
     stays enabled and visible — primary controls never fade to `opacity-0` while
     focusable (only the non-interactive D-pad hint legend fades on idle).
   `FullscreenTimer`'s header owns Exit/Close only; Stop Session lives once in the
   timer controls.

4. **Zero-waste live metric prompts**: `MetricTrackerCard` consumes typed
   `LiveSessionTelemetry` Summary Metrics on Minimal, General (including Chromecast),
   and Detail, collapsing cleanly to `0px` when no live summaries exist.

5. **Single unified runtime projection (`SessionClockProjection`)**: Minimal,
   General, Detail, and `SessionCastProjector` all read `SessionClockProjection`,
   sharing identical primary/secondary clock deduplication, Rest/Final-5s/Paused/Overrun
   visual polarity, proactive required-timer lock state, round chips, welded
   `Up next` captions, and a single active 60fps animation loop.

## Consequences

- `ChromecastProxyRuntime` and `ProxyBlock` are retired in favor of `SessionCastProjector`
  and stateless `RpcSessionFrame` span interpolation.
- Sideways phones (`812x375`) keep swipe gestures and `768px` tablets gain stack
  inspection without altering the `500px` / `900px` container-width ladder.
