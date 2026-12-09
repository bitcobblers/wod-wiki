---
domain: notebooks
specFile: e2e/live-app/notebook-hierarchy-and-crud.e2e.ts
routes: [/notebooks, /notebook/:slug]
personas: [Athlete, Coach]
viewports: [desktop, mobile-375]
priority: P0-gate
---

# NBK-01 — Notebook hierarchy and CRUD

The Notebooks library (`/notebooks`) is the management surface: the always-present
built-in notebooks, plus create / rename / delete for user-owned notebooks. A user
notebook is addressed at `/notebook/:slug`. The `:notebook{}` WQL plane answers with
notebook container records, and `notebook:<slug>` narrows those notebooks.

### Scenario 1: The library always shows the built-in notebooks

Given a coach who has not created any notebooks yet:
1. Coach opens '/notebooks'.
- expect: the library lists visible built-in notebooks ('Journal' and 'Playground') and hides system notebooks ('Defaults', 'Custom', 'Guides', 'Efforts', 'Equipment', and 'Dashboards').
- expect: the browser console stays clean.

### Scenario 2: A user notebook supports create, rename, acronym breadcrumb fidelity, and delete

Given an athlete on the Notebooks library:
1. Athlete creates the notebook 'Alpine Club 2099'.
- expect: the app lands on the notebook's own '/notebook/...' route.
2. Athlete returns to '/notebooks', renames 'Alpine Club 2099' to 'QA Alpine 2099', opens '/notebook/alpine-club-2099' across a hard reload and 375×812 mobile viewport, and inspects a member Note's `< Parent` breadcrumb (`page-header-parent-breadcrumb`).
- expect: the library shows 'QA Alpine 2099' under the original slug ('alpine-club-2099'), the notebook heading and mobile `<nav aria-label="Breadcrumb">` display 'QA Alpine 2099' verbatim (never 'Qa Alpine'), and the member Note's `< Parent` breadcrumb displays 'QA Alpine 2099'.
3. Athlete deletes the renamed notebook ('alpine-club-2099') and confirms.
- expect: the library no longer lists 'QA Alpine 2099'.
- expect: the browser console stays clean.

### Scenario 3: The :notebook{} plane narrows by slug

Given an athlete who has just created the notebook 'Coastal Runs 2099' (it ships one landing note):
1. Athlete queries '/notebooks' with ':notebook{notebook:coastal-runs-2099}'.
- expect: the stream shows the notebook's landing note 'Coastal Runs 2099'.
- expect: notes from other notebooks (e.g. 'Playground') do not leak in.
2. Athlete queries '/notebooks' with ':notebook{!notebook:coastal-runs-2099}'.
- expect: the narrowed plane drops the 'Coastal Runs 2099' note while other notebooks' containers (e.g. 'Playground') remain.
- expect: the browser console stays clean.

### Scenario 4: Sidebar Recent list reflects recently visited notebooks

Given an athlete who creates and opens a custom notebook on `/notebooks`:
1. Athlete creates 'QA Kettlebell Cycle 2099', opens '/notebook/qa-kettlebell-cycle-2099', and returns to '/notebooks'.
- expect: the sidebar 'Recent' list (`conditions-nav-recent`) promotes 'QA Kettlebell Cycle 2099' to its top entries rather than displaying only a static built-in list.
- expect: after deleting 'qa-kettlebell-cycle-2099', the browser console stays clean.
