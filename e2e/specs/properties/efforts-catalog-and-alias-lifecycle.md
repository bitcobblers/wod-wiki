---
domain: properties
specFile: e2e/live-app/efforts-catalog-and-alias-lifecycle.e2e.ts
routes: [/efforts, /effort/:slug, /effort/new]
personas: [Athlete, Coach]
viewports: [desktop]
priority: P1
workflows: [process:catalog-authoring]
concepts: [idea:effort, idea:metric, idea:note]
adrs: ['0006']
oracle: playwright
---

# PRP-01 — Efforts Catalog & Alias Lifecycle

`Effort` definitions on `/efforts` and `/effort/:slug` filter deterministically across text, discipline, and origin WQL predicates, surface frontmatter `Metric`s, alias chips, and authored Markdown prose inside the aligned `Note` editor shell, duplicate or create explicit global/notebook overrides without silently mutating bundled definitions, and link unknown movement slugs as durable aliases that subsequently resolve to the target `Effort`.

### PRP-01.01 — Athlete filters the Efforts stream across text, discipline, and origin predicates and opens an Effort detail
> beat: Drive · views: [/efforts, /effort/:slug] · concepts: [idea:effort]

Given bundled Effort fixtures are seeded in the workspace:

1. Athlete opens '/efforts' and inspects the WQL query bar and stream rows.
2. Athlete queries ':effort{text:burpee}', ':effort{discipline:kettlebell}', ':effort{text:xyznonexistent}', and ':effort{origin:bundled}' in sequence.
3. Athlete clicks the 'Burpee' row in the stream.
- expect [ui]: Step 1 displays the WQL query bar, '+ Add' button, and bundled Effort rows including 'Burpee' and 'Rowing'.
- expect [functional]: Step 2 narrows to the 'Burpee' family while excluding 'Rowing', narrows kettlebell discipline to 'Kettlebell Swing' while excluding 'Burpee', renders the 'No efforts match' empty state for unmatched text, and restores bundled rows on ':effort{origin:bundled}'.
- expect [ui]: Step 3 navigates to '/effort/burpee' with 'Burpee' rendered as the detail heading and a clean browser console.

### PRP-01.02 — Bundled Effort detail renders frontmatter Metrics, alias chips, and seeded Markdown prose
> beat: Prove · views: [/effort/:slug] · concepts: [idea:effort, idea:metric]

Given bundled Effort fixtures with frontmatter Metrics, aliases, and Markdown prose are seeded:

1. Athlete opens '/effort/rowing' and expands frontmatter property details.
2. Athlete opens '/effort/burpee' and inspects the Note editor body.
- expect [ui]: Step 1 displays 'Rowing' with source badge 'Bundled', 'Duplicate as new…' visible and legacy 'Edit' absent, frontmatter 'slug' = 'rowing', 'metrics.met' = 7, 'intensityTier' = 'high', and resolved alias chips ('row', 'rower', 'concept2 row') rendered as non-self-linking pills.
- expect [ui]: Step 2 renders the seeded Markdown prose ('Burpees are a full-body conditioning effort that combine a squat, plank, and jump.') inside the Note editor with a clean browser console.

### PRP-01.03 — Explicit Duplicate and Global Override on bundled Efforts persist without mutating bundled definitions
> beat: Drive · views: [/efforts, /effort/:slug] · concepts: [idea:effort, idea:metric]

Given bundled 'burpee' and 'thruster' Effort definitions are seeded:

1. Athlete opens '/effort/burpee', clicks 'Duplicate as new…', updates frontmatter 'label' to 'Burpee training notes', reloads, and re-checks '/effort/burpee'.
2. Athlete opens '/effort/thruster', clicks 'Override globally', expands property details, updates 'metrics.met' from '8' to '9', reloads '/effort/thruster', and inspects the Default layer pill.
3. Athlete queries '/efforts' with ':effort{origin:user}'.
- expect [persistence]: Step 1 navigates to '/effort/burpee-custom' ('Custom'), autosaves 'Burpee training notes' across reload with Markdown prose preserved, and leaves '/effort/burpee' untouched ('Bundled').
- expect [persistence]: Step 2 persists 'metrics.met' = '9' in `override/custom/effort/thruster` while staying on '/effort/thruster' across reload, and leaves bundled 'thruster' ('Default' layer) untouched at '8'.
- expect [functional]: Step 3 lists the Custom Efforts under ':effort{origin:user}' while excluding purely bundled rows like 'Rowing', and the browser console stays clean.

### PRP-01.04 — Athlete creates a Custom Effort from not-found create mode and links an unknown Effort slug as a resolving alias
> beat: Drive · views: [/effort/:slug, /efforts] · concepts: [idea:effort]

Given a hydrated workspace:

1. Coach opens an unknown '/effort/:slug' route, clicks 'Create Effort Page', switches to 'Edit YAML', pastes a Custom Effort Note ('Sled Drive QA'), clicks 'Create Effort', and reloads the resulting detail route.
2. Coach opens '/efforts', navigates in-app to a second unknown '/effort/:slug' route, clicks 'Link as Alias', selects 'Sled Drive QA', confirms the link, and then reopens the alias route from a fresh navigation.
- expect [persistence]: Step 1 transitions from 'effort-not-found' to create mode, commits the Custom Effort Note, navigates to '/effort/:slug' with source 'Custom', and preserves its authored body across reload.
- expect [functional]: Step 2 links the unknown slug as an alias of 'Sled Drive QA', navigates to its detail page, and resolves subsequent full navigations to the alias URL directly to 'Sled Drive QA' without errors.

### PRP-01.05 — Athlete deletes a Custom Effort from the detail surface without affecting bundled Efforts
> beat: Prove · views: [/efforts, /effort/:slug] · concepts: [idea:effort]

Given a hydrated workspace with bundled Effort definitions:

1. Athlete creates a Custom Effort ('Delete Me QA') via '/effort/new?mode=create' and confirms it appears under ':effort{origin:user}' on '/efforts'.
2. Athlete opens '/effort/burpee', verifies 'Delete' is hidden on bundled Effort definitions, then reopens the Custom Effort detail page, clicks 'Delete', and confirms deletion.
3. Athlete queries ':effort{origin:user}' on '/efforts', reloads the browser, re-queries ':effort{origin:user}' and ':effort{origin:bundled}', and visits the deleted '/effort/:slug' route.
- expect [persistence]: Step 1 persists 'Delete Me QA' as a Custom Effort visible under ':effort{origin:user}'.
- expect [ui]: Step 2 hides 'Delete' on bundled 'Burpee', exposes 'effort-detail-delete-btn' on 'Delete Me QA', removes the Custom Effort Note on confirmation, and returns to '/efforts'.
- expect [persistence]: Step 3 excludes 'Delete Me QA' from ':effort{origin:user}' before and after reload, renders 'effort-not-found' on the deleted '/effort/:slug' route, and keeps bundled Efforts ('Burpee', 'Rowing') intact with a clean browser console.

### PRP-01.06 — `/effort/:slug` respects `?tab=resolved`, `?tab=definition`, and surfaces an inline notice for unsupported `?tab=` params
> beat: Sense · views: [/effort/:slug] · concepts: [idea:effort]

Given bundled Effort fixtures are seeded in the workspace:

1. Athlete opens `/effort/burpee?tab=resolved` and reloads the browser.
2. Athlete opens `/effort/burpee?tab=definition`.
3. Athlete opens `/effort/burpee?tab=history` and clicks 'Show Resolved' inside the notice banner.
- expect [ui]: Step 1 renders `effort-detail-resolved-panel` with no unsupported-tab notice, and preserves the resolved panel across reload.
- expect [ui]: Step 2 renders the definition editor without `effort-detail-resolved-panel` or `effort-detail-unsupported-tab-notice`.
- expect [a11y]: Step 3 renders `effort-detail-unsupported-tab-notice` (`role="alert"`) citing `?tab=history` and supported views (`definition`, `resolved`), keeps 'Burpee' loaded, and transitions to `?tab=resolved` with `effort-detail-resolved-panel` visible when 'Show Resolved' is clicked, keeping the browser console clean.

### PRP-01.07 — `/effort/new` accepts valid `---` YAML frontmatter drafts with whitespace/CRLF and rejects genuinely missing delimiters
> beat: Drive · views: [/effort/new, /effort/:slug] · concepts: [idea:effort]

Given a hydrated workspace:

1. Coach opens `/effort/new`, switches to 'Edit YAML', pastes an unclosed frontmatter draft missing its closing `---`, and clicks 'Create Effort'.
2. Coach replaces the editor document with a valid `---`-delimited Custom Effort draft containing a leading blank line, horizontal whitespace around `---`, and CRLF line endings, then clicks 'Create Effort'.
3. Coach reloads the resulting `/effort/:slug` page.
- expect [functional]: Step 1 surfaces `"Missing YAML frontmatter delimiters (---)"` and stays on `/effort/new`.
- expect [persistence]: Step 2 persists the Custom Effort Note without frontmatter delimiter errors, navigates to `/effort/:slug`, and displays the Effort label, 'Custom' badge, and stored Markdown body.
- expect [persistence]: Step 3 preserves the persisted Custom Effort label and Markdown prose across reload with a clean browser console.

### PRP-01.08 — Recovering from a rejected missing-`id` draft on `/effort/new` clears the `Save failed` alert across navigation and reload
> beat: Sense · views: [/effort/new, /effort/:slug] · concepts: [idea:effort]

Given a hydrated workspace:

1. Coach opens `/effort/new`, switches to 'Edit YAML', pastes a Custom Effort draft missing frontmatter `id`, and clicks 'Create Effort'.
2. Coach patches a stable `id` back into the frontmatter, clicks 'Create Effort', and inspects the resulting `/effort/:slug` page and alert regions.
3. Coach reloads `/effort/:slug` and inspects the persisted detail surface and alert regions.
- expect [a11y]: Step 1 displays the `'Save failed'` alert citing `'Missing required field: id'` and keeps the Coach on `/effort/new`.
- expect [a11y]: Step 2 commits the Custom Effort Note, navigates to `/effort/:slug` with the saved label and body visible, and clears `'Save failed'` from both the toast stack and assertive alert live region.
- expect [persistence]: Step 3 preserves the Custom Effort Note across hard reload with zero `'Save failed'` alert residue and a clean browser console.

### PRP-01.09 — Opening a frontmatter-only Custom Effort provides a focusable editable body line below CM6 Properties
> beat: Drive · views: [/effort/new, /effort/:slug] · concepts: [idea:effort, idea:note]

Given a hydrated workspace:

1. Coach opens `/effort/new`, switches to 'Edit YAML', pastes a frontmatter-only Custom Effort draft with no body lines after closing `---`, and clicks 'Create Effort'.
2. On the resulting `/effort/:slug` page, Coach clicks the editable body line below the CM6 `Properties` widget, types Markdown body prose, and blurs the editor to save.
3. Coach reloads `/effort/:slug`.
- expect [ui]: Step 1 commits the frontmatter-only Custom Effort and navigates to `/effort/:slug` with source `'Custom'`, `.cm-frontmatter-preview` rendered, and `.cm-content` editable (`contenteditable="true"`).
- expect [persistence]: Step 2 focuses the editable body line below `.cm-frontmatter-preview`, inserts the typed body prose into the document without corrupting frontmatter, and persists it to storage.
- expect [persistence]: Step 3 preserves the typed Markdown body across reload with a clean browser console.

