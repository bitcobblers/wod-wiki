---
domain: notebooks
specFile: e2e/live-app/notebook-hierarchy-and-crud.e2e.ts
routes: [/notebooks, /notebook/:slug]
personas: [Athlete, Coach]
viewports: [desktop, mobile-375]
priority: P0-gate
workflows: [process:notebook-curation]
concepts: [idea:notebook, idea:note, idea:page]
adrs: ['0006', '0010']
oracle: both
---

# NBK-01 — Notebook hierarchy and CRUD

The Notebooks library (`/notebooks`) is the management surface: the always-present
built-in notebooks, plus create / rename / delete for user-owned notebooks. A user
notebook is addressed at `/notebook/:slug`. The `:notebook{}` WQL plane answers with
notebook container records, and `notebook:<slug>` narrows those notebooks.

### NBK-01.01 — The library always shows the built-in notebooks
> beat: Prove · views: [/notebooks] · concepts: [idea:notebook]

Given a coach who has not created any notebooks yet:
1. Coach opens '/notebooks'.
- expect [ui]: the library lists visible built-in notebooks ('Journal' and 'Playground') and hides system notebooks ('Defaults', 'Custom', 'Guides', 'Efforts', 'Equipment', and 'Dashboards').
- expect [console]: the browser console stays clean.

### NBK-01.02 — A user notebook supports create, rename, acronym breadcrumb fidelity, and delete
> beat: Drive · views: [/notebooks, /notebook/:slug] · concepts: [idea:notebook]

Given an athlete on the Notebooks library:
1. Athlete creates the notebook 'Alpine Club 2099'.
- expect [functional]: the app lands on the notebook's own '/notebook/...' route.
2. Athlete returns to '/notebooks', renames 'Alpine Club 2099' to 'QA Alpine 2099', opens '/notebook/alpine-club-2099' across a hard reload and 375×812 mobile viewport, and inspects a member Note's `< Parent` breadcrumb (`page-header-parent-breadcrumb`).
- expect [ui]: the library shows 'QA Alpine 2099' under the original slug ('alpine-club-2099'), the notebook heading and mobile `<nav aria-label="Breadcrumb">` display 'QA Alpine 2099' verbatim (never 'Qa Alpine'), and the member Note's `< Parent` breadcrumb displays 'QA Alpine 2099'.
3. Athlete deletes the renamed notebook ('alpine-club-2099') and confirms.
- expect [persistence]: the library no longer lists 'QA Alpine 2099'.
- expect [console]: the browser console stays clean.

### NBK-01.03 — The :notebook{} plane narrows by slug
> beat: Prove · views: [/notebooks] · concepts: [idea:notebook, idea:page]

Given an athlete who has just created the notebook 'Coastal Runs 2099' (it ships one landing note):
1. Athlete queries '/notebooks' with ':notebook{notebook:coastal-runs-2099}'.
- expect [functional]: the stream shows the notebook's landing note 'Coastal Runs 2099'.
- expect [functional]: notes from other notebooks (e.g. 'Playground') do not leak in.
2. Athlete queries '/notebooks' with ':notebook{!notebook:coastal-runs-2099}'.
- expect [functional]: the narrowed plane drops the 'Coastal Runs 2099' note while other notebooks' containers (e.g. 'Playground') remain.
- expect [console]: the browser console stays clean.

### NBK-01.04 — Sidebar Recent list reflects recently visited notebooks (WW-033)
> beat: Sense · views: [/notebooks] · concepts: [idea:notebook]

Given an athlete who creates and opens a custom notebook on `/notebooks`:
1. Athlete creates 'QA Kettlebell Cycle 2099', opens '/notebook/qa-kettlebell-cycle-2099', and returns to '/notebooks'.
- expect [ui]: the sidebar 'Recent' list (`conditions-nav-recent`) promotes 'QA Kettlebell Cycle 2099' to its top entries rather than displaying only a static built-in list.
- expect [console]: after deleting 'qa-kettlebell-cycle-2099', the browser console stays clean.

### NBK-01.05 — Built-in /notebook/journal allows editing metadata and README while keeping delete disabled (WW-176)
> beat: Prove · views: [/notebook/:slug, /notebooks] · concepts: [idea:notebook]

Given an athlete viewing `/notebook/journal` and `/notebooks`:
1. Athlete opens `/notebook/journal`.
- expect [ui]: the header shows the `Built-in` badge without `Fixed name`, exposes `Edit notebook` (`notebook-detail-edit`) and README editing (`notebook-readme-edit-btn`), and omits `Delete notebook` (`notebook-detail-delete`).
2. Athlete edits the built-in Journal title to 'Training Log 2099' and description to 'Daily training notes', saves a README body, and reloads `/notebook/journal`.
- expect [persistence]: the URL remains `/notebook/journal`, the heading shows 'Training Log 2099', the description and README persist across reload, and `Delete notebook` stays absent.
3. Athlete checks `/notebooks` overflow for `journal` and visits `/notebook/playground`.
- expect [ui]: `/notebooks` lists 'Training Log 2099' with `notebook-edit-journal` available and `notebook-delete-journal` absent; `/notebook/playground` remains non-editable (`notebook-detail-edit` and `notebook-detail-delete` absent) with `Fixed name`.
4. Athlete restores `/notebook/journal` title back to 'Journal' and clears the test description/README.
- expect [persistence]: `/notebook/journal` shows 'Journal' again.
- expect [console]: the browser console stays clean.
