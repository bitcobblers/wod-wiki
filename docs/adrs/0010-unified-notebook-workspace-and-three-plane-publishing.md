# ADR 0010: Unified Notebook Workspace, Note-Type Visibility Consolidation, and Three-Plane Feed Publishing

- **Status:** Accepted
- **Date:** 2026-12-04
- **Amends:** [ADR 0005 — Portable Data Formats, Publication Visibility, and Distributed Feed Planes](0005-portable-data-and-distributed-feeds.md), [ADR 0006 — Content Lifecycle, Many-to-Many Notebook Membership, and Scoped Property Overrides](0006-content-lifecycle-notebook-membership-and-scoped-overrides.md), [ADR 0009 — Many-to-Many Schedule Items, Session Overlay Attribution, and Versioned Session Notes](0009-schedule-items-session-overlay-and-note-versioning.md)

## Context

Following ADRs 0005, 0006, and 0009, WOD Wiki's underlying storage, WQL query engine, many-to-many `NotebookLink` membership, `ScheduleItem` scheduling, and `FeedPublisher` pipeline are unified — but three surface-level seams remained fragmented:

1. **Redundant `/playgrounds` Top-Level List Surface**: `JOURNAL_STREAM_PROFILE` already exposes `scopeOptions: ['journal', 'playground']` over `:note{owner:user}`, yet `/playgrounds` persisted as a separate top-level list route inside the Notebooks sidebar zone (`NotebookZonePanel.tsx` / `appNavTree.ts`), creating ambiguity between Journal scratchpads and Notebook containers.
2. **Date-Biased Notebook Stream Instead of a Unified Landing Workspace**: `createNotebookProfile(slug)` defaulted to `:note{notebook:<slug>} by {date}`, treating every Notebook solely as a date-grouped workout list. Users authoring undated reference guides, program overviews, or README pages alongside dated training blocks lacked a cohesive Notebook landing page (`/notebook/:slug`) with explicit **Wiki** and **Calendar** experiences, editable landing README, and direct `+ Add Note` / `+ Add Page` / `Publish` actions.
3. **Two-Mode Publishing Abstraction Missing Cloud `@username` Routing & Local Export State**: `ExportImportService.ts` modeled outbound publishing as `'self-hosted' | 'browser-repo'`, leaving no first-class contract for multi-tenant **Cloud-Hosted API** publishing with namespace-safe `@username` URLs, no local export checkpoint to indicate unexported IndexedDB changes, and only a minimal stub `README.md` inside exported GitHub `.zip` repositories.

## Decision

### 1. Note-Type → Screen/List Visibility Matrix & Retirement of `/playgrounds`

#### Retiring `/playgrounds` as a Top-Level List Destination
- Remove `/playgrounds` from L1/L2 navigation chrome (`apps/playground/app/nav/appNavTree.ts` and `apps/playground/app/nav/panels/NotebookZonePanel.tsx`).
- Move `playgrounds: '/playgrounds'` from `ROUTE_PATTERNS` to `LEGACY_REDIRECT_PATTERNS` (`apps/playground/src/lib/routePatterns.ts`) so discovery manifests (`llms.txt`, agent route tables) advertise only live canonical routes.
- Preserve backward-compatible redirect routing in `App.tsx`:
  - `/playgrounds` redirects to `/journal?q=%3Aplayground%7B%7D` (URL-encoded `:playground{}`).
  - If `/playgrounds` carries an existing `?q=` or legacy query parameters, preserve/migrate them onto `/journal` rather than discarding user filters.
- Retain `/playground` and `/playground/:id` as live scratchpad authoring/deep-link routes, reclassified under the **Journal** navigation zone (`startsWithAny(loc.pathname, '/journal', '/day', '/playground')`) rather than Notebooks.
- Update `BUILTIN_NOTEBOOKS` (`slug: 'playground'`) `href` and `wqlStreamHref(':playground{}')` to resolve to `/journal?q=%3Aplayground%7B%7D`.

#### Holistic Note-Type → Screen/List Visibility Matrix

Every authored record in `IStorage` maps deterministically to its canonical screens without duplicating `NotebookLink` or breaking WQL predicates:

| Record / `NoteKind` | Storage Identity / Scope | Primary Home | `/journal` | `/notebook/:slug` (Wiki) | `/notebook/:slug` (Calendar) | `/notes` | `/pages` | Catalog / Analytics |
|---|---|---|---|---|---|---|---|---|
| **Journal Note** (`type: 'journal'`) | `notes`, optional `ScheduleItem` & `NotebookLink` | `/journal` | Visible (`:note{owner:user}`) | Visible if linked via `notebookIds` | Visible if linked & dated/scheduled | Visible (`:note{}`) | Hidden | Sessions overlaid on `/sessions` |
| **Playground Scratchpad** (`type: 'playground'`) | `notes`, `notebook/playground` or unfiled | `/journal?q=:playground{}` & `/playground/:id` | Visible via `playground` scope filter | Visible if linked via `notebookIds` | Visible if linked & dated/scheduled | Visible (`:note{}`) | Hidden | Sessions overlaid on `/sessions` |
| **Workout / General Note** (`type: 'note'` or unset) | `notes`, linked via `NotebookLink` and/or `ScheduleItem` | Owning `/notebook/:slug` (or `/journal` if unfiled) | Visible when user-owned or scheduled | Visible when linked | Visible when linked & dated/scheduled | Visible (`:note{}`) | Hidden | Sessions overlaid on `/sessions` |
| **Undated Page / Guide** (`type: 'page'`) | `notes`, undated editorial/wiki document | `/notebook/:slug` (Wiki) or `/pages` | Hidden from default Calendar slots unless scheduled | **Visible** when linked via `notebookIds` | Excluded from date slots unless scheduled via `ScheduleItem` | Visible (`:note{}`) | Visible (`:page{owner:user}`) | — |
| **Notebook Landing Note** (`id: 'notebook/<slug>'`) | `notes` (`notebookId === id`), `public?: boolean` | `/notebook/:slug` Landing Header & `/notebooks` (`:notebook{}`) | Hidden | Rendered as **Landing Header / README** (not duplicated as a member card) | Rendered as **Landing Header / README** (not duplicated as a member card) | Excluded from member rows | Hidden | Metadata indexed in `NotebookIndexSummary` |
| **Dashboard Note** (`type: 'dashboard'`) | `notes`, WQL widget composition | `/dashboards` & `/dashboard/:slug` | Hidden | Visible only if explicitly linked | Hidden | Excluded by default | Hidden | `/dashboards` |
| **Property Note** (`effort`, `equipment`, `tag`, `tag-type`) | `notes` + `property_overrides` (`${notebookId}:${kind}:${slug}`) | `/efforts`, `/equipment`, `/tags`, `/t/:category/:slug` | Hidden | Summarized as **Scoped Overrides** count/drawer in Landing Header | Summarized in Landing Header | Excluded | Hidden | Catalog routes (`/efforts`, `/equipment`, `/tags`) |
| **Session** (`sessions` store) | Pinned to `(noteId, blockId, blockVersion)` + `noteSourceRevision` | `/sessions` & `/results/:sessionId` | Overlaid on `sessionDate` / paired `ScheduleItem` | Badge/count on member Note cards | Overlaid on `sessionDate` / paired `ScheduleItem` | Badge/count | — | `/sessions`, `/session/:date`, `/results/:sessionId` |

### 2. Unified Notebook Landing Page Model (`/notebook/:slug`)

`/notebook/:slug` serves as the single canonical landing page and workspace for every Notebook (user-owned, built-in, and subscribed or zero-import previewed Feed Notebooks):

1. **Notebook Landing Note (`notebook/<slug>`) as Header & README**:
   - The landing Note carries `title`, frontmatter (`description`, `icon`, `public`, optional `defaultMode?: 'wiki' | 'calendar'`), and Markdown body (the Notebook's README/overview).
   - Rendered at the top of `/notebook/:slug` as an interactive **Notebook Landing Header** displaying:
     - Title, Description, and expandable/inline-editable README prose (editable for user-owned Notebooks per `getNotebookCapabilities`).
     - `PublicationVisibility` / `Public` vs. `Private` status badge.
     - Member Note count and Scoped Property Override count (`property_overrides` scoped to `notebook/<slug>`).
     - Direct creation actions (`+ Add Note` for workout notes, `+ Add Page` for undated wiki/guide pages) that link newly created Notes directly to `notebook/<slug>` via `NotebookLink`.
     - A `Publish` action (`onOpenPublish?.(notebookSlug)`) that opens the unified Publish Feed drawer/dialog scoped to the active publishing plane.
   - The landing Note itself is never repeated as a member card inside the Notebook's stream.

2. **Wiki vs. Calendar Experience Modes (`NotebookExperienceMode`)**:
   - Rather than introducing a parallel query engine or storage schema, `/notebook/:slug` organizes existing `LayoutMode` values (`'cards' | 'rows' | 'feed' | 'agenda' | 'planner'`) into two first-class workspace modes:
     - **Wiki mode (`'wiki'`)**: Layout presets `['cards', 'rows', 'feed']` (default `'cards'`). Presents all member Notes — both undated `page` documents and workout `note`s — alongside the Notebook README, supporting flat card/row scanning, tag/type grouping, and wiki-style authoring.
     - **Calendar mode (`'calendar'`)**: Layout presets `['agenda', 'planner']` (default `'agenda'`). Projects dated member Notes, `ScheduleItem`s, and overlaid `Session`s onto a time axis (Agenda / Planner) without breaking WQL or `ScheduleItem` semantics.
   - `createNotebookProfile(slug)` sets:
     - `defaultWql: ':note{notebook:${cleanSlug}}'` (removing forced `by {date}` grouping so undated Wiki pages render cleanly by default).
     - `defaultLayout: 'cards'` (Wiki mode by default; overridden to `'agenda'` when the landing Note specifies `defaultMode: 'calendar'` or when the user has persisted a Calendar layout in `viewSettingsStorage`).
     - `availableLayouts: ['cards', 'rows', 'feed', 'agenda', 'planner']` and `calendarCapable: true`.

3. **Effortless Notebook Creation**:
   - `/notebooks` provides a direct primary `+ New Notebook` CTA alongside the toolbar's `Publish` entry point.
   - `NotePromotionSheet` supports inline Notebook creation when promoting a Note so users never leave their authoring flow.

### 3. Three-Plane Feed Publishing Architecture (`PublishTarget`)

Outbound Feed publishing is unified behind a headless `PublishTarget` contract in `@bitcobblers/wod-wiki-engine` (zero DOM/React imports at the package root) so the CLI, `wod server`, Web Workers, and the Playground's unified `PublishFeedDialog` share one model across all three hosting planes:

#### Plane 1: Self-Hosted (`kind: 'self-hosted'`)
- **Runtime**: `wod server` / `apps/api` (`storageBackend === 'api'`) and `wod publish` CLI.
- **Public URLs**:
  - Feed root: `${origin}/feed/` (`manifest.json`, `indexes/notebooks/<slug>.json`, `chunks/*.json`, `markdown/**`, `index.html`).
- **Control Endpoints**:
  - `GET /api/v1/feed/status` → `UnpublishedFeedStatus & { target: 'self-hosted'; feedUrl: string }`
  - `POST /api/v1/feed/publish` → compiles `FeedPublisher` (`layout: 'feed'`) to the server `FeedTree`, updates `publish:local-feed` checkpoint, and returns `PublishFeedReport & { target: 'self-hosted'; feedUrl: string }`.

#### Plane 2: Web-Based / Browser-Local (`kind: 'github-zip'`)
- **Runtime**: Browser IndexedDB (`storageBackend === 'indexeddb'`), also available as a portable repository export in any hosting mode.
- **Artifacts**: Invokes `FeedPublisher` with `layout: 'repository'` into `ZipFeedTree` (downloadable `.zip`) or `DirectoryHandleFeedTree` (File System Access API folder):
  - `markdown/notebooks/<slug>/*.md` + companion `<stem>.jsonl` for `Session.public === true`.
  - Referenced user-authored Effort/Equipment/Tag Property Notes.
  - Pre-compiled static Seed under `dist/` (`manifest.json`, `indexes/`, `chunks/`, `index.html`).
  - `.github/workflows/publish-feed.yml` and `package.json`.
  - A comprehensive, step-by-step `README.md` (`repoReadmeMarkdown()`) walking the user through creating a GitHub repository, uploading/pushing the directory, enabling GitHub Pages (Actions workflow or `dist/`), locating their live Feed URL, subscribing/sharing in WOD Wiki, and publishing future updates.
- **Local Export Tracking**: Persists a local export checkpoint (`lastExportedAt`, `manifestSha256`, `notebookSlugs`) in storage metadata (`publish:local-export` / `PUBLISHED_FEED_META_KEY`) so the Playground UI accurately reports whether local public Notebooks or opted-in Sessions have unexported changes.

#### Plane 3: Cloud-Hosted API (`kind: 'cloud'`)
- **Runtime**: Multi-tenant Cloud API host serving account-scoped Feeds and public Notebook landings.
- **Namespace-Safe `@username` URL Contract**:
  - **Feed Root**: `https://<host>/@<username>/feed/` (manifest at `/@<username>/feed/manifest.json`, notebook index at `/@<username>/feed/indexes/notebooks/<slug>.json`, chunks at `/@<username>/feed/chunks/...`).
  - **Public Notebook Landing**: `https://<host>/@<username>/<notebook-slug>`.
  - **Username Grammar**: Lowercase ASCII alphanumeric and single internal hyphens, 1–39 characters:
    ```text
    /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/
    ```
    Inputs are trimmed, stripped of any leading `@`, and lowercased by `normalizeCloudUsername()`.
  - **Namespace Safety**: Requiring the leading `@` sigil on user-scoped paths guarantees zero collision with top-level WOD Wiki application routes (`/journal`, `/notebooks`, `/notebook`, `/feeds`, `/feed`, `/pages`, `/efforts`, `/equipment`, `/tags`, `/sessions`, `/dashboards`, `/settings`, `/api`).
- **Headless URL & Target Helpers** (`@bitcobblers/wod-wiki-engine`):
  - `normalizeCloudUsername(raw: string): string`
  - `isValidCloudUsername(username: string): boolean`
  - `resolveCloudFeedUrl(origin: string, username: string): string`
  - `resolveCloudNotebookUrl(origin: string, username: string, notebookSlug: string): string`
  - `parseCloudHandlePath(pathname: string): CloudHandleRoute | null`
- **API & UI Contract**:
  - Cloud API status/publish endpoints reuse the same `UnpublishedFeedStatus` and `PublishFeedReport` payloads enriched with `target: 'cloud'`, `username`, and `feedUrl: https://<host>/@<username>/feed/`.
  - The Playground's unified `PublishFeedDialog` (reachable from `/notebooks`, `/notebook/:slug`, `/feeds`, and `DataSection.tsx`) detects and prioritizes the active `PublishTarget`, while exposing portable `.zip`/Folder export and Cloud `@username` routing cleanly in one surface.

## Domain Models

```yaml
model: NotebookExperienceMode
source: apps/playground/app/views/stream/streamProfile.ts
values: [wiki, calendar]
layout_mapping:
  wiki:     [cards, rows, feed]
  calendar: [agenda, planner]
depends_on: [Notebook, LayoutMode, ScheduleItem, Session]
lifecycle:
  derived_from: "landingNote.frontmatter.defaultMode ?? persistedViewSettings.layout ?? 'wiki'"
  surfaced_on: [/notebook/:slug toolbar mode toggle, NotebookLandingHeader, viewSettingsStorage]
```

```yaml
model: PublishTarget
source: packages/engine/src/feed/publishTarget.ts
fields:
  kind:              { type: "'self-hosted' | 'github-zip' | 'cloud'" }
  label:             { type: string }
  available:         { type: boolean }
  feedUrl:           { type: "string?", rule: "Trailing slash when present; /feed/ or /@<username>/feed/" }
  username:          { type: "string?", rule: "Normalized handle without leading '@' when kind === 'cloud'" }
  origin:            { type: "string?" }
  unavailableReason: { type: "string?" }
depends_on: [FeedTree, PublishedFeedCheckpoint, UnpublishedFeedStatus]
lifecycle:
  produced_by: [resolvePublishTargets, getOutboundFeedStatus]
  consumed_by: [PublishFeedDialog, DataSection, wod CLI, wod server]
```

```yaml
model: CloudHandleRoute
source: packages/engine/src/feed/publishTarget.ts
fields:
  username:     { type: string, rule: "/^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/" }
  kind:         { type: "'feed' | 'notebook'" }
  notebookSlug: { type: "string?", rule: "Present when kind === 'notebook'" }
  feedAssetPath: { type: "string?", rule: "Sub-path under /@<username>/feed/ when kind === 'feed'" }
depends_on: [PublishTarget, Notebook]
lifecycle:
  produced_by: [parseCloudHandlePath]
  consumed_by: [Cloud API router, Playground Feed catalog resolver, PublishFeedDialog]
```

## Consequences

- **Cleaner Navigation & Mental Model**: Users have one personal training stream (`/journal`, with `journal` and `playground` scopes) and one rich Notebook landing workspace (`/notebook/:slug`, with **Wiki** and **Calendar** modes), retiring `/playgrounds` as a top-level list destination while keeping legacy URLs and `/playground/:id` scratchpads intact.
- **Zero Breaking Schema Changes**: Wiki vs. Calendar modes build directly on existing `LayoutMode`, `NotebookLink`, `ScheduleItem`, and `PublicationVisibility` without requiring a storage schema migration.
- **Consistent Multi-Plane Publishing**: Self-Hosted (`wod server`), Browser-Local (GitHub `.zip` + step-by-step `README.md` with local export tracking), and Cloud (`/@<username>/feed/` & `/@<username>/<notebook-slug>`) share one headless `PublishTarget` contract and one Playground `PublishFeedDialog` UX.
