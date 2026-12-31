---
domain: feeds
specFile: e2e/live-app/publication-visibility-and-feed-export.e2e.ts
routes: [/note/:noteId, /feeds, /notebooks]
personas: [Feed Publisher]
viewports: [desktop, mobile-375]
priority: P0-gate
workflows: [process:feed-publication]
concepts: [idea:feed, idea:notebook, idea:session]
adrs: ['0001', '0005', '0010']
oracle: playwright
---

# FED-03 — Publication Visibility & Feed Export

Publication Visibility on a Note is derived from its linked user Notebooks and per-Session opt-in flags (`Private` -> `Published Note` -> `Published Note + Data`). Exporting a Feed repository `.zip` packages only public user Notebooks and public Session telemetry while excluding private Sessions and `notebook/journal`.

### FED-03.01 — Derived Publication Visibility walks Private -> Published Note -> Published Note + Data
> beat: Drive · views: [/note/:noteId] · concepts: [idea:note, idea:notebook, idea:session]

Given a Note with 2 completed Sessions (both private) and private user Notebook 'notebook/coach-program':

1. Feed Publisher opens '/note/:noteId' and verifies `PublicationPill` reads 'Private'.
2. Feed Publisher opens `NotePromotionSheet`, links 'notebook/coach-program', and toggles 'notebook/coach-program' to Public.
3. Feed Publisher toggles Session #1 to Public while leaving Session #2 Private, clicks Export Feed Repository (`.zip`), and opens '/feeds' and '/notebooks'.
- expect [ui]: Step 2 transitions `PublicationPill` immediately to 'Published Note' (0 public Sessions).
- expect [functional]: Step 3 transitions `PublicationPill` to Published Note + Data (source tooltip `'Public note: Published Note + Data (1)'`), exports a Seed `.zip` including Session #1 while excluding Session #2, lists 'My Published Feed' on `/feeds` and 'Coach Program' on `/notebooks`, and keeps the browser console clean.

### FED-03.02 — The same visibility ladder and Feed export stay reachable without overflow on mobile 375×812
> beat: Prove · views: [/note/:noteId, /feeds, /notebooks] · concepts: [idea:note, idea:session]

Given the same private Note, Notebook, and Session state viewed at 375×812:

1. Feed Publisher opens '/note/:noteId' on mobile and walks `Private` -> `Published Note` -> `Published Note + Data` through the `PublicationPill` popover.
2. Feed Publisher taps Export Feed Repository (`.zip`) from the same popover and visits '/feeds' and '/notebooks'.
- expect [ui]: Both `/note/:noteId` (with `PublicationPill` popover open) and `/notebooks` render without horizontal overflow at 375×812.
- expect [parity]: The exported archive again carries Session #1 telemetry only (Session #2 excluded) with a clean browser console.
