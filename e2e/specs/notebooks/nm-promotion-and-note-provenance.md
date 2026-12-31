---
domain: notebooks
specFile: e2e/live-app/nm-promotion-and-note-provenance.e2e.ts
routes: [/note/:noteId, /notebooks, /notebook/:slug, /notebook/:slug/:noteId, /subscribe, /effort/:slug]
personas: [Athlete, Coach]
viewports: [desktop, mobile-375]
priority: P0-gate
workflows: [process:notebook-curation]
concepts: [idea:notebook, idea:note, idea:provenance, idea:portable-markdown]
adrs: ['0006', '0011']
oracle: both
---

# NBK-02 — N:M Notebook Promotion & Note Provenance

Every user-owned `Note` remains anchored in private `notebook/journal` while supporting many-to-many `NotebookLink` membership across multiple user `Notebook`s via `PublicationPill` and `NotePromotionSheet` (desktop popover and 375×812 mobile bottom sheet), alongside mobile `PropertyOverrideSheet` targeting (`notebook/custom`). Conversely, read-only Feed `Note`s render an explicit `From <Feed> · Read-only` badge (never `"Private"`), offer `Fork to My Notes` in `NotePromotionSheet` to create an editable user copy with live `Note Provenance` linking back to the upstream `Note`, and index-first peer Feeds support zero-import remote Notebook preview with on-demand viewing and `Clone to My Notes` target notebook selection.

### NBK-02.01 — Athlete promotes one Note across multiple user Notebooks and opens Scoped Property Override on 375×812 mobile
> beat: Drive · views: [/note/:noteId, /notebooks, /effort/:slug] · concepts: [idea:notebook, idea:note]

Given a user-owned workout Note ('N:M Promotion WOD') in IndexedDB:

1. Athlete opens '/note/:noteId' on desktop (1280×900) and creates and links two user Notebooks ('Garage Crew' and 'Travel WODs') inline from `NotePromotionSheet`.
2. Athlete switches to 375×812 mobile, reopens `NotePromotionSheet`, then opens `/effort/air-squat`, clicks `effort-detail-override-btn` to open `PropertyOverrideSheet`, and selects `notebook/custom`.
3. Athlete inspects `/notebooks` narrowed to each linked Notebook (`:notebook{notebook:garage-crew}` and `:notebook{notebook:travel-wods}`).
4. Athlete reopens `/note/:noteId`, clicks the interactive `In 2 notebooks` banner button (`note-notebook-count-btn`) to open `NotePromotionSheet`, verifies `role="checkbox"` / `aria-checked="true"` on the `travel-wods` row, and clicks the explicit `Remove` button (`promotion-notebook-remove-travel-wods`) to detach the Note from `travel-wods`.
- expect [ui]: Step 1 renders linked membership chips for both 'notebook/garage-crew' and 'notebook/travel-wods' while keeping the Note's canonical `/note/:noteId` UUID unchanged.
- expect [ui]: Step 2 renders both mobile bottom sheets (`NotePromotionSheet` and `PropertyOverrideSheet`) without horizontal overflow and saves the `notebook/custom` Effort override cleanly.
- expect [functional]: Step 3 surfaces 'N:M Promotion WOD' in both linked user Notebooks.
- expect [functional]: Step 4 opens `NotePromotionSheet` from `In 2 notebooks`, detaches `travel-wods` via `Remove`, flips the row to `aria-checked="false"` + `+ Promote`, and leaves `garage-crew` linked.
- expect [console]: the browser console stays clean.

### NBK-02.02 — Read-only Feed Note shows ownership badge and forks to editable copy via NotePromotionSheet with live Note Provenance lineage
> beat: Prove · views: [/note/:noteId, /subscribe] · concepts: [idea:provenance, idea:note]

Given a subscribed peer Feed delivering a read-only Seed Note ('Benchmark Cindy'):

1. Athlete checks 'Download for offline', subscribes via '/subscribe?source=<peer-feed-url>', and opens `/note/:upstreamId` for 'Benchmark Cindy'.
2. Athlete verifies the remote-feed icon-only source button (tooltip `Remote feed: NBK-02 Peer Feed`, `data-source-state="feed-remote"`, never `"Private"`), opens `PublicationPill` -> `NotePromotionSheet`, and clicks `Fork to My Notes`.
3. Athlete opens `NotePromotionSheet` on the newly forked Note.
- expect [ui]: Step 2 navigates to `/note/:forkId?edit=1` distinct from `upstreamId` with `data-ownership="user"` and the 'Benchmark Cindy' workout Markdown.
- expect [functional]: Step 3 renders `promotion-provenance-row` ('Origin') linking back to `/note/:upstreamId` and leaves the upstream Feed Note untouched.
- expect [console]: the browser console stays clean.

### NBK-02.03 — Index-first peer Feed previews a remote Notebook on demand with zero bulk import and clones via Clone to My Notes dialog
> beat: Sense · views: [/subscribe, /notebook/:slug] · concepts: [idea:notebook, idea:portable-markdown]

Given a peer Feed ('Peer Kettlebell Feed') publishing Notebook 'Kettlebell Club' with Note 'KB Day 1':

1. Athlete opens '/subscribe?source=<peer-feed-url>' and clicks default index-first 'Subscribe' without checking 'Download for offline'.
2. Athlete opens '/notebook/kettlebell-club?feed=peer-kettlebell-feed', clicks the row clone button (`row-clone-remote-*`) and confirms the `Clone to My Notes` dialog (`#clone-target-notebook` -> `Clone to Notebook`), then clicks 'KB Day 1' to view it on demand.
- expect [persistence]: Step 1 redirects to `/notebooks?q=:notebook{feed:peer-kettlebell-feed}` without bulk-importing chunks (`notes` store holds `KB Day 1` only as an `indexed` stub with empty `rawContent` `''`).
- expect [functional]: Step 2 displays `WQL Ready · Lazy Body` and `Lazy Body`, confirms `Clone to My Notes` (`Cloned "KB Day 1"`), and loads `/notebook/kettlebell-club/day-1` on demand showing `'100 Kettlebell Swings'`, the source/Fork split button (`Fork to My Notes`), and `Start / Log Workout` in L3 Actions.
- expect [console]: the browser console stays clean.

### NBK-02.04 — Create & Promote from /notebook/:slug/:noteId persists new Notebook landing and membership across cold reload (WW-272)
> beat: Prove · views: [/notebook/:slug/:noteId] · concepts: [idea:notebook, idea:provenance]

Given a user-owned Note inside user Notebook 'QA Kettlebell Cycle' (`notebook/qa-kettlebell-cycle`):

1. Athlete opens `/notebook/qa-kettlebell-cycle/:noteId`, opens `NotePromotionSheet`, enters `'Cycle Archive'` into `promotion-new-notebook-input`, and clicks `promotion-new-notebook-submit`.
2. Athlete performs a full cold reload (`page.reload()`) of `/notebook/qa-kettlebell-cycle/:noteId` and reopens `NotePromotionSheet`.
- expect [ui]: Step 1 renders the `'Added to Notebook'` toast and displays checked chip `promotion-notebook-chip-notebook/cycle-archive`.
- expect [persistence]: Step 2 retains both `promotion-notebook-chip-notebook/qa-kettlebell-cycle` and `promotion-notebook-chip-notebook/cycle-archive` with `aria-checked="true"`, persists canonical landing note `notebook/cycle-archive` (`type: 'note'`, `seedOrigin: 'user'`), `notes.notebookIds`, and `notebook_links` rows in IndexedDB.
- expect [console]: the browser console stays clean.
