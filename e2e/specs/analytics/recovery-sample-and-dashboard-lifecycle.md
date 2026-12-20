---
domain: analytics
specFile: e2e/live-app/recovery-sample-and-dashboard-lifecycle.e2e.ts
routes: [/dashboards, /dashboard/:slug, /notes]
personas: [Athlete]
viewports: [desktop, mobile-375]
priority: P1-core
workflows: [process:analytics-querying]
concepts: [idea:dashboard, idea:dashboard-widget, idea:metric]
adrs: ['0008']
oracle: playwright
---

# ANL-05 — Recovery Sample Coverage, Unit & Table Precision, and User Dashboard Deletion

Loading sample analytics data populates the prebuilt `Recovery & Readiness` dashboard (`calc.readiness`, `calc.hrv`, `calc.sleep`, `calc.soreness`, `calc.monotony`, `calc.acwr`), aligns `totalVolume` units (`kg`) and 1-decimal table cell precision, suppresses contradictory record counts on empty chart ranges, and provides a confirmed `Delete dashboard` path for user-created dashboards.

### ANL-05.01 — Sample data populates Recovery & Readiness, aligns volume units, and rounds table cells
> beat: Seed · views: [/dashboards, /dashboard/:slug] · concepts: [idea:dashboard, idea:metric]

Given a Playground workspace on `/dashboards`:

1. Athlete loads sample analytics data on `/dashboards` via `Load sample data` (verifying the vault-write disclosure and summary toast with persisted counts and Purge guidance), inspects `totalVolume` unit metadata, and opens `/dashboard/recovery-readiness`.
2. Athlete runs an empty-range query on `/dashboards` to verify no contradictory `Records in this calculation` toggle appears beside `'No data for this range.'`.
- expect [ui]: Step 1 displays honest sample-data persistence copy and a summary toast upon loading, populates `/dashboard/recovery-readiness` widgets with rendered data instead of 7/7 `'No data for this range.'` empty states, and lists `totalVolume` with canonical `kg` units.
- expect [ui]: Step 2 hides misleading `records-toggle` counts when the chart result for the selected range is empty.
- expect [console]: the browser console stays clean.

### ANL-05.02 — User-created dashboard saves only the requested widget, supports persisted rename and confirmed deletion, and /notes avoids stuck loading labels
> beat: Drive · views: [/dashboards, /dashboard/:slug, /notes] · concepts: [idea:dashboard, idea:dashboard-widget]

Given an Athlete saving a custom query from `/dashboards` into a user-owned dashboard:

1. Athlete saves `sum:totalVolume{} by {week}` as `QA Disposable Volume Widget` into a new user dashboard and verifies no unrequested `Weekly Trend` widget is seeded.
2. Athlete enters Edit mode, renames the dashboard to `QA Renamed Volume Board`, reloads the page to confirm persistence of the updated title and route slug, then deletes the dashboard with confirmation.
3. Athlete opens `/notes` and inspects the settled stream status and pagination control.
- expect [functional]: Step 1 renders only the saved widget with zero `Weekly Trend` widget on the newly created dashboard.
- expect [persistence]: Step 2 persists the renamed dashboard title and `/dashboard/qa-renamed-volume-board` route across reload, then deletes the dashboard and returns to `/dashboards` cleanly, while read-only prebuilt dashboards expose neither `Rename dashboard` nor `Delete dashboard`.
- expect [ui]: Step 3 reaches `data-agent-status="ready"` without any `'Loading more'` text visible on screen.
- expect [console]: the browser console stays clean.
