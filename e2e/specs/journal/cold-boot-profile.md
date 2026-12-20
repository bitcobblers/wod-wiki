---
domain: journal
specFile: e2e/live-app/cold-boot-profile.e2e.ts
routes: [/, /page/guide-start, /definitely-not-a-page-xyz]
personas: [Visitor]
viewports: [desktop, mobile-375, cold-boot]
priority: P0-gate
workflows: [process:cold-boot-settlement]
concepts: [idea:cold-boot, idea:seed-sync]
adrs: ['0004']
oracle: playwright
---

# JRN-00 — Cold Boot Profile & Seed Phase Settlement

On a completely unseeded browser profile with empty IndexedDB, the Playground shell renders its static boot shell, hero, and live editor within strict latency budgets before background Seed sync completes, reports real Seed sync phases on corpus deep links, and settles unknown cold-boot routes into the explicit NotFoundPage recovery view.

### JRN-00.01 — Cold production Home meets desktop first-paint budget before Seed settles without layout shift
> beat: Prove · views: [/] · concepts: [idea:cold-boot, idea:seed-sync]

Given a fresh browser context with empty IndexedDB at `1440×900`:

1. Visitor navigates to `/` and observes boot timing marks (`data-boot-shell-seen`, `data-boot-home-first-paint`) and hero/editor regions before and after background Seed sync completes.
2. Visitor navigates to `/page/guide-start` after Seed sync settles.
- expect [latency]: Step 1 renders `[data-testid="boot-shell"]`, `[data-testid="tour-hero"]`, and the live 3-phase Home showcase editor (`Fran Sprint`) within budget before Seed sync settles.
- expect [ui]: the content region bounding boxes stay stable after `data-feed-state="ready"` (no layout shift).
- expect [ui]: Step 2 renders the corpus-backed `First Workout` heading on `/page/guide-start`.
- expect [console]: zero uncaught page or console errors.

### JRN-00.02 — Cold production Home meets throttled 375×812 mobile budget before Seed settles
> beat: Prove · views: [/] · concepts: [idea:cold-boot]

Given a fresh browser context at `375×812` with CDP network and 4× CPU throttling:

1. Visitor navigates to `/` and observes boot timing marks, hero visibility, editor content, and Seed sync settlement.
2. Visitor navigates to `/page/guide-start` after Seed sync settles.
- expect [latency]: Step 1 renders the boot shell, hero, and editor within the throttled mobile budget.
- expect [functional]: background Seed sync finishes cleanly.
- expect [ui]: Step 2 renders `First Workout` cleanly.
- expect [console]: zero uncaught page errors.

### JRN-00.03 — Corpus deep links surface Seed progress and unknown cold-boot routes settle into NotFoundPage
> beat: Sense · views: [/page/:slug] · concepts: [idea:seed-sync]

Given a fresh browser context with empty IndexedDB:

1. Visitor opens `/page/guide-start` while the canvas seed chunk is delayed in transit.
2. Visitor cold-boots directly onto `/definitely-not-a-page-xyz` and clicks `Go home`.
- expect [ui]: Step 1 displays the real `Downloading canvas…` status indicator while waiting and then renders `First Workout`.
- expect [ui]: Step 2 settles onto the `Page not found` heading and navigates cleanly back to `/` on `Go home`.
- expect [console]: zero uncaught page errors.
