---
domain: journal
specFile: e2e/live-app/markdown-and-zip-journal-intake.e2e.ts
routes: [/load/journal, /load/journal/:date, /load, /day/:date, /journal]
personas: [Athlete]
viewports: [desktop, mobile-375]
priority: P1
workflows: [process:daily-note-authoring]
concepts: [idea:note, idea:portable-markdown, idea:storage-adapter]
adrs: ['0001', '0005']
oracle: both
---

# JRN-05 — Markdown & Zip Journal Intake

Compressed `?zip=` URL bundles and direct portable Markdown uploads let an Athlete import dated workouts into `notebook/journal` or the Playground scratchpad without auto-starting execution. Dated journal imports resolve on `/day/:date` and `/journal` and remain durable across full browser reloads, while `/load/journal` without a `?zip=` query renders a recoverable upload fallback that fits mobile `375×812` viewports cleanly.

### JRN-05.01 — Compressed `/load/journal/:date?zip=` and `/load?zip=` links decode Markdown workouts and persist dated Journal Notes across reload
> beat: Drive · views: [/load/journal/:date, /load, /day/:date, /journal] · concepts: [idea:portable-markdown, idea:storage-adapter]

Given a gzip-compressed URL-safe base64 Markdown workout 'JRN05 Harbor Sprint' targeted at `2099-08-19` and a second compressed workout 'JRN05 Scratchpad Tempo' at 1280×900:

1. Athlete opens `/load/journal/2099-08-19?zip=<encoded>` and follows the redirect to the imported Note editor.
2. Athlete opens `/day/2099-08-19`, reloads the browser, and queries `/journal` across August 2099.
3. Athlete opens `/load?zip=<encoded>` with 'JRN05 Scratchpad Tempo'.
- expect [functional]: Step 1 decodes the compressed payload, saves a dated Journal Note for `2099-08-19`, and redirects to `/note/:noteId` rendering 'JRN05 Harbor Sprint'.
- expect [persistence]: Step 2 renders 'JRN05 Harbor Sprint' on `/day/2099-08-19` before and after reload, and lists 'JRN05 Harbor Sprint' in `/journal`.
- expect [functional]: Step 3 decodes the bundle into `/playground/:id` displaying 'JRN05 Scratchpad Tempo' without starting a live timer Session.
- expect [console]: the browser console stays clean.

### JRN-05.02 — `/load/journal` missing-zip fallback accepts direct Markdown upload at 375×812 mobile without horizontal overflow and persists across reload
> beat: Prove · views: [/load/journal, /journal, /note/:noteId] · concepts: [idea:portable-markdown]

Given a canonical frontmatter Markdown file 'JRN05 Portable Markdown Entry' (`date: 2099-08-20`) viewed at 375×812:

1. Athlete opens `/load/journal` without `?zip=` on mobile 375×812 and uploads `jrn05-entry.md` via `journal-zip-upload`.
2. Athlete queries `/journal` for 'JRN05 Portable Markdown Entry', opens `/note/:noteId`, and reloads the browser.
- expect [ui]: Step 1 keeps `/load/journal` mounted with the missing-bundle fallback and zero horizontal overflow at 375×812.
- expect [persistence]: Step 1 redirects to `/journal` after importing the Markdown file.
- expect [persistence]: Step 2 lists 'JRN05 Portable Markdown Entry' in `/journal` without horizontal overflow at 375×812 and preserves the Note content on `/note/:noteId` across a full reload.
- expect [console]: the browser console stays clean.

### JRN-05.03 — Malformed `?zip=Invalid` on `/load/journal` renders an error alert without creating a Note or redirecting
> beat: Sense · views: [/load/journal] · concepts: [idea:portable-markdown, idea:storage-adapter]

Given a hydrated workspace at 1280×900:

1. Athlete opens `/load/journal?zip=Invalid` and reloads the browser.
2. Athlete clicks 'Back to Journal' from the error recovery view.
- expect [ui]: Step 1 keeps `/load/journal?zip=Invalid` mounted with `main[data-agent-status="ready"]` and displays `journal-zip-error` (`role="alert"`) containing 'Failed to decode the journal entry'.
- expect [persistence]: Step 1 creates 0 Notes in IndexedDB both before and after reload.
- expect [functional]: Step 2 navigates cleanly to `/journal`.
- expect [console]: the browser console stays clean.
