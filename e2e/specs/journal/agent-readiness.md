---
domain: journal
specFile: e2e/live-app/agent-readiness.e2e.ts
routes: [/, /journal, /note/:noteId, /notebooks, /dashboards, /efforts, /sessions, /notes]
personas: [Browser AI Agent, Athlete]
viewports: [desktop, mobile-375]
priority: P0-gate
workflows: [process:agent-codriving]
concepts: [idea:webmcp, idea:agent-readiness, idea:note]
adrs: ['0012']
oracle: both
---

# JRN-06 — Browser Agent Readiness & WebMCP Journeys

The Playground exposes static discovery manifests (`/llms.txt` and `/.well-known/agent-capabilities.json`), DOM hydration and landmark readiness markers (`data-app-hydrated`, `data-agent-status`, `#agent-view-state`), mount-scoped WebMCP tools on `navigator.modelContext`, and Tier 2 human-in-the-loop confirmation modals (`AgentConfirmHost`).

### JRN-06.01 — Static discovery, hydration gates, embedded view state, and dynamic WebMCP lifecycle
> beat: Prove · views: [/, /journal, /note/:noteId, /notebooks] · concepts: [idea:webmcp, idea:agent-readiness]

Given a hydrated Playground workspace with core Seed data:

1. Browser AI Agent opens Home (`/`), fetches `/llms.txt` and `/.well-known/agent-capabilities.json` from the Playground origin, verifies `navigator.modelContext.getTools()` mirrors `document.modelContext.getTools()` with exact 41 live tools on `/`, and navigates to `/journal` via `navigator.modelContext.executeTool('ui_navigate', { href })`.
2. Browser AI Agent verifies `navigator.modelContext.getTools()` mirrors `document.modelContext.getTools()` on `/journal`, exercises `navigator.modelContext.executeTool` across `RegisteredTool`, JSON-string, string-name, and envelope argument shapes via `ui_preferences`, invokes `wod_note_upsert` to author a workout `Note`, and navigates to `/note/:noteId` via `ui_navigate`.
3. Browser AI Agent invokes `ui_start_live_workout` to launch the live workout clock, then invokes `ui_clock_control` (`status`).
4. Browser AI Agent navigates to `/notebooks`, creates a notebook via `wod_notebook_save { action: 'create' }` on `navigator.modelContext.executeTool`, and deletes it via `wod_notebook_delete` with `confirmId`.
- expect [functional]: `/llms.txt` returns HTTP 200 advertising 30 portable domain tools + 15 live React UI/Clock tools (7 always-mounted + 8 route-scoped) (41 mounted on /, 45 union across all routes), Live Home (`/`): **41 tools** (30 domain + 11 UI), and Full union (all routes): **45 tools** (30 domain + 15 UI); `/.well-known/agent-capabilities.json` lists 30 `domainTools` and 15 `uiTools` (11 with `mountedOnHome: true`).
- expect [functional]: on Home (`/`), `navigator.modelContext.getTools()` matches `document.modelContext.getTools()` with 41 live tools, and `ui_navigate` with same-origin `{ href }` navigates cleanly to `/journal`.
- expect [ui]: `document.body.dataset.appHydrated` is `"true"`, `<main>` carries `data-agent-status="ready"` and `aria-busy="false"`, and `<script id="agent-view-state">` parses as valid JSON reflecting `/journal` and `build` provenance metadata.
- expect [functional]: on `/journal`, `navigator.modelContext.getTools()` returns a non-empty list matching `document.modelContext.getTools()`, `ui_preferences` and `ui_set_stream_query` are registered on `navigator.modelContext` and `navigator.modelContextTesting` while `ui_set_explorer_query`, `ui_editor_draft`, and `ui_clock_control` are unmounted; `ui_preferences` (`executeTool` across descriptor/object, descriptor/JSON-string, string-name, and envelope shapes, plus `callTool`) switches `<html>` to `dark`.
- expect [functional]: after `ui_navigate` to `/note/:noteId`, `ui_editor_draft` and `ui_start_live_workout` dynamically register on `navigator.modelContext`.
- expect [functional]: while the live timer is active, `ui_clock_control` dynamically registers on `navigator.modelContext` and returns a live `ClockSnapshot` with `runId`.
- expect [functional]: on `/notebooks`, creating and deleting a notebook via `navigator.modelContext.executeTool` updates the rendered notebook list immediately without manual reload.
- expect [console]: the browser console stays clean.

### JRN-06.02 — Tier 2 human-in-the-loop confirmation modal blocks destructive WebMCP deletion until approved
> beat: Sense · views: [/note/:noteId, /dashboards, /journal] · concepts: [idea:webmcp]

Given an authored workout `Note` in IndexedDB:

1. Browser AI Agent invokes `wod_note_delete` via `navigator.modelContext` without an explicit `confirmId`, and Athlete clicks Deny in the confirmation modal.
2. Browser AI Agent invokes `wod_note_delete` again, Athlete clicks Approve Action in `agent-confirm-dialog`, Browser AI Agent navigates via `ui_navigate` to `/dashboards` and invokes `ui_set_explorer_query` (`query`, `weeks: 8`) on first call, verifies mobile (`375x812`) layout readiness on `/journal?layout=rows`, and visits unknown route `/does-not-exist-qa`.
- expect [ui]: `agent-confirm-dialog` appears displaying the target `Note` ID, and clicking Deny rejects the tool call while preserving the `Note`.
- expect [persistence]: approving the modal resolves `wod_note_delete` with `deleted: true` and removes the `Note` from storage.
- expect [functional]: on fresh `/dashboards`, the very first `ui_set_explorer_query` call preserves both `?weeks=8` and `?q=` in the URL and returns `weeks: 8`.
- expect [ui]: at `375x812`, `/journal?layout=rows` preserves the `rows` layout parameter without horizontal overflow, and unknown route `/does-not-exist-qa` retains `<main data-agent-status="ready">` and `<nav>` landmarks.
- expect [console]: the browser console stays clean.

### JRN-06.03 — Live Chromium `navigator.modelContext.executeTool` succeeds across all 5+ argument shapes without `UnknownError` (`WW-259`)
> beat: Prove · views: [/] · concepts: [idea:webmcp]

Given a hydrated Playground workspace on Home (`/`):

1. Browser AI Agent invokes `navigator.modelContext.executeTool` on `ui_navigate` using all 5 WW-259 shapes (`('ui_navigate', { href })`, `('ui_navigate', { path })`, `({ name: 'ui_navigate', arguments: { path } })`, `('ui_navigate', JSON.stringify({ path }))`, `({ name: 'ui_navigate', input: { path } })`) plus descriptor-object and descriptor-JSON-string forms.
- expect [functional]: every call resolves without `UnknownError` or `RegisteredToolDeprecated` errors and navigates the SPA to `/journal`, `/notebooks`, `/dashboards`, `/efforts`, `/sessions`, `/notes`, and `/` respectively.
- expect [console]: the browser console stays clean.

### JRN-06.04 — Blink-faithful native `ModelContext` wrapped by `@mcp-b/global` succeeds across WW-259 & WW-279 `executeTool` shapes with 1-arg native `execute` callback
> beat: Prove · views: [/] · concepts: [idea:webmcp]

Given a pre-boot Blink-faithful native `document.modelContext` (stringified `inputSchema`, `RegisteredToolDeprecated` brand check, 2-argument WebIDL arity check, WebIDL `DOMString` coercion throwing `DOMException('Failed to parse input arguments', 'UnknownError')` on object arguments, and 1-argument `execute(parsedArgs)` callback invocation with `client === undefined`) wrapped by `@mcp-b/global` `BrowserMcpServer`:

1. Browser AI Agent opens Home (`/`), waits for `ui_navigate`, `ui_get_view_context`, and `wod_note_list` registration on `navigator.modelContext`, verifies `inputSchema` is normalized to a plain object, invokes all 5 WW-259 `navigator.modelContext.executeTool` shapes against `ui_navigate`, invokes 1-argument `executeTool(viewCtxDescriptor)` against `ui_get_view_context`, invokes `executeTool(navDescriptor, JSON.stringify({ path: '/notes' }))`, and invokes `executeTool('wod_note_list', '{}')`.
- expect [functional]: every call passes Blink's 2-argument arity check, `RegisteredToolDeprecated` brand check, JSON string parsing, and 1-arg native `execute` invocation without throwing `UnknownError` or `Cannot read properties of undefined (reading 'signal')`, transitions the SPA through `/journal`, `/notebooks`, `/dashboards`, `/efforts`, `/sessions`, and `/notes`, and returns structured payloads for `ui_get_view_context` and `wod_note_list`.
- expect [console]: the browser console stays clean.
