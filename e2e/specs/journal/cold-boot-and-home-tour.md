---
domain: journal
specFile: e2e/live-app/cold-boot-and-home-tour.e2e.ts
routes: [/, /page/guide-start, /page/guide-turso-sync, /page/guide-github-feeds, /legacy]
personas: [Visitor, Athlete]
viewports: [desktop, mobile-375]
priority: P0-gate
workflows: [process:cold-boot-settlement]
concepts: [idea:cold-boot, idea:seed-sync, idea:home-tour]
adrs: ['0004', '0010']
oracle: both
---

# JRN-01 — Cold Boot & Home Tour

The Playground landing surface (`/`) must render its hero and the 3-phase interactive showcase before background Seed sync completes, let a Visitor interact with the 3-phase showcase across desktop (triptych + peeking horizontal carousel + live timer/data streaming) and 375×812 mobile (swipe deck with the touch-safe Start/Pause/Next control bar positioned below the 3 views in the thumb zone), keep the Start & Community Feeds section in a static responsive grid with filters collapsed behind one disclosure, navigate into the Guides & Reference 3-track directory and `/legacy` without onboarding bleed, and pass WCAG A/AA rules.

### JRN-01.01 — Home Tour renders hero and interactive 3-phase showcase across desktop and 375×812 mobile
> beat: Prove · views: [/] · concepts: [idea:home-tour]

Given a Visitor arriving at '/' on both 1280×900 desktop and 375×812 mobile:

1. Visitor opens '/', waits for core Seed readiness, and verifies `tour-hero` and `tour-landing-showcase` render without the removed legacy video (`tour-why-video`), legacy editor section (`tour-section-editor`), or legacy insights section (`tour-section-insights`).
2. On desktop, Visitor clicks `landing-pill-markdown` to open the peeking horizontal carousel (`landing-desktop-carousel`), advances via `landing-desktop-carousel-next` to Time It, collapses back via `landing-collapse-stage`, and starts/steps the shared live runtime (`landing-timer-play-pause`, `landing-timer-next`) to emit records into Data.
3. On 375×812 mobile, Visitor verifies `landing-mobile-stage` and `landing-mobile-carousel` render without bottom dock pills, verifies `landing-mobile-runtime-bar` sits below `landing-mobile-carousel` in the thumb zone with a 44×44px touch-safe `landing-mobile-runtime-primary` control, and taps Start then Next to stream live records.
- expect [ui]: Step 1 renders `tour-hero` and `tour-landing-showcase` while leaving `tour-why-video`, `tour-section-editor`, and `tour-section-insights` absent.
- expect [functional]: Step 2 opens and navigates the desktop peeking carousel cleanly, collapses back to the 3-slice triptych, and streams emitted records into `landing-data-record-count`.
- expect [functional]: Step 3 places `landing-mobile-runtime-bar` below `landing-mobile-carousel` (thumb-reachable on load), passes 44×44px touch-target verification on `landing-mobile-runtime-primary`, and streams records cleanly on tap.
- expect [console]: the browser console stays clean.

### JRN-01.02 — Guides & Reference outline scrolls to the 3-track guide directory, opens `/page/guide-start`, `/page/guide-turso-sync`, `/page/guide-github-feeds`, and preserves `/legacy` ADR-0010 boundary
> beat: Drive · views: [/page/:slug, /legacy] · concepts: [idea:seed-sync]

Given a Visitor on '/' at desktop viewport:

1. Visitor clicks 'Guides & Reference' in the right-rail page outline and inspects `tour-section-university`.
2. Visitor opens '/page/guide-start', '/page/guide-turso-sync', and '/page/guide-github-feeds', then visits '/legacy'.
- expect [ui]: Step 1 scrolls `tour-section-university` into view listing 3 learning tracks (`home-guide-track`) covering all 11 guide chapters (`home-guide-link`) starting with 'First Workout', exposes links to `/page/guide-turso-sync`, `/page/guide-github-feeds`, and `/syntax` (`home-guide-syntax-link`), and renders zero placeholder video triggers (`guide-watch` or `youtube-lightbox`).
- expect [ui]: Step 2 renders the corpus-backed headings on `/page/guide-start` ('First Workout'), `/page/guide-turso-sync` ('Turso Backup & Sync'), and `/page/guide-github-feeds` ('Publish Feeds on GitHub').
- expect [ui]: `/legacy` renders ('Build and preview widget-driven workout pages.') without Home Tour onboarding banners (`Step 1 of N` or 'Getting started').
- expect [console]: the browser console stays clean.

### JRN-01.03 — Home Tour renders Start & Community Feeds as a static grid with filters collapsed behind one disclosure
> beat: Prove · views: [/] · concepts: [idea:home-tour]

Given a Visitor on '/' at 1280×900 desktop and 375×812 mobile viewports:

1. Visitor scrolls to 'Start & Community Feeds' (`tour-jump-section`), verifies the static feed grid (`jump-feed-grid`) renders without marquee rows, and activates the `Filters` disclosure (`jump-filters-toggle`).
- expect [ui]: the feed grid renders statically without `jump-row-a`, `jump-row-b`, or `jump-row-mobile`.
- expect [functional]: the disclosure starts collapsed with `aria-expanded="false"` and `filter-subscribed-only` absent; activating it reveals `filter-subscribed-only` and flips `aria-expanded` to `"true"`.
- expect [console]: the browser console stays clean.

### JRN-01.04 — The home route spends the full content width at desktop
> beat: Prove · views: [/] · concepts: [idea:home-tour]

Given a Visitor on '/' at 1440×900 desktop:

1. Visitor measures the home content column against the viewport.
- expect [ui]: the content column and every tour section span the full width between the 56px icon rail and the viewport edge — the home route is not capped at the 984px app-page measure.
- expect [ui]: app routes such as `/pages` keep the 984px cap.

### JRN-01.05 — Home Tour meets WCAG 2.0 / 2.1 Level A and AA accessibility rules on desktop and 375×812 mobile
> beat: Prove · views: [/] · concepts: [idea:home-tour]

Given a Visitor on '/' after fonts and core Seed readiness settle at 1280×900 desktop and 375×812 mobile:

1. Visitor audits '/' with axe-core (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`).
- expect [a11y]: zero WCAG A or AA violations are reported.
- expect [console]: the browser console stays clean.
