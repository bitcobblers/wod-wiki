---
domain: properties
specFile: e2e/live-app/equipment-catalog-and-backlinks.e2e.ts
routes: [/equipment, /equipment/:slug, /equipment/new, /effort/:slug, /notebook/:slug/:item, /note/:noteId]
personas: [Athlete, Coach]
viewports: [desktop, mobile-375]
priority: P1-core
workflows: [process:catalog-authoring]
concepts: [idea:equipment, idea:effort, idea:notebook]
adrs: ['0006']
oracle: playwright
---

# PRP-02 — Equipment Catalog & Backlinks

Equipment definitions live as first-class Property Notes at `/equipment` and `/equipment/:slug`, rendering authored Markdown in the Note editor, duplicating or overriding globally/per-notebook without mutating bundled definitions, supporting mobile creation and editing, and surfacing canonical cross-index backlinks to related Efforts and workout Notes.

### PRP-02.01 — Athlete browses the Equipment L1 list on desktop and a 375×812 phone and inspects canonical Note access
> beat: Sense · views: [/equipment, /equipment/:slug, /note/:noteId] · concepts: [idea:equipment, idea:note]

Given the bundled Equipment corpus is seeded in the local workspace:

1. Athlete opens '/equipment' at 1280×900 desktop and inspects the sticky '+ Add' action and list rows.
- expect [ui]: the L1 list renders bundled 'Dumbbell' and 'Kettlebell' Equipment Property Notes and exposes '+ Add' ('+ Add Equipment') in the sticky header with no legacy L2 create button.
2. Athlete opens '/equipment' at 375×812 mobile.
- expect [ui]: the same list renders its rows without horizontal overflow.
3. Athlete opens '/equipment/:slug' for 'dumbbell' on both viewports and opens '/note/equipment%2Fdumbbell' on desktop.
- expect [ui]: the detail renders as a real Note page — label 'Dumbbell', source 'Bundled', authored Markdown mounted in the Note editor — and the canonical '/note/:noteId' route resolves the same owner Note with a clean browser console.

### PRP-02.02 — Athlete clones a bundled Equipment Property Note to a custom copy preserving authored Markdown
> beat: Drive · views: [/equipment/:slug] · concepts: [idea:equipment, idea:note]

Given the 'dumbbell' bundled Equipment detail at '/equipment/dumbbell' on desktop:

1. Athlete reads the authored source Note before cloning.
- expect [functional]: the bundled source Note's stored Markdown is captured verbatim as the cloning baseline.
2. Athlete presses the clone action on the detail surface.
- expect [ui]: the page becomes 'Dumbbell (Custom)' with source 'Custom' and the editor still shows the authored source lines verbatim.
3. Athlete reopens '/equipment/dumbbell-custom' after reload.
- expect [persistence]: the custom copy persists with the authored Markdown preserved byte-identical, the bundled source Note at '/equipment/dumbbell' remains untouched, and the browser console stays clean.

### PRP-02.03 — Equipment detail surfaces canonical backlinks to related Efforts and referencing workout Notes
> beat: Drive · views: [/equipment/:slug, /effort/:slug, /notebook/:slug/:item] · concepts: [idea:equipment, idea:effort, idea:notebook]

Given bundled 'dumbbell' Equipment referenced by the 'Dumbbell Snatch' Effort and the 'Dumbbell Day' workout Note:

1. Athlete opens '/equipment/dumbbell' and clicks the 'Dumbbell Snatch' related-effort link.
- expect [functional]: navigation resolves to '/effort/dumbbell-snatch'.
2. Athlete navigates back to '/equipment/dumbbell' and clicks the 'Dumbbell Day' workout usage backlink.
- expect [functional]: navigation resolves to '/notebook/equipment-e2e-gym/dumbbell-day' and the browser console stays clean.

### PRP-02.04 — Athlete creates and edits Custom Equipment on mobile, auto-clones bundled Equipment on inline edit, and recovers from unknown slugs
> beat: Drive · views: [/equipment/new, /equipment/:slug] · concepts: [idea:equipment]

Given bundled Equipment fixtures and a hydrated workspace:

1. Athlete opens '/equipment/new?mode=create' on a 375×812 phone, switches to 'Edit YAML', pastes a Custom Equipment Note, clicks 'Create Equipment', appends an edit in the Note editor, and reloads.
- expect [persistence]: creation commits and navigates to '/equipment/:slug' ('Custom') with no detached textarea, and the subsequent mobile body edit persists across reload.
2. Athlete opens bundled '/equipment/kettlebell' on desktop, clicks 'Override globally', expands property details, updates 'label' to 'Kettlebell Heavy', and reloads '/equipment/kettlebell'.
- expect [persistence]: 'Override globally' persists 'Kettlebell Heavy' under `override/custom/equipment/kettlebell` while keeping URL at '/equipment/kettlebell' across reload, and leaves bundled '/equipment/kettlebell' untouched.
3. Athlete opens '/equipment/nonexistent-apparatus-12345'.
- expect [ui]: an explicit 'equipment-not-found' recovery view renders with a create button and 'Back to Equipment' action, and the browser console stays clean.

### PRP-02.05 — Equipment search excludes body-prose false positives and deduplicates custom overrides
> beat: Prove · views: [/equipment] · concepts: [idea:equipment]

Given bundled Equipment definitions ('Dumbbell', 'Clubs', 'Weight Bench') and a `notebook/custom` override on 'dumbbell':

1. Athlete opens '/equipment' and queries `:equipment{text:Dumbbell}`.
- expect [functional]: 'Dumbbell' is listed once while 'Clubs' and 'Weight Bench' (whose Markdown bodies mention dumbbells) are excluded.
2. Athlete queries `:equipment{}` after saving a `notebook/custom` override for 'dumbbell'.
- expect [functional]: 'Dumbbell' renders as a single deduplicated card (never 2 cards for the same slug) with a clean browser console.
