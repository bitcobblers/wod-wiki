---
domain: properties
specFile: e2e/live-app/tags-management.e2e.ts
routes: [/tags, /t/:type/:tag]
personas: [Athlete]
viewports: [desktop]
priority: P1
---

# PRP-05 — Tag Catalog Query Surface & Direct Property Editor

The `/tags` library binds the `:tag{}` WQL query surface, reflects `?q=` URL overrides across reloads, displays each Tag's contributed metric summary on its library row, and routes to `/t/:type/:tag` where Athletes create, edit metric contributions, persist across reloads, and delete Tag definitions cleanly.

### Scenario 1: `/tags` binds default `:tag{}` query, narrows via `?q=` URL across reload, and displays Tag contributions

Given a clean workspace without `e2e-heavy`:

1. Athlete opens `/t/general/e2e-heavy`, creates the `e2e-heavy` Tag, adds a `metric` contribution (`intensity: heavy`), and navigates to `/tags` and `/tags?q=:tag{tag:e2e-heavy}`.
2. Athlete reloads `/tags?q=:tag{tag:e2e-heavy}`, inspects the `library-row-tag` row, and clicks it to open `/t/general/e2e-heavy`.
- expect: Step 1 displays the guided `tag` slot pill on bare `/tags` and `:tag{}` when Scope Map is opened, narrows via `?q=` (showing `tag:<name>` in the composer) while keeping the URL query parameter verbatim, and renders `contributes metric intensity` on the matching `library-row-tag`.
- expect: Step 2 preserves the filtered list across browser reload, navigates to `/t/general/e2e-heavy` on row click, and keeps the browser console clean.

### Scenario 2: `/t/:type/:tag` creates a Tag with resistance metric contribution, persists across reload, and deletes cleanly

Given a clean workspace without `e2e-heavy`:

1. Athlete opens `/t/general/e2e-heavy`, creates the Tag, adds a `resistance: 24 kg` metric contribution, saves, and reloads the browser.
2. Athlete verifies the saved contribution inputs (`resistance`, `24`, `kg`) and deletes the Tag through the confirmation dialog.
- expect: Step 1 persists the Tag and its metric fields in storage across a full browser reload.
- expect: Step 2 removes the Tag cleanly (`Edit e2e-heavy` heading disappears) and keeps the browser console clean.

### Scenario 3: Seeded `discipline` and `intensitytier` typed tags appear on `/tags` and resolve from Effort frontmatter chips

Given bundled Effort definitions including `rowing` (`discipline: rowing`, `intensityTier: high`):

1. Athlete opens `/tags?q=:tag{type:discipline}` and `/tags?q=:tag{type:intensitytier}`.
- expect: `rowing` appears under `type:discipline` and `high` appears under `type:intensitytier`.
2. Athlete opens `/effort/rowing` and clicks the `#rowing` and `#high` frontmatter summary chips.
- expect: `#rowing` navigates cleanly to `/t/discipline/rowing` (`#rowing` detail heading) and `#high` navigates cleanly to `/t/intensitytier/high` (`#high` detail heading) with zero 404s and a clean browser console.
